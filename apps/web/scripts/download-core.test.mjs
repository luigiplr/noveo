// src/download/core.js, the download code the page and the Service Worker share: retries, honest
// progress, size checks and the parallel pool, against a fake fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function load(fetch) {
  const ctx = { fetch, URL, Response, Uint8Array, Promise, Error, Math, Number, Array, setTimeout: (f) => setTimeout(() => f(), 0), location: { href: "https://noveo.test/" } };
  runInNewContext(readFileSync(new URL("../src/download/core.js", import.meta.url), "utf8"), ctx);
  return ctx.noveoDownload;
}

/** A body that sends `bytes` in two chunks, then fails when `drop` is set. */
const body = (bytes, drop = false) => new ReadableStream({
  start(c) { c.enqueue(bytes.subarray(0, 2)); if (drop) c.error(new TypeError("network")); else { c.enqueue(bytes.subarray(2)); c.close(); } },
});

test("a dropped download is tried again, and its progress taken back", async () => {
  let calls = 0;
  const data = new Uint8Array([1, 2, 3, 4, 5]);
  const d = load(async () => new Response(body(data, ++calls === 1)));
  let progress = 0;
  const got = await d.fetchBytes("/x", { expected: 5, onBytes: (n) => { progress += n; } });
  assert.deepEqual([...got], [...data]);
  assert.equal(calls, 2);
  assert.equal(progress, 5);
});

test("a 404 fails at once; a 503 is tried again", async () => {
  let calls = 0;
  const d404 = load(async () => { calls++; return new Response("no", { status: 404 }); });
  await assert.rejects(d404.fetchBytes("/gone"), /HTTP 404/);
  assert.equal(calls, 1);
  let c2 = 0;
  const d503 = load(async () => (++c2 < 3 ? new Response("busy", { status: 503 }) : new Response(new Uint8Array([7]))));
  assert.deepEqual([...(await d503.fetchBytes("/busy"))], [7]);
  assert.equal(c2, 3);
});

test("a body longer than expected fails without retrying", async () => {
  let calls = 0;
  const d = load(async () => { calls++; return new Response(new Uint8Array(10)); });
  await assert.rejects(d.fetchBytes("/x", { expected: 4 }), /larger than expected/);
  assert.equal(calls, 1);
});

test("the pool runs at most `parallel` at once and finishes every item", async () => {
  const d = load(async () => new Response(""));
  let running = 0, peak = 0;
  const done = [];
  await d.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => {
    running++; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 1));
    running--; done.push(n);
  });
  assert.equal(peak, 3);
  assert.deepEqual(done.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("the pool stops at the first error unless told to keep going", async () => {
  const d = load(async () => new Response(""));
  await assert.rejects(d.each([1, 2, 3], 1, async (n) => { if (n === 2) throw new Error("two"); }), /two/);
  const seen = [];
  await d.each([1, 2, 3], 1, async (n) => { seen.push(n); if (n === 2) throw new Error("two"); }, { keepGoing: true });
  assert.deepEqual(seen, [1, 2, 3]);
});
