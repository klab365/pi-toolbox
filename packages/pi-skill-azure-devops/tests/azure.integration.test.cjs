"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");
const { createConnection, getConfiguration } = require("../skills/azure-devops/scripts/azdo-api.cjs");
const { PullRequestStatus } = require("azure-devops-node-api/interfaces/GitInterfaces");

const packageRoot = path.resolve(__dirname, "..");
const scriptsDir = path.join(packageRoot, "skills", "azure-devops", "scripts");

test("package PR command reads an active Azure DevOps PR", async () => {
  const config = getConfiguration();
  const connection = createConnection(config);
  const gitApi = await connection.getGitApi();
  const repositories = await gitApi.getRepositories(config.project);
  let pullRequest;

  for (const repository of repositories) {
    if (!repository.id) continue;
    const pullRequests = await gitApi.getPullRequests(
      repository.id,
      { status: PullRequestStatus.Active },
      config.project,
      undefined,
      0,
      1,
    );
    if (pullRequests.length) {
      pullRequest = pullRequests[0];
      break;
    }
  }

  assert.ok(pullRequest?.pullRequestId, `No active PR found in ${config.organization}/${config.project}`);
  const env = { ...process.env, AZDO_ORG: config.organization, AZDO_PROJECT: config.project };
  for (const command of ["show", "review-context", "changes", "diff"]) {
    const result = spawnSync(
      process.execPath,
      [path.join(scriptsDir, "azdo-prs.cjs"), command, String(pullRequest.pullRequestId)],
      { cwd: packageRoot, encoding: "utf8", env, timeout: 60_000 },
    );
    assert.equal(result.status, 0, `azdo-prs.cjs ${command} failed: ${result.stderr}`);
    if (command === "diff") continue;
    const response = JSON.parse(result.stdout);
    if (command === "show") {
      assert.equal(response.pullRequestId, pullRequest.pullRequestId);
      assert.ok(response.repository?.id);
    }
  }
});
