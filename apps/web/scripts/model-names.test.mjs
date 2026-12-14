// The composer's model menu (src/ui/modelNames.ts): names, and the newest of each family.
//   node --test scripts/model-names.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { latestModels, modelLabel } from "../src/ui/modelNames.ts";

const ANTHROPIC = ["claude-fable-5", "claude-fable-5-1", "claude-fable-5-2", "claude-haiku-4-5-20251001", "claude-haiku-5-5", "claude-opus-4-5-20251101", "claude-opus-4-6", "claude-opus-4-7", "claude-opus-4-8", "claude-opus-5", "claude-opus-5-5", "claude-sonnet-4-6", "claude-sonnet-5", "claude-sonnet-5-5"];

test("names", () => {
  assert.equal(modelLabel("claude-fable-5"), "Fable 5");
  assert.equal(modelLabel("claude-opus-4-5-20251101"), "Opus 4.5");
  assert.equal(modelLabel("anthropic/claude-sonnet-5-5"), "Sonnet 5.5");
  assert.equal(modelLabel("gpt-6.1-sol"), "gpt-6.1-sol");
});

test("the newest of each family, most capable first", () => {
  const { latest, older } = latestModels(ANTHROPIC);
  assert.deepEqual(latest.map((m) => m.id), ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
  assert.equal(older.length, ANTHROPIC.length - 4);
  assert.equal(older[0], "claude-fable-5-1");
});

test("an alias wins over its dated snapshot; other providers' ids stay", () => {
  const { latest } = latestModels(["claude-opus-4-5-20251101", "claude-opus-4-5", "gpt-6.1-sol"]);
  assert.deepEqual(latest.map((m) => m.id), ["claude-opus-4-5", "gpt-6.1-sol"]);
});
