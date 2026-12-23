#!/usr/bin/env node
// Records which disk pieces a first visit's boot reads, so the Service Worker can download
// them before the page asks (sw/disk-sw.js, "warming"). No browser: it serves this
// checkout's bake (public/unk) over HTTP with Range, as the site does, restores the bake's
// snapshot in Node's unkernel with an http data disk and distro, as a first visit does, loads
// /preview with its scripts and styles, and notes each range the guest reads. It writes
// dist-disk/<version>/boot.json: { version, pieces[], bytes }, the snapshot's parts first,
// then the distro and the data disk's blocks in first-read order.
//
//   node scripts/trace-boot.mjs     # after split-disk.mjs; the next deploy ships boot.json
import { createServer } from "node:http";
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { createKernel, decodeSnapshot, HttpBase } from "unkernel/node";

const UNK = fileURLToPath(new URL("../public/unk/", import.meta.url));
const manifest = JSON.parse(readFileSync(UNK + "disk.json", "utf8"));
const { version } = manifest;
const dir = fileURLToPath(new URL(`../dist-disk/${version}/`, import.meta.url));
if (!existsSync(dir + "index.json")) throw new Error(`dist-disk/${version} is missing: run split-disk.mjs first`);
const index = JSON.parse(readFileSync(dir + "index.json", "utf8"));
const kept = new Set(index.blocks.map(Number));

// The data disk's blocks in the order the guest first reads them.
const order = [];
const seen = new Set();
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1));
  const file = join(UNK, name);
  if (name.includes("/") || !existsSync(file)) return res.writeHead(404).end();
  const size = statSync(file).size;
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  const start = m ? Number(m[1]) : 0, end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (name === manifest.data) {
    for (let b = Math.floor(start / index.block); b <= Math.floor(end / index.block); b++) if (kept.has(b) && !seen.has(b)) { seen.add(b); order.push(b); }
  }
  const head = { "content-length": String(end - start + 1), "accept-ranges": "bytes" };
  if (req.method === "HEAD") return res.writeHead(200, { ...head, "content-length": String(size) }).end();
  res.writeHead(m ? 206 : 200, m ? { ...head, "content-range": `bytes ${start}-${end}/${size}` } : head);
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(end - start + 1);
  readSync(fd, buf, 0, buf.length, start);
  closeSync(fd);
  res.end(buf);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const snap = decodeSnapshot(new Uint8Array(gunzipSync(readFileSync(UNK + manifest.snapshot.file))));
// The bake had the image as a file; here it is the same bytes over HTTP, as in the tab
// (src/snapshot.ts gives the snapshot the HTTP disk's identity the same way).
const disk = snap.disks?.[1];
if (!disk) throw new Error("the snapshot has no data disk");
snap.disks[1] = { name: base + manifest.data, identity: `base ${(await HttpBase.open(base + manifest.data)).identity}`, gen: 0 };
const t0 = Date.now();
const vm = await createKernel({
  cpus: snap.cpus ?? manifest.snapshot.cpus,
  memoryMiB: manifest.snapshot.memoryMiB,
  jit: true,
  shm: true, // the snapshot's machine has it (scripts/bake-disk.mjs), as the tab's does
  distro: { kind: "http", url: base + manifest.distro, ...(manifest.distroSha256 ? { sha256: manifest.distroSha256 } : {}) },
  disks: [{ kind: "http", url: base + manifest.data }],
  net: { kind: "net", backend: { kind: "direct" } },
  restore: snap,
});
try {
  if ((await vm.exec("true")).exitCode !== 0) throw new Error("the restored machine did not answer");
  const page = `http://localhost:${manifest.port}/preview`;
  const html = await (await vm.fetch(page)).text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/preview\/_next\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))];
  for (const a of assets) await (await vm.fetch(`http://localhost:${manifest.port}${a}`)).arrayBuffer();
  console.log(`restored and loaded /preview (${assets.length} scripts and styles) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} finally {
  await vm.stop?.();
  server.close();
}

const at = `/unk/${version}/`;
const pieces = [
  ...Array.from({ length: index.parts }, (_, i) => `${at}snap/${i}`),
  `${at}${index.distro}`,
  ...order.map((b) => `${at}blocks/${b}`),
];
const bytes = pieces.reduce((n, u) => n + statSync(join(dir, u.slice(at.length))).size, 0);
writeFileSync(dir + "boot.json", JSON.stringify({ version, pieces, bytes }) + "\n");
console.log(`dist-disk/${version}/boot.json: ${pieces.length} pieces (${order.length} of ${kept.size} disk blocks), ${(bytes / 2 ** 20).toFixed(0)} MiB`);
process.exit(0);
