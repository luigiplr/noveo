#!/usr/bin/env node
// Splits a baked disk (public/unk, scripts/bake-disk.mjs) into pieces for the asset host
// (src/assetHost.ts, an R2 bucket behind the edge cache), all of them immutable under a
// versioned path. The sizes date from Workers Static Assets' 25 MiB limit, which no longer
// applies; they stay because the Service Worker downloads them several at a time and keeps
// them by piece, and visitors' caches hold pieces of these sizes.
//
//   node scripts/split-disk.mjs              # public/unk → dist-disk/<version>/
//   then: node scripts/trace-boot.mjs   # boot.json: what the Service Worker downloads first
//
// dist-disk/<version>/
//   index.json       { version, data, distro, snapshot, size, block, blocks[], part, parts, snapshotSize }
//   disk.json        the manifest the page reads (/unk/disk.json), as baked
//   blocks/<n>       block n (4 MiB) of the 4 GiB sparse data disk, each its own zstd frame
//                    (index.encoding); empty blocks are left out
//   <distro>         alpine.erofs, whole (a few MB)
//   snap/<i>         the memory snapshot, unpacked from next-*.snap.gz and cut into 20 MiB
//                    parts, each its own zstd frame (index.snapEncoding)
// zstd -19 ships about two thirds of what gzip -9 did (measured on the snapshot: 55 against
// 85 MiB). Browsers have no zstd DecompressionStream, so the Service Worker unpacks each
// piece once with fzstd and keeps it unpacked (sw/disk-sw.js); a later visit does no
// decoding at all. Compressing takes minutes of one core: this runs at the lowest priority.
//
// The page still asks for /unk/<data>, /unk/<distro> and /unk/<snapshot>: the Service Worker
// (sw/disk-sw.js) answers those from these files, and the Worker (worker/disk.ts)
// does the same when no Service Worker is in control. scripts/stage-assets.mjs lists them for
// the deploy, and scripts/upload-assets.mjs puts them on the asset host under unk/<version>/.
import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setPriority } from "node:os";
import { constants, gunzipSync, zstdCompressSync } from "node:zlib";

setPriority(19); // a deploy-time job: stay out of the way of everything else
const ZSTD = { params: { [constants.ZSTD_c_compressionLevel]: 19 } };
const zstd = (bytes) => zstdCompressSync(bytes, ZSTD);

const SRC = fileURLToPath(new URL("../public/unk/", import.meta.url));
const manifest = JSON.parse(readFileSync(SRC + "disk.json", "utf8"));
const OUT = fileURLToPath(new URL(`../dist-disk/${manifest.version}/`, import.meta.url));
const BLOCK = 4 * 2 ** 20;
const PART = 20 * 2 ** 20;

/** Writes the non-empty `chunk`-sized blocks of `file` to `dir/<n>`, each zstd-compressed. */
function splitBlocks(file, dir, chunk) {
  mkdirSync(dir, { recursive: true });
  const size = statSync(file).size;
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(chunk);
  const kept = [];
  for (let n = 0, off = 0; off < size; n++, off += chunk) {
    const len = readSync(fd, buf, 0, Math.min(chunk, size - off), off);
    const piece = buf.subarray(0, len);
    if (!piece.some((b) => b !== 0)) continue;
    writeFileSync(`${dir}${n}`, zstd(piece));
    kept.push(n);
  }
  closeSync(fd);
  return { size, kept };
}

/** Writes `bytes` to `dir/<i>` in `chunk`-sized parts, each zstd-compressed; returns the count. */
function splitParts(bytes, dir, chunk) {
  mkdirSync(dir, { recursive: true });
  let i = 0;
  for (let off = 0; off < bytes.length; off += chunk) writeFileSync(`${dir}${i++}`, zstd(bytes.subarray(off, off + chunk)));
  return i;
}

rmSync(OUT, { recursive: true, force: true });
const data = splitBlocks(SRC + manifest.data, OUT + "blocks/", BLOCK);
copyFileSync(SRC + manifest.distro, OUT + manifest.distro);
const snapshot = manifest.snapshot?.file;
// The page sniffs the snapshot's first bytes and takes it as it comes (src/snapshot.ts), so
// the Service Worker can hand it over unpacked.
const raw = snapshot ? gunzipSync(readFileSync(SRC + snapshot)) : null;
const parts = raw ? splitParts(raw, OUT + "snap/", PART) : 0;
const index = { version: manifest.version, data: manifest.data, distro: manifest.distro, snapshot, size: data.size, block: BLOCK, blocks: data.kept, encoding: "zstd", part: PART, parts, snapshotSize: raw?.length ?? 0, snapEncoding: "zstd" };
writeFileSync(OUT + "index.json", JSON.stringify(index) + "\n");
writeFileSync(OUT + "disk.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`${data.kept.length} of ${Math.ceil(data.size / BLOCK)} blocks kept (${((data.kept.length * BLOCK) / 2 ** 20).toFixed(0)} MiB), snapshot in ${parts} parts → ${OUT}`);
