// sw/images-sw.js: a Wasm answer streams to the caller while its copy is cached.
import { basic, swGlobals } from "./sw-node.mjs"; // first: it sets up what Workbox expects in Node
import { test } from "node:test";
import assert from "node:assert/strict";
import { createImages } from "../sw/images-sw.js";

test("a Wasm answer arrives before its cache copy has finished downloading", async () => {
  let stream;
  const response = basic(new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
    status: 200,
    headers: { "content-type": "application/wasm", "cache-control": "public, max-age=31536000, immutable" },
  }));
  const stored = new Map();
  const cache = {
    match: async (request) => stored.get(typeof request === "string" ? request : request.url)?.clone(),
    put: async (request, res) => { stored.set(typeof request === "string" ? request : request.url, res); },
    delete: async () => true,
    keys: async () => [],
  };
  const caches = { open: async () => cache, match: async () => undefined, delete: async () => true };
  globalThis.location ??= new URL("https://noveo.dev/preview-sw.js");
  swGlobals({ self: { location: globalThis.location }, caches, fetch: async () => response });

  const waits = [];
  const request = new Request("https://noveo.dev/_next/static/media/unkernel.hash.wasm");
  const event = { request, waitUntil: (promise) => waits.push(promise) };
  // The CacheFirst strategy the worker uses; Workbox's expiry plugin keeps its records in IndexedDB, which Node lacks.
  const answer = await createImages([]).handle({ event, request });
  assert.equal(answer.status, 200);
  assert.equal(stored.size, 0, "the response does not wait for the cache write");

  stream.enqueue(new Uint8Array([0, 97, 115, 109]));
  stream.close();
  await Promise.all(waits);
  assert.equal(stored.size, 1);
  const kept = [...stored.values()][0];
  assert.deepEqual([...new Uint8Array(await kept.arrayBuffer())], [0, 97, 115, 109]);
  assert.equal(kept.headers.get("content-type"), "application/wasm");
});
