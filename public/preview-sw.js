// The factory's Service Worker.
//
// 1. The preview. Requests under /preview are answered by `next dev` on Linux in this
//    tab: the request goes to the factory page over a MessageChannel, and the page asks
//    the guest over vsock. Requests under /instant are answered from the page's own
//    in-tab build. Nothing leaves the machine.
// 2. The Linux images. The kernel (unkernel.wasm, ~13 MB), the distro and the blocks of
//    the data disk that a boot reads are kept in Cache Storage, keyed by URL and byte
//    range, so a second visit boots without the network and the browser's HTTP cache
//    cannot evict them. A new bake has a new data disk name (disk.json), so nothing
//    stale is ever served; old entries are dropped when disk.json changes.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const PREFIX = "/preview"; // next dev on Linux in the tab
const INSTANT = "/instant"; // the page's own in-tab build
const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);
const IMAGES = "linux-images-v1";

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const under = (p) => url.pathname === p || url.pathname.startsWith(p + "/");
  if (under(PREFIX)) event.respondWith(viaPage(event.request, url, "preview-request"));
  else if (under(INSTANT)) event.respondWith(viaPage(event.request, url, "instant-request"));
  else if (event.request.method === "GET" && isImage(url)) event.respondWith(cachedImage(event.request, url));
});

function isImage(url) {
  if (url.pathname === "/unk/disk.json") return false; // always fresh: it names the current disk
  return url.pathname.startsWith("/unk/") || /\/unkernel\.wasm$|\/fx-(core|term)\.wasm$/.test(url.pathname);
}

/** Cache-first by URL and Range; only complete answers (200, 206) are kept. */
async function cachedImage(request, url) {
  const cache = await caches.open(IMAGES);
  const range = request.headers.get("range") ?? "";
  const key = new Request(`${url.href}${url.search ? "&" : "?"}__range=${encodeURIComponent(range)}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status === 200 || res.status === 206) {
    // Re-create the response so the cached copy keeps the status and headers.
    const copy = res.clone();
    const body = await copy.arrayBuffer();
    await cache.put(key, new Response(body, { status: res.status, statusText: res.statusText, headers: copy.headers })).catch(() => {});
  }
  return res;
}

// A new bake (disk.json's data disk changed) drops the old disk's blocks.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "disk-version") return;
  event.waitUntil((async () => {
    const cache = await caches.open(IMAGES);
    for (const req of await cache.keys()) {
      const p = new URL(req.url).pathname;
      if (/^\/unk\/data-.+\.img$/.test(p) && p !== `/unk/${event.data.data}`) await cache.delete(req);
    }
  })());
});

async function factoryWindow() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The factory page is the window that is not itself the preview.
  return all.find((c) => {
    const p = new URL(c.url).pathname;
    return !p.startsWith(PREFIX) && !p.startsWith(INSTANT);
  });
}

async function viaPage(request, url, type) {
  const host = await factoryWindow();
  if (!host) return text(503, "The factory page is not open.");
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const headers = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise((resolve) => {
    port1.onmessage = (e) => resolve(e.data);
    setTimeout(() => resolve({ status: 504, headers: { "content-type": "text/plain" }, body: "Linux did not answer in 120 s." }), 120_000);
  });
  host.postMessage({ type, method: request.method, path: url.pathname + url.search, headers, body }, [port2]);
  const res = await answer;
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers || {})) if (!HOP.has(k.toLowerCase())) out.set(k, v);
  // The factory page is cross-origin isolated, so its frames must be too.
  out.set("Cross-Origin-Embedder-Policy", "require-corp");
  out.set("Cross-Origin-Resource-Policy", "same-origin");
  const nullBody = res.status === 204 || res.status === 304 || (res.status >= 300 && res.status < 400 && out.has("location"));
  return new Response(nullBody ? null : res.body, { status: res.status, headers: out });
}

function text(status, body) {
  return new Response(body, { status, headers: { "content-type": "text/plain", "Cross-Origin-Embedder-Policy": "require-corp" } });
}
