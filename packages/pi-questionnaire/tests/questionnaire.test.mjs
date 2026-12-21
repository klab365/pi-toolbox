import { test } from "node:test";
import assert from "node:assert/strict";
import { askQuestion, registerQuestionnaireTool } from "../src/questionnaire.mjs";

function context(selection, input) {
  const calls = [];
  return { calls, hasUI: true, ui: {
    async select(...args) { calls.push(["select", ...args]); return selection; },
    async input(...args) { calls.push(["input", ...args]); return input; },
  } };
}

test("registers a sequential single-question tool", async () => {
  let tool;
  registerQuestionnaireTool({ registerTool(definition) { tool = definition; } });
  assert.equal(tool.name, "questionnaire");
  assert.equal(tool.executionMode, "sequential");
  assert.deepEqual(tool.parameters.required, ["question", "otherLabel"]);
  const result = await tool.execute("id", { question: "Ready?", options: ["Yes"], otherLabel: "Other" }, undefined, undefined, context("Yes"));
  assert.deepEqual(result.details, { status: "answered", answer: "Yes", source: "option" });
});

test("option, free text and direct input", async () => {
  let ctx = context("Yes");
  assert.deepEqual(await askQuestion(ctx, { question: "Proceed?", options: ["Yes", "No"] }), { status: "answered", answer: "Yes", source: "option" });
  assert.equal(ctx.calls.length, 1);
  ctx = context("Andere", "custom");
  assert.deepEqual(await askQuestion(ctx, { question: "Frage?", options: ["Ja"], otherLabel: "Andere" }), { status: "answered", answer: "custom", source: "text" });
  assert.equal(ctx.calls.length, 2);
  ctx = context(undefined, "answer");
  assert.equal((await askQuestion(ctx, { question: "Why?" })).answer, "answer");
  assert.equal(ctx.calls[0][0], "input");
});

test("unavailable, cancelled, empty and abort are not answers", async () => {
  assert.deepEqual(await askQuestion({ hasUI: false }, { question: "?" }), { status: "unavailable" });
  assert.equal((await askQuestion(context(undefined), { question: "?", options: ["Yes"] })).status, "cancelled");
  assert.equal((await askQuestion(context(undefined, "  "), { question: "?" })).status, "cancelled");
  const controller = new AbortController(); controller.abort();
  assert.equal((await askQuestion(context(), { question: "?" }, controller.signal)).status, "cancelled");
});

test("rejects ambiguous options", async () => {
  await assert.rejects(askQuestion(context(), { question: "?", options: ["Yes", "Yes"] }));
  await assert.rejects(askQuestion(context(), { question: "?", options: ["Other (free text)"] }));
});
