// The packed harnesses' Service Worker part (public/harness-sw.js) against in-memory fakes of
// fetch and Cache Storage: a part is downloaded once and then read from the cache, and a warm
// fetches the chosen harness first, skips what is kept and drops versions the site no longer lists.
//   node --test scripts/harness-sw.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const ORIGIN = "https://noveo.test";
const packs = {
  claude: { version: "2", base: "/harness/claude-2/", parts: 2 },
  pi: { version: "1", base: "/harness/pi-1/", parts: 1 },
};

function worker({ cached = [], storage = { quota: 100 * 2 ** 30, usage: 0 }, hold = false } = {}) {
  const fetched = [], held = [];
  const cache = new Map(cached.map((u) => [u, "old"]));
  const self = { location: { origin: ORIGIN }, navigator: { storage: { estimate: async () => storage } }, diskWarm: async () => {} };
  const ctx = {
    self, URL, Map, Set, Promise, Array, Object, Number, Error, AbortController, Uint8Array, Response, setTimeout,
    // /download-sw.js is src/download/core.js; it defines globalThis.noveoDownload, which a Service Worker reads as self's.
    importScripts: (...names) => { if (names.includes("/download-sw.js")) { runInNewContext(readFileSync(new URL("../src/download/core.js", import.meta.url), "utf8"), ctx); self.noveoDownload = ctx.noveoDownload; } },
    fetch: async (input, init) => {
      const path = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;
      fetched.push(path);
      const body = path === "/harness/index.json" ? JSON.stringify(packs) : path.startsWith("/harness/") ? `part ${path}` : null;
      if (hold && path !== "/harness/index.json") await new Promise((resolve, reject) => {
        held.push(resolve);
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
      const res = new Response(body ?? "no", { status: body ? 200 : 404 });
      Object.defineProperty(res, "type", { value: "basic" });
      return res;
    },
    caches: { open: async () => ({
      match: async (u) => (cache.has(u) ? new Response(cache.get(u)) : undefined),
      put: async (u, r) => { cache.set(u, await r.text()); },
      keys: async () => [...cache.keys()].map((url) => ({ url })),
      delete: async (r) => cache.delete(r.url),
    }) },
  };
  runInNewContext(readFileSync(new URL("../public/harness-sw.js", import.meta.url), "utf8"), ctx);
  return { self, fetched, cache, release: () => held.splice(0).forEach((r) => r()) };
}

const part = (p) => `${ORIGIN}${p}`;

test("a part is downloaded once, then answered from the cache", async () => {
  const { self, fetched } = worker();
  const request = new Request(part("/harness/claude-2/0"));
  const pending = [];
  const event = { request, waitUntil: (p) => pending.push(p) };
  assert.ok(self.harnessPart(request, new URL(request.url)));
  assert.equal(await (await self.harnessPartFetch(event)).text(), "part /harness/claude-2/0");
  await Promise.all(pending);
  assert.equal(await (await self.harnessPartFetch(event)).text(), "part /harness/claude-2/0");
  assert.deepEqual(fetched, ["/harness/claude-2/0"]);
});

test("only plain GETs of a part are answered", () => {
  const { self } = worker();
  const at = (p, init) => { const r = new Request(part(p), init); return self.harnessPart(r, new URL(r.url)); };
  assert.equal(at("/harness/index.json"), false);
  assert.equal(at("/harness/claude-2/0", { headers: { range: "bytes=0-1" } }), false);
  assert.equal(at("/harness/claude-2/0", { method: "POST", body: "x" }), false);
});

test("a warm fetches the chosen harness first, skips kept parts and drops old versions", async () => {
  const { self, fetched, cache } = worker({ cached: [part("/harness/claude-1/0"), part("/harness/pi-1/0")] });
  await self.harnessWarm(["claude", "codex"]);
  assert.deepEqual(fetched, ["/harness/index.json", "/harness/claude-2/0", "/harness/claude-2/1"]);
  assert.deepEqual([...cache.keys()].sort(), [part("/harness/claude-2/0"), part("/harness/claude-2/1"), part("/harness/pi-1/0")]);
});

test("a new choice cancels the other parts in flight, which wait their turn again", async () => {
  const w = worker({ hold: true });
  const warming = w.self.harnessWarm([]);
  // Several parts download at once (src/download/core.js PARALLEL.idle): all three start.
  while (w.fetched.length < 4) await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(w.fetched.slice(1).sort(), ["/harness/claude-2/0", "/harness/claude-2/1", "/harness/pi-1/0"]);
  // Choosing pi cancels claude's two parts; they're fetched again once pi's is on its way.
  assert.equal(w.self.harnessWarm(["pi"], true), warming);
  while (w.fetched.length < 6) { w.release(); await new Promise((r) => setTimeout(r, 0)); }
  assert.deepEqual(w.fetched.slice(4).sort(), ["/harness/claude-2/0", "/harness/claude-2/1"]);
  while (w.cache.size < 3) { w.release(); await new Promise((r) => setTimeout(r, 0)); }
  await warming;
  assert.deepEqual([...w.cache.keys()].sort(), [part("/harness/claude-2/0"), part("/harness/claude-2/1"), part("/harness/pi-1/0")]);
});

test("with storage tight, only the chosen harnesses are warmed", async () => {
  const { self, fetched } = worker({ storage: { quota: 3 * 2 ** 30, usage: 2 * 2 ** 30 } });
  await self.harnessWarm(["pi"]);
  assert.deepEqual(fetched, ["/harness/index.json", "/harness/pi-1/0"]);
});
