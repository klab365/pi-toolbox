#!/usr/bin/env node
"use strict";

const { AzdoError, createConnection, getConfiguration, printCliError, printJson, readStream, validateId } = require("./azdo-api.cjs");
const { GitVersionType, VersionControlChangeType } = require("azure-devops-node-api/interfaces/GitInterfaces");

const MAX_DIFF_FILES = 200;
const MAX_DIFF_CONTENT_BYTES = 10 * 1024 * 1024;
const USAGE = `Usage:
  azdo-prs.cjs show <pull-request-id>
  azdo-prs.cjs review-context <pull-request-id>
  azdo-prs.cjs changes <pull-request-id>
  azdo-prs.cjs diff <pull-request-id>

All commands use Azure DevOps GET APIs only.
Required environment: AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT).
Optional environment: AZDO_ORG and AZDO_PROJECT; inferred from git origin when unset.
`;

function getRepositoryId(pullRequest, prId) {
  const repositoryId = pullRequest?.repository?.id;
  if (!repositoryId) throw new AzdoError(`PR ${prId} response did not include a repository ID.`);
  return String(repositoryId);
}

async function getPullRequest(gitApi, prId, project) {
  return gitApi.getPullRequestById(prId, project);
}

async function reviewContext(gitApi, pullRequest, prId, project) {
  const repositoryId = getRepositoryId(pullRequest, prId);
  const [workItems, statuses] = await Promise.all([
    gitApi.getPullRequestWorkItemRefs(repositoryId, prId, project),
    gitApi.getPullRequestStatuses(repositoryId, prId, project),
  ]);
  return {
    pullRequest,
    workItems: { count: workItems.length, value: workItems },
    statuses: { count: statuses.length, value: statuses },
  };
}

async function getChanges(gitApi, pullRequest, prId, project) {
  const repositoryId = getRepositoryId(pullRequest, prId);
  const iterations = await gitApi.getPullRequestIterations(repositoryId, prId, project);
  if (!iterations.length) throw new AzdoError(`PR ${prId} has no iterations available.`);
  const iteration = iterations.at(-1);
  if (!iteration.id) throw new AzdoError("Azure DevOps returned an iteration without an ID.");
  const changes = await gitApi.getPullRequestIterationChanges(repositoryId, prId, iteration.id, project, 2000);
  return { iteration, changes };
}

async function fileContent(gitApi, repositoryId, project, filePath, commitId) {
  try {
    const version = { version: commitId, versionType: GitVersionType.Commit };
    const stream = await gitApi.getItemContent(
      repositoryId,
      filePath,
      project,
      undefined,
      undefined,
      true,
      false,
      false,
      version,
      true,
    );
    const content = await readStream(stream, MAX_DIFF_CONTENT_BYTES);
    if (content.includes(0)) return undefined;
    return content.toString("utf8");
  } catch (error) {
    const status = error?.statusCode ?? error?.status;
    if (status === 404) return undefined;
    throw error;
  }
}

function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

function unifiedDiff(oldText, newText, oldPath, newPath) {
  if (oldText === newText) return "";
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix += 1;

  const contextStart = Math.max(0, prefix - 3);
  const contextBefore = oldLines.slice(contextStart, prefix);
  const oldChanged = oldLines.slice(prefix, oldLines.length - suffix);
  const newChanged = newLines.slice(prefix, newLines.length - suffix);
  const contextAfter = suffix ? oldLines.slice(oldLines.length - suffix, oldLines.length - suffix + 3) : [];
  const oldCount = contextBefore.length + oldChanged.length + contextAfter.length;
  const newCount = contextBefore.length + newChanged.length + contextAfter.length;
  const oldStart = oldCount ? contextStart + 1 : 0;
  const newStart = newCount ? contextStart + 1 : 0;
  return [
    `--- ${oldPath}\n`,
    `+++ ${newPath}\n`,
    `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n`,
    ...contextBefore.map((line) => ` ${line}`),
    ...oldChanged.map((line) => `-${line}`),
    ...newChanged.map((line) => `+${line}`),
    ...contextAfter.map((line) => ` ${line}`),
  ].join("");
}

