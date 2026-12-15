// The Linux images, answered by the Service Worker (sw/preview-sw.js routes /unk/ here).
//
// The page (src/linux.ts, src/snapshot.ts) asks for three files under /unk/:
//   <data>      the 4 GiB sparse data disk, by Range (unkernel's HttpBase)
//   <distro>    alpine.erofs, by Range
//   <snapshot>  next-*.snap.gz, the warmed memory snapshot, whole
// On the site they are not files. scripts/split-disk.mjs splits each bake into immutable
// pieces under /unk/<version>/, which live on the asset host (src/assetHost.ts, an R2 bucket
// behind the edge cache; scripts/upload-assets.mjs puts them there):
//   index.json, blocks/<n> (4 MiB each, empty ones left out; packed as index.encoding says),
//   <distro>, snap/<i> (the snapshot in 20 MiB parts; packed as index.snapEncoding says)
// Packed pieces are unpacked once, when they arrive, and kept unpacked: a later visit reads
// them as they are, with no decoding. zstd has no DecompressionStream, so fzstd unpacks it
// (a maintained 8 KB decoder, bundled into the Service Worker). A snapshot packed "br-stream"
// (one brotli stream over the whole snapshot, cut into parts: scripts/split-disk.mjs says why)
// can't be unpacked a part at a time: its parts are kept as shipped, and decoded in order, as
// one stream, each time the snapshot is asked for (about a second; a restore needs it whole).
// A browser that still has an older bake's snapshot gets the new one as a patch from it, where
// the split made one (index.snapPatches, snap-from/<v>: about a third of the bytes): the old
// snapshot is the dictionary, the official zstd decoder (Wasm, loaded only for this) applies it,
// and the result is kept unpacked under snap-raw/<i>, which later restores read as they are.
// This answers each request from those pieces: the data disk's ranges are stitched from
// the blocks they cover (zeros where a block is empty), the distro's are cut from the whole
// file, and the snapshot is the parts end to end. Every piece is kept in Cache Storage under
// its same-origin URL (/unk/<version>/…, the key it has always had, so an update keeps what a
// visitor already downloaded) and fetched from the asset host, whose edge caches the same
// immutable pieces for everyone else. worker/disk.ts does the same on the server for a page
// the Service Worker does not control yet.
//
// Our own code, behind a Workbox route: no library stitches a file from pieces or answers a
// range of a file that doesn't exist as one. Workbox's range-requests reads a whole Response
// into a Blob for every range, which the distro (read by range all through a boot) can't afford.
//
// In dev (vite serves public/unk as plain files) there is no asset host and no
// /unk/<version>/index.json, so requests go to the network as they are.

import { assetUrl, sitePath } from "../src/assetHost.ts";

/** Marks a cached piece that is kept unpacked (older ones were cached as shipped). */
const UNPACKED = "x-v0id-unpacked";
const BLOCK_RAM = 12; // blocks kept unpacked in memory (48 MiB): a boot reads each many times
const DISK_CACHE = "linux-disk-v2";

const DISK_HEADERS = {
  "accept-ranges": "bytes",
  "content-type": "application/octet-stream",
  "cross-origin-resource-policy": "same-origin",
  "cache-control": "no-store", // already cached here, by piece
};

function versionOf(name) {
  return /^(?:data|next)-(.+?)\.(?:img|snap\.gz)$/.exec(name)?.[1] ?? null;
}

function parseDiskRange(header, size) {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return null;
  let start = m[1] ? Number(m[1]) : NaN, end = m[2] ? Number(m[2]) : NaN;
  if (Number.isNaN(start)) { start = size - end; end = size - 1; }
  else if (Number.isNaN(end) || end >= size) end = size - 1;
  if (start < 0 || start > end || start >= size) return null;
  return [start, end];
}

async function rangeAnswer(request, size, read) {
  const range = parseDiskRange(request.headers.get("range"), size);
  if (request.method === "HEAD") return new Response(null, { status: 200, headers: { ...DISK_HEADERS, "content-length": String(size) } });
  if (!range) return new Response(null, { status: 416, headers: { ...DISK_HEADERS, "content-range": `bytes */${size}` } });
  const [start, end] = range;
  const body = await read(start, end);
  return new Response(body, { status: 206, headers: { ...DISK_HEADERS, "content-length": String(body.length), "content-range": `bytes ${start}-${end}/${size}` } });
}

