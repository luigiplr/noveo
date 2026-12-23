// Which models count as the latest (src/ui/modelCatalogue.ts), from models.dev's release dates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newerVersion, newestFirst, newestPicks, trimCatalogue } from "../src/ui/modelCatalogue.ts";

const model = (release_date, family, more = {}) => ({ release_date, family, tool_call: true, modalities: { output: ["text"] }, cost: { input: 1, output: 2 }, ...more });
const ALL = {
  anthropic: { models: {
    "claude-sonnet-4-5-20250929": model("2025-09-29", "claude-sonnet"),
    "claude-sonnet-5-5": model("2026-09-28", "claude-sonnet"),
    "claude-sonnet-5-6": model("2026-12-21", "claude-sonnet"),
    "claude-opus-5-6": model("2026-12-21", "claude-opus"),
  } },
  openai: { models: {
    "o3-mini": model("2025-01-31", "o-mini"),
    "gpt-oss-120b": model("2025-08-05", "gpt-oss"),
    "gpt-6.1-terra": model("2026-10-20", "gpt-terra"),
    "gpt-6.3-astra": model("2026-12-11", "gpt-astra"),
    "gpt-6.3-astra-ultrafast": model("2026-12-21", "gpt"),
    "gpt-6.3-astra-healthcare": model("2026-12-11", "gpt-astra"),
    "gpt-image-3": model("2026-12-15", "gpt-image", { modalities: { output: ["text", "image"] } }),
  } },
  google: { models: {
    "gemma-4-31b-it": model("2026-04-02", "gemma"),
    "gemini-4-argon": model("2026-12-20", "gemini", { status: "deprecated" }),
    "gemini-helium": model("2026-12-18", "gemini"),
    "gemini-4-neon": model("2026-11-18", "gemini"),
    "gemini-3.8-flash": model("2026-09-02", "gemini-flash"),
  } },
  openrouter: { models: {
    "anthropic/claude-sonnet-5.5": model("2026-09-28", "claude-sonnet"),
    "anthropic/claude-sonnet-5.6": model("2026-12-21", "claude-sonnet"),
  } },
  unused: { models: { x: model("2026-01-01", "x") } },
};
const cat = trimCatalogue(ALL, ["anthropic", "openai", "google", "openrouter"]);

test("only the providers Noveo offers are kept, with prices, dates and what can't build an app", () => {
  assert.deepEqual(Object.keys(cat), ["anthropic", "openai", "google", "openrouter"]);
  assert.deepEqual(cat.openai["gpt-6.3-astra"], { input: 1, output: 2, released: "2026-12-11", family: "gpt-astra" });
  assert.equal(cat.openai["gpt-image-3"].skip, true);
  assert.equal(cat.google["gemini-4-argon"].skip, true);
});

test("a lab's picks are its newest models that can build, one per family, without variants", () => {
  assert.deepEqual(newestPicks(Object.keys(ALL.openai.models).map((id) => `openai/${id}`), cat, 2), ["openai/gpt-6.3-astra", "openai/gpt-6.1-terra"]);
  assert.deepEqual(newestPicks(Object.keys(ALL.google.models), cat, 2), ["gemini-helium", "gemini-3.8-flash"]);
});

test("newest first by release date, however a gateway spells the id; unknown models go last", () => {
  assert.deepEqual(newestFirst(["mystery-9", "openai/o3-mini", "anthropic/claude-sonnet-5.6", "openai/gpt-6.3-astra-healthcare", "openai/gpt-6.3-astra"], cat),
    ["anthropic/claude-sonnet-5.6", "openai/gpt-6.3-astra", "openai/gpt-6.3-astra-healthcare", "openai/o3-mini", "mystery-9"]);
});

test("with no catalogue the numbers in the name decide", () => {
  assert.deepEqual(newestFirst(["gpt-5", "gpt-6.3"], {}), ["gpt-6.3", "gpt-5"]);
  assert.deepEqual(newestPicks(["gpt-5", "gpt-6.3", "gpt-6"], {}, 2), ["gpt-6.3", "gpt-6"]);
});

test("a default moves up to the newest version of the same model, in that provider's spelling", () => {
  assert.equal(newerVersion("claude-sonnet-5-5", cat, "anthropic"), "claude-sonnet-5-6");
  assert.equal(newerVersion("anthropic/claude-sonnet-5.5", cat, "openrouter"), "anthropic/claude-sonnet-5.6");
  assert.equal(newerVersion("claude-sonnet-5-6", cat, "anthropic"), "claude-sonnet-5-6");
});

test("a default never becomes a different model, and an unknown one stays", () => {
  assert.equal(newerVersion("gemini-4-neon", cat, "google"), "gemini-4-neon");
  assert.equal(newerVersion("gpt-oss-120b", cat, "openai"), "gpt-oss-120b");
  assert.equal(newerVersion("mistral-large-latest", cat, "mistral"), "mistral-large-latest");
});
