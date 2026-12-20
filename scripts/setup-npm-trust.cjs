#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const { spawnSync } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
const name = process.argv[2];
if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name) || process.argv.length !== 3) {
  console.error("Usage: node scripts/setup-npm-trust.cjs <package-directory-name>");
  process.exit(1);
}
const packageDir = path.join(root, "packages", name);
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8"));
} catch (error) {
  console.error(`Cannot read package manifest: ${error.message}`);
  process.exit(1);
}
if (typeof manifest.name !== "string" || !/^@klab365\/[a-z0-9][a-z0-9._-]*$/.test(manifest.name) || typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
  console.error("Expected an @klab365 scoped package with a valid version.");
  process.exit(1);
}
const registry = "https://registry.npmjs.org/";
const repo = "klab365/pi-toolbox";
const workflow = "release-please.yml";
const repository = manifest.repository;
if (!repository || repository.type !== "git" || repository.url !== `https://github.com/${repo}.git` || repository.directory !== `packages/${name}`) {
  console.error(`Set package.json repository to { "type": "git", "url": "https://github.com/${repo}.git", "directory": "packages/${name}" } before continuing.`);
  process.exit(1);
}

function npm(args, options = {}) {
  const result = spawnSync("npm", [...args, "--registry", registry], { cwd: packageDir, ...options });
  if (result.error) throw result.error;
  return result;
}
function registryStatus() {
  const result = npm(["view", manifest.name, "version", "--json"], { encoding: "utf8" });
  if (result.status === 0) return "published";
  try {
    if (JSON.parse(result.stdout).error?.code === "E404") return "not-found";
  } catch { /* report npm's error below */ }
  throw new Error(`Could not check npm registry (exit ${result.status}): ${result.stderr || result.stdout || "unknown error"}`);
}
async function confirm(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim().toLowerCase() === "yes"; }
  finally { rl.close(); }
}
async function main() {
  console.log(`Package: ${manifest.name}@${manifest.version}\nRepository: ${repo}\nWorkflow: ${workflow}\nRegistry: ${registry}`);
  let status = registryStatus();
  if (status === "not-found") {
    console.log("npm reports the package was not found. A first publish would immediately make this local version public and permanent. A 404 can also mean access is restricted; verify the name and account.");
    if (!await confirm("Publish this package publicly now? Type yes to continue: ")) {
      console.log("Stopped; nothing was published or changed.");
      return;
    }
    const published = npm(["publish", "--access", "public"], { stdio: "inherit" });
    if (published.status !== 0) throw new Error("npm publish failed or was interrupted; check npm before retrying.");
    console.log("Waiting up to 3 minutes for the package to become visible on npm...");
    for (let attempt = 0; attempt < 36; attempt++) {
      status = registryStatus();
      if (status === "published") break;
      await sleep(5000);
    }
    if (status !== "published") throw new Error("Package not visible yet. Wait and rerun this command; do not republish blindly.");
  } else {
    console.log("Package already exists; skipping first publish.");
  }
  // npm needs the terminal for interactive 2FA. Let the user review its list.
  const list = npm(["trust", "list", manifest.name], { stdio: "inherit" });
  if (list.status !== 0) throw new Error("Could not inspect trusted publishers. Check npm login, 2FA, package permissions and npm version (>= 11.15). No trust configuration was changed.");
  if (!await confirm("Did npm report 'No trust configurations found'? Type yes to create one, or press Enter to stop: ")) {
    console.log("No trust configuration changed. Review any existing configuration.");
    return;
  }
  console.log("npm will ask for confirmation and may require 2FA.");
  const create = npm(["trust", "github", manifest.name, "--repo", repo, "--file", workflow, "--allow-publish"], { stdio: "inherit" });
  if (create.status !== 0) throw new Error("Trusted publisher setup failed; check npm output above.");
  console.log("Trusted publisher created. Review npm's output above and merge the package and release configuration to main before future CI releases.");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
