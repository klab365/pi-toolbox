"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

test("package exposes the GitHub skill", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(manifest.name, "@klab365/pi-skill-github");
  assert.deepEqual(manifest.pi.skills, ["./skills"]);
  assert.equal(manifest.license, "MIT");
  assert.deepEqual(manifest.repository, {
    type: "git",
    url: "https://github.com/klab365/pi-toolbox.git",
    directory: "packages/pi-skill-github",
  });
  const skill = fs.readFileSync(path.join(root, "skills/github/SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: github\ndescription: .+\n/m);
  assert.match(skill, /gh issue create/);
  assert.match(skill, /gh issue edit/);
  assert.match(skill, /explicit confirmation/);
  assert.match(skill, /gh pr view/);
  assert.match(skill, /gh run view/);
});
