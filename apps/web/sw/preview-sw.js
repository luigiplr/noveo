// The factory's Service Worker, served as /preview-sw.js with scope / (vite-sw.ts bundles this
// file and what it imports into one classic script). Workbox's Router (sw/routes-sw.js) sends
// each request to one of:
//
// 1. The preview (sw/bridge-sw.js). Requests under /preview are answered by `next dev` on Linux
//    in this tab, through the factory page; requests under /instant by the page's own in-tab
//    build. Nothing leaves the machine.
// 2. The Linux images (/unk/*, sw/disk-sw.js): stitched from the static, versioned pieces the
//    site serves, and kept in Cache Storage so a second visit boots without the network.
//    The kernel (unkernel.wasm, ~13 MB) and fx's Wasm are kept there too, by URL (below).
// 3. The packed CLI harnesses (sw/harness-sw.js), kept so installing one again reads nothing
//    from the network, and warmed when the page says it is idle.
// 4. The app's shell (sw/shell-sw.js): its hashed files and its page, kept so it opens offline,
//    and files shared to the installed app, kept for its page.
//
// A new version takes over at once: it skips waiting and claims the open pages, as before.

import "../src/download/core.js"; // globalThis.noveoDownload, the download code the page uses too
import { decompress } from "fzstd";
import { ExpirationPlugin } from "workbox-expiration";
import { RangeRequestsPlugin } from "workbox-range-requests";
import { CacheFirst } from "workbox-strategies";
import { factoryWindow, rootOfPreview, viaPage } from "./bridge-sw.js";
import { createDisk } from "./disk-sw.js";
import { createHarness } from "./harness-sw.js";
import { createRouter } from "./routes-sw.js";
import { createShell, shellFile } from "./shell-sw.js";

const download = globalThis.noveoDownload;
const disk = createDisk({ fzstd: { decompress }, download });
const harness = createHarness({ download, diskWarm: disk.diskWarm });
const shell = createShell();

const IMAGES = "linux-images-v1";
// The kernel and fx's Wasm by URL, cache first. A Range request is cut from the whole kept
// file; the last few URLs are kept (each new build of them is a new one). A miss hands the
// network's response back at once and writes the copy in waitUntil (Workbox's own fetchAndCachePut),
// so unkernel can stream-compile its Wasm while the copy is stored.
const images = new CacheFirst({
  cacheName: IMAGES,
  plugins: [new ExpirationPlugin({ maxEntries: 6, purgeOnQuotaError: true }), new RangeRequestsPlugin()],
});

const router = createRouter({
  preview: ({ request, url }) => viaPage(request, url, "preview-request"),
  instant: ({ request, url }) => viaPage(request, url, "instant-request"),
  imageProxy: ({ request, url }) => viaPage(request, url, "image-proxy-request"),
  previewRoot: ({ event, url }) => rootOfPreview(event, url, (e) => (shellFile(e.request, url) ? shell.shellFileFetch(e) : fetch(e.request))),
  disk: ({ request, url }) => disk.diskFetch(request, url),
  image: images,
  harnessPart: ({ event }) => harness.harnessPartFetch(event),
  shellShare: ({ event }) => shell.shellShareFetch(event),
  shellFile: ({ event }) => shell.shellFileFetch(event),
  shellPage: ({ event }) => shell.shellPageFetch(event),
});
router.addFetchListener();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  await self.clients.claim();
  await shell.shellCleanup().catch(() => {});
  // The images used to be cached here by URL and range; disk-sw.js keeps /unk/ by piece now, and
  // a range is cut from the whole file (RangeRequestsPlugin), so the copies kept per range go.
  const old = await caches.open(IMAGES);
  for (const req of await old.keys()) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/unk/") || u.searchParams.has("__range")) await old.delete(req);
  }
  // Start downloading the disk's boot set now (disk-sw.js), while the page is still loading.
  // Not awaited: fetch events wait until activation ends. The page's "disk-warm" message
  // keeps the worker alive while it runs.
  void disk.diskWarm();
})()));

// A new bake (disk.json's data disk changed) drops the old disk's pieces.
self.addEventListener("message", (event) => {
  // The page's first script asks for the boot set as early as it can (app/layout.tsx).
  if (event.data?.type === "disk-warm") return event.waitUntil(disk.diskWarm());
  if (event.data?.type === "harness-warm") return event.waitUntil(harness.harnessWarm(Array.isArray(event.data.first) ? event.data.first.filter((id) => typeof id === "string") : [], event.data.urgent === true));
  if (event.data?.type === "disk-trace") return event.ports[0]?.postMessage(disk.diskTrace());
  if (event.data?.type !== "disk-version") return;
  const version = /^data-(.+)\.img$/.exec(event.data.data ?? "")?.[1];
  event.waitUntil(disk.diskKeepOnly(version));
});

// Notifications (src/ui/notify.ts). A click focuses the factory tab (or opens one), opens
// the notification's URL if it has one (a deploy), and tells the page which was clicked so
// it runs the action.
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
