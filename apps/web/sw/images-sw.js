// The kernel (unkernel.wasm, ~13 MB) and fx's Wasm, kept in Cache Storage by URL, cache first.
// A Range request is cut from the whole kept file; the last few URLs are kept (each new build of
// them is a new one). A miss hands the network's response back at once and writes the copy in
// waitUntil (Workbox's own fetchAndCachePut), so unkernel can stream-compile its Wasm while the
// copy is stored (scripts/preview-sw.test.mjs).
import { ExpirationPlugin } from "workbox-expiration";
import { RangeRequestsPlugin } from "workbox-range-requests";
import { CacheFirst } from "workbox-strategies";

export const IMAGES = "linux-images-v1";

/** `plugins`: the Service Worker's own by default; a test passes its own (expiry needs IndexedDB). */
export const createImages = (plugins = [new ExpirationPlugin({ maxEntries: 6, purgeOnQuotaError: true }), new RangeRequestsPlugin()]) =>
  new CacheFirst({ cacheName: IMAGES, plugins });
