// Which lab made a model (src/ui/modelLabs.ts), for the model menu's marks and its by-lab list.
//   node --test scripts/model-labs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { labOf } from "../src/ui/modelLabs.ts";

test("a gateway's vendor prefix names the lab", () => {
  assert.equal(labOf("anthropic/claude-sonnet-5-5"), "anthropic");
  assert.equal(labOf("meta-llama/llama-5-70b"), "meta");
  assert.equal(labOf("x-ai/grok-5"), "xai");
  assert.equal(labOf("mistralai/mistral-large"), "mistral");
});

test("without a prefix, the model's name does", () => {
  assert.equal(labOf("claude-opus-5-5"), "anthropic");
  assert.equal(labOf("gpt-6.1-sol"), "openai");
  assert.equal(labOf("o5-mini"), "openai");
  assert.equal(labOf("gemini-3-pro"), "google");
  assert.equal(labOf("kimi-k3"), "moonshot");
  assert.equal(labOf("some-local-model"), "other");
});
