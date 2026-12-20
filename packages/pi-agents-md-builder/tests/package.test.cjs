"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
test("package exposes the create-agents prompt", () => {
  const manifest = require(path.join(root, "package.json"));
  assert.deepEqual(manifest.pi.prompts, ["./prompts"]);
  assert.ok(manifest.files.includes("prompts/create-agents.md"));
  const prompt = fs.readFileSync(path.join(root, "prompts/create-agents.md"), "utf8");
  assert.match(prompt, /^---\ndescription: .+\n/m);
  assert.match(prompt, /one concise question at a time/i);
  assert.match(prompt, /explicit approval before writing/i);
});
