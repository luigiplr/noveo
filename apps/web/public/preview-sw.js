// The factory's Service Worker.
//
// 1. The preview. Requests under /preview are answered by `next dev` on Linux in this
//    tab: the request goes to the factory page over a MessageChannel, and the page asks
//    the guest over vsock. Requests under /instant are answered from the page's own
//    in-tab build. Nothing leaves the machine.
// 2. The Linux images (/unk/*, disk-sw.js): stitched from the static, versioned pieces the
//    site serves, and kept in Cache Storage so a second visit boots without the network.
//    The kernel (unkernel.wasm, ~13 MB) and fx's Wasm are kept there too, by URL.
// 3. The packed CLI harnesses (harness-sw.js), kept so installing one again reads nothing
//    from the network, and warmed when the page says it is idle.
// 4. The app's shell (shell-sw.js): its hashed files and its page, kept so it opens offline,
//    and files shared to the installed app, kept for its page.

importScripts("/disk-sw.js", "/harness-sw.js", "/shell-sw.js");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  await self.clients.claim();
  await self.shellCleanup().catch(() => {});
  // The images used to be cached here by URL and range; disk-sw.js keeps them by piece now.
  const old = await caches.open(IMAGES);
  for (const req of await old.keys()) if (new URL(req.url).pathname.startsWith("/unk/")) await old.delete(req);
  // Start downloading the disk's boot set now (disk-sw.js), while the page is still loading.
  // Not awaited: fetch events wait until activation ends. The page's "disk-warm" message
  // keeps the worker alive while it runs.
  void self.diskWarm();
})()));

const PREFIX = "/preview"; // next dev on Linux in the tab
const INSTANT = "/instant"; // the page's own in-tab build
const IMAGE_PROXY = "/preview-image"; // a third-party image through the page's extension/Relay
const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);
const IMAGES = "linux-images-v1";
// Metro (an Expo project's dev server) serves its bundles, assets and dev endpoints from the
// root, whatever experiments.baseUrl says. Asked for by the preview, these paths go to the guest
// too; nothing of Noveo's own lives there. The same pattern is in src/guestws.ts, for /hot.
const METRO_ROOT = /^\/(node_modules|assets|_expo|\.expo)\/|^\/(symbolicate|hot|message|events|logs|open-stack-frame|status)$|\.(bundle|map)$/;

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const under = (p) => url.pathname === p || url.pathname.startsWith(p + "/");
  if (under(PREFIX)) event.respondWith(viaPage(event.request, url, "preview-request"));
  else if (under(INSTANT)) event.respondWith(viaPage(event.request, url, "instant-request"));
  else if (url.pathname === IMAGE_PROXY && event.request.method === "GET") event.respondWith(viaPage(event.request, url, "image-proxy-request"));
  else if (event.clientId && event.request.mode !== "navigate" && METRO_ROOT.test(url.pathname)) event.respondWith(rootOfPreview(event, url));
  else if (url.pathname.startsWith("/unk/") && (event.request.method === "GET" || event.request.method === "HEAD")) event.respondWith(self.diskFetch(event.request, url));
  else if (event.request.method === "GET" && isImage(url)) event.respondWith(cachedImage(event, url));
  else if (self.harnessPart(event.request, url)) event.respondWith(self.harnessPartFetch(event));
  else if (self.shellShare(event.request, url)) event.respondWith(self.shellShareFetch(event));
  else if (self.shellFile(event.request, url)) event.respondWith(self.shellFileFetch(event));
  else if (self.shellPage(event.request, url)) event.respondWith(self.shellPageFetch(event));
});

/** A root path the preview asked for goes to its dev server; anyone else's goes to the network. */
async function rootOfPreview(event, url) {
  const client = await self.clients.get(event.clientId);
  const from = client && new URL(client.url);
  const preview = from && from.origin === self.location.origin && (from.pathname === PREFIX || from.pathname.startsWith(PREFIX + "/"));
  if (preview) return viaPage(event.request, url, "preview-request");
  return self.shellFile(event.request, url) ? self.shellFileFetch(event) : fetch(event.request);
}

function isImage(url) {
  return /\/unkernel\.wasm$|\/fx-(core|term)\.wasm$/.test(url.pathname);
}

/** Cache-first by URL and Range; only complete answers (200, 206) are kept. */
async function cachedImage(event, url) {
  const cache = await caches.open(IMAGES);
  const range = event.request.headers.get("range") ?? "";
  const key = new Request(`${url.href}${url.search ? "&" : "?"}__range=${encodeURIComponent(range)}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.status === 200 || res.status === 206) {
    // Return the original at once: unkernel can stream-compile its Wasm while the clone is
    // buffered for next visit. Keeping this in waitUntil also lets the worker finish the write.
    const copy = res.clone();
    event.waitUntil(copy.arrayBuffer().then((body) =>
      cache.put(key, new Response(body, { status: res.status, statusText: res.statusText, headers: copy.headers })),
    ).catch(() => {}));
  }
  return res;
}

// A new bake (disk.json's data disk changed) drops the old disk's pieces.
self.addEventListener("message", (event) => {
  // The page's first script asks for the boot set as early as it can (app/layout.tsx).
  if (event.data?.type === "disk-warm") return event.waitUntil(self.diskWarm());
  if (event.data?.type === "harness-warm") return event.waitUntil(self.harnessWarm(Array.isArray(event.data.first) ? event.data.first.filter((id) => typeof id === "string") : [], event.data.urgent === true));
  if (event.data?.type === "disk-trace") return event.ports[0]?.postMessage(self.diskTrace());
  if (event.data?.type !== "disk-version") return;
  const version = /^data-(.+)\.img$/.exec(event.data.data ?? "")?.[1];
  event.waitUntil(self.diskKeepOnly(version));
});

async function factoryWindow() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The factory page is the window that is not itself the preview, nor one of its pop-outs
  // (about:blank windows, src/ui/popout.ts) or the DevTools frontend, which answer nothing.
  return all.find((c) => {
    const u = new URL(c.url);
    if (u.origin !== self.location.origin) return false;
    const p = u.pathname;
    return !p.startsWith(PREFIX) && !p.startsWith(INSTANT) && !p.startsWith("/devtools/") && !p.startsWith("/oauth/");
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

// 4. Notifications (src/ui/notify.ts). A click focuses the factory tab (or opens one), opens
//    the notification's URL if it has one (a deploy), and tells the page which was clicked so
//    it runs the action.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { id, url } = event.notification.data ?? {};
  event.waitUntil((async () => {
    if (url) await self.clients.openWindow(url).catch(() => {});
    const page = await factoryWindow();
    if (page) {
      if (!url) await page.focus().catch(() => {});
      page.postMessage({ type: "notification-click", id, urlOpened: !!url });
    } else if (!url) {
      await self.clients.openWindow("/");
    }
  })());
});
