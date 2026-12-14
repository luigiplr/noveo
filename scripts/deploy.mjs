#!/usr/bin/env node
// Builds and deploys Noveo, one build at a time. Several agents share this checkout and its
// dist/: a build that starts while another build or a deploy's upload reads dist/ empties it
// under them. So:
//   1. take .build.lock (wait while another build holds it; a lock whose process is gone is stale),
//   2. vite build + scripts/stage-assets.mjs into dist/, and for a deploy scripts/keep-assets.mjs
//      (the live site's hashed files that this build renamed, so open tabs keep loading theirs),
//   3. clone dist/ to .deploy/<time>/ (copy-on-write on APFS) and let the lock go,
//   4. `wrangler deploy` from the clone, so later builds can't touch what is uploading.
// The WordPress host (apps/wp-host, wp.noveo.dev) is built beside it under the same lock and
// deployed after it, from the same clone; the Noveo Connect plugin's zip goes into public/wp/.
//
//   node scripts/deploy.mjs              # pnpm deploy: build, then deploy (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
//   node scripts/deploy.mjs --no-deploy  # pnpm build: build under the lock only
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const LOCK = join(root, ".build.lock");
const deploy = !process.argv.includes("--no-deploy");

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

async function lock() {
  let said = false;
  for (;;) {
    try {
      const fd = openSync(LOCK, "wx");
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), deploy }));
      closeSync(fd);
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let holder = null;
      try { holder = JSON.parse(readFileSync(LOCK, "utf8")); } catch {}
      if (holder && !alive(holder.pid)) { rmSync(LOCK, { force: true }); continue; }
      if (!said) { console.log(`waiting for the build that holds .build.lock (pid ${holder?.pid ?? "?"}, since ${holder?.at ?? "?"})`); said = true; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
const unlock = () => rmSync(LOCK, { force: true });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { unlock(); process.exit(130); });

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
};

// Several checkouts deploy the same site, and the last upload wins: a checkout without
// origin/main's latest commits would roll the live site back. So a deploy first checks that
// origin/main is in HEAD (NOVEO_DEPLOY_STALE=1 skips this, for a deliberate rollback).
if (deploy && process.env.NOVEO_DEPLOY_STALE !== "1") {
  execFileSync("git", ["fetch", "-q", "origin", "main"], { cwd: root, stdio: "inherit" });
  const missing = execFileSync("git", ["rev-list", "--count", "HEAD..origin/main"], { cwd: root, encoding: "utf8" }).trim();
  if (missing !== "0") {
    console.error(`origin/main has ${missing} commit(s) this checkout lacks: deploying would roll the live site back. Merge origin/main first.`);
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
    process.exit(1);
  }
}

await lock();
let clone = null;
try {
  run("node", ["scripts/build-wp-plugin.mjs"]);
  // The agent skills pinned in guest/skills-lock.json, which the build bundles (src/skillsCatalog.ts).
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
    try { execFileSync("cp", ["-cR", join(root, "apps/wp-host/dist"), join(clone, "wp-host")]); }
    catch { cpSync(join(root, "apps/wp-host/dist"), join(clone, "wp-host/dist"), { recursive: true }); }
    cpSync(join(root, "apps/wp-host/wrangler.jsonc"), join(clone, "wp-host/wrangler.jsonc"));
  }
} finally {
  unlock();
}
if (clone) {
  try {
    run("pnpm", ["exec", "wrangler", "deploy", "-c", join(clone, "dist/server/wrangler.json")]);
    run("pnpm", ["exec", "wrangler", "deploy", "-c", join(clone, "wp-host/wrangler.jsonc")]);
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
}
