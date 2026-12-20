"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));

test("every publishable package is registered consistently for releases", () => {
  const config = readJson(".release-please-config.json").packages;
  const versions = readJson(".release-please-manifest.json");
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/release-please.yml"), "utf8");
  const optionsBlock = workflow.match(/^        options:\s*\n((?:          - [^\n]+\n)+)/m);
  assert.ok(optionsBlock, "Release workflow package options not found");
  const options = optionsBlock[1].trim().split("\n").map((line) => line.trim().replace(/^- /, ""));
  const packages = fs.readdirSync(path.join(root, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, "packages", entry.name, "package.json")))
    .map((entry) => `packages/${entry.name}`)
    .filter((packagePath) => readJson(`${packagePath}/package.json`).private !== true)
    .sort();
  assert.deepEqual(Object.keys(config).sort(), packages, "Release Please config must list all packages");
  assert.deepEqual(Object.keys(versions).sort(), packages, "Release Please manifest must list all packages");
  assert.deepEqual(options.sort(), packages, "Manual publish options must list all packages");
  for (const packagePath of packages) {
    const manifest = readJson(`${packagePath}/package.json`);
    assert.equal(config[packagePath].component, path.basename(packagePath));
    assert.equal(config[packagePath]["package-name"], manifest.name);
    assert.equal(config[packagePath]["release-type"], "node");
    assert.equal(config[packagePath]["changelog-path"], "CHANGELOG.md");
    assert.match(versions[packagePath], /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  }
});
