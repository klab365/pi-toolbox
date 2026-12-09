#!/usr/bin/env node
"use strict";

const {
  createConnection,
  getConfiguration,
  printCliError,
  printJson,
  readStream,
  validateId,
} = require("./azdo-api.cjs");

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const USAGE = `Usage:
  azdo-pipelines.cjs run <build-id>
  azdo-pipelines.cjs timeline <build-id>
  azdo-pipelines.cjs logs <build-id> [--all]

By default, logs prints only failed task logs. --all prints every task log.
All commands use Azure DevOps GET APIs only.
Required environment: AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT).
Optional environment: AZDO_ORG and AZDO_PROJECT; inferred from git origin when unset.
`;

async function getRun(buildApi, buildId, project) {
  return buildApi.getBuild(project, buildId);
}

async function getTimeline(buildApi, buildId, project) {
  return buildApi.getBuildTimeline(project, buildId);
}

async function printLogs(buildApi, buildId, project, includeAll) {
  const timeline = await getTimeline(buildApi, buildId, project);
  const selected = (timeline.records || [])
    .filter((record) => record && record.log && record.log.id)
    .filter((record) => includeAll || String(record.result || "").toLowerCase() === "failed");

  if (!selected.length) {
    process.stdout.write("No matching task logs found in the run timeline.\n");
    return;
  }
  for (const record of selected) {
    const name = String(record.name || `log ${record.log.id}`);
    const taskType = String(record.type || "task");
    const result = String(record.result || "unknown");
    process.stdout.write(`\n===== ${name} [${taskType}; ${result}] =====\n`);
    const stream = await buildApi.getBuildLog(project, buildId, Number(record.log.id));
    const payload = await readStream(stream, MAX_LOG_BYTES);
    process.stdout.write(payload.toString("utf8"));
    if (payload.length && payload[payload.length - 1] !== 0x0a) process.stdout.write("\n");
  }
}

async function run(args, dependencies = {}) {
  if (!args.length || ["-h", "--help", "help"].includes(args[0])) {
    process.stdout.write(USAGE);
    return 0;
  }
  const command = args[0];
  const valid = (command === "logs" && (args.length === 2 || args.length === 3)) ||
    (["run", "timeline"].includes(command) && args.length === 2);
  if (!valid || (args.length === 3 && args[2] !== "--all")) {
    process.stderr.write(USAGE);
    return 2;
  }
  const buildId = validateId(args[1], "Build ID");
  const config = dependencies.config || getConfiguration();
  const connection = dependencies.connection || createConnection(config);
  const buildApi = dependencies.buildApi || (await connection.getBuildApi());

  if (command === "run") printJson(await getRun(buildApi, buildId, config.project));
  else if (command === "timeline") printJson(await getTimeline(buildApi, buildId, config.project));
  else await printLogs(buildApi, buildId, config.project, args.length === 3);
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

module.exports = { getRun, getTimeline, main, printLogs, run };
