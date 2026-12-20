"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const script = path.join(__dirname, "setup-npm-trust.cjs");

test("setup checks status and requires approval before publishing or configuring trust", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "npm-trust-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, "calls");
  fs.writeFileSync(path.join(dir, "npm"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$CALLS"\nif [ "$1" = view ]; then\n  case "$MODE" in missing) echo '{"error":{"code":"E404"}}'; exit 1 ;; network) echo 'network error' >&2; exit 1 ;; esac\nfi\nif [ "$2" = list ] && [ "$MODE" = fail ]; then exit 1; fi\n`, { mode: 0o755 });
  function run(mode, input = "") {
    fs.writeFileSync(log, "");
    const result = spawnSync(process.execPath, [script, "pi-skill-github"], {
      encoding: "utf8", input, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CALLS: log, MODE: mode },
    });
    return { ...result, calls: fs.readFileSync(log, "utf8") };
  }
  const existing = run("existing", "yes\n");
  assert.equal(existing.status, 0);
  assert.match(existing.calls, /trust github @klab365\/pi-skill-github --repo klab365\/pi-toolbox --file release-please.yml --allow-publish/);
  assert.doesNotMatch(existing.calls, /^publish/m);
  const declined = run("existing", "no\n");
  assert.doesNotMatch(declined.calls, /trust github/);
  const missing = run("missing", "no\n");
  assert.equal(missing.status, 0);
  assert.doesNotMatch(missing.calls, /^publish|trust list/m);
  for (const mode of ["network", "fail"]) {
    const failed = run(mode);
    assert.notEqual(failed.status, 0);
    assert.doesNotMatch(failed.calls, /trust github/);
  }
});

test("rejects missing or incorrect repository metadata before invoking npm", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "npm-trust-repo-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "scripts"));
  const packageDir = path.join(dir, "packages", "example");
  fs.mkdirSync(packageDir, { recursive: true });
  fs.copyFileSync(script, path.join(dir, "scripts", "setup-npm-trust.cjs"));
  for (const repository of [undefined, { type: "git", url: "https://github.com/other/repo.git", directory: "packages/example" }, { type: "git", url: "https://github.com/klab365/pi-toolbox.git", directory: "packages/other" }]) {
    fs.writeFileSync(path.join(packageDir, "package.json"), JSON.stringify({ name: "@klab365/example", version: "1.0.0", repository }));
    const result = spawnSync(process.execPath, [path.join(dir, "scripts", "setup-npm-trust.cjs"), "example"], { encoding: "utf8", env: { ...process.env, PATH: "" } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Set package\.json repository/);
  }
});

test("rejects invalid package directory", () => {
  assert.notEqual(spawnSync(process.execPath, [script, "../other"]).status, 0);
});