async function printDiff(gitApi, pullRequest, prId, project) {
  const repositoryId = getRepositoryId(pullRequest, prId);
  const sourceCommit = pullRequest.lastMergeSourceCommit?.commitId;
  const targetCommit = pullRequest.lastMergeTargetCommit?.commitId;
  if (!sourceCommit || !targetCommit) {
    throw new AzdoError("PR does not expose source and target commit IDs for diff retrieval.");
  }

  const baseVersion = { version: targetCommit, versionType: GitVersionType.Commit };
  const targetVersion = { version: sourceCommit, versionType: GitVersionType.Commit };
  const changes = await gitApi.getCommitDiffs(
    repositoryId,
    project,
    false,
    MAX_DIFF_FILES + 1,
    0,
    baseVersion,
    targetVersion,
  );
  const entries = changes.changes || [];
  if (changes.allChangesIncluded === false || entries.length > MAX_DIFF_FILES) {
    throw new AzdoError(
      `PR exceeds the safe diff limit of ${MAX_DIFF_FILES} changed paths. Use the Azure DevOps UI or narrow the review scope.`,
    );
  }

  let outputBytes = 0;
  let rendered = false;
  for (const entry of entries) {
    const item = entry.item || {};
    if (item.isFolder) continue;
    const newPath = item.path || entry.sourceServerItem;
    const oldPath = entry.originalPath || newPath;
    if (!newPath) continue;
    const changeType = entry.changeType;
    const kind = String(changeType || "").toLowerCase();
    const isAdd = typeof changeType === "number"
      ? Boolean(changeType & (VersionControlChangeType.Add | VersionControlChangeType.Undelete))
      : kind.includes("add") || kind.includes("undelete");
    const isDelete = typeof changeType === "number"
      ? Boolean(changeType & VersionControlChangeType.Delete)
      : kind.includes("delete");
    const newText = isDelete ? undefined : await fileContent(gitApi, repositoryId, project, String(newPath), sourceCommit);
    const oldText = isAdd ? undefined : await fileContent(gitApi, repositoryId, project, String(oldPath), targetCommit);
    if (oldText === undefined && newText === undefined) {
      process.stdout.write(`[content unavailable or binary] ${newPath}\n`);
      continue;
    }

    const oldValue = oldText || "";
    const newValue = newText || "";
    outputBytes += Buffer.byteLength(oldValue) + Buffer.byteLength(newValue);
    if (outputBytes > MAX_DIFF_CONTENT_BYTES) {
      throw new AzdoError(`PR diff content exceeds the ${MAX_DIFF_CONTENT_BYTES}-byte safety limit.`);
    }
    const oldLabel = isAdd ? "/dev/null" : `a/${oldPath}`;
    const newLabel = isDelete ? "/dev/null" : `b/${newPath}`;
    const diff = unifiedDiff(oldValue, newValue, oldLabel, newLabel);
    if (diff.includes("+\n") || diff.includes("-\n") || oldValue !== newValue) {
      rendered = true;
      process.stdout.write(diff);
      if (!diff.endsWith("\n")) process.stdout.write("\n");
    }
  }
  if (!rendered) {
    process.stdout.write("No text diffs available (the PR may have no changes or only binary/unavailable files).\n");
  }
}

async function run(args, dependencies = {}) {
  if (!args.length || ["-h", "--help", "help"].includes(args[0])) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (args.length !== 2 || !["show", "review-context", "changes", "diff"].includes(args[0])) {
    process.stderr.write(USAGE);
    return 2;
  }
  const [command, rawPrId] = args;
  const prId = validateId(rawPrId, "Pull request ID");
  const config = dependencies.config || getConfiguration();
  const connection = dependencies.connection || createConnection(config);
  const gitApi = dependencies.gitApi || (await connection.getGitApi());
  const pullRequest = await getPullRequest(gitApi, prId, config.project);

  if (command === "show") printJson(pullRequest);
  else if (command === "review-context") printJson(await reviewContext(gitApi, pullRequest, prId, config.project));
  else if (command === "changes") printJson(await getChanges(gitApi, pullRequest, prId, config.project));
  else await printDiff(gitApi, pullRequest, prId, config.project);
  return 0;
}

async function main() {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error) {
    printCliError(error);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { getChanges, getPullRequest, main, printDiff, reviewContext, run, unifiedDiff };
