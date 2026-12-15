// The Linux disk's pieces without a browser: public/disk-sw.js and worker/disk.ts against
// in-memory fakes of fetch and Cache Storage, with 4 KiB blocks instead of 4 MiB ones.
// Checks zstd pieces are unpacked once and kept unpacked, and old gzip caches still read.
//   node --test scripts/disk-pieces.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { constants, gzipSync, zstdCompressSync } from "node:zlib";

const root = new URL("..", import.meta.url);
const zstd = (b) => zstdCompressSync(b, { params: { [constants.ZSTD_c_compressionLevel]: 3 } });
const BLOCK = 4096, PART = 6000, V = "t1";
const block = (seed) => Uint8Array.from({ length: BLOCK }, (_, i) => (i * seed) & 0xff);
const snapRaw = Uint8Array.from({ length: 2 * PART + 1234 }, (_, i) => (i * 7) & 0xff);
const index = (encoding) => ({
  version: V, data: `data-${V}.img`, distro: "alpine.erofs", snapshot: `next-${V}.snap.gz`,
  size: 4 * BLOCK, block: BLOCK, blocks: [0, 2], encoding, part: PART, parts: 3, snapshotSize: snapRaw.length, snapEncoding: encoding,
});
/** The site's files for a bake packed with `encoding`. */
function site(encoding) {
  const pack = encoding === "zstd" ? zstd : encoding === "gzip" ? (b) => gzipSync(b) : (b) => b;
  const files = new Map([[`/unk/${V}/index.json`, Buffer.from(JSON.stringify(index(encoding)))], [`/unk/${V}/blocks/0`, pack(block(3))], [`/unk/${V}/blocks/2`, pack(block(5))]]);
  for (let i = 0; i < 3; i++) files.set(`/unk/${V}/snap/${i}`, pack(snapRaw.subarray(i * PART, (i + 1) * PART)));
  return files;
}

/** disk-sw.js in a fresh context; `files` is the network, `cache` what Cache Storage already holds. */
function serviceWorker(files, cache = new Map()) {
  const fetched = [];
  const fzstd = {};
  runInNewContext(readFileSync(new URL("node_modules/fzstd/umd/index.js", root), "utf8"), { self: fzstd });
  let decodes = 0;
  const counted = { decompress: (...a) => { decodes++; return fzstd.fzstd.decompress(...a); } };
  const self = { location: { origin: "https://v0id.test" }, fzstd: counted, addEventListener: () => {} };
  const ctx = {
    self, URL, Response, Blob, ReadableStream, DecompressionStream, TextDecoder, Uint8Array, Promise, Map, Set, Math, Number, Date, JSON, Array, Error,
    setTimeout,
    // /download-sw.js is src/download/core.js; it defines globalThis.noveoDownload, which a Service Worker reads as self's.
    importScripts: (...names) => { if (names.includes("/download-sw.js")) { runInNewContext(readFileSync(new URL("src/download/core.js", root), "utf8"), ctx); self.noveoDownload = ctx.noveoDownload; } },
    fetch: async (u) => {
      const path = new URL(typeof u === "string" ? u : u.url, self.location.origin).pathname;
      fetched.push(path);
      const body = files.get(path);
      return body ? new Response(body) : new Response("no", { status: 404 });
    },
    caches: { open: async () => ({
      match: async (u) => { const r = cache.get(u); return r ? new Response(r.body, { headers: r.headers }) : undefined; },
      put: async (u, r) => { cache.set(u, { body: new Uint8Array(await r.arrayBuffer()), headers: Object.fromEntries(r.headers) }); },
    }) },
  };
  runInNewContext(readFileSync(new URL("public/disk-sw.js", root), "utf8"), ctx);
  const get = (name, range) => self.diskFetch(new Request(`https://v0id.test/unk/${name}`, { headers: range ? { range } : {} }), new URL(`https://v0id.test/unk/${name}`));
  return { get, fetched, cache, decodes: () => decodes };
}

const expectData = () => { const d = new Uint8Array(4 * BLOCK); d.set(block(3), 0); d.set(block(5), 2 * BLOCK); return d; };

test("the Service Worker stitches zstd blocks, with zeros for empty ones", async () => {
  const sw = serviceWorker(site("zstd"));
  const r = await sw.get(`data-${V}.img`, `bytes=0-${4 * BLOCK - 1}`);
  assert.equal(r.status, 206);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), expectData());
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
