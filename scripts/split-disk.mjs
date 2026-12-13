#!/usr/bin/env node
// Splits the baked images for hosting: the data disk is a 4 GiB sparse file with ~0.4 GiB
// in it, so only its non-empty 4 MiB blocks are kept, as files named by block number, with
// an index. The Worker (worker/disk.ts) serves any byte range from them, zeros elsewhere.
//
//   node scripts/split-disk.mjs              # public/unk → dist-disk/<version>/
import { closeSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../public/unk/", import.meta.url));
const manifest = JSON.parse(readFileSync(SRC + "disk.json", "utf8"));
const OUT = fileURLToPath(new URL(`../dist-disk/${manifest.version}/`, import.meta.url));
const BLOCK = 4 * 2 ** 20;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT + "blocks", { recursive: true });
const img = SRC + manifest.data;
const size = statSync(img).size;
const fd = openSync(img, "r");
const buf = Buffer.alloc(BLOCK);
const blocks = [];
for (let n = 0, off = 0; off < size; n++, off += BLOCK) {
  const len = readSync(fd, buf, 0, Math.min(BLOCK, size - off), off);
  const chunk = buf.subarray(0, len);
  if (!chunk.some((b) => b !== 0)) continue;
  writeFileSync(`${OUT}blocks/${n}`, chunk);
  blocks.push(n);
}
closeSync(fd);
copyFileSync(SRC + manifest.distro, OUT + manifest.distro);
const index = { version: manifest.version, data: manifest.data, distro: manifest.distro, size, block: BLOCK, blocks };
writeFileSync(OUT + "index.json", JSON.stringify(index) + "\n");
writeFileSync(OUT + "disk.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`${blocks.length} of ${Math.ceil(size / BLOCK)} blocks kept (${((blocks.length * BLOCK) / 2 ** 20).toFixed(0)} MiB) → ${OUT}`);
