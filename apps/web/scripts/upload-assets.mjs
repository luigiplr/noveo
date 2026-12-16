#!/usr/bin/env node
// Uploads the large files a build points at to the asset host (src/assetHost.ts: the R2 bucket
// noveo-assets behind assets.noveo.dev, infra/assets.tf), before the Worker deploys, so a page
// never names an object that isn't there. scripts/deploy.mjs runs it; scripts/stage-assets.mjs
// writes the list, dist/large-files.json: folders, each uploaded under its prefix
// (unk/<version>/, harness/<id>-<version>/, assets/).
//
// Every key is immutable (a bake's version, a pack's version, a content hash), so a file already
// there is skipped. The check is a HEAD on the public host, whose ETag is the object's MD5 (one
// PUT each, never multipart): the same MD5 is the same file. A different one is refused when
// the folder is in use (its index.json is uploaded, see below): a live page may be reading those
// bytes. In a folder nobody uses yet (an upload cut short) it is simply uploaded again.
// A folder's index.json goes last, once everything else in it reads back, so a folder with an
// index is complete.
//
// The uploads are wrangler's (`wrangler r2 bulk put`, one call per content type, many files at a
// time), so they use the deploy's own Cloudflare credentials: CLOUDFLARE_API_TOKEN, or a wrangler
// login. The S3 API would need a second key pair for R2. Nothing here logs a credential.
//
// mirrorSiteFiles (scripts/deploy.mjs) also puts a deploy's new hashed files (/_next/static/…,
// /assets/…) under site/, before that version gets traffic. A new version reaches every edge over
// a minute or so, and meanwhile a page from it can ask an edge still on the old version for one of
// its new chunks: the old version's Worker answers that from here (worker/siteFiles.ts).
//
//   node scripts/upload-assets.mjs [--dist <dir>]   # dist/large-files.json; <dir>: the build to read dist/… from (a deploy's clone)
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_BUCKET, ASSET_ORIGIN } from "../src/assetHost.ts";

export const CACHE_CONTROL = "public, max-age=31536000, immutable";
const HEADS_AT_ONCE = 16;

/** The Content-Type an object is stored with: application/wasm matters (instantiateStreaming needs it). */
export function contentType(key) {
  if (key.endsWith(".wasm")) return "application/wasm";
  if (key.endsWith(".json")) return "application/json";
  if (key.endsWith(".js") || key.endsWith(".mjs")) return "text/javascript";
  if (key.endsWith(".css")) return "text/css";
  if (key.endsWith(".map")) return "application/json";
  if (key.endsWith(".woff2")) return "font/woff2";
  if (key.endsWith(".woff")) return "font/woff";
  if (key.endsWith(".svg")) return "image/svg+xml";
  if (key.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

/** An ETag as R2 sends it ("<md5>", maybe weak) → the MD5 alone. */
export const md5OfEtag = (etag) => etag?.replace(/^W\//, "").replace(/"/g, "").toLowerCase() || null;

/**
 * What to upload. `files`: [{ key, md5 }] (key: the object key, md5: hex); `remote(key)`: the
 * MD5 the asset host has for it, or null when there's none. Returns { upload, seal, skipped }:
 * `upload` before `seal` (each folder's index.json, which marks it complete). Throws on a file
 * in a folder that's in use (its index.json is there) that differs from what's uploaded.
 */
export async function planUpload(files, remote, parallel = HEADS_AT_ONCE) {
  const have = new Map();
  const queue = [...files];
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) have.set(f.key, await remote(f.key));
  }));
  const isIndex = (key) => key.endsWith("/index.json");
  const sealed = new Set(files.filter((f) => isIndex(f.key) && have.get(f.key)).map((f) => f.key.slice(0, -"index.json".length)));
  const inUse = (key) => [...sealed].some((p) => key.startsWith(p));
  const changed = [];
  const upload = [], seal = [];
  let skipped = 0;
  for (const f of files) {
    const there = have.get(f.key);
    if (there === f.md5) { skipped++; continue; }
    if (there && inUse(f.key)) { changed.push(f.key); continue; }
    (isIndex(f.key) ? seal : upload).push(f);
  }
  if (changed.length) {
    throw new Error(`${changed.length} file(s) on the asset host differ from this checkout's, in folders a live page may be reading (${changed.slice(0, 3).join(", ")}${changed.length > 3 ? "…" : ""}). Their keys are immutable: bring the uploaded copy into this checkout (from the one that uploaded it), or bake or pack a new version.`);
  }
  return { upload, seal, skipped };
}

/** Every file under `dir`, as [{ key: prefix + its path, file }]. */
export function folderFiles(prefix, dir) {
  const out = [];
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name.startsWith(".")) continue;
    const file = join(e.parentPath, e.name);
    out.push({ key: prefix + relative(dir, file).split(sep).join("/"), file });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : 1));
}

