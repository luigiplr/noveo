// The Linux disk's pieces without a browser: sw/disk-sw.js and worker/disk.ts against
// in-memory fakes of fetch and Cache Storage, with 4 KiB blocks instead of 4 MiB ones.
// Checks zstd pieces are unpacked once and kept unpacked, and old gzip caches still read, and
// that pieces come from the asset host but stay keyed by their same-origin URLs.
//   node --test scripts/disk-pieces.test.mjs
import { swGlobals } from "./sw-node.mjs";
import "../src/download/core.js"; // globalThis.noveoDownload, as the Service Worker has it
import { createDisk } from "../sw/disk-sw.js";
import { brotliStreams } from "../sw/brotli-sw.js";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { brotliCompressSync, brotliDecompressSync, constants, gzipSync, zstdCompressSync } from "node:zlib";

const root = new URL("..", import.meta.url);
const zstd = (b) => zstdCompressSync(b, { params: { [constants.ZSTD_c_compressionLevel]: 3 } });
const BLOCK = 4096, PART = 6000, V = "t1";
const block = (seed) => Uint8Array.from({ length: BLOCK }, (_, i) => (i * seed) & 0xff);
const snapRaw = Uint8Array.from({ length: 2 * PART + 1234 }, (_, i) => (i * 7) & 0xff);
const index = (encoding, v = V) => ({
  version: v, data: `data-${v}.img`, distro: "alpine.erofs", snapshot: `next-${v}.snap.gz`,
  size: 4 * BLOCK, block: BLOCK, blocks: [0, 2], encoding: encoding === "br-stream" ? "zstd" : encoding, part: PART, parts: 3, snapshotSize: snapRaw.length, snapEncoding: encoding,
  ...(encoding === "br-stream" ? { snapPacked: brStream.length } : {}),
});
// The snapshot as one brotli stream, cut into PART-sized slices (scripts/split-disk.mjs), sized so it takes three.
const brStream = brotliCompressSync(snapRaw, { params: { [constants.BROTLI_PARAM_QUALITY]: 0 } });
/** The site's files for a bake packed with `encoding`. */
function site(encoding, v = V) {
  const pack = encoding === "zstd" || encoding === "br-stream" ? zstd : encoding === "gzip" ? (b) => gzipSync(b) : (b) => b;
  const files = new Map([[`/unk/${v}/index.json`, Buffer.from(JSON.stringify(index(encoding, v)))], [`/unk/${v}/blocks/0`, pack(block(3))], [`/unk/${v}/blocks/2`, pack(block(5))]]);
  const slice = encoding === "br-stream" ? Math.ceil(brStream.length / 3) : PART;
  for (let i = 0; i < 3; i++) files.set(`/unk/${v}/snap/${i}`, encoding === "br-stream" ? brStream.subarray(i * slice, (i + 1) * slice) : pack(snapRaw.subarray(i * PART, (i + 1) * PART)));
  return files;
}
const wasmFile = createRequire(import.meta.url).resolve("brotli-dec-wasm/web/bg.wasm");
const brotli = brotliStreams(() => readFileSync(wasmFile));
// The official zstd (Wasm) for snapshot patches, as sw/zstd-dict-sw.js uses it; its Node build here.
const zst = createRequire(import.meta.url)("@bokuweb/zstd-wasm");
await zst.init();
const zstdDict = { decompress: async (data, dict) => zst.decompressUsingDict(zst.createDCtx(), data, dict) };

