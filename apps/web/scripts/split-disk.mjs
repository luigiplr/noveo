#!/usr/bin/env node
// Splits a baked disk (public/unk, scripts/bake-disk.mjs) into pieces for the asset host
// (src/assetHost.ts, an R2 bucket behind the edge cache), all of them immutable under a
// versioned path. The sizes date from Workers Static Assets' 25 MiB limit, which no longer
// applies; they stay because the Service Worker downloads them several at a time and keeps
// them by piece, and visitors' caches hold pieces of these sizes.
//
//   node scripts/split-disk.mjs              # public/unk → dist-disk/<version>/
//   node scripts/split-disk.mjs --from <v>   # patch from these bakes (default: the one noveo.dev runs)
//   then: node scripts/trace-boot.mjs   # boot.json: what the Service Worker downloads first
//
// dist-disk/<version>/
//   index.json       { version, data, distro, snapshot, size, block, blocks[], part, parts, snapshotSize }
//   disk.json        the manifest the page reads (/unk/disk.json), as baked
//   blocks/<n>       block n (4 MiB) of the 4 GiB sparse data disk, each its own zstd frame
//                    (index.encoding); empty blocks are left out
//   <distro>         alpine.erofs, whole (a few MB)
//   snap/<i>         the memory snapshot, unpacked from next-*.snap.gz, compressed as one
//                    brotli stream and that cut into 20 MiB parts (index.snapEncoding "br-stream")
// zstd -19 ships about two thirds of what gzip -9 did (measured on the snapshot: 55 against
// 85 MiB). Browsers have no zstd DecompressionStream, so the Service Worker unpacks each
// piece once with fzstd and keeps it unpacked (sw/disk-sw.js); a later visit does no
// decoding at all. Compressing takes minutes of one core: this runs at the lowest priority.
//
// The snapshot is one stream, not a frame per part: a restore needs all of it anyway, and one
// stream finds the repeats across parts. Measured on a bake (2026-12-15, 295 MiB raw): zstd -19
// per part 50.5 MiB, brotli q11 as one stream 43.6 (13.8% less). brotli, not zstd, for the
// stream: zstd -22 --long=27 came close (44.3) but fzstd decodes such a stream wrong.
// brotli-dec-wasm decodes it in the Service Worker at about 400 MiB/s (sw/disk-sw.js), and the
// Worker sends it with Content-Encoding: br for the browser to decode (worker/disk.ts).
//
// snap-from/<v> is the snapshot as a patch from bake <v>'s (zstd --patch-from: that snapshot is
// the dictionary), for a browser that still has <v>'s: a returning visitor gets a new bake's
// snapshot in about a third of the bytes (measured 2026-12-15 between two bakes: 14.5 MiB
// against 43.4 for the whole stream). index.snapPatches lists them; sw/disk-sw.js uses one when
// it can. Making one needs the zstd CLI (Homebrew's or the system's) and <v>'s snapshot here:
// public/unk/next-<v>.snap.gz, or dist-disk/<v>/.
//
// The page still asks for /unk/<data>, /unk/<distro> and /unk/<snapshot>: the Service Worker
// (sw/disk-sw.js) answers those from these files, and the Worker (worker/disk.ts)
// does the same when no Service Worker is in control. scripts/stage-assets.mjs lists them for
// the deploy, and scripts/upload-assets.mjs puts them on the asset host under unk/<version>/.
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setPriority, tmpdir } from "node:os";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompressSync, constants, gunzipSync, zstdCompressSync, zstdDecompressSync } from "node:zlib";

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

/** Compresses `bytes` as one brotli stream (quality 11, the largest window browsers take) and writes it to `dir/<i>` in `chunk`-sized parts; returns the count. */
async function splitStream(bytes, dir, chunk) {
  mkdirSync(dir, { recursive: true });
  const packed = await promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
  let i = 0;
  for (let off = 0; off < packed.length; off += chunk) writeFileSync(`${dir}${i++}`, packed.subarray(off, off + chunk));
  return { parts: i, packed: packed.length };
}

