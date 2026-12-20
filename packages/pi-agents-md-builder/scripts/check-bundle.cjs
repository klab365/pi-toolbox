"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const source = path.resolve(root, "../pi-questionnaire");
const installed = path.join(root, "node_modules/@klab365/pi-questionnaire");
try {
  if (fs.lstatSync(installed).isSymbolicLink()) throw new Error("dependency is a symlink");
  for (const file of ["package.json", "src/questionnaire.mjs"]) {
    if (!fs.readFileSync(path.join(source, file)).equals(fs.readFileSync(path.join(installed, file)))) {
      throw new Error(`${file} differs from the sibling package`);
    }
  }
} catch (error) {
  console.error(`Cannot pack questionnaire dependency: ${error.message}. Run npm ci in packages/pi-agents-md-builder first.`);
  process.exitCode = 1;
}
