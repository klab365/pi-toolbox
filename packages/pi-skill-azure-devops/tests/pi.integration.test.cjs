"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

const packageRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(packageRoot, "../..");

test("Pi loads the packaged Azure DevOps skill with Gemma Cloud", () => {
  assert.ok(process.env.OLLAMA_API_KEY, "OLLAMA_API_KEY is required; load it from .env or GitHub Actions secrets");
  const pi = process.env.PI_BIN || "pi";
  const result = spawnSync(
    pi,
    [
      "--agent-dir",
      path.join(repoRoot, ".pi", "agent"),
      "--skill",
      path.join(packageRoot, "skills", "azure-devops"),
      "--model",
      "ollama/gemma4:31b-cloud",
      "--no-session",
      "--no-tools",
      "--no-extensions",
      "--no-mcp",
      "--print",
      "/skill:azure-devops What is the primary PAT environment variable? Reply with only its exact name.",
    ],
    { cwd: repoRoot, encoding: "utf8", timeout: 180_000 },
  );
  assert.equal(result.status, 0, `Pi invocation failed: ${result.stderr}`);
  assert.match(result.stdout, /AZURE_DEVOPS_EXT_PAT/);
});
