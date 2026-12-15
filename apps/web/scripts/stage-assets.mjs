#!/usr/bin/env node
// After `vite build`: names the large files the build points at and writes `_headers`.
// Run by `pnpm build` (scripts/deploy.mjs); `wrangler deploy` then uploads dist/client (only files whose hash
// it has not seen, so an unchanged build costs little to redeploy).
//
// The large files aren't static assets any more: they live on the asset host (src/assetHost.ts,
// an R2 bucket behind the edge cache), and scripts/upload-assets.mjs puts them there from the
// list this writes, dist/large-files.json, before the Worker deploys. Nothing big is copied
// into dist/client.
// - dist-disk/<version>/ (scripts/split-disk.mjs) → unk/<version>/ on the asset host, for the
//   newest KEEP versions: the current one, and the previous one so a tab opened before the
//   deploy can still read the disk it booted. /unk/disk.json, the newest one's manifest, is a
//   static asset: it's what makes a page use a bake, and it goes live with the deploy.
// - dist-harness/<id>-<version>/ (scripts/pack-harness.mjs, run here when a version is missing)
//   → harness/<id>-<version>/ on the asset host, with /harness/index.json (a static asset)
//   listing them: the CLI harnesses, packed small, for the guest to download (src/harness/install.ts).
// - dist/large/ (vite-large-asset.ts: DuckDB's and ffmpeg's Wasm) → assets/ on the asset host.
// - `_headers`: the security headers on every asset and the cache policy by path
//   (worker/headers.ts), after vinext's own rules.
//
//   node scripts/stage-assets.mjs
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CACHE_RULES, NOINDEX_PATHS, ROBOTS_TAG, SECURITY_HEADERS } from "../worker/headers.ts";
import { CLIS } from "../src/harness/catalog.ts";
import { LARGE_DIR } from "../vite-large-asset.ts";
import { ASSET_ORIGIN } from "../src/assetHost.ts";
import { fetchPublishedPack } from "./published-packs.mjs";

const KEEP = 2;
const root = fileURLToPath(new URL("..", import.meta.url)); // apps/web
const repo = fileURLToPath(new URL("../../..", import.meta.url));
const client = join(root, "dist/client");
const disks = join(root, "dist-disk");
if (!existsSync(client)) throw new Error("dist/client is missing: run `vite build` first");
/** What scripts/upload-assets.mjs uploads: each folder's files under its prefix, paths relative to apps/web. */
const large = { folders: [] };

// 1. The disk.
// Only splits in the static layout (split-disk.mjs writes `parts`; older ones were for R2).
const split = (v) => { try { return Number.isInteger(JSON.parse(readFileSync(join(disks, v, "index.json"), "utf8")).parts); } catch { return false; } };
const versions = existsSync(disks) ? readdirSync(disks).filter(split).sort() : [];
if (!versions.length) throw new Error("no split disk in dist-disk/: run `node scripts/split-disk.mjs` (after `node scripts/bake-disk.mjs`)");
const keep = versions.slice(-KEEP);
// Builds before the asset host copied the pieces here.
rmSync(join(client, "unk"), { recursive: true, force: true });
mkdirSync(join(client, "unk"), { recursive: true });
for (const v of keep) large.folders.push({ prefix: `unk/${v}/`, dir: `dist-disk/${v}` });
cpSync(join(disks, keep.at(-1), "disk.json"), join(client, "unk", "disk.json"));

// 1b. The packed CLI harnesses: the catalog's versions only.
{
  const packs = join(root, "dist-harness");
  const want = Object.values(CLIS).filter((c) => c.pack).map((c) => `${c.id}-${c.version}`);
  // A version already on the asset host comes from there (./published-packs.mjs); only new ones are packed.
  mkdirSync(packs, { recursive: true });
  for (const n of want) {
    if (existsSync(join(packs, n, "index.json"))) continue;
    try {
      if (await fetchPublishedPack(ASSET_ORIGIN, n, packs)) console.log(`downloaded the published pack ${n} from ${ASSET_ORIGIN}`);
    } catch (e) {
      // Packed here instead; the upload stops the deploy if that copy differs from a published one.
      console.warn(`couldn't download the published pack ${n} (${e.message}); packing it here`);
    }
  }
  if (want.some((n) => !existsSync(join(packs, n, "index.json")))) {
    const r = spawnSync("node", ["scripts/pack-harness.mjs"], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) throw new Error("scripts/pack-harness.mjs failed");
  }
  const out = join(client, "harness");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const index = {};
  for (const n of want) {
    large.folders.push({ prefix: `harness/${n}/`, dir: `dist-harness/${n}` });
    const ix = JSON.parse(readFileSync(join(packs, n, "index.json"), "utf8"));
    index[ix.id] = { version: ix.version, base: `/harness/${n}/`, size: ix.size, unpacked: ix.unpacked, sha512: ix.sha512, parts: ix.parts, windowLog: ix.windowLog };
  }
  writeFileSync(join(out, "index.json"), JSON.stringify(index));
  console.log(`listed the packed harnesses (${want.join(", ")}) in dist/client/harness/index.json`);
}

