// The kernel (unkernel.wasm, ~13 MB) and fx's Wasm, kept in Cache Storage by URL, cache first.
// A Range request is cut from the whole kept file; the last few URLs are kept (each new build of
// them is a new one). A miss hands the network's response back at once and writes the copy in
// waitUntil (Workbox's own fetchAndCachePut), so unkernel can stream-compile its Wasm while the
// copy is stored (scripts/preview-sw.test.mjs).
//
// The Wasm too big for the static assets (DuckDB's, ffmpeg's, Biome's, Typst's: vite-large-asset.ts)
// comes from the asset host (src/assetHost.ts) under a content-hashed name, and is kept the same
// way in its own cache, so query_data, convert_media, formatting and make_pdf still start offline
// once they've run.
import { ExpirationPlugin } from "workbox-expiration";
import { RangeRequestsPlugin } from "workbox-range-requests";
import { CacheFirst } from "workbox-strategies";

export const IMAGES = "linux-images-v1";
const LARGE_FILES = "large-files-v1";

/** `plugins`: the Service Worker's own by default; a test passes its own (expiry needs IndexedDB). */
export const createImages = (plugins = [new ExpirationPlugin({ maxEntries: 6, purgeOnQuotaError: true }), new RangeRequestsPlugin()]) =>
  new CacheFirst({ cacheName: IMAGES, plugins });

/** The asset host's Wasm, kept by URL. Its answers are CORS ones, which Workbox keeps when they're a 200. */
// 12: five files live here now (DuckDB's two builds, ffmpeg, Biome, Typst), with room for a new build of each beside the old one.
export const createLargeFiles = (plugins = [new ExpirationPlugin({ maxEntries: 12, purgeOnQuotaError: true })]) =>
  new CacheFirst({ cacheName: LARGE_FILES, plugins });
