// Model source addresses as people paste them, repaired (src/ui/baseUrl.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { repairBaseUrl as fix } from "../src/ui/baseUrl.ts";

test("a bare server address gets /v1", () => {
  assert.equal(fix("https://aperture.mammut-boa.ts.net"), "https://aperture.mammut-boa.ts.net/v1");
  assert.equal(fix("https://aperture.mammut-boa.ts.net/"), "https://aperture.mammut-boa.ts.net/v1");
  assert.equal(fix("http://localhost:11434"), "http://localhost:11434/v1");
});

test("a missing scheme is https, or http for this machine", () => {
  assert.equal(fix("aperture.mammut-boa.ts.net"), "https://aperture.mammut-boa.ts.net/v1");
  assert.equal(fix("localhost:4000"), "http://localhost:4000/v1");
  assert.equal(fix("127.0.0.1:1234/v1"), "http://127.0.0.1:1234/v1");
});

test("a pasted endpoint is cut back to its base", () => {
  assert.equal(fix("https://api.example.com/v1/chat/completions"), "https://api.example.com/v1");
  assert.equal(fix("https://openrouter.ai/api/v1/models/"), "https://openrouter.ai/api/v1");
  assert.equal(fix("https://api.anthropic.com/v1/messages"), "https://api.anthropic.com/v1");
  assert.equal(fix("http://localhost:4000/chat/completions"), "http://localhost:4000/v1");
});

test("a base with its own path stays as it is, less trailing slashes and stray quotes", () => {
  assert.equal(fix("https://generativelanguage.googleapis.com/v1beta/openai"), "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(fix("https://api.anthropic.com/v1/"), "https://api.anthropic.com/v1");
  assert.equal(fix("  'https://my.proxy.dev/llm/v1/'  "), "https://my.proxy.dev/llm/v1");
});

test("what can't be read is left as typed", () => {
  assert.equal(fix(""), "");
  assert.equal(fix("https://"), "https://");
  assert.equal(fix("ftp://files.example.com"), "ftp://files.example.com");
});