/** Bake `v`'s snapshot, unpacked, from public/unk or dist-disk; null when neither has it. */
function snapshotOf(v) {
  const gz = SRC + `next-${v}.snap.gz`;
  if (existsSync(gz)) return gunzipSync(readFileSync(gz));
  const dir = fileURLToPath(new URL(`../dist-disk/${v}/`, import.meta.url));
  if (!existsSync(dir + "index.json")) return null;
  const ix = JSON.parse(readFileSync(dir + "index.json", "utf8"));
  const parts = Array.from({ length: ix.parts }, (_, i) => readFileSync(`${dir}snap/${i}`));
  if (ix.snapEncoding === "br-stream") return brotliDecompressSync(Buffer.concat(parts));
  if (ix.snapEncoding === "zstd") return Buffer.concat(parts.map((p) => zstdDecompressSync(p)));
  return null;
}

/** The bakes to patch from: --from's, else the one noveo.dev runs (a returning visitor has it). */
async function patchSources() {
  const i = process.argv.indexOf("--from");
  if (i > 0) return process.argv[i + 1].split(",").filter(Boolean);
  try { return [(await (await fetch("https://noveo.dev/unk/disk.json")).json()).version]; } catch { return []; }
}

/** Writes `raw` as a zstd patch from each source's snapshot to `dir/<v>`; returns { <v>: { size } }. */
function writePatches(raw, dir, sources) {
  const out = {};
  const zstd = spawnSync("zstd", ["--version"]).status === 0;
  if (!zstd) { if (sources.length) console.log("no zstd CLI: no patches"); return out; }
  const tmp = mkdtempSync(join(tmpdir(), "noveo-patch-"));
  try {
    writeFileSync(join(tmp, "new"), raw);
    for (const v of sources) {
      if (v === manifest.version) continue;
      const old = snapshotOf(v);
      if (!old) { console.log(`no snapshot of ${v} here: no patch from it`); continue; }
      writeFileSync(join(tmp, "old"), old);
      mkdirSync(dir, { recursive: true });
      // --long=30: matches as far back as the whole old snapshot. -T2: two threads, not all of them.
      const r = spawnSync("zstd", ["-q", "-19", "--long=30", "-T2", "-f", `--patch-from=${join(tmp, "old")}`, join(tmp, "new"), "-o", dir + v], { stdio: "inherit" });
      if (r.status !== 0) { console.log(`zstd failed on the patch from ${v}`); continue; }
      out[v] = { size: statSync(dir + v).size, from: old.length };
      console.log(`patch from ${v}: ${(out[v].size / 2 ** 20).toFixed(1)} MiB`);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return out;
}

rmSync(OUT, { recursive: true, force: true });
const data = splitBlocks(SRC + manifest.data, OUT + "blocks/", BLOCK);
copyFileSync(SRC + manifest.distro, OUT + manifest.distro);
const snapshot = manifest.snapshot?.file;
// The page sniffs the snapshot's first bytes and takes it as it comes (src/snapshot.ts), so
// the Service Worker can hand it over unpacked.
const raw = snapshot ? gunzipSync(readFileSync(SRC + snapshot)) : null;
const { parts, packed } = raw ? await splitStream(raw, OUT + "snap/", PART) : { parts: 0, packed: 0 };
const snapPatches = raw ? writePatches(raw, OUT + "snap-from/", await patchSources()) : {};
const index = { version: manifest.version, data: manifest.data, distro: manifest.distro, snapshot, size: data.size, block: BLOCK, blocks: data.kept, encoding: "zstd", part: PART, parts, snapshotSize: raw?.length ?? 0, snapEncoding: "br-stream", snapPacked: packed, ...(Object.keys(snapPatches).length ? { snapPatches } : {}) };
writeFileSync(OUT + "index.json", JSON.stringify(index) + "\n");
writeFileSync(OUT + "disk.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`${data.kept.length} of ${Math.ceil(data.size / BLOCK)} blocks kept (${((data.kept.length * BLOCK) / 2 ** 20).toFixed(0)} MiB), snapshot ${(packed / 2 ** 20).toFixed(1)} MiB in ${parts} parts → ${OUT}`);
