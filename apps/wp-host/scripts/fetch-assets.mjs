#!/usr/bin/env node
// The WordPress files the host serves next to its page (public/wp/, not in git):
//   - wordpress.zip: a pinned WordPress release, checked against wordpress.org's SHA-1, with
//     the bundled extras a new site doesn't need (older default themes, Akismet, Hello Dolly)
//     taken out. wordpress.org's downloads don't allow CORS, so the host can't fetch them itself.
//     Cloudflare serves files up to 25 MiB: a bigger zip is cut into parts (wordpress.json lists
//     them) and the worker joins them.
//   - sqlite-database-integration.zip: the database driver, pinned too.
//   - adminer.php: Adminer, the database viewer (src/adminer.ts), checked against the SHA-256
//     GitHub publishes for the release.
// Already there at the pinned versions: nothing is fetched.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, zipSync } from "fflate";

// At least two weeks old when pinned (AGENTS.md): WordPress 7.1.5 came out 2026-11-18, the
// SQLite driver 3.1.3 on 2026-11-03.
const WORDPRESS = "7.1.5";
const SQLITE = "3.1.3";
// Adminer 6.3.1 came out 2026-11-20.
const ADMINER = "6.3.1";
const ADMINER_SHA256 = "edf3afcf58db7d8b41edff76ec1664de7a20fa1878cab3d05357724283bf6216";
const KEEP_THEME = "twentytwentyfive";
const PART = 24 * 2 ** 20;

const out = fileURLToPath(new URL("../public/wp/", import.meta.url));
mkdirSync(out, { recursive: true });
const manifestPath = join(out, "wordpress.json");

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

function current() {
  try {
    const m = JSON.parse(readFileSync(manifestPath, "utf8"));
    return m.wordpress === WORDPRESS && m.sqlite === SQLITE && m.adminer === ADMINER && m.parts.every((p) => existsSync(join(out, p))) && existsSync(join(out, "sqlite-database-integration.zip")) && existsSync(join(out, "adminer.php"));
  } catch {
    return false;
  }
}

if (current()) {
  console.log(`wp assets: WordPress ${WORDPRESS}, SQLite ${SQLITE} and Adminer ${ADMINER} already in public/wp`);
  process.exit(0);
}

console.log(`wp assets: fetching WordPress ${WORDPRESS}`);
const zipUrl = `https://downloads.wordpress.org/release/wordpress-${WORDPRESS}.zip`;
const [zip, sha1] = await Promise.all([get(zipUrl), get(`${zipUrl}.sha1`).then((b) => new TextDecoder().decode(b).trim())]);
const actual = createHash("sha1").update(zip).digest("hex");
if (actual !== sha1) throw new Error(`WordPress ${WORDPRESS}: SHA-1 ${actual}, wordpress.org says ${sha1}`);

const files = unzipSync(zip);
const kept = {};
for (const [name, data] of Object.entries(files)) {
  if (name.endsWith("/")) continue;
  const m = name.match(/^wordpress\/wp-content\/themes\/([^/]+)\//);
  if (m && m[1] !== KEEP_THEME) continue;
  if (name.startsWith("wordpress/wp-content/plugins/akismet/") || name === "wordpress/wp-content/plugins/hello.php") continue;
  kept[name] = [data, { level: 9 }];
}
const slim = zipSync(kept);
for (const f of readdirSync(out)) if (f.startsWith("wordpress")) rmSync(join(out, f));
const parts = [];
for (let i = 0, n = 0; i < slim.length; i += PART, n++) {
  const name = `wordpress-${WORDPRESS}.${n}.part`;
  writeFileSync(join(out, name), slim.subarray(i, i + PART));
  parts.push(name);
}

console.log(`wp assets: fetching the SQLite driver ${SQLITE}`);
writeFileSync(join(out, "sqlite-database-integration.zip"), await get(`https://downloads.wordpress.org/plugin/sqlite-database-integration.${SQLITE}.zip`));

console.log(`wp assets: fetching Adminer ${ADMINER}`);
const adminer = await get(`https://github.com/vrana/adminer/releases/download/v${ADMINER}/adminer-${ADMINER}-en.php`);
const adminerSha = createHash("sha256").update(adminer).digest("hex");
if (adminerSha !== ADMINER_SHA256) throw new Error(`Adminer ${ADMINER}: SHA-256 ${adminerSha}, expected ${ADMINER_SHA256}`);
writeFileSync(join(out, "adminer.php"), adminer);

writeFileSync(manifestPath, JSON.stringify({ wordpress: WORDPRESS, sqlite: SQLITE, adminer: ADMINER, files: Object.keys(kept).length, bytes: slim.length, parts }, null, 2) + "\n");
console.log(`wp assets: WordPress ${(slim.length / 2 ** 20).toFixed(1)} MiB in ${parts.length} part(s), ${Object.keys(kept).length} files`);
