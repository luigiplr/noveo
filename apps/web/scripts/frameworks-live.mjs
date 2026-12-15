#!/usr/bin/env node
// Runs each framework starter (src/frameworkFiles.ts) the way Noveo's Linux does, and checks the
// preview answers. It is not part of `pnpm test`: it installs from npm and starts real dev
// servers. Run it after changing a starter, a dev command, the guest's Bun or how dev servers
// start (src/linux.ts, src/frameworks.ts).
//
//   pnpm frameworks:live                 # every kind, one at a time
//   pnpm frameworks:live vite astro      # just these
//
// Each kind runs in a fresh arm64 Alpine container (the guest is aarch64 Alpine, with no Node):
// the guest's pinned Bun at its path on the disk (packages/guest/bun/version.json), the starter
// at /home/user/app, `bun install`, then the kind's own dev command from src/frameworks.ts,
// unchanged. It passes when /preview answers 200 with HTML and every script the page loads answers 200 (so
// the bundler compiles for real), and fails with the server's log.
// It runs natively, not emulated, so it checks that things work on Bun, not how fast they are in
// the tab. Needs Docker (or OrbStack); two CPUs and 2 GB per container, like the tab's Linux.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FRAMEWORKS } from "../src/frameworks.ts";
import { STARTERS } from "../src/frameworkFiles.ts";

const BUN = JSON.parse(readFileSync(fileURLToPath(new URL("../../../packages/guest/bun/version.json", import.meta.url)), "utf8"));
const CACHE = fileURLToPath(new URL("../node_modules/.cache/frameworks-live/", import.meta.url));
const IMAGE = "alpine:3.22";
const WAIT_S = 240;

const asked = process.argv.slice(2);
const unknown = asked.filter((k) => !(k in FRAMEWORKS));
if (unknown.length) { console.error(`Unknown kinds: ${unknown.join(", ")}. Kinds: ${Object.keys(FRAMEWORKS).join(", ")}`); process.exit(2); }
const kinds = asked.length ? asked : Object.keys(FRAMEWORKS);
if (spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { stdio: "ignore" }).status !== 0) { console.error("Docker isn't running."); process.exit(2); }
mkdirSync(CACHE, { recursive: true });

// In the container, as root: Bun where the disk has it (checked against its SHA-256 once, then
// kept in the cache) and a user like the guest's; then run.sh as that user.
const SETUP = `set -e
apk add -q --no-cache libstdc++ libgcc curl >/dev/null
zip=/cache/bun-${BUN.version}-linux-aarch64-musl.zip
if ! echo '${BUN.sha256}  '"$zip" | sha256sum -c -s 2>/dev/null; then
  curl -sSfL -o "$zip.part" https://github.com/oven-sh/bun/releases/download/bun-v${BUN.version}/bun-linux-aarch64-musl.zip
  echo '${BUN.sha256}  '"$zip.part" | sha256sum -c -s && mv "$zip.part" "$zip"
fi
adduser -D -u 1000 user 2>/dev/null || true
mkdir -p /home/user/.local/share/bun /home/user/.local/bin
cd /tmp && unzip -oq "$zip" && mv bun-linux-aarch64-musl/bun /home/user/.local/share/bun/bun
ln -sf /home/user/.local/share/bun/bun /home/user/.local/bin/bun
chown -R user /home/user
exec su user -s /bin/sh /noveo/run.sh
`;

// As the user: install, start the kind's dev command as is, wait for /preview, then fetch every
// script the page loads, so the bundler compiles for real (Vite's modules, Metro's bundle).
const RUN = (dev) => `set -e
export PATH=$HOME/.local/bin:$PATH
cd /home/user/app
t0=$(date +%s)
bun install >/tmp/install.log 2>&1 || { tail -20 /tmp/install.log; exit 3; }
echo "installed in $(( $(date +%s) - t0 )) s"
t1=$(date +%s)
(setsid nohup ${dev} >/tmp/dev.log 2>&1 &)
i=0
until code=$(curl -s -m 20 -o /tmp/page.html -w '%{http_code}' http://127.0.0.1:3000/preview/) && [ "$code" = 200 ] && grep -qi '<html' /tmp/page.html; do
  i=$((i + 1)); [ $i -gt ${WAIT_S} ] && { echo "no 200 with HTML after ${WAIT_S} s (last status \${code:-none})"; tail -30 /tmp/dev.log; exit 4; }
  sleep 1
done
echo "preview answered 200 in $(( $(date +%s) - t1 )) s ($(wc -c < /tmp/page.html) bytes)"
n=0
for url in $(bun /noveo/scripts.mjs /tmp/page.html); do
  t2=$(date +%s)
  code=$(curl -s -m 240 -o /tmp/script -w '%{http_code}' "$url") || code=none
  [ "$code" = 200 ] || { echo "script $url: $code"; tail -30 /tmp/dev.log; exit 5; }
  n=$((n + 1)); echo "script \${url#http://127.0.0.1:3000}: 200, $(wc -c < /tmp/script) bytes in $(( $(date +%s) - t2 )) s"
done
[ $n -gt 0 ] || { echo "the page loads no scripts"; exit 6; }
`;

// The page's own scripts, as URLs on the dev server: <script src>, <link rel="modulepreload">, and
// what an inline module script imports (SvelteKit and React Router start their app that way).
const SCRIPTS = `const html = await Bun.file(process.argv[2]).text();
const found = [
  ...[...html.matchAll(/<script\\b[^>]*\\bsrc="([^"]+)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/<link\\b[^>]*\\brel="modulepreload"[^>]*\\bhref="([^"]+)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/g)].flatMap((m) => [...m[1].matchAll(/(?:import\\(|from )\\s*["']([^"']+)["']/g)].map((i) => i[1])),
];
for (const src of new Set(found)) {
  const url = new URL(src.replaceAll("&amp;", "&"), "http://127.0.0.1:3000/preview/");
  if (url.host === "127.0.0.1:3000") console.log(url.href);
}
`;

const results = [];
for (const kind of kinds) {
  const f = FRAMEWORKS[kind];
  const dir = mkdtempSync(join(tmpdir(), `noveo-fw-${kind}-`));
  const own = mkdtempSync(join(tmpdir(), `noveo-fw-run-`));
  try {
    writeFileSync(join(own, "run.sh"), RUN(f.dev));
    writeFileSync(join(own, "scripts.mjs"), SCRIPTS);
    for (const [path, text] of Object.entries(STARTERS[kind]("Bun Check"))) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    console.log(`\n== ${f.label} (${kind})\n$ ${f.dev}`);
    const t = Date.now();
    const r = spawnSync("docker", ["run", "--rm", "--platform", "linux/arm64", "--cpus", "2", "--memory", "2g", "-v", `${dir}:/home/user/app`, "-v", `${CACHE}:/cache`, "-v", `${own}:/noveo:ro`, IMAGE, "sh", "-c", SETUP], { stdio: "inherit" });
    results.push({ kind, ok: r.status === 0, s: Math.round((Date.now() - t) / 1000) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(own, { recursive: true, force: true });
  }
}
console.log("\n" + results.map((r) => `${r.ok ? "ok  " : "FAIL"} ${r.kind} (${r.s} s)`).join("\n"));
process.exit(results.every((r) => r.ok) ? 0 : 1);