/**
 * The disk's half of the Service Worker. `fzstd` unpacks zstd pieces, `brotli()` starts a
 * brotli stream decoder ({ push(bytes) → chunks, free() }: sw/brotli-sw.js); `download` is the shared
 * download code (src/download/core.js); `assets` is the asset host's origin ("" in dev: pieces
 * come from this origin). It reads `self`, `caches` and `fetch` as a Service Worker's globals,
 * and adds its Background Fetch listeners to `self`, so call it once, while the worker's script
 * first runs.
 */
export function createDisk({ fzstd, brotli, zstdDict, download, assets = "" }) {
  /** Where a piece's bytes come from: the asset host for /unk/<version>/…, else this origin. */
  const remote = (url) => new URL(assetUrl(new URL(url, self.location.origin).pathname, assets), self.location.origin).href;

  /** version → Promise<index | null> */
  const diskIndexes = new Map();
  let currentDisk = null; // { version } from the last /unk/disk.json, for the unversioned distro name

  async function diskJson() {
    const r = await fetch("/unk/disk.json", { cache: "no-cache" });
    if (!r.ok) return null;
    return r.json();
  }

  function diskIndex(version) {
    if (!diskIndexes.has(version)) {
      diskIndexes.set(version, (async () => {
        const r = await diskPiece(`/unk/${version}/index.json`).catch(() => null);
        if (!r) return null;
        return JSON.parse(new TextDecoder().decode(r));
      })().then((ix) => {
        if (!ix) diskIndexes.delete(version); // try again next time (a deploy may be in flight)
        return ix;
      }));
    }
    return diskIndexes.get(version);
  }

  /** Which bake and file a /unk/<name> request is, or null to leave it to the network. */
  async function resolveDisk(name) {
    let version = versionOf(name);
    if (!version) {
      if (name.includes("/") || name === "disk.json") return null;
      currentDisk ??= await diskJson().catch(() => null);
      version = currentDisk?.version;
      if (!version) return null;
    }
    const index = await diskIndex(version);
    if (!index) return null;
    if (name === index.data) return { index, kind: "data" };
    if (name === index.distro) return { index, kind: "distro" };
    if (index.snapshot && name === index.snapshot && index.parts) return { index, kind: "snapshot" };
    return null;
  }

  // Pieces: Cache Storage first, then the network (once per URL at a time), with the most
  // recent blocks also held in memory.
  const ram = new Map(); // url → Uint8Array, in use order
  const inflight = new Map(); // url → Promise<Uint8Array>

  /**
   * A piece's bytes from the network, with the shared download code's retries (src/download/core.js):
   * a piece that still fails reaches the kernel as an I/O error on its disk.
   */
  const fetchRetrying = (url, init) => download.fetchBytes(url, { init });

  /**
   * How a piece is packed: { encoding, size } (size: its unpacked bytes, so the decoder fills
   * one buffer), or null for one shipped as it is (index.json, the distro, boot.json).
   */
  function packingOf(index, url) {
    if (!index) return null;
    const rest = url.slice(`/unk/${index.version}/`.length);
    if (rest.startsWith("blocks/") && index.encoding) return { encoding: index.encoding, size: index.block };
    const part = /^snap\/(\d+)$/.exec(rest);
    // A "br-stream" part is a slice of one stream: kept as shipped (snapshotAnswer decodes them all).
    if (part && index.snapEncoding && index.snapEncoding !== "br-stream") return { encoding: index.snapEncoding, size: Math.min(index.part, index.snapshotSize - Number(part[1]) * index.part) };
    return null;
  }

  /** A packed piece's bytes. gzip: the browser's own DecompressionStream; zstd: fzstd. */
  async function unpack(bytes, { encoding, size }) {
    if (encoding === "zstd") return fzstd.decompress(bytes, new Uint8Array(size));
    if (encoding === "gzip") return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    throw new Error(`unknown encoding ${encoding}`);
  }

  /** Puts a piece's bytes as shipped in Cache Storage, unpacked; resolves with the unpacked bytes. */
  async function storePiece(cache, abs, shipped, packing) {
    const bytes = packing ? await unpack(shipped, packing) : shipped;
    await cache.put(abs, new Response(bytes, { headers: { "content-type": "application/octet-stream", [UNPACKED]: "1" } })).catch(() => {});
    return bytes;
  }

  /** The piece from the network (the asset host), unpacked and put in Cache Storage that way, under its same-origin URL. */
  async function fetchPiece(cache, abs, url, packing, init, onShipped) {
    const shipped = await fetchRetrying(remote(url), init);
    onShipped?.(shipped.length);
    return storePiece(cache, abs, shipped, packing);
  }

  /** The piece from Cache Storage, or null. One cached packed (an older Service Worker) is unpacked and kept unpacked from now on. */
  async function cachedPiece(cache, abs, packing) {
    const res = await cache.match(abs);
    if (!res) return null;
    const stored = new Uint8Array(await res.arrayBuffer());
    if (!packing || res.headers.get(UNPACKED)) return stored;
    return storePiece(cache, abs, stored, packing);
  }

  /** Every piece the page asked for, in first-use order (scripts/trace-boot.mjs reads it). */
  const needed = [];
  const neededSet = new Set();

  /**
   * A piece's bytes, unpacked, from the cache or the network, without holding it in memory.
   * `inflight` holds the unpacked bytes, so anything else that fetches pieces (warming) joins a
   * fetch already running instead of starting another.
   */
  function loadPiece(url, packing) {
    if (!neededSet.has(url)) { neededSet.add(url); needed.push(url); }
    let p = inflight.get(url);
    if (!p) {
      p = (async () => {
        const cache = await caches.open(DISK_CACHE);
        const abs = new URL(url, self.location.origin).href;
        return (await cachedPiece(cache, abs, packing)) ?? fetchPiece(cache, abs, url, packing);
      })();
      inflight.set(url, p);
      p.finally(() => { if (inflight.get(url) === p) inflight.delete(url); }).catch(() => {});
    }
    return p;
  }

  /** A piece's bytes, unpacked, with the most recent ones held in memory (a boot reads each block many times). */
  async function diskPiece(url, packing = null) {
    const held = ram.get(url);
    if (held) { if (!neededSet.has(url)) { neededSet.add(url); needed.push(url); } ram.delete(url); ram.set(url, held); return held; }
    const bytes = await loadPiece(url, packing);
    ram.set(url, bytes);
    while (ram.size > BLOCK_RAM) ram.delete(ram.keys().next().value);
    return bytes;
  }

  /** Bytes [start, end] of the data disk, from the blocks that cover them. */
  async function dataBytes(index, start, end) {
    const out = new Uint8Array(end - start + 1);
    const kept = new Set(index.blocks);
    const jobs = [];
    for (let n = Math.floor(start / index.block); n * index.block <= end; n++) {
      if (!kept.has(n)) continue; // an empty block: zeros, as `out` already is
      const b0 = n * index.block;
      const url = `/unk/${index.version}/blocks/${n}`;
      jobs.push(diskPiece(url, packingOf(index, url)).then((block) => {
        const from = Math.max(start, b0), to = Math.min(end, b0 + index.block - 1);
        out.set(block.subarray(from - b0, to - b0 + 1), from - start);
      }));
    }
    await Promise.all(jobs);
    return out;
  }

  // --- a new bake's snapshot from an older one's, and a patch ---------------------------------

  const rawUrl = (index, i) => `/unk/${index.version}/snap-raw/${i}`;
  const rawCount = (index) => Math.ceil(index.snapshotSize / index.part);

  /** The snapshot's unpacked chunks, all from Cache Storage, or null if any is missing. */
  async function cachedRaw(index) {
    if (!index.snapshotSize) return null;
    const cache = await caches.open(DISK_CACHE);
    const out = [];
    for (let i = 0; i < rawCount(index); i++) {
      const res = await cache.match(new URL(rawUrl(index, i), self.location.origin).href);
      if (!res) return null;
      out.push(new Uint8Array(await res.arrayBuffer()));
    }
    return out;
  }

  /** Whether every one of these pieces is in Cache Storage (looked up, not read). */
  async function cachedAll(urls) {
    const cache = await caches.open(DISK_CACHE);
    for (const u of urls) if (!(await cache.match(new URL(u, self.location.origin).href))) return false;
    return urls.length > 0;
  }
  const hasRaw = (index) => cachedAll(Array.from({ length: index.snapshotSize ? rawCount(index) : 0 }, (_, i) => rawUrl(index, i)));
  const hasShippedParts = (index) => cachedAll(Array.from({ length: index.parts }, (_, i) => `/unk/${index.version}/snap/${i}`));

  /** An older bake's snapshot, whole and unpacked, from Cache Storage only (never the network), or null. */
  async function olderSnapshot(version) {
    const index = await diskIndex(version).catch(() => null);
    if (!index?.parts || !index.snapshotSize) return null;
    const raw = await cachedRaw(index);
    if (raw) return concat(raw, index.snapshotSize);
    if (!(await hasShippedParts(index))) return null;
    const cache = await caches.open(DISK_CACHE);
    const parts = [];
    for (let i = 0; i < index.parts; i++) {
      const url = `/unk/${index.version}/snap/${i}`;
      const res = await cache.match(new URL(url, self.location.origin).href);
      const stored = new Uint8Array(await res.arrayBuffer());
      const packing = packingOf(index, url);
      parts.push(packing && !res.headers.get(UNPACKED) ? await unpack(stored, packing) : stored);
    }
    if (index.snapEncoding !== "br-stream") return concat(parts, index.snapshotSize);
    const stream = brotli();
    try { return concat(parts.flatMap((p) => stream.push(p)), index.snapshotSize); } finally { stream.free(); }
  }

  function concat(chunks, size) {
    const out = new Uint8Array(size);
    let n = 0;
    for (const c of chunks) { out.set(c.subarray(0, Math.min(c.length, size - n)), n); n += c.length; }
    if (n !== size) throw new Error(`the snapshot came to ${n} bytes, not ${size}`);
    return out;
  }

  /** The older bakes this browser could patch `index`'s snapshot from (all its parts cached). */
  async function patchSources(index) {
    if (!index.snapPatches || !zstdDict) return [];
    // An old snapshot and the new one are both in memory while the patch applies (~600 MB): not on a small device.
    const mem = self.navigator?.deviceMemory;
    if (mem !== undefined && mem < 4) return [];
    const out = [];
    for (const v of Object.keys(index.snapPatches)) {
      const old = await diskIndex(v).catch(() => null);
      if (old && ((await hasRaw(old)) || (await hasShippedParts(old)))) out.push(v);
    }
    return out;
  }

  const building = new Map(); // version → Promise<Uint8Array | null>
  /**
   * Builds `index`'s snapshot from an older bake's and its patch, keeps it unpacked (snap-raw/),
   * and lets the older bake's pieces go. Resolves with the snapshot, or null when it can't (no
   * older snapshot here, or the patch failed): the caller downloads it whole then.
   */
  function buildFromPatch(index) {
    let p = building.get(index.version);
    if (!p) {
      p = (async () => {
        for (const from of await patchSources(index)) {
          try {
            const old = await olderSnapshot(from);
            if (!old) continue;
            const patch = await fetchRetrying(remote(`/unk/${index.version}/snap-from/${from}`), { priority: "low" });
            const raw = await zstdDict.decompress(patch, old);
            if (raw.length !== index.snapshotSize) throw new Error(`the patch made ${raw.length} bytes, not ${index.snapshotSize}`);
            const cache = await caches.open(DISK_CACHE);
            for (let i = 0; i < rawCount(index); i++) {
              const chunk = raw.subarray(i * index.part, Math.min(raw.length, (i + 1) * index.part));
              await cache.put(new URL(rawUrl(index, i), self.location.origin).href, new Response(chunk, { headers: { "content-type": "application/octet-stream", [UNPACKED]: "1" } }));
            }
            await diskKeepOnly(index.version); // its snapshot is complete: the older bake's pieces go
            return raw;
          } catch {}
        }
        return null;
      })();
      building.set(index.version, p);
      p.finally(() => building.delete(index.version)).catch(() => {});
    }
    return p;
  }

  /** The snapshot from its unpacked chunks or bytes, as one Response. */
  function rawAnswer(index, chunks) {
    let i = 0;
    const body = new ReadableStream({ pull(c) { if (i >= chunks.length) return c.close(); c.enqueue(chunks[i++]); } });
    return new Response(body, { status: 200, headers: { ...DISK_HEADERS, "content-length": String(index.snapshotSize) } });
  }

  /**
   * The snapshot's parts end to end. The page is waiting on all of it, so PARALLEL.now parts are
   * fetched (or read from the cache) at once, ahead of the one being sent; none is held in memory
   * past being sent (20 MiB each). The page counts the bytes as they reach it, in order, so its
   * progress bar shows what has really arrived.
   */
  async function snapshotAnswer(index) {
    // Built from a patch before, or buildable now from an older bake's: no download of the parts.
    const raw = await cachedRaw(index);
    if (raw) return rawAnswer(index, raw);
    if (index.snapPatches) {
      const built = await buildFromPatch(index);
      if (built) return rawAnswer(index, [built]);
    }
    let i = 0;
    const ahead = new Map(); // part → Promise<bytes>
    const start = (j) => {
      if (j >= index.parts || ahead.has(j)) return;
      const url = `/unk/${index.version}/snap/${j}`;
      const p = loadPiece(url, packingOf(index, url));
      p.catch(() => {});
      ahead.set(j, p);
    };
    const stream = index.snapEncoding === "br-stream" ? brotli() : null;
    const body = new ReadableStream({
      async pull(c) {
        if (i >= index.parts) { stream?.free(); return c.close(); }
        for (let j = i; j < i + download.PARALLEL.now; j++) start(j);
        const p = ahead.get(i);
        ahead.delete(i++);
        try {
          const bytes = await p;
          if (!stream) return c.enqueue(bytes);
          for (const chunk of stream.push(bytes)) if (chunk.length) c.enqueue(chunk);
        } catch (e) {
          stream?.free();
          c.error(e);
        }
      },
      cancel() { stream?.free(); },
    });
    return new Response(body, { status: 200, headers: { ...DISK_HEADERS, "content-length": String(index.snapshotSize) } });
  }

  /** A Response for a /unk/ request this handles, or null to leave it to the network. */
  async function diskFetch(request, url) {
    if (url.pathname === "/unk/disk.json") {
      // Always from the network (no-cache: a cheap 304 when nothing changed); remember it.
      const r = await fetch(request);
      if (r.ok) r.clone().json().then((m) => (currentDisk = m), () => {});
      return r;
    }
    const name = decodeURIComponent(url.pathname.slice("/unk/".length));
    const hit = await resolveDisk(name).catch(() => null);
    if (!hit) return fetch(request);
    const { index, kind } = hit;
    if (kind === "data") return rangeAnswer(request, index.size, (s, e) => dataBytes(index, s, e));
    if (kind === "distro") {
      const whole = await diskPiece(`/unk/${index.version}/${index.distro}`);
      if (!request.headers.has("range") && request.method === "GET") return new Response(whole, { status: 200, headers: { ...DISK_HEADERS, "content-length": String(whole.length) } });
      return rangeAnswer(request, whole.length, (s, e) => whole.slice(s, e + 1));
    }
    return snapshotAnswer(index);
  }

  /** Drops every bake's pieces but `version`'s (called when the page reports the current disk). */
  async function diskKeepOnly(version) {
    if (!version) return;
    // An older bake this one's snapshot can be patched from stays until that snapshot is here.
    const keep = new Set([version]);
    const index = await diskIndex(version).catch(() => null);
    if (index?.snapPatches && !(await hasRaw(index)) && !(await hasShippedParts(index))) for (const v of Object.keys(index.snapPatches)) keep.add(v);
    const cache = await caches.open(DISK_CACHE);
    for (const req of await cache.keys()) {
      const m = /^\/unk\/([^/]+)\//.exec(new URL(req.url).pathname);
      if (m && !keep.has(m[1])) await cache.delete(req);
    }
    for (const v of diskIndexes.keys()) if (!keep.has(v)) diskIndexes.delete(v);
  }

  // Warming: fetch the boot set into Cache Storage as soon as the Service Worker is up (its
  // activation, or a "warm" message from app/layout.tsx's first script), so a first visit
  // downloads Linux while the welcome is open. The boot set is what a traced first boot read,
  // in its order (/unk/<version>/boot.json, scripts/trace-boot.mjs), plus the distro and the
  // snapshot's parts if missing from it, PARALLEL.idle at a time (src/download/core.js) and at low
  // priority. A piece the page asks for meanwhile is fetched at once (diskPiece), and one already
  // being warmed is joined, not fetched twice. Nothing is warmed with Save-Data or on 2G.
  let warming = null; // { version, promise }
  let warmState = null; // { version, done, total, bytes, totalBytes, state }

  /** Puts one piece in the cache (unpacked) without holding it in memory; joins a fetch already running. Returns the bytes it downloaded. */
  async function warmPiece(url, packing) {
    if (ram.has(url)) return 0;
    if (inflight.has(url)) { await inflight.get(url).catch(() => {}); return 0; }
    const cache = await caches.open(DISK_CACHE);
    const abs = new URL(url, self.location.origin).href;
    if (await cache.match(abs)) return 0;
    if (inflight.has(url)) { await inflight.get(url).catch(() => {}); return 0; }
    let shipped = 0;
    const p = fetchPiece(cache, abs, url, packing, { priority: "low" }, (n) => (shipped = n));
    inflight.set(url, p);
    try { await p; } finally { if (inflight.get(url) === p) inflight.delete(url); }
    return shipped;
  }

  function slowNetwork() {
    const c = self.navigator?.connection;
    return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType ?? "")));
  }

  async function tellPages(state) {
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "disk-warm", ...state });
  }

  async function runWarm() {
    if (slowNetwork()) { warmState = { state: "skipped" }; return; }
    const manifest = await diskJson().catch(() => null);
    if (!manifest?.version) return;
    currentDisk = manifest;
    if (warming?.version === manifest.version) return warming.promise;
    const promise = (async () => {
      const index = await diskIndex(manifest.version);
      if (!index) return; // dev, or a layout without pieces: nothing to warm
      // A tab closed mid-warm handed the rest to Background Fetch, which is still at it: leave it be.
      if (await backgroundWarming(index.version)) { warmState = { version: index.version, state: "background" }; return; }
      const base = `/unk/${index.version}/`;
      let boot = null;
      try { const r = await fetch(remote(base + "boot.json")); if (r.ok) boot = await r.json(); } catch {}
      // The traced order when there is one (the page's own first-use order), else the big known pieces.
      const list = [...(boot?.pieces ?? [])];
      // A snapshot this browser can build from an older bake's and a patch: the patch, not the parts.
      const patchable = (await hasRaw(index)) || (await patchSources(index)).length > 0;
      if (patchable) for (let k = list.length - 1; k >= 0; k--) if (list[k].startsWith(`${base}snap/`)) list.splice(k, 1);
      for (const u of [base + index.distro, ...(patchable ? [] : Array.from({ length: index.parts }, (_, i) => `${base}snap/${i}`))]) if (!list.includes(u)) list.push(u);
      if (patchable) void buildFromPatch(index);
      const st = { version: index.version, done: 0, total: list.length, bytes: 0, totalBytes: boot?.bytes ?? 0, state: "warming" };
      warmState = st;
      let next = 0, lastTell = 0;
      let handedOff = false;
      await download.pool(() => (next < list.length ? list[next++] : undefined), download.PARALLEL.idle, async (url) => {
        if (st.state === "background") return;
        // The last tab closed: Background Fetch carries on with the rest (this piece on), where the browser has it.
        if (!handedOff && !(await anyWindow())) {
          handedOff = true;
          const from = list.indexOf(url);
          const resume = next;
          next = list.length; // the other workers stop taking pieces meanwhile
          if (await warmInBackground(index.version, list.slice(from))) { st.state = "background"; return; }
          next = resume; // refused: warming goes on here, this piece included
        }
        try { st.bytes += await warmPiece(url, packingOf(index, url)); } catch {}
        st.done++;
        if (Date.now() - lastTell > 250 || st.done === st.total) { lastTell = Date.now(); void tellPages(st); }
      }, { keepGoing: true });
      if (st.state === "background") return;
      st.state = "done";
      void tellPages(st);
    })();
    warming = { version: manifest.version, promise };
    return promise;
  }

  // Background Fetch (Chromium): when the last tab closes mid-warm, the pieces left go to
  // registration.backgroundFetch, which the browser downloads with the tab gone (it shows them
  // in its downloads UI). They arrive together in backgroundfetchsuccess (or fail, for those that
  // did come) and are stored exactly as a warmed piece is (storePiece: unpacked, under their own
  // same-origin URL). Without the API, or if the browser refuses one, warming goes on as above while the
  // Service Worker lives. A piece that didn't make it is fetched when Linux needs it.
  // Our own code: Workbox's background-sync replays failed requests, which isn't this.
  const BG_PREFIX = "disk-warm:";

  async function anyWindow() {
    return (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).length > 0;
  }

  /** Whether a background fetch for this bake is still downloading. */
  async function backgroundWarming(version) {
    const bg = self.registration?.backgroundFetch;
    if (!bg) return false;
    const reg = await bg.get(BG_PREFIX + version).catch(() => null);
    return !!reg && reg.result === "";
  }

  /** Hands `urls` to Background Fetch; false where it doesn't exist or the browser refused it. */
  async function warmInBackground(version, urls) {
    const bg = self.registration?.backgroundFetch;
    if (!bg || !urls.length) return false;
    try {
      const cache = await caches.open(DISK_CACHE);
      const missing = [];
      for (const u of urls) if (!(await cache.match(new URL(u, self.location.origin).href))) missing.push(u);
      if (!missing.length) return true;
      await bg.fetch(BG_PREFIX + version, missing.map(remote), {
        title: "Downloading Linux for Noveo",
        icons: [{ src: "/noveo-mark.png", sizes: "192x192", type: "image/png" }],
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Stores every piece that arrived. */
  async function storeBackground(event) {
    const id = event.registration.id;
    if (!id.startsWith(BG_PREFIX)) return;
    const index = await diskIndex(id.slice(BG_PREFIX.length));
    if (!index) return; // without it a packed piece can't be told from an unpacked one
    const cache = await caches.open(DISK_CACHE);
    for (const record of await event.registration.matchAll()) {
      try {
        const res = await record.responseReady;
        if (!res.ok) continue;
        // Fetched from the asset host, kept under the same-origin URL the page asks for.
        const abs = new URL(sitePath(record.request.url, assets), self.location.origin).href;
        await storePiece(cache, abs, new Uint8Array(await res.arrayBuffer()), packingOf(index, new URL(abs).pathname));
      } catch {}
    }
  }

  self.addEventListener("backgroundfetchsuccess", (event) => {
    event.waitUntil(storeBackground(event).then(() => event.updateUI?.({ title: "Linux is ready" })).catch(() => {}));
  });
  // Some pieces failed: keep the ones that came. A fetch cancelled in the browser's downloads UI
  // (backgroundfetchabort) leaves nothing to keep; the next visit warms again.
  self.addEventListener("backgroundfetchfail", (event) => event.waitUntil(storeBackground(event).catch(() => {})));
  self.addEventListener("backgroundfetchclick", (event) => event.waitUntil(self.clients.openWindow("/app")));

  return {
    diskFetch,
    diskKeepOnly,
    /** Starts (or joins) warming the current bake's boot set. Never throws. */
    diskWarm: () => runWarm().catch(() => {}),
    /** The pieces the page has needed so far, and the warm state (scripts/trace-boot.mjs). */
    diskTrace: () => ({ needed: needed.slice(), warm: warmState }),
  };
}
