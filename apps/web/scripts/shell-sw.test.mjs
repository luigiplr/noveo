// sw/shell-sw.js: which requests it answers, what it keeps, and what it prunes.
import { basic, swGlobals } from "./sw-node.mjs";
import { createShell, shellFile, shellPage, shellShare } from "../sw/shell-sw.js";
import { test } from "node:test";
import assert from "node:assert/strict";

/** Loads the shell with a fake origin, Cache Storage and network. */
function load(network, windows = []) {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const key = (r) => (typeof r === "string" ? new URL(r, "https://noveo.dev").href : r.url);
    return {
      match: async (r) => m.get(key(r))?.clone(),
      put: async (r, res) => void m.set(key(r), res),
      delete: async (r) => m.delete(key(r)),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
    };
  };
  // Workbox's strategies match through caches.match with a cache name.
  const caches = { open, match: async (r, { cacheName } = {}) => (await open(cacheName)).match(r), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  swGlobals({
    self: { clients: { matchAll: async () => windows }, location: new URL("https://noveo.dev/preview-sw.js") },
    caches,
    fetch: async (r) => network(typeof r === "string" ? r : r.url),
  });
  return { self: { shellFile, shellPage, shellShare, ...createShell() }, stores, open };
}

/** A fetch event's surface: the request, and waitUntil collecting its promises. */
function event(url, { mode, ...init } = {}) {
  const waits = [];
  const request = new Request(url, init);
  if (mode) Object.defineProperty(request, "mode", { value: mode }); // "navigate" can't be constructed
  return { request, waitUntil: (p) => waits.push(p), waits };
}

const ok = (body, headers = {}) => basic(new Response(body, { status: 200, headers }));

test("answers hashed files and the app's page only", () => {
  const { self } = load(() => { throw new Error("no network"); });
  const get = (p, init) => new Request("https://noveo.dev" + p, init);
  const nav = (p) => Object.defineProperty(get(p), "mode", { value: "navigate" });
  const url = (r) => new URL(r.url);
  for (const p of ["/_next/static/chunks/a1.js", "/assets/x.css"]) assert.ok(self.shellFile(get(p), url(get(p))), p);
  for (const p of ["/src/main.tsx", "/@vite/client", "/node_modules/.vite/deps/react.js", "/unk/disk.json"]) assert.ok(!self.shellFile(get(p), url(get(p))), p);
  assert.ok(!self.shellFile(get("/assets/a.wasm", { headers: { range: "bytes=0-1" } }), url(get("/assets/a.wasm"))));
  for (const p of ["/app", "/app/", "/app/my-proj_1"]) assert.ok(self.shellPage(nav(p), url(nav(p))), p);
  for (const p of ["/", "/preview/app", "/instant", "/oauth/callback", "/devtools/x", "/app/a/b", "/apps"]) assert.ok(!self.shellPage(nav(p), url(nav(p))), p);
  assert.ok(!self.shellPage(get("/app"), url(get("/app"))), "not a navigation");
});

test("keeps only immutable files, and serves them from the cache after", async () => {
  let calls = 0;
  const { self } = load(() => (calls++, ok("x", { "cache-control": "public, max-age=31536000, immutable" })));
  const e = event("https://noveo.dev/_next/static/chunks/a.js");
  await self.shellFileFetch(e);
  await Promise.all(e.waits);
  const again = await self.shellFileFetch(event("https://noveo.dev/_next/static/chunks/a.js"));
  assert.equal(await again.text(), "x");
  assert.equal(calls, 1);

  const dev = load(() => ok("y", { "cache-control": "no-cache" }));
  const d = event("https://noveo.dev/assets/b.js");
  await dev.self.shellFileFetch(d);
  await Promise.all(d.waits);
  assert.equal(await (await dev.open("app-shell-v1")).match("https://noveo.dev/assets/b.js"), undefined, "not kept");
});

test("the page comes from the network, or the last copy when offline; stale files are pruned", async () => {
  let online = true;
  const { self, open } = load((u) => {
    if (!online) throw new TypeError("offline");
    if (u.endsWith("/deploy-assets.json")) return ok(JSON.stringify({ files: { "/_next/static/chunks/keep.js": "2026-12-14" } }));
    return ok("<html>app</html>", { "cross-origin-embedder-policy": "require-corp" });
  });
  const shell = await open("app-shell-v1");
  await shell.put("https://noveo.dev/_next/static/chunks/keep.js", ok("k"));
  await shell.put("https://noveo.dev/_next/static/chunks/gone.js", ok("g"));
  const e = event("https://noveo.dev/app/p1", { mode: "navigate" });
  assert.equal(await (await self.shellPageFetch(e)).text(), "<html>app</html>");
  await Promise.all(e.waits);
  assert.ok(await shell.match("https://noveo.dev/_next/static/chunks/keep.js"));
  assert.equal(await shell.match("https://noveo.dev/_next/static/chunks/gone.js"), undefined);

  online = false;
  const kept = await self.shellPageFetch(event("https://noveo.dev/app", { mode: "navigate" }));
  assert.equal(await kept.text(), "<html>app</html>");
  assert.equal(kept.headers.get("cross-origin-embedder-policy"), "require-corp");
});

test("shared files wait in the inbox; an open app window is told", async () => {
  const told = [];
  const app = { url: "https://noveo.dev/app/p1", postMessage: (m) => told.push(m), focus: async () => {} };
  const { self, open } = load(() => { throw new Error("no network"); }, [app]);
  const form = new FormData();
  form.append("files", new File(["PK"], "site.zip", { type: "application/zip" }));
  const request = new Request("https://noveo.dev/app/share", { method: "POST", body: form });
  assert.ok(self.shellShare(request, new URL(request.url)));
  const res = await self.shellShareFetch(event(request.url, { method: "POST", body: form }));
  assert.equal(res.status, 200);
  assert.equal(JSON.stringify(told), JSON.stringify([{ type: "shared-files" }]));
  const inbox = await open("share-inbox-v1");
  const [key] = await inbox.keys();
  const kept = await inbox.match(key);
  assert.equal(decodeURIComponent(kept.headers.get("x-file-name")), "site.zip");
  assert.equal(await kept.text(), "PK");

  const none = load(() => { throw new Error("no network"); }, []);
  const away = await none.self.shellShareFetch(event(request.url, { method: "POST", body: form }));
  assert.equal(away.status, 303);
});