/** sw/disk-sw.js, fresh; `files` is the network (by path, on any host), `cache` what Cache Storage already holds, `assets` the asset host. */
function serviceWorker(files, cache = new Map(), assets = "") {
  const fetched = [], hosts = new Set();
  const fzstd = {};
  runInNewContext(readFileSync(new URL("node_modules/fzstd/umd/index.js", root), "utf8"), { self: fzstd });
  let decodes = 0;
  const counted = { decompress: (...a) => { decodes++; return fzstd.fzstd.decompress(...a); } };
  const self = { location: { origin: "https://v0id.test" }, addEventListener: () => {} };
  swGlobals({
    self,
    fetch: async (u) => {
      const url = new URL(typeof u === "string" ? u : u.url, self.location.origin);
      const path = url.pathname;
      fetched.push(path);
      hosts.add(url.origin);
      const body = files.get(path);
      return body ? new Response(body) : new Response("no", { status: 404 });
    },
    caches: { open: async () => ({
      match: async (u) => { const r = cache.get(u); return r ? new Response(r.body, { headers: r.headers }) : undefined; },
      put: async (u, r) => { cache.set(u, { body: new Uint8Array(await r.arrayBuffer()), headers: Object.fromEntries(r.headers) }); },
      keys: async () => [...cache.keys()].map((url) => ({ url })),
      delete: async (r) => cache.delete(typeof r === "string" ? r : r.url),
    }) },
  });
  const disk = createDisk({ fzstd: counted, brotli, zstdDict, download: globalThis.noveoDownload, assets });
  const get = (name, range) => disk.diskFetch(new Request(`https://v0id.test/unk/${name}`, { headers: range ? { range } : {} }), new URL(`https://v0id.test/unk/${name}`));
  return { get, fetched, hosts, cache, disk, decodes: () => decodes };
}

const expectData = () => { const d = new Uint8Array(4 * BLOCK); d.set(block(3), 0); d.set(block(5), 2 * BLOCK); return d; };

test("the Service Worker stitches zstd blocks, with zeros for empty ones", async () => {
  const sw = serviceWorker(site("zstd"));
  const r = await sw.get(`data-${V}.img`, `bytes=0-${4 * BLOCK - 1}`);
  assert.equal(r.status, 206);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), expectData());
});

test("with an asset host, pieces come from it and are kept under their same-origin URLs", async () => {
  const sw = serviceWorker(site("zstd"), new Map(), "https://assets.test");
  const r = await sw.get(`data-${V}.img`, `bytes=0-${4 * BLOCK - 1}`);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), expectData());
  assert.deepEqual([...sw.hosts], ["https://assets.test"], "index and blocks from the asset host");
  assert.ok(sw.cache.has(`https://v0id.test/unk/${V}/blocks/0`), "the key a visitor's cache already has");
  assert.ok(sw.cache.has(`https://v0id.test/unk/${V}/index.json`));
  assert.ok(![...sw.cache.keys()].some((k) => k.startsWith("https://assets.test")));
});

test("a zstd piece is unpacked once, then read from the cache as it is", async () => {
  const files = site("zstd");
  const first = serviceWorker(files);
  await (await first.get(`data-${V}.img`, "bytes=0-99")).arrayBuffer();
  assert.equal(first.decodes(), 1);
  const stored = first.cache.get(`https://v0id.test/unk/${V}/blocks/0`);
  assert.equal(stored.headers["x-v0id-unpacked"], "1");
  assert.deepEqual(stored.body, block(3), "kept unpacked");
  // A later visit: same cache, nothing in memory.
  const again = serviceWorker(files, first.cache);
  const r = await again.get(`data-${V}.img`, "bytes=10-19");
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), block(3).subarray(10, 20));
  assert.equal(again.decodes(), 0, "no decoding");
  assert.ok(!again.fetched.some((p) => p.includes("/blocks/")), "no download");
});

test("the snapshot comes out whole and unpacked", async () => {
  const sw = serviceWorker(site("zstd"));
  const r = await sw.get(`next-${V}.snap.gz`);
  assert.equal(r.headers.get("content-length"), String(snapRaw.length));
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), snapRaw);
});

test("a gzip block an older Service Worker cached packed is unpacked and rewritten", async () => {
  const files = site("gzip");
  const cache = new Map([[`https://v0id.test/unk/${V}/blocks/0`, { body: gzipSync(block(3)), headers: { "content-type": "application/octet-stream" } }]]);
  const sw = serviceWorker(files, cache);
  const r = await sw.get(`data-${V}.img`, "bytes=0-99");
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), block(3).subarray(0, 100));
  assert.equal(cache.get(`https://v0id.test/unk/${V}/blocks/0`).headers["x-v0id-unpacked"], "1");
});

