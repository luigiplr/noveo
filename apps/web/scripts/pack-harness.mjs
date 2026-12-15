#!/usr/bin/env node
// Packs the CLI harnesses (src/harness/catalog.ts, `pack`) for Noveo's asset host
// (src/assetHost.ts): from each npm tarball (checked against the catalog's SHA-512), only the
// files the CLI runs, as one tar compressed with zstd -19 and cut into 20 MiB parts, which the
// page downloads several at a time. Codex's npm
// package is 179 MB, mostly voice libraries a tab can't use; packed it's about 83 MB. Claude
// Code's native package is 176 MB with its own Bun and bytecode; bun-unpacker recovers its
// JavaScript and assets, and a tiny launcher runs them on that Bun with the app cut off
// (scripts/bun-runtime.mjs), about 72 MB packed.
//
//   node scripts/pack-harness.mjs     # dist-harness/<id>-<version>/{0,1,…,index.json}
//
// scripts/stage-assets.mjs runs this when a version is missing and lists the result in
// /harness/index.json; scripts/upload-assets.mjs puts it on the asset host under
// harness/<id>-<version>/, where it's immutable: a pack that changes needs a new version.
// The page or the guest unpacks it (src/harness/install.ts). Compressing takes minutes of one
// core: lowest priority.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir, setPriority } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { constants, zstdCompressSync } from "node:zlib";
import { BinaryReader, inspectContainer, processFile, readSlice, writeFile } from "bun-unpacker";
import { CLIS } from "../src/harness/catalog.ts";
import { cutBunRuntime } from "./bun-runtime.mjs";

setPriority(19);
const OUT = fileURLToPath(new URL("../dist-harness/", import.meta.url));
const PART = 20 * 2 ** 20;
/** The guest decodes with the same window (ZSTD_d_windowLogMax); 128 MiB fits in its memory. */
const WINDOW_LOG = 27;

/** Directory name and served path for a packed CLI. */
const packName = (c) => `${c.id}-${c.version}`;

/** The JavaScript and assets, not the executable's runtime or bytecode cache. */
function extractBun(binary, outputDir) {
  mkdirSync(outputDir);
  using reader = BinaryReader.open(binary);
  const container = inspectContainer(reader);
  for (const slice of container.slices) {
    const payload = readSlice(reader, container, slice);
    for (const file of payload.files) writeFile(reader, processFile(file, { outputDir, patchPaths: true }), { outputDir, includeBytecode: false });
  }
  // Newer AOT-only executables have no JavaScript to run on another Bun. Never ship an empty one.
  if (!statSync(join(outputDir, "cli")).size) throw new Error(`${binary} has no JavaScript entry point`);
}

function tar(args, cwd) {
  // macOS's bsdtar would add AppleDouble files and extended attributes busybox tar trips on.
  const mac = process.platform === "darwin" ? ["--no-xattrs", "--no-mac-metadata"] : [];
  const r = spawnSync("tar", [...mac, ...args], { cwd, env: { ...process.env, COPYFILE_DISABLE: "1" }, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`tar ${args.join(" ")}: ${String(r.stderr)}`);
  return r.stdout;
}

/** @param {string} url @param {string} sha512 */
async function fetchChecked(url, sha512) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (createHash("sha512").update(bytes).digest("hex") !== sha512) throw new Error(`${url} doesn't match the catalog's SHA-512`);
  return bytes;
}

for (const c of Object.values(CLIS).filter((x) => x.pack)) {
  const dir = join(OUT, packName(c));
  if (existsSync(join(dir, "index.json"))) continue;
  const t0 = Date.now();
  const tgz = await fetchChecked(c.tarball, c.sha512);
  const tmp = mkdtempSync(join(tmpdir(), "noveo-pack-"));
  try {
    writeFileSync(join(tmp, "pkg.tgz"), tgz);
    mkdirSync(join(tmp, "x"));
    tar(["-xzf", "../pkg.tgz", ...c.files], join(tmp, "x"));
    let root = join(tmp, "x");
    let files = [...c.files];
    if (c.extractBun) {
      const out = join(tmp, "unpacked");
      extractBun(join(root, "package/claude"), out);
      mkdirSync(join(out, "package"));
      copyFileSync(join(root, "package/LICENSE.md"), join(out, "package/LICENSE.md"));
      // Its own Bun, without the app compiled into it (scripts/bun-runtime.mjs): the JavaScript needs that build's native parts.
      cutBunRuntime(join(root, "package/claude"), join(out, "package/bun"));
      writeFileSync(join(out, "package/claude"), '#!/bin/sh\nd=$(dirname "$0")\nexec "$d/bun" "$d/../cli" "$@"\n', { mode: 0o755 });
      root = out;
      files = ["."];
    }
    for (const [i, extension] of (c.extensions ?? []).entries()) {
      const archive = join(tmp, `extension-${i}.tgz`);
      writeFileSync(archive, await fetchChecked(extension.tarball, extension.sha512));
      const output = join(root, extension.path);
      mkdirSync(output, { recursive: true });
      tar(["-xzf", archive, "-C", output, "--strip-components", "1"], tmp);
    }
    files.push(...(c.extensions ?? []).map((extension) => extension.path));
    const plain = tar(["--format=ustar", "-cf", "-", ...files], root);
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
