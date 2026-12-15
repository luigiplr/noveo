// public/preview-sw.js: Wasm responses stream to the caller while their copies are cached.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../public/preview-sw.js", import.meta.url), "utf8");

function load(response) {
  const stored = new Map();
  const cache = {
    match: async (request) => stored.get(request.url)?.clone(),
    put: async (request, res) => { stored.set(request.url, res); },
  };
  const self = { location: new URL("https://noveo.dev/preview-sw.js"), addEventListener: () => {} };
  const context = { self, caches: { open: async () => cache }, fetch: async () => response, importScripts: () => {}, URL, Request, Response };
  vm.runInNewContext(source, context);
  return { cachedImage: context.cachedImage, stored };
}

test("a Wasm answer arrives before its cache copy has finished downloading", async () => {
  let stream;
  const response = new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
    status: 200,
    headers: { "content-type": "application/wasm", "cache-control": "public, max-age=31536000, immutable" },
  });
  const { cachedImage, stored } = load(response);
  const waits = [];
  const event = {
    request: new Request("https://noveo.dev/_next/static/media/unkernel.hash.wasm"),
    waitUntil: (promise) => waits.push(promise),
  };
  const answer = await cachedImage(event, new URL(event.request.url));
  assert.equal(answer.status, 200);
  assert.equal(waits.length, 1);
  assert.equal(stored.size, 0, "the response does not wait for the cache write");

  stream.enqueue(new Uint8Array([0, 97, 115, 109]));
  stream.close();
  await Promise.all(waits);
  assert.equal(stored.size, 1);
  const kept = [...stored.values()][0];
  assert.deepEqual([...new Uint8Array(await kept.arrayBuffer())], [0, 97, 115, 109]);
  assert.equal(kept.headers.get("content-type"), "application/wasm");
});
