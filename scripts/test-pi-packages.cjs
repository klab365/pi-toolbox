"use strict";

const assert = require("node:assert/strict");
const { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const packagesDir = path.join(repoRoot, "packages");
const resourceTypes = [
  ["extensions", "--extension"],
  ["skills", "--skill"],
  ["prompts", "--prompt-template"],
  ["themes", "--theme"],
];
const pi = process.env.PI_BIN || "pi";
assert.ok(process.env.OLLAMA_API_KEY, "OLLAMA_API_KEY is required for Pi model integration tests");

function readSkills(skillsDir) {
  if (!readdirSync(skillsDir, { withFileTypes: true }).length) return [];
  const files = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(entryPath);
      else if (entry.isFile() && entry.name === "SKILL.md") files.push(entryPath);
    }
  }
  walk(skillsDir);
  return files.map((file) => {
    const content = readFileSync(file, "utf8");
    const frontmatter = content.match(/^---\s*\n([\s\S]*?)\n---/);
    const name = frontmatter?.[1].match(/^name:\s*['"]?([^\n'"]+)['"]?\s*$/m)?.[1];
    assert.ok(name, `Skill has no name in frontmatter: ${file}`);
    return name;
  });
}

const packages = readdirSync(packagesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => path.join(packagesDir, entry.name))
  .filter((packageDir) => {
    try {
      return Boolean(JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")));
    } catch {
      return false;
    }
  });

for (const packageDir of packages) {
  const args = [];
  const skillArgs = [];
  const expectedSkills = [];
  for (const [directory, flag] of resourceTypes) {
    const resourcePath = path.join(packageDir, directory);
    try {
      if (!readdirSync(resourcePath).length) continue;
    } catch {
      continue;
    }
    args.push(flag, resourcePath);
    if (directory === "skills") {
      skillArgs.push(flag, resourcePath);
      expectedSkills.push(...readSkills(resourcePath));
    }
  }
  if (!args.length) continue;

  const agentDir = mkdtempSync(path.join(tmpdir(), "pi-toolbox-test-"));
  writeFileSync(
    path.join(agentDir, "models.json"),
    JSON.stringify({
      $schema: "https://pi.dev/schemas/models.schema.json",
      providers: {
        ollama: {
          baseUrl: "https://ollama.com/v1",
          api: "openai-completions",
          apiKey: "$OLLAMA_API_KEY",
          models: [{ id: "gemma4:31b-cloud", name: "Gemma 4 31B Cloud" }],
        },
      },
    }),
  );
  try {
    const result = spawnSync(
      pi,
      [
        "--mode", "rpc",
        "--no-session",
        "--agent-dir", agentDir,
        "--no-skills",
        "--no-extensions",
        "--no-prompt-templates",
        "--no-themes",
        "--no-mcp",
        ...args,
      ],
      {
        cwd: repoRoot,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          HOME: agentDir,
          PI_CODING_AGENT_DIR: agentDir,
          PI_OFFLINE: "1",
        },
        input: '{"id":"commands","type":"get_commands"}\n',
        timeout: 30_000,
      },
    );
    assert.equal(result.status, 0, `Pi failed to load ${path.basename(packageDir)} resources:\n${result.stderr}`);

    const response = result.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .find((record) => record.type === "response" && record.id === "commands");
    assert.ok(response?.success, `Pi did not return commands for ${path.basename(packageDir)}: ${result.stdout}`);
    const loadedNames = new Set((response.data.commands || []).map((command) => command.name));
    for (const skill of expectedSkills) {
      const commandName = `skill:${skill}`;
      assert.ok(loadedNames.has(commandName), `Pi did not discover skill '${skill}' from ${path.basename(packageDir)}`);
    }
    console.log(`Pi loaded package resources: ${path.basename(packageDir)}`);

    if (expectedSkills.length) {
      const modelResult = spawnSync(
        pi,
        [
          "--print",
          "--no-session",
          "--agent-dir", agentDir,
          "--no-tools",
          "--no-extensions",
          "--no-mcp",
          "--model", "ollama/gemma4:31b-cloud",
          ...skillArgs,
          `Reply with exactly PI_TOOLBOX_OK after loading the available skill(s): ${expectedSkills.join(", ")}.`,
        ],
        {
          cwd: repoRoot,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            HOME: agentDir,
            PI_CODING_AGENT_DIR: agentDir,
            OLLAMA_API_KEY: process.env.OLLAMA_API_KEY,
          },
          timeout: 180_000,
        },
      );
      assert.equal(modelResult.status, 0, `Pi model test failed for ${path.basename(packageDir)}:\n${modelResult.stderr}`);
      assert.match(modelResult.stdout, /PI_TOOLBOX_OK/, `Pi model did not return the expected marker for ${path.basename(packageDir)}`);
      console.log(`Pi model integration passed: ${path.basename(packageDir)}`);
    }
  } finally {
    rmSync(agentDir, { recursive: true, force: true });
  }
}
