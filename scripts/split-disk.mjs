#!/usr/bin/env node
// Splits a baked disk (public/unk, scripts/bake-disk.mjs) into files Workers Static Assets
// can hold: no file over 25 MiB, all of them immutable under a versioned path.
//
//   node scripts/split-disk.mjs              # public/unk → dist-disk/<version>/
//   then: pnpm deploy; node scripts/trace-boot.mjs; pnpm deploy   # boot.json: what the Service Worker downloads first
//
// dist-disk/<version>/
//   index.json       { version, data, distro, snapshot, size, block, blocks[], part, parts, snapshotSize }
//   disk.json        the manifest the page reads (/unk/disk.json), as baked
//   blocks/<n>       block n (4 MiB) of the 4 GiB sparse data disk, gzipped (index.encoding);
//                    empty blocks are left out. Gzip because browsers and workerd unpack it natively
//                    (DecompressionStream); it takes the disk from ~840 MiB to ~260 MiB.
//   <distro>         alpine.erofs, whole (a few MB)
//   snap/<i>         the memory snapshot (next-*.snap.gz) in parts of at most 20 MiB
//
// The page still asks for /unk/<data>, /unk/<distro> and /unk/<snapshot>: the Service Worker
// (public/preview-sw.js) answers those from these files, and the Worker (worker/disk.ts)
// does the same when no Service Worker is in control. scripts/stage-assets.mjs puts them
// into the build.
import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const SRC = fileURLToPath(new URL("../public/unk/", import.meta.url));
const manifest = JSON.parse(readFileSync(SRC + "disk.json", "utf8"));
const OUT = fileURLToPath(new URL(`../dist-disk/${manifest.version}/`, import.meta.url));
const BLOCK = 4 * 2 ** 20;
const PART = 20 * 2 ** 20; // under Workers Static Assets' 25 MiB per file

/** Writes the `chunk`-sized pieces of `file` to `dir/<n>` (skipping all-zero ones unless keepEmpty; gzipped if gzip). */
function split(file, dir, chunk, keepEmpty, gzip = false) {
  mkdirSync(dir, { recursive: true });
  const size = statSync(file).size;
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(chunk);
  const kept = [];
  for (let n = 0, off = 0; off < size; n++, off += chunk) {
    const len = readSync(fd, buf, 0, Math.min(chunk, size - off), off);
    const piece = buf.subarray(0, len);
    if (!keepEmpty && !piece.some((b) => b !== 0)) continue;
    writeFileSync(`${dir}${n}`, gzip ? gzipSync(piece, { level: 9 }) : piece);
    kept.push(n);
  }
  closeSync(fd);
  return { size, kept };
}

rmSync(OUT, { recursive: true, force: true });
const data = split(SRC + manifest.data, OUT + "blocks/", BLOCK, false, true);
copyFileSync(SRC + manifest.distro, OUT + manifest.distro);
const snapshot = manifest.snapshot?.file;
const snap = snapshot ? split(SRC + snapshot, OUT + "snap/", PART, true) : null;
const parts = snap?.kept.length ?? 0;
const index = { version: manifest.version, data: manifest.data, distro: manifest.distro, snapshot, size: data.size, block: BLOCK, blocks: data.kept, encoding: "gzip", part: PART, parts, snapshotSize: snap?.size ?? 0 };
writeFileSync(OUT + "index.json", JSON.stringify(index) + "\n");
writeFileSync(OUT + "disk.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`${data.kept.length} of ${Math.ceil(data.size / BLOCK)} blocks kept (${((data.kept.length * BLOCK) / 2 ** 20).toFixed(0)} MiB), snapshot in ${parts} parts → ${OUT}`);
