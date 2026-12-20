"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");

const packageRoot = path.resolve(__dirname, "..");
const skillDir = path.join(packageRoot, "skills", "azure-devops");

test("Pi package manifest exposes the skill and Azure SDK dependency", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  assert.equal(manifest.name, "@klab365/pi-skill-azure-devops");
  assert.equal(manifest.pi.skills[0], "./skills");
  assert.ok(manifest.dependencies["azure-devops-node-api"]);
  assert.equal(manifest.license, "MIT");
  assert.deepEqual(manifest.repository, {
    type: "git",
    url: "https://github.com/klab365/pi-toolbox.git",
    directory: "packages/pi-skill-azure-devops",
  });
});

test("skill metadata and bundled Node scripts are present and parse", () => {
  const skill = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
  assert.match(skill, /^---\n/);
  assert.match(skill, /name: azure-devops/);
  assert.match(skill, /description:/);
  for (const script of ["azdo-api.cjs", "azdo-workitems.cjs", "azdo-prs.cjs", "azdo-pipelines.cjs"]) {
    const scriptPath = path.join(skillDir, "scripts", script);
    assert.ok(fs.existsSync(scriptPath), `${script} should exist`);
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", scriptPath]));
  }
});
