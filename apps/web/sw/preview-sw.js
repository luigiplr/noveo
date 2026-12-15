// The factory's Service Worker, served as /preview-sw.js with scope / (vite-sw.ts bundles this
// file and what it imports into one classic script). Workbox's Router (sw/routes-sw.js) sends
// each request to one of:
//
// 1. The preview (sw/bridge-sw.js). Requests under /preview are answered by `next dev` on Linux
//    in this tab, through the factory page; requests under /instant by the page's own in-tab
//    build. Nothing leaves the machine.
// 2. The Linux images (/unk/*, sw/disk-sw.js): stitched from the versioned pieces on the asset
//    host (src/assetHost.ts), and kept in Cache Storage so a second visit boots without the network.
//    The kernel (unkernel.wasm, ~13 MB) and fx's Wasm are kept there too, by URL, and so is the
//    asset host's big Wasm (DuckDB's, ffmpeg's, Biome's, Typst's; sw/images-sw.js).
// 3. The packed CLI harnesses (sw/harness-sw.js), from the asset host too, kept so installing one
//    again reads nothing from the network, and warmed when the page says it is idle.
// 4. The preview's calls to other sites (sw/cors-sw.js): tried as the browser would, and through
//    the extension or the paired Relay when the browser blocks them (no CORS grant).
// 5. The app's shell (sw/shell-sw.js): its hashed files and its page, kept so it opens offline,
//    and files shared to the installed app, kept for its page.
//
// A new version takes over at once: it skips waiting and claims the open pages, as before.

import "../src/download/core.js"; // globalThis.noveoDownload, the download code the page uses too
import { decompress } from "fzstd";
import { factoryWindow, rootOfPreview, viaPage } from "./bridge-sw.js";
import { corsFetch, findPreviewClients, notePreviewNavigation } from "./cors-sw.js";
import wasm from "virtual:brotli-dec-wasm"; // brotli-dec-wasm's Wasm, base64 (vite-sw.ts)
import { brotliStreams } from "./brotli-sw.js";
import { decompressWithDict } from "./zstd-dict-sw.js";
import { createDisk } from "./disk-sw.js";
import { createHarness } from "./harness-sw.js";
import { createImages, createLargeFiles, IMAGES } from "./images-sw.js";
import { createRouter } from "./routes-sw.js";
import { createShell, shellFile } from "./shell-sw.js";

/** The asset host's origin in a build (vite-sw.ts, from src/assetHost.ts); "" in dev, where this origin serves everything. */
const assets = typeof __NOVEO_ASSET_ORIGIN__ === "string" ? __NOVEO_ASSET_ORIGIN__ : "";
const download = globalThis.noveoDownload;
const brotli = brotliStreams(() => Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)));
const disk = createDisk({ fzstd: { decompress }, brotli, zstdDict: { decompress: decompressWithDict }, download, assets });
const harness = createHarness({ download, diskWarm: disk.diskWarm, assets });
const shell = createShell();

const images = createImages(); // the kernel and fx's Wasm (sw/images-sw.js)
const largeFiles = createLargeFiles(); // the asset host's big Wasm (sw/images-sw.js)

const router = createRouter({
  previewCors: ({ event }) => corsFetch(event, factoryWindow),
  preview: ({ request, url }) => viaPage(request, url, "preview-request"),
  instant: ({ request, url }) => viaPage(request, url, "instant-request"),
  previewRoot: ({ event, url }) => rootOfPreview(event, url, (e) => (shellFile(e.request, url) ? shell.shellFileFetch(e) : fetch(e.request))),
  disk: ({ request, url }) => disk.diskFetch(request, url),
  image: images,
  largeFile: largeFiles,
  harnessPart: ({ event }) => harness.harnessPartFetch(event),
  shellShare: ({ event }) => shell.shellShareFetch(event),
  shellFile: ({ event }) => shell.shellFileFetch(event),
  shellPage: ({ event }) => shell.shellPageFetch(event),
}, assets);
// Before the Router: which frames are the preview's (sw/cors-sw.js).
self.addEventListener("fetch", notePreviewNavigation);
router.addFetchListener();
void findPreviewClients().catch(() => {});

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
