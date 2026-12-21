"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");

test("packed builder is self-contained and registers a working tool", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-builder-test-"));
  try {
    const packed = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", temp], { cwd: root, encoding: "utf8" }))[0];
    assert.ok(packed.files.some((file) => file.path === "dist/index.mjs"));
    assert.ok(!packed.files.some((file) => file.path.startsWith("node_modules/")));
    const consumer = path.join(temp, "consumer");
    fs.mkdirSync(consumer);
    fs.writeFileSync(path.join(consumer, "package.json"), '{"private":true}');
    execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", path.join(temp, packed.filename)], { cwd: consumer });
    const pkg = path.join(consumer, "node_modules/@klab365/pi-agents-md-builder");
    const manifest = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8"));
    assert.deepEqual(manifest.pi.extensions, ["./dist/index.mjs"]);
    assert.equal(manifest.dependencies?.["@klab365/pi-questionnaire"], undefined);
    const extension = await import(pathToFileURL(path.join(pkg, "dist/index.mjs")).href);
    let tool;
    extension.default({ registerTool(definition) { tool = definition; } });
    assert.equal(tool.name, "questionnaire");
    const result = await tool.execute("1", { question: "Ready?", options: ["Yes"], otherLabel: "Other" }, undefined, undefined, { hasUI: true, ui: { select: async () => "Yes" } });
    assert.deepEqual(result.details, { status: "answered", answer: "Yes", source: "option" });
    const unavailable = await tool.execute("2", { question: "Ready?", otherLabel: "Other" }, undefined, undefined, { hasUI: false });
    assert.equal(unavailable.details.status, "unavailable");
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