test("the Worker answers the same bytes from zstd pieces", async () => {
  const { serveDisk } = await import("../worker/disk.ts");
  const files = site("zstd");
  files.set("/unk/disk.json", Buffer.from(JSON.stringify({ version: V })));
  const assets = { fetch: async (req) => { const b = files.get(new URL(req.url).pathname); return b ? new Response(b) : new Response("no", { status: 404 }); } };
  // oxlint-disable-next-line no-useless-constructor -- drops FixedLengthStream's length, which TransformStream would reject
  globalThis.FixedLengthStream ??= class extends TransformStream { constructor() { super(); } };
  const data = await serveDisk(new Request(`https://v0id.test/unk/data-${V}.img`, { headers: { range: `bytes=0-${4 * BLOCK - 1}` } }), assets);
  assert.deepEqual(new Uint8Array(await data.arrayBuffer()), expectData());
  const snap = await serveDisk(new Request(`https://v0id.test/unk/next-${V}.snap.gz`), assets);
  assert.deepEqual(new Uint8Array(await snap.arrayBuffer()), snapRaw);
});

test("the Worker reads disk.json from its assets and the pieces from the asset host", async () => {
  const { serveDisk } = await import("../worker/disk.ts");
  const files = site("zstd");
  const served = (map, seen) => ({ fetch: async (req) => { const p = new URL(typeof req === "string" ? req : req.url).pathname; seen.push(p); const b = map.get(p); return b ? new Response(b) : new Response("no", { status: 404 }); } });
  const own = [], remote = [];
  const assets = served(new Map([["/unk/disk.json", Buffer.from(JSON.stringify({ version: V }))]]), own);
  files.set(`/unk/${V}/alpine.erofs`, Buffer.from("erofs"));
  const pieces = served(files, remote);
  // The distro's name has no version: disk.json says which bake it is.
  const r = await serveDisk(new Request("https://v0id.test/unk/alpine.erofs", { headers: { range: "bytes=1-3" } }), assets, pieces);
  assert.equal(await r.text(), "rof");
  assert.deepEqual(own, ["/unk/disk.json"]);
  assert.ok(remote.includes(`/unk/${V}/alpine.erofs`));
  const data = await serveDisk(new Request(`https://v0id.test/unk/data-${V}.img`, { headers: { range: `bytes=0-${4 * BLOCK - 1}` } }), assets, pieces);
  assert.deepEqual(new Uint8Array(await data.arrayBuffer()), expectData());
  assert.ok(remote.includes(`/unk/${V}/blocks/2`));
  assert.ok(!own.some((p) => p.includes("/blocks/")));
});

test("a snapshot packed as one brotli stream comes out whole; its parts are kept as shipped", async () => {
  const files = site("br-stream");
  const first = serviceWorker(files);
  const r = await first.get(`next-${V}.snap.gz`);
  assert.equal(r.headers.get("content-length"), String(snapRaw.length));
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), snapRaw);
  const kept = first.cache.get(`https://v0id.test/unk/${V}/snap/1`);
  assert.deepEqual(kept.body, new Uint8Array(files.get(`/unk/${V}/snap/1`)), "a part is kept as shipped");
  // A later visit decodes from the cache, with nothing downloaded.
  const again = serviceWorker(files, first.cache);
  assert.deepEqual(new Uint8Array(await (await again.get(`next-${V}.snap.gz`)).arrayBuffer()), snapRaw);
  assert.ok(!again.fetched.some((p) => p.includes("/snap/")), "no download");
});

test("the Worker sends a brotli-stream snapshot as Content-Encoding: br, the parts end to end", async () => {
  const { serveDisk } = await import("../worker/disk.ts");
  const files = site("br-stream", "t2"); // its own version: the Worker keeps each version's index
  const assets = { fetch: async (req) => { const b = files.get(new URL(req.url).pathname); return b ? new Response(b) : new Response("no", { status: 404 }); } };
  // oxlint-disable-next-line no-useless-constructor -- drops FixedLengthStream's length, which TransformStream would reject
  globalThis.FixedLengthStream ??= class extends TransformStream { constructor() { super(); } };
  const snap = await serveDisk(new Request("https://v0id.test/unk/next-t2.snap.gz"), assets);
  assert.equal(snap.headers.get("content-encoding"), "br");
  const wire = new Uint8Array(await snap.arrayBuffer());
  assert.deepEqual(wire, new Uint8Array(brStream), "the stream as it was cut");
  assert.deepEqual(new Uint8Array(brotliDecompressSync(wire)), snapRaw, "which a browser decodes to the snapshot");
});

