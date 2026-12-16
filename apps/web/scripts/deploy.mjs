#!/usr/bin/env node
// Builds and deploys Noveo, one build at a time. Several agents share this checkout and its
// dist/: a build that starts while another build or a deploy's upload reads dist/ empties it
// under them. So:
//   1. take .build.lock (wait while another build holds it; a lock whose process is gone is stale),
//   2. vite build + scripts/stage-assets.mjs into dist/, and for a deploy scripts/keep-assets.mjs
//      (the live site's hashed files that this build renamed, so open tabs keep loading theirs),
//   3. clone dist/ to .deploy/<time>/ (copy-on-write on APFS) and let the lock go,
//   4. upload from the clone, so later builds can't touch what is uploading: first the large
//      files to the asset host (scripts/upload-assets.mjs: the disk's pieces, the packed CLIs,
//      the big Wasm, into R2 behind assets.noveo.dev; src/assetHost.ts), then the Worker. A
//      page of the new version never names a file the asset host doesn't have yet.
// The upload happens in two steps (shipVersion below). `wrangler deploy` would send all traffic to
// the new version the moment its files are uploaded, but Workers Static Assets can answer a newly
// uploaded file with an empty 500 for minutes after that: the new page loads, its new chunks
// don't, and the app shows its error page. So the version is uploaded without traffic
// (`wrangler versions upload`), its new files are read through its preview URL until every one
// loads, and only then does it get the traffic (`wrangler versions deploy`) and the crons.
// Even then the new version takes a minute or so to reach every edge, and a page from it can ask
// an edge still on the old version for one of its new chunks. So those new files go to the asset
// host first (site/…), and the old version's Worker answers a file it lacks from there
// (worker/siteFiles.ts): the app no longer fails to load right after a deploy.
//
// Deploys from every checkout of this repo (the agents' worktrees too) take turns:
// noveo-deploy.lock in the shared git directory is held from the "is origin/main in HEAD"
// check to the end of the upload, so two deploys never upload at once.
// The WordPress host (apps/wp-host, wp.noveo.dev) is built beside it under the same lock and
// deployed after it, from the same clone; the Noveo Connect plugin's zip goes into public/wp/.
//
//   node scripts/deploy.mjs              # pnpm deploy: build, then deploy (CLOUDFLARE_API_TOKEN, or a wrangler login, with Workers and R2 edit)
//   node scripts/deploy.mjs --no-deploy  # pnpm build: build under the lock only
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mirrorSiteFiles } from "./upload-assets.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)); // apps/web
const repo = fileURLToPath(new URL("../../..", import.meta.url));
const LOCK = join(root, ".build.lock");
const deploy = !process.argv.includes("--no-deploy");
const SITE = "https://noveo.dev";
// A token or login that reaches several accounts leaves some wrangler commands (R2's among them)
// unable to pick one; every wrangler run below gets wrangler.jsonc's account.
process.env.CLOUDFLARE_ACCOUNT_ID ??= /"account_id"\s*:\s*"([0-9a-f]{32})"/.exec(readFileSync(join(root, "wrangler.jsonc"), "utf8"))?.[1];
/** One per repo, whichever worktree deploys: git's common directory is shared by them all. */
const DEPLOY_LOCK = join(resolve(root, execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim()), "noveo-deploy.lock");

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/** Takes `file` (waits while a live process holds it; a lock whose process is gone is stale). */
async function lock(file, what) {
  let said = false;
  for (;;) {
    try {
      const fd = openSync(file, "wx");
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), deploy, root }));
      closeSync(fd);
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let holder = null;
      try { holder = JSON.parse(readFileSync(file, "utf8")); } catch {}
      if (holder && !alive(holder.pid)) { rmSync(file, { force: true }); continue; }
      if (!said) { console.log(`waiting for the ${what} that holds ${file} (pid ${holder?.pid ?? "?"}, since ${holder?.at ?? "?"}${holder?.root ? `, in ${holder.root}` : ""})`); said = true; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
const held = new Set();
const take = async (file, what) => { await lock(file, what); held.add(file); };
const release = (file) => { rmSync(file, { force: true }); held.delete(file); };
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { for (const f of held) rmSync(f, { force: true }); process.exit(130); });

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
};

// Several checkouts deploy the same site, and the last upload wins: a checkout without
// origin/main's latest commits would roll the live site back. So a deploy first checks that
// origin/main is in HEAD (NOVEO_DEPLOY_STALE=1 skips this, for a deliberate rollback).
if (deploy) await take(DEPLOY_LOCK, "deploy");
if (deploy && process.env.NOVEO_DEPLOY_STALE !== "1") {
  execFileSync("git", ["fetch", "-q", "origin", "main"], { cwd: root, stdio: "inherit" });
  const missing = execFileSync("git", ["rev-list", "--count", "HEAD..origin/main"], { cwd: root, encoding: "utf8" }).trim();
  if (missing !== "0") {
    console.error(`origin/main has ${missing} commit(s) this checkout lacks: deploying would roll the live site back. Merge origin/main first.`);
    release(DEPLOY_LOCK);
    process.exit(1);
  }
  // The disk isn't in git: a checkout whose dist-disk/ lacks the live bake would put an older disk
  // back (the newest split there is the one staged, scripts/stage-assets.mjs). The query keeps a
  // cached copy of the manifest out of it.
  const live = await fetch(`https://noveo.dev/unk/disk.json?deploy=${Date.now()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let local = [];
  try { local = readdirSync(join(root, "dist-disk")).filter((v) => /^\d{8}T\d{6}$/.test(v)).sort(); } catch {}
  const newest = local.at(-1);
  if (live?.version && (!newest || newest < live.version)) {
    console.error(`noveo.dev runs disk ${live.version}, newer than this checkout's newest split (${newest ?? "none"}): deploying would put an older disk back. Bake (pnpm disk:bake && pnpm disk:split) or bring that split into dist-disk/ first.`);
    release(DEPLOY_LOCK);
    process.exit(1);
  }
}

