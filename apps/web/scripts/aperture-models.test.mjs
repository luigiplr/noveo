// Aperture's model list as the menu offers it (src/ui/apertureModels.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { apertureModelIds } from "../src/ui/apertureModels.ts";

test("Claude models come first, each once by the id Aperture answers with; the rest are kept", () => {
  const ids = apertureModelIds(["openai/gpt-6.3", "claude-sonnet-5-5", "anthropic/claude-sonnet-5.5", "google/gemini-4-pro", "anthropic/claude-haiku-5.5", "claude-haiku-5-5"]);
  assert.deepEqual(ids, ["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", "openai/gpt-6.3", "google/gemini-4-pro"]);
});

test("mapping twice changes nothing", () => {
  const once = apertureModelIds(["claude-opus-5-5", "anthropic/claude-opus-5.5", "x/y"]);
  assert.deepEqual(apertureModelIds(once), once);
});

test("a new Claude model listed under one spelling keeps it: Aperture has no route for the other", () => {
  assert.deepEqual(apertureModelIds(["claude-opus-5-6", "claude-opus-4-5-20251101", "claude-opus-5"]), ["claude-opus-5-6", "claude-opus-4-5-20251101", "claude-opus-5"]);
});
