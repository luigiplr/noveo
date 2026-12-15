// The packed harnesses' Service Worker part (sw/harness-sw.js) against in-memory fakes of
// fetch and Cache Storage: a part is downloaded once and then read from the cache, and a warm
// fetches the chosen harness first, skips what is kept and drops versions the site no longer lists.
//   node --test scripts/harness-sw.test.mjs
import { basic, swGlobals } from "./sw-node.mjs";
import "../src/download/core.js"; // globalThis.noveoDownload, as the Service Worker has it
import { createHarness, harnessPart } from "../sw/harness-sw.js";
import { test } from "node:test";
import assert from "node:assert/strict";

const ORIGIN = "https://noveo.test";
const packs = {
  claude: { version: "2", base: "/harness/claude-2/", parts: 2 },
  pi: { version: "1", base: "/harness/pi-1/", parts: 1 },
};

function worker({ cached = [], storage = { quota: 100 * 2 ** 30, usage: 0 }, hold = false, assets = "" } = {}) {
  const fetched = [], held = [], hosts = [];
  const cache = new Map(cached.map((u) => [u, "old"]));
  // Workbox's strategies key a cache by Request; these fakes key by URL, as Cache Storage does.
  const key = (u) => (typeof u === "string" ? u : u.url);
  const store = {
    match: async (u) => (cache.has(key(u)) ? new Response(cache.get(key(u))) : undefined),
    put: async (u, r) => { cache.set(key(u), await r.text()); },
    keys: async () => [...cache.keys()].map((url) => ({ url })),
    delete: async (r) => cache.delete(r.url),
  };
  swGlobals({
    self: { location: { origin: ORIGIN }, navigator: { storage: { estimate: async () => storage } } },
    fetch: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
      const path = url.pathname;
      fetched.push(path);
      hosts.push(url.origin);
      const body = path === "/harness/index.json" ? JSON.stringify(packs) : path.startsWith("/harness/") ? `part ${path}` : null;
      if (hold && path !== "/harness/index.json") await new Promise((resolve, reject) => {
        held.push(resolve);
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
      return basic(new Response(body ?? "no", { status: body ? 200 : 404 }));
    },
    caches: { open: async () => store, match: (u) => store.match(u) },
  });
  const self = { harnessPart, ...createHarness({ download: globalThis.noveoDownload, diskWarm: async () => {}, assets }) };
  return { self, fetched, hosts, cache, release: () => held.splice(0).forEach((r) => r()) };
}

const part = (p) => `${ORIGIN}${p}`;

test("with an asset host, parts come from it and are kept under their same-origin URLs", async () => {
  const { self, hosts, cache } = worker({ assets: "https://assets.test" });
  const request = new Request(part("/harness/claude-2/0"));
  const pending = [];
  assert.equal(await (await self.harnessPartFetch({ request, waitUntil: (p) => pending.push(p) })).text(), "part /harness/claude-2/0");
  await Promise.all(pending);
  await self.harnessWarm(["pi"]);
  // The list is the deploy's own; the parts are the asset host's.
  assert.deepEqual([...new Set(hosts)].sort(), ["https://assets.test", ORIGIN]);
  assert.equal(hosts.filter((h) => h === ORIGIN).length, 1, "only /harness/index.json from the site");
  assert.deepEqual([...cache.keys()].sort(), [part("/harness/claude-2/0"), part("/harness/claude-2/1"), part("/harness/pi-1/0")]);
});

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

test("a part asked for while a warm fetches it waits for that copy", async () => {
  const w = worker({ hold: true });
  const warming = w.self.harnessWarm(["pi"]);
  while (!w.fetched.includes("/harness/pi-1/0")) await new Promise((r) => setTimeout(r, 0));
  const answer = w.self.harnessPartFetch({ request: new Request(part("/harness/pi-1/0")), waitUntil: () => {} });
  while (w.cache.size < 3) { w.release(); await new Promise((r) => setTimeout(r, 0)); }
  assert.equal(await (await answer).text(), "part /harness/pi-1/0");
  await warming;
  assert.equal(w.fetched.filter((p) => p === "/harness/pi-1/0").length, 1, "downloaded once");
});