// A returning visitor: bake p1's snapshot is cached; bake p2 ships a patch from it (zstd with p1's
// snapshot as the dictionary, as scripts/split-disk.mjs makes with zstd --patch-from).
function patchedSites() {
  const old = Uint8Array.from({ length: 3 * PART - 100 }, (_, i) => ((i * 13) ^ (i >> 7)) & 0xff);
  const neu = old.slice(); for (let i = 0; i < neu.length; i += 997) neu[i] ^= 0x5a; // mostly the same
  const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 0 } });
  const files = new Map();
  const bake = (v, raw, extra) => {
    const packed = br(raw), slice = Math.ceil(packed.length / 2);
    files.set(`/unk/${v}/index.json`, Buffer.from(JSON.stringify({ version: v, data: `data-${v}.img`, distro: "alpine.erofs", snapshot: `next-${v}.snap.gz`, size: 4 * BLOCK, block: BLOCK, blocks: [], encoding: "zstd", part: PART, parts: 2, snapshotSize: raw.length, snapEncoding: "br-stream", snapPacked: packed.length, ...extra })));
    for (let i = 0; i < 2; i++) files.set(`/unk/${v}/snap/${i}`, packed.subarray(i * slice, (i + 1) * slice));
  };
  bake("p1", old, {});
  const cctx = zst.createCCtx();
  const patch = zst.compressUsingDict(cctx, neu, old, 19);
  bake("p2", neu, { snapPatches: { p1: { size: patch.length, from: old.length } } });
  files.set("/unk/p2/snap-from/p1", patch);
  return { files, old, neu, patch };
}

test("a returning visitor gets a new bake's snapshot from the old one and a patch, not its parts", async () => {
  const { files, old, neu } = patchedSites();
  const first = serviceWorker(files);
  assert.deepEqual(new Uint8Array(await (await first.get("next-p1.snap.gz")).arrayBuffer()), old, "the visit before: p1, whole");
  // The next visit, on bake p2. The page reports it (diskKeepOnly) before asking for the snapshot.
  const visit = serviceWorker(files, first.cache);
  await visit.disk.diskKeepOnly("p2");
  assert.ok(first.cache.has("https://v0id.test/unk/p1/snap/0"), "p1 stays while p2's snapshot isn't here");
  const r = await visit.get("next-p2.snap.gz");
  assert.equal(r.headers.get("content-length"), String(neu.length));
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), neu, "p2, byte for byte");
  assert.ok(visit.fetched.includes("/unk/p2/snap-from/p1"), "the patch was downloaded");
  assert.ok(!visit.fetched.some((p) => p.startsWith("/unk/p2/snap/")), "p2's parts were not");
  assert.ok(first.cache.has("https://v0id.test/unk/p2/snap-raw/0"), "kept unpacked");
  assert.ok(![...first.cache.keys()].some((k) => k.includes("/unk/p1/")), "p1's pieces are gone once p2's snapshot is here");
  // A later restore reads it as it is: nothing downloaded.
  const again = serviceWorker(files, first.cache);
  assert.deepEqual(new Uint8Array(await (await again.get("next-p2.snap.gz")).arrayBuffer()), neu);
  assert.ok(!again.fetched.some((p) => p.includes("/snap")), "no download");
});

test("a first visit to a bake with a patch downloads its parts as before", async () => {
  const { files, neu } = patchedSites();
  const sw = serviceWorker(files);
  assert.deepEqual(new Uint8Array(await (await sw.get("next-p2.snap.gz")).arrayBuffer()), neu);
  assert.ok(sw.fetched.includes("/unk/p2/snap/0") && !sw.fetched.includes("/unk/p2/snap-from/p1"));
});
