#!/usr/bin/env node
// Packs the open-source CLI harnesses (src/harness/catalog.ts, `pack`) for Noveo's own static
// assets: from each npm tarball (checked against the catalog's SHA-512), only the files the CLI
// runs, as one tar compressed with zstd -19 and cut into parts Workers Static Assets can hold.
// Codex's npm package is 179 MB, mostly voice libraries a tab can't use; packed it's about 83 MB.
// Claude Code isn't packed: it isn't open source, and the guest takes it from npm as published.
//
//   node scripts/pack-harness.mjs     # dist-harness/<id>-<version>/{0,1,…,index.json}
//
// scripts/stage-assets.mjs runs this when a version is missing and serves the result under
// /harness/, listed in /harness/index.json; the guest unpacks it with Node's zstd
// (src/harness/install.ts). Compressing takes minutes of one core: lowest priority.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, setPriority } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { constants, zstdCompressSync } from "node:zlib";
import { CLIS } from "../src/harness/catalog.ts";

setPriority(19);
const OUT = fileURLToPath(new URL("../dist-harness/", import.meta.url));
const PART = 20 * 2 ** 20;
/** The guest decodes with the same window (ZSTD_d_windowLogMax); 128 MiB fits in its memory. */
const WINDOW_LOG = 27;

/** Directory name and served path for a packed CLI. */
const packName = (c) => `${c.id}-${c.version}`;

function tar(args, cwd) {
  // macOS's bsdtar would add AppleDouble files and extended attributes busybox tar trips on.
  const mac = process.platform === "darwin" ? ["--no-xattrs", "--no-mac-metadata"] : [];
  const r = spawnSync("tar", [...mac, ...args], { cwd, env: { ...process.env, COPYFILE_DISABLE: "1" }, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`tar ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

for (const c of Object.values(CLIS).filter((x) => x.pack)) {
  const dir = join(OUT, packName(c));
  if (existsSync(join(dir, "index.json"))) continue;
  const t0 = Date.now();
  const res = await fetch(c.tarball);
  if (!res.ok) throw new Error(`${c.tarball}: HTTP ${res.status}`);
  const tgz = Buffer.from(await res.arrayBuffer());
  if (createHash("sha512").update(tgz).digest("hex") !== c.sha512) throw new Error(`${c.tarball} doesn't match the catalog's SHA-512`);
  const tmp = mkdtempSync(join(tmpdir(), "noveo-pack-"));
  try {
    writeFileSync(join(tmp, "pkg.tgz"), tgz);
    mkdirSync(join(tmp, "x"));
    tar(["-xzf", "../pkg.tgz", ...c.files], join(tmp, "x"));
    const plain = tar(["--format=ustar", "-cf", "-", ...c.files], join(tmp, "x"));
    const packed = zstdCompressSync(plain, { params: { [constants.ZSTD_c_compressionLevel]: 19, [constants.ZSTD_c_windowLog]: WINDOW_LOG } });
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const parts = Math.ceil(packed.length / PART);
    for (let i = 0; i < parts; i++) writeFileSync(join(dir, String(i)), packed.subarray(i * PART, (i + 1) * PART));
    const index = { id: c.id, version: c.version, size: packed.length, unpacked: plain.length, sha512: createHash("sha512").update(packed).digest("hex"), parts, windowLog: WINDOW_LOG };
    writeFileSync(join(dir, "index.json"), JSON.stringify(index, null, 2));
    console.log(`packed ${c.name} ${c.version}: ${(tgz.length / 1e6).toFixed(0)} MB from npm → ${(packed.length / 1e6).toFixed(0)} MB in ${parts} parts (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