const md5File = (file) => new Promise((ok, fail) => {
  const h = createHash("md5");
  createReadStream(file).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", fail);
});

/** The MD5 the asset host has for `key`, or null. Throws when the host can't be reached at all. */
async function remoteMd5(key) {
  for (let attempt = 0; ; attempt++) {
    try {
      // identity: a compressed answer would carry a weak ETag that isn't the object's MD5.
      const r = await fetch(`${ASSET_ORIGIN}/${key}`, { method: "HEAD", headers: { "accept-encoding": "identity" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (r.status === 404) return null;
      if (r.ok) return md5OfEtag(r.headers.get("etag"));
      if (r.status < 500 && r.status !== 429) throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (attempt >= 3) throw new Error(`${ASSET_ORIGIN} didn't answer for ${key} (${e.message}). Is infra/assets.tf applied?`, { cause: e });
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

/** Uploads `files` with wrangler, one bulk call per content type. */
function put(files, root) {
  if (!files.length) return;
  const tmp = mkdtempSync(join(tmpdir(), "noveo-upload-"));
  try {
    const byType = Map.groupBy(files, (f) => contentType(f.key));
    for (const [type, group] of byType) {
      const list = join(tmp, "files.json");
      writeFileSync(list, JSON.stringify(group.map((f) => ({ key: f.key, file: f.file }))));
      const r = spawnSync("pnpm", ["exec", "wrangler", "r2", "bulk", "put", ASSET_BUCKET, "--remote", "--force", "--filename", list,
        "--content-type", type, "--cache-control", CACHE_CONTROL, "--concurrency", "8"], { cwd: root, stdio: "inherit" });
      if (r.status !== 0) throw new Error(`wrangler r2 bulk put exited with ${r.status}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Waits until every file reads back with its MD5 (the edge never caches a miss: infra/assets.tf). */
async function verify(files) {
  let waiting = files;
  for (let round = 0; waiting.length; round++) {
    const wrong = [];
    const queue = [...waiting];
    await Promise.all(Array.from({ length: HEADS_AT_ONCE }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) if ((await remoteMd5(f.key)) !== f.md5) wrong.push(f);
    }));
    waiting = wrong;
    if (!waiting.length) return;
    if (round >= 10) throw new Error(`${waiting.length} uploaded file(s) don't read back from ${ASSET_ORIGIN} (${waiting.slice(0, 3).map((f) => f.key).join(", ")}…)`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/** The asset host's key for a site path (/_next/static/x.js → site/_next/static/x.js): worker/siteFiles.ts reads the same. */
export const siteKey = (path) => "site" + path;

/** Uploads a deploy's site files (`paths`, under `client`, its dist/client) to the asset host under site/. */
export async function mirrorSiteFiles(client, paths, root) {
  const files = paths.map((p) => ({ key: siteKey(p), file: join(client, ...p.slice(1).split("/")) }));
  for (const f of files) f.md5 = await md5File(f.file);
  const { upload, skipped } = await planUpload(files, remoteMd5);
  console.log(`asset host: ${files.length} new site files, ${skipped} already there`);
  put(upload, root);
  await verify(upload);
}

async function main() {
  const root = fileURLToPath(new URL("..", import.meta.url)); // apps/web
  const at = process.argv.indexOf("--dist");
  const dist = at > 0 ? resolve(process.argv[at + 1]) : join(root, "dist");
  const listFile = join(dist, "large-files.json");
  if (!existsSync(listFile)) throw new Error(`${listFile} is missing: run the build (scripts/stage-assets.mjs) first`);
  const { folders } = JSON.parse(readFileSync(listFile, "utf8"));
  // dist/… comes from the build being deployed (a clone, maybe); dist-disk/ and dist-harness/ from this checkout.
  const where = (dir) => (dir === "dist" || dir.startsWith("dist/") ? join(dist, dir.slice("dist".length)) : join(root, dir));
  const files = folders.flatMap(({ prefix, dir }) => folderFiles(prefix, where(dir)));
  const bytes = files.reduce((n, f) => n + statSync(f.file).size, 0);
  console.log(`asset host: checking ${files.length} files (${(bytes / 2 ** 20).toFixed(0)} MiB) against ${ASSET_ORIGIN}`);
  for (const f of files) f.md5 = await md5File(f.file);
  const { upload, seal, skipped } = await planUpload(files, remoteMd5);
  console.log(`asset host: ${skipped} already there, ${upload.length + seal.length} to upload`);
  put(upload, root);
  await verify(upload);
  put(seal, root);
  await verify(seal);
  if (upload.length + seal.length) console.log(`asset host: uploaded ${upload.length + seal.length} files`);
}

if (import.meta.main) await main();