// 1c. The big Wasm, named by content hash (vite-large-asset.ts).
if (existsSync(join(root, LARGE_DIR, "assets"))) large.folders.push({ prefix: "assets/", dir: `${LARGE_DIR}/assets` });
writeFileSync(join(root, "dist/large-files.json"), JSON.stringify(large, null, 2) + "\n");
console.log(`dist/large-files.json: ${large.folders.map((f) => f.prefix).join(", ")} for the asset host (scripts/upload-assets.mjs)`);

// 2. _headers (Workers Static Assets: https://developers.cloudflare.com/workers/static-assets/headers/).
// A header set by two matching rules is joined with a comma, so each Cache-Control rule
// after the first detaches the earlier value (`! Cache-Control`) before setting its own.
const file = join(client, "_headers");
const vinext = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
const lines = [
  "# Generated by scripts/stage-assets.mjs from worker/headers.ts.",
  "/*",
  ...Object.entries(SECURITY_HEADERS).map(([k, v]) => `  ${k}: ${v}`),
  "",
];
const own = new Set(CACHE_RULES.map(([p]) => p));
// vinext's rules, minus any path ours set (ours carry the same immutable policy).
const vinextRules = vinext.split(/\n(?=\S)/).filter((block) => block && !block.startsWith("#") && !own.has(block.split("\n")[0].trim()));
for (const block of vinextRules) lines.push(block, "");
for (const [path, value] of CACHE_RULES) lines.push(path, "  ! Cache-Control", `  Cache-Control: ${value}`, "");
// What search engines mustn't index (worker/headers.ts NOINDEX_PATHS).
for (const path of NOINDEX_PATHS) lines.push(path, `  X-Robots-Tag: ${ROBOTS_TAG}`, "");
writeFileSync(file, lines.join("\n"));

// 3. The Noveo Network extension (apps/extension) for installing by hand (NetworkRelayDialog):
// its Chrome and Firefox zips at fixed names under /extension/, built fresh from this checkout.
{
  const ext = join(repo, "apps/extension");
  const r = spawnSync("pnpm", ["--filter", "@noveo/extension", "zip"], { cwd: root, stdio: "pipe", encoding: "utf8" });
  if (r.status !== 0) throw new Error(`the extension did not build:\n${r.stdout}${r.stderr}`);
  const out = join(ext, ".output");
  const zips = readdirSync(out).filter((f) => f.endsWith(".zip"));
  // The newest build of each, in case an older name is still lying in .output.
  const pick = (b) => zips.filter((f) => f.endsWith(`-${b}.zip`)).sort((x, y) => statSync(join(out, y)).mtimeMs - statSync(join(out, x)).mtimeMs)[0];
  mkdirSync(join(client, "extension"), { recursive: true });
  for (const b of ["chrome", "firefox"]) {
    const f = pick(b);
    if (!f) throw new Error(`no ${b} zip in ${out}`);
    cpSync(join(out, f), join(client, "extension", `noveo-network-${b}.zip`));
  }
  // The one-line installer the dialog offers: curl -fsSL <site>/extension/install.sh | sh
  cpSync(join(ext, "install.sh"), join(client, "extension", "install.sh"));
  // The latest version, which a hand-installed copy checks to say when to run the installer again
  // (apps/extension/lib/updates.ts).
  const { version } = JSON.parse(readFileSync(join(ext, "package.json"), "utf8"));
  writeFileSync(join(client, "extension", "version.json"), JSON.stringify({ version }));
  console.log(`staged the extension's zips (${zips.filter((f) => !f.includes("sources")).join(", ")}) into dist/client/extension`);
}

// .assetsignore: ship everything in dist/client.
rmSync(join(client, ".assetsignore"), { force: true });

const listed = readdirSync(client, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
const tooBig = listed.map((e) => join(e.parentPath, e.name)).filter((f) => statSync(f).size > 25 * 2 ** 20);
if (tooBig.length) throw new Error(`over Workers Static Assets' 25 MiB: ${tooBig.join(", ")}. Import it with ?large (vite-large-asset.ts) so it goes to the asset host.`);
console.log(`disk ${keep.join(", ")} for the asset host; ${listed.length} asset files in all (Workers Static Assets allows 20,000 per version on the Free plan)`);