await take(LOCK, "build");
let clone = null;
// What the live site serves now, so the new version's own new files can be told apart.
const before = deploy ? await fetch(`${SITE}/deploy-assets.json?deploy=${Date.now()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
try {
  run("node", ["scripts/build-wp-plugin.mjs"]);
  // The agent skills pinned in packages/guest/skills-lock.json, which the build bundles (src/skillsCatalog.ts).
  run("pnpm", ["skills:install"]);
  run("pnpm", ["exec", "vite", "build"]);
  run("node", ["scripts/stage-assets.mjs"]);
  run("pnpm", ["--filter", "@noveo/wp-host", "build"]);
  if (deploy) {
    run("node", ["scripts/keep-assets.mjs"]);
    clone = join(root, ".deploy", new Date().toISOString().replace(/[:.]/g, "-"));
    mkdirSync(clone, { recursive: true });
    try { execFileSync("cp", ["-cR", join(root, "dist"), clone]); } // APFS clone: instant, no extra space
    catch { cpSync(join(root, "dist"), join(clone, "dist"), { recursive: true }); }
    mkdirSync(join(clone, "wp-host"), { recursive: true });
    try { execFileSync("cp", ["-cR", join(repo, "apps/wp-host/dist"), join(clone, "wp-host")]); }
    catch { cpSync(join(repo, "apps/wp-host/dist"), join(clone, "wp-host/dist"), { recursive: true }); }
    cpSync(join(repo, "apps/wp-host/wrangler.jsonc"), join(clone, "wp-host/wrangler.jsonc"));
  }
} finally {
  release(LOCK);
}
if (clone) {
  try {
    run("node", ["scripts/upload-assets.mjs", "--dist", join(clone, "dist")]);
    await shipVersion(join(clone, "dist"));
    run("pnpm", ["exec", "wrangler", "deploy", "-c", join(clone, "wp-host/wrangler.jsonc")]);
  } finally {
    rmSync(clone, { recursive: true, force: true });
    release(DEPLOY_LOCK);
  }
} else if (deploy) release(DEPLOY_LOCK);

/** Upload without traffic, wait until the version's new files load, then give it the traffic. */
async function shipVersion(dist) {
  const config = join(dist, "server/wrangler.json");
  const r = spawnSync("pnpm", ["exec", "wrangler", "versions", "upload", "-c", config], { cwd: root, encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  process.stdout.write(r.stdout ?? "");
  if (r.status !== 0) throw new Error(`wrangler versions upload exited with ${r.status}`);
  const id = /Worker Version ID:\s*([0-9a-f-]{36})/.exec(r.stdout)?.[1];
  const preview = /Version Preview URL:\s*(https:\/\/\S+)/.exec(r.stdout)?.[1];
  if (!id || !preview) throw new Error("wrangler versions upload printed no version id or preview URL; nothing was deployed (preview_urls must stay on in wrangler.jsonc)");

  // This build's files (deploy-assets.json, scripts/keep-assets.mjs) that the live site didn't
  // serve before: the only ones that can still be on their way. And the page itself.
  const manifest = JSON.parse(readFileSync(join(dist, "client/deploy-assets.json"), "utf8"));
  const old = new Set(Object.keys(before?.files ?? {}));
  const fresh = ["/app", ...Object.entries(manifest.files).filter(([p, at]) => at === manifest.at && !old.has(p)).map(([p]) => p)];
  await mirrorSiteFiles(join(dist, "client"), fresh.filter((p) => p !== "/app"), root);
  console.log(`checking ${fresh.length} new files on ${preview} before it takes traffic`);
  let waiting = fresh;
  const deadline = Date.now() + 20 * 60_000;
  while (waiting.length) {
    const failed = [];
    const queue = [...waiting];
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const res = await fetch(preview + p, { cache: "no-store", signal: AbortSignal.timeout(30_000) }).catch(() => null);
        await res?.arrayBuffer().catch(() => {});
        if (!res?.ok) failed.push(p);
      }
    }));
    waiting = failed;
    if (!waiting.length) break;
    if (Date.now() > deadline) throw new Error(`version ${id} still can't serve ${waiting.length} new files (${waiting.slice(0, 3).join(", ")}…) after 20 minutes; it has no traffic, the live site is unchanged`);
    console.log(`${waiting.length} new files don't load yet (${waiting.slice(0, 3).join(", ")}${waiting.length > 3 ? "…" : ""}); trying again in 15 s`);
    await new Promise((res) => setTimeout(res, 15_000));
  }
  run("pnpm", ["exec", "wrangler", "versions", "deploy", `${id}@100%`, "--yes", "-c", config]);
  // Crons, routes and custom domains aren't part of a version: they go with `triggers deploy`.
  run("pnpm", ["exec", "wrangler", "triggers", "deploy", "-c", config]);
}
