// A provider's own error message reaches the turn's error line (src/modelRetry.ts detailOf).
//   node --test scripts/model-error.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { detailOf } from "../src/providerError.ts";

const res = (body, type = "application/json") => new Response(body, { status: 429, headers: { "content-type": type } });

test("Anthropic's and OpenAI's JSON errors give their message", async () => {
  assert.equal(await detailOf(res(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "This request would exceed your account's rate limit." } }))), "This request would exceed your account's rate limit.");
  assert.equal(await detailOf(res(JSON.stringify({ error: "Too many requests" }))), "Too many requests");
});

test("plain text and HTML come back as one short line", async () => {
  assert.equal(await detailOf(res("<html><body><h1>429</h1>\n  Slow down</body></html>", "text/html")), "429 Slow down");
  const long = await detailOf(res("x".repeat(500), "text/plain"));
  assert.equal(long.length, 200);
  assert.ok(long.endsWith("…"));
});

test("an empty body gives nothing", async () => {
  assert.equal(await detailOf(res("")), undefined);
});
