"use strict";

const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const {
  AzdoError,
  getAttachmentLimit,
  getConfiguration,
  parseGitRemote,
  readStream,
  validateId,
} = require("../skills/azure-devops/scripts/azdo-api.cjs");
const { extractAttachmentUrls, parseAttachmentUrl, safeAttachmentFilename } = require("../skills/azure-devops/scripts/azdo-workitems.cjs");
const { unifiedDiff } = require("../skills/azure-devops/scripts/azdo-prs.cjs");
const { printLogs } = require("../skills/azure-devops/scripts/azdo-pipelines.cjs");

test("parses Azure DevOps HTTPS, SSH, and legacy remotes only", () => {
  assert.deepEqual(parseGitRemote("https://dev.azure.com/acme/platform/_git/app"), ["acme", "platform"]);
  assert.deepEqual(parseGitRemote("git@ssh.dev.azure.com:v3/acme/platform/app"), ["acme", "platform"]);
  assert.deepEqual(parseGitRemote("https://acme.visualstudio.com/platform/_git/app"), ["acme", "platform"]);
  assert.equal(parseGitRemote("https://github.com/acme/app.git"), undefined);
  assert.equal(parseGitRemote("https://[invalid"), undefined);
});

test("requires a PAT and accepts explicit org/project without git lookup", () => {
  assert.throws(() => getConfiguration({}), /AZURE_DEVOPS_EXT_PAT/);
  assert.deepEqual(
    getConfiguration({ AZDO_PAT: "secret", AZDO_ORG: "acme", AZDO_PROJECT: "Demo" }),
    { token: "secret", organization: "acme", project: "Demo" },
  );
});

test("validates identifiers and attachment download limits", () => {
  assert.equal(validateId("123", "PR ID"), 123);
  assert.equal(validateId("0", "Work item ID", { allowZero: true }), 0);
  assert.throws(() => validateId("-1", "PR ID"), /positive numeric ID/);
  assert.equal(getAttachmentLimit({ AZDO_MAX_ATTACHMENT_BYTES: "1024" }), 1024);
  assert.throws(() => getAttachmentLimit({ AZDO_MAX_ATTACHMENT_BYTES: "0" }), /positive integer/);
});

test("bounds SDK streams", async () => {
  assert.deepEqual(await readStream(Readable.from([Buffer.from("abc"), Buffer.from("def")]), 6), Buffer.from("abcdef"));
  await assert.rejects(readStream(Readable.from([Buffer.from("abcdef")]), 5), AzdoError);
});

test("only accepts attachment URLs from the configured organization", () => {
  const valid = "https://dev.azure.com/acme/_apis/wit/attachments/42?fileName=report%20one.png";
  assert.deepEqual(parseAttachmentUrl(valid, "acme"), { id: "42", fileName: "report one.png" });
  assert.deepEqual(
    parseAttachmentUrl("https://dev.azure.com/acme/Demo/_apis/wit/attachments/43?fileName=image.png", "acme"),
    { id: "43", fileName: "image.png" },
  );
  assert.equal(parseAttachmentUrl("https://dev.azure.com/other/_apis/wit/attachments/42", "acme"), undefined);
  assert.equal(parseAttachmentUrl("http://dev.azure.com/acme/_apis/wit/attachments/42", "acme"), undefined);
  assert.equal(safeAttachmentFilename(valid), "report_one.png");
  assert.deepEqual(extractAttachmentUrls({ body: `${valid} https://dev.azure.com/other/_apis/wit/attachments/2` }, "acme"), [valid]);
});

test("renders bounded unified text diffs", () => {
  assert.equal(unifiedDiff("same\n", "same\n", "a/file", "b/file"), "");
  const diff = unifiedDiff("before\nold\nafter\n", "before\nnew\nafter\n", "a/file", "b/file");
  assert.match(diff, /^--- a\/file\n\+\+\+ b\/file\n@@/);
  assert.match(diff, /-old\n\+new\n/);
});

test("pipeline logs fetch failed records by default and all records on request", async (t) => {
  const requests = [];
  const buildApi = {
    async getBuildTimeline() {
      return { records: [
        { name: "failed", result: "failed", log: { id: 10 } },
        { name: "passed", result: "succeeded", log: { id: 11 } },
        { name: "no log", result: "failed" },
      ] };
    },
    async getBuildLog(_project, _build, logId) {
      requests.push(logId);
      return Readable.from([`log-${logId}\n`]);
    },
  };
  let output = "";
  t.mock.method(process.stdout, "write", (chunk) => { output += chunk; return true; });
  await printLogs(buildApi, 77, "Demo", false);
  assert.deepEqual(requests, [10]);
  assert.match(output, /log-10/);
  assert.doesNotMatch(output, /passed/);

  requests.length = 0;
  output = "";
  await printLogs(buildApi, 77, "Demo", true);
  assert.deepEqual(requests, [10, 11]);
});
