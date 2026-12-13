#!/usr/bin/env node
// After stage-assets, before a deploy: carries the previous builds' hashed files into this one,
// so a tab opened before the deploy can still load its lazy chunks. Workers Static Assets serves
// only the files of the version that is live, and an old tab's next import() of a chunk the new
// build renamed would otherwise 404 (src/ui/staleBuild.ts is the last resort for that).
//
// Each deploy publishes /deploy-assets.json: every file under /_next/static/ and /assets/ it
// serves, with when it was last part of a build. The next deploy reads the live one, fetches
// from the live site each listed file it lacks and that left a build less than KEEP_DAYS ago,
// and lists them again with their old date. Names are content hashes, so an unchanged chunk keeps
// its name and costs nothing; wrangler uploads only files it hasn't seen.
//
//   node scripts/keep-assets.mjs        # run by scripts/deploy.mjs; NOVEO_SITE overrides the site
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const KEEP_DAYS = 3;
/** Workers Static Assets takes 20,000 files a version; leave room for the disk's pieces. */
const MAX_KEPT = 6000;
const SITE = process.env.NOVEO_SITE ?? "https://noveo.dev";
const MANIFEST = "deploy-assets.json";
const DIRS = ["_next/static", "assets"];

const root = fileURLToPath(new URL("..", import.meta.url));
const client = join(root, "dist/client");
if (!existsSync(client)) throw new Error("dist/client is missing: run `vite build` first");

function walk(dir, out) {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push("/" + relative(client, p).split(sep).join("/"));
  }
  return out;
}

const now = new Date().toISOString();
const current = new Set(DIRS.flatMap((d) => walk(join(client, d), [])));
const files = Object.fromEntries([...current].map((p) => [p, now]));

let previous = {};
try {
  const r = await fetch(`${SITE}/${MANIFEST}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (r.ok) previous = (await r.json()).files ?? {};
  else console.log(`keep-assets: no ${MANIFEST} on ${SITE} (${r.status}); nothing carried over`);
} catch (e) {
  console.log(`keep-assets: couldn't read ${SITE}/${MANIFEST} (${e.message}); nothing carried over`);
}

// A site deployed before this script has no manifest: find its files the way a tab does, from
// the page and then the chunks each one names.
if (!Object.keys(previous).length) previous = await crawl();
async function crawl() {
  const seen = new Set(), found = {};
  const refs = (text) => [...text.matchAll(/\/?(?:_next\/static|assets)\/[\w\-./]+?\.(?:js|mjs|css|wasm|woff2?|json|png|svg)/g)].map((m) => (m[0].startsWith("/") ? m[0] : "/" + m[0]));
  let next = [];
  try { next = refs(await (await fetch(SITE + "/", { signal: AbortSignal.timeout(15000) })).text()); } catch { return found; }
  for (let depth = 0; depth < 4 && next.length; depth++) {
    const level = [...new Set(next)].filter((p) => !seen.has(p) && !p.includes(".."));
    next = [];
    await Promise.all(level.map(async (p) => {
      seen.add(p);
      try {
        const r = await fetch(SITE + p, { signal: AbortSignal.timeout(30000) });
        if (!r.ok) return;
        found[p] = now;
        if (/\.(m?js|css)$/.test(p)) next.push(...refs(await r.text()));
      } catch {}
    }));
  }
  console.log(`keep-assets: found ${Object.keys(found).length} files by crawling ${SITE}`);
  return found;
}

const cutoff = Date.now() - KEEP_DAYS * 864e5;
const wanted = Object.entries(previous)
  .filter(([p, at]) => !current.has(p) && DIRS.some((d) => p.startsWith(`/${d}/`)) && !p.includes("..") && Date.parse(at) > cutoff)
  .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
  .slice(0, MAX_KEPT);

let kept = 0, gone = 0;
const queue = [...wanted];
async function worker() {
  for (let next; (next = queue.shift());) {
    const [p, at] = next;
    try {
      const r = await fetch(SITE + p, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) { gone++; continue; }
      const dst = join(client, ...p.slice(1).split("/"));
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, Buffer.from(await r.arrayBuffer()));
      files[p] = at;
      kept++;
    } catch { gone++; }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));

writeFileSync(join(client, MANIFEST), JSON.stringify({ at: now, files }));
console.log(`keep-assets: ${current.size} files in this build, ${kept} kept from earlier builds${gone ? `, ${gone} no longer on the site` : ""}`);
