#!/usr/bin/env node
"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {
  AzdoError,
  createConnection,
  getAttachmentLimit,
  getConfiguration,
  printCliError,
  printJson,
  stringsIn,
  validateId,
  writeDownload,
} = require("./azdo-api.cjs");
const { WorkItemExpand } = require("azure-devops-node-api/interfaces/WorkItemTrackingInterfaces");

const MAX_COMMENT_PAGES = 1000;
const USAGE = `Usage:
  azdo-workitems.cjs work-item <work-item-id>
  azdo-workitems.cjs attachments <work-item-id>
  azdo-workitems.cjs download <work-item-id> <attachment-name> <output-path>
  azdo-workitems.cjs download-all <work-item-id> [output-directory]

Environment:
  AZURE_DEVOPS_EXT_PAT Required PAT with Work Items: Read scope
  AZDO_PAT            Legacy fallback for the PAT
  AZDO_ORG            Optional; inferred from git origin when unset
  AZDO_PROJECT        Optional; inferred from git origin when unset
  AZDO_MAX_ATTACHMENT_BYTES Maximum download size per file (default: 52428800)
`;

const ATTACHMENT_URL_RE = /https:\/\/dev\.azure\.com\/[^\s\)\]\"<>]+\/_apis\/wit\/attachments\/[^\s\)\]\"<>]+/g;

function parseAttachmentUrl(value, organization) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "dev.azure.com") return undefined;
  let parts;
  try {
    parts = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
  const apiIndex = parts.indexOf("_apis", 1);
  if (
    parts[0] !== organization ||
    apiIndex < 1 ||
    parts.length !== apiIndex + 4 ||
    parts[apiIndex + 1].toLowerCase() !== "wit" ||
    parts[apiIndex + 2] !== "attachments" ||
    !parts[apiIndex + 3]
  ) {
    return undefined;
  }
  return { id: parts[apiIndex + 3], fileName: parsed.searchParams.get("fileName") || "attachment" };
}

function safeAttachmentFilename(attachmentUrl) {
  let filename = "attachment";
  try {
    filename = new URL(attachmentUrl).searchParams.get("fileName") || filename;
  } catch {
    // Use the safe fallback.
  }
  return filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "attachment";
}

function extractAttachmentUrls(value, organization) {
  const urls = new Set();
  for (const text of stringsIn(value)) {
    for (const url of text.match(ATTACHMENT_URL_RE) || []) {
      if (parseAttachmentUrl(url, organization)) urls.add(url);
    }
  }
  return [...urls].sort();
}

async function getWorkItem(witApi, workItemId, project) {
  const workItem = await witApi.getWorkItem(workItemId, undefined, undefined, WorkItemExpand.Relations, project);
  if (!workItem || typeof workItem !== "object") {
    throw new AzdoError(`Work item ${workItemId} was not found or Azure DevOps returned an empty response.`);
  }
  return workItem;
}

async function listAttachments(witApi, workItemId, project) {
  const workItem = await getWorkItem(witApi, workItemId, project);
  return (workItem.relations || [])
    .filter((relation) => relation && relation.rel === "AttachedFile")
    .map((relation) => {
      const attributes = relation.attributes || {};
      return {
        name: attributes.name || "attachment",
        url: relation.url || "",
        comment: attributes.comment || "",
      };
    });
}

async function allAttachmentUrls(witApi, workItemId, project, organization) {
  const documents = [await getWorkItem(witApi, workItemId, project)];
  let continuationToken;
  const seenTokens = new Set();
  for (let page = 0; page < MAX_COMMENT_PAGES; page += 1) {
    const comments = await witApi.getComments(project, workItemId, 200, continuationToken);
    documents.push(comments);
    const nextToken = comments.continuationToken || "";
    if (!nextToken) break;
    if (typeof nextToken !== "string" || nextToken === continuationToken || seenTokens.has(nextToken)) {
      throw new AzdoError("Comments API returned a repeated continuation token.");
    }
    seenTokens.add(nextToken);
    continuationToken = nextToken;
    if (page === MAX_COMMENT_PAGES - 1) {
      throw new AzdoError(`Stopped after ${MAX_COMMENT_PAGES} comment pages to avoid an endless pagination loop.`);
    }
  }
  return extractAttachmentUrls(documents, organization);
}

async function downloadAll(witApi, workItemId, project, organization, outputDirectory, limit) {
  await fs.mkdir(outputDirectory, { recursive: true });
  const urls = await allAttachmentUrls(witApi, workItemId, project, organization);
  for (let index = 0; index < urls.length; index += 1) {
    const attachment = parseAttachmentUrl(urls[index], organization);
    const outputPath = path.join(
      outputDirectory,
      `${String(index + 1).padStart(3, "0")}-${safeAttachmentFilename(urls[index])}`,
    );
    const stream = await witApi.getAttachmentContent(attachment.id, attachment.fileName, project, true);
    await writeDownload(outputPath, stream, limit);
  }
  if (urls.length === 0) process.stderr.write("No Azure DevOps attachments or embedded images found.\n");
  return urls.length;
}

async function run(args, dependencies = {}) {
  const command = args[0] || "";
  if (["-h", "--help", "help"].includes(command)) {
    process.stdout.write(USAGE);
    return 0;
  }
  const counts = { "work-item": [2], attachments: [2], download: [4], "download-all": [2, 3] };
  if (!counts[command] || !counts[command].includes(args.length)) {
    process.stderr.write(USAGE);
    return 1;
  }

  const workItemId = validateId(args[1], "Work item ID", { allowZero: true });
  const config = dependencies.config || getConfiguration();
  const connection = dependencies.connection || createConnection(config);
  const witApi = dependencies.witApi || (await connection.getWorkItemTrackingApi());

  if (command === "work-item") {
    printJson(await getWorkItem(witApi, workItemId, config.project));
  } else if (command === "attachments") {
    printJson(await listAttachments(witApi, workItemId, config.project));
  } else if (command === "download") {
    const limit = getAttachmentLimit();
    const attachments = await listAttachments(witApi, workItemId, config.project);
    const attachment = attachments.find((item) => item.name === args[2]);
    if (!attachment) throw new AzdoError(`Attachment not found: ${args[2]}`);
    const parsed = parseAttachmentUrl(attachment.url, config.organization);
    if (!parsed) throw new AzdoError("Attachment URL is outside the configured Azure DevOps organization.");
    const stream = await witApi.getAttachmentContent(parsed.id, parsed.fileName, config.project, true);
    await writeDownload(args[3], stream, limit);
  } else {
    const limit = getAttachmentLimit();
    const outputDirectory = args[2]
      ? path.resolve(args[2])
      : await fs.mkdtemp(path.join(os.tmpdir(), `azdo-workitem-${workItemId}-`));
    await downloadAll(witApi, workItemId, config.project, config.organization, outputDirectory, limit);
    process.stdout.write(`Attachments downloaded to: ${outputDirectory}\n`);
  }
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

module.exports = {
  allAttachmentUrls,
  downloadAll,
  extractAttachmentUrls,
  listAttachments,
  main,
  parseAttachmentUrl,
  run,
  safeAttachmentFilename,
};
