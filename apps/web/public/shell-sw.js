// The app's shell, kept for offline and instant repeat visits (importScripts'd by preview-sw.js).
//
// - The bundler's hashed files (/_next/static/*, /assets/*, the same folders
//   scripts/keep-assets.mjs lists in /deploy-assets.json): cache-first. A name is a content
//   hash, so a kept copy never goes stale. Only a response the site marks immutable is kept,
//   which leaves dev's files (vite's /src, /@vite, /node_modules) to the network as they are.
// - The app's page (/app and a project's /app/<id>, one page: worker/index.ts): network-first,
//   with the last good copy when the network fails, so the app opens offline.
// Responses are kept as they came, with their COOP/COEP/CORP headers, so the page stays
// cross-origin isolated when it comes from here. After a page load from the network (at most
// once an hour) the kept files the live deploy no longer lists in /deploy-assets.json go.

const SHELL_CACHE = "app-shell-v1";
const SHELL_FILES = /^\/(_next\/static|assets)\//;
const APP_PAGE = /^\/app(\/[A-Za-z0-9_-]{1,64})?\/?$/;
const PAGE_KEY = "/app";

/** A hashed file this answers: a plain GET (a Range request goes to the network). */
self.shellFile = (request, url) => request.method === "GET" && !request.headers.has("range") && SHELL_FILES.test(url.pathname);
/** A navigation to the app's page. */
self.shellPage = (request, url) => request.mode === "navigate" && request.method === "GET" && APP_PAGE.test(url.pathname);

self.shellFileFetch = async function shellFileFetch(event) {
  const cache = await caches.open(SHELL_CACHE);
  const key = event.request.url;
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.status === 200 && res.type === "basic" && /\bimmutable\b/.test(res.headers.get("cache-control") ?? "")) {
    event.waitUntil(cache.put(key, res.clone()).catch(() => {}));
  }
  return res;
};

self.shellPageFetch = async function shellPageFetch(event) {
  const cache = await caches.open(SHELL_CACHE);
  let res;
  try {
    res = await fetch(event.request);
  } catch (e) {
    const kept = await cache.match(PAGE_KEY);
    if (kept) return kept;
    throw e;
  }
  if (res.status === 200 && res.type === "basic" && !res.redirected) {
    event.waitUntil(cache.put(PAGE_KEY, res.clone()).then(pruneShell).catch(() => {}));
  }
  return res;
};

let prunedAt = 0;
async function pruneShell() {
  if (Date.now() - prunedAt < 3_600_000) return;
  prunedAt = Date.now();
  const r = await fetch("/deploy-assets.json", { cache: "no-cache" });
  if (!r.ok) return; // dev, or a deploy without it: nothing to go by
  const files = (await r.json())?.files;
  if (!files || typeof files !== "object" || !Object.keys(files).length) return;
  const cache = await caches.open(SHELL_CACHE);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (SHELL_FILES.test(path) && !Object.hasOwn(files, path) && !Object.hasOwn(files, safeDecode(path))) await cache.delete(req);
  }
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

// Files shared to the installed app (the manifest's share_target: a POST to /app/share). They
// are kept in Cache Storage until the app's page takes them (src/ui/factory/launch.ts), so a
// Service Worker stopped in between loses nothing. An open app window is told and this window
// closes itself; with none open, this one opens the app.
const SHARE_INBOX = "share-inbox-v1";

self.shellShare = (request, url) => request.method === "POST" && url.pathname === "/app/share";

self.shellShareFetch = async function shellShareFetch(event) {
  const form = await event.request.formData();
  const cache = await caches.open(SHARE_INBOX);
  let n = 0;
  for (const f of form.getAll("files")) {
    if (typeof f === "string") continue;
    await cache.put(`/share-inbox/${Date.now()}-${n++}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-file-name": encodeURIComponent(f.name) } }));
  }
  const windows = await self.clients.matchAll({ type: "window" });
  const app = windows.find((c) => APP_PAGE.test(new URL(c.url).pathname));
  if (!app) return Response.redirect(new URL("/app", self.location.href).href, 303);
  app.postMessage({ type: "shared-files" });
  await app.focus().catch(() => {}); // the browser may not allow it here
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Noveo</title><body style="font:14px system-ui;padding:24px">Sent to Noveo. You can close this window.<script>window.close()</script>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } });
};

/** Drops the shell caches of earlier versions of this file (on activate). */
self.shellCleanup = async function shellCleanup() {
  for (const name of await caches.keys()) if (name.startsWith("app-shell-") && name !== SHELL_CACHE) await caches.delete(name);
};
