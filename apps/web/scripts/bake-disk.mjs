#!/usr/bin/env node
// Bakes the Linux disk the tab boots: Alpine (unkernel's release image) plus a data disk
// holding Node.js and the starter Next.js app with its node_modules, a warm Turbopack
// cache and Node's compile cache. Then it boots that disk once more the way the tab does,
// starts `next dev`, loads the page, and saves the running machine (an unkernel snapshot):
// a first visit restores it and has next dev up and warm in a second or two, instead of
// starting it (~16 s with the warm cache, ~36 s without). src/snapshot.ts restores it.
//
//   node scripts/bake-disk.mjs            # writes public/unk/{alpine.erofs, data-<version>.img, next-<version>.snap.gz, disk.json}
//
// Needs Node 24.20+ (unkernel uses JSPI) and network access while baking.
import { createKernel, fetchDistro, createImageFromKwsparse, bundledBoot, loadKernelModule, encodeSnapshot } from "unkernel/node";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { PROJECT_AGENTS_MD } from "../src/projectGuide.ts";

const OUT = fileURLToPath(new URL("../public/unk/", import.meta.url));
// The port next dev listens on in the guest (NEXT_PORT in src/linux.ts): fixed, not the
// page's, so the snapshot restores whatever origin serves the factory.
const PORT = 3000;
const t0 = Date.now();
const T = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

// Must match NEXT_CONFIG in src/linux.ts, so the tab does not rewrite it (which would
// throw away the warm Turbopack cache).
const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
export default {
  basePath: "/preview",
  devIndicators: false,
  // The React Compiler, in Turbopack's native (Rust) port: the Babel plugin cost ~0.6 s
  // per edit on the emulated CPU, this costs nothing measurable.
  reactCompiler: true,
  experimental: {
    turbopackRustReactCompiler: true,
    turbopackFileSystemCacheForDev: true,
  },
};
`;

// The starter's AGENTS.md is about the project only (src/projectGuide.ts). Where it runs is the
// harness's to say: the chat agent's system prompt, and fx's ~/.fx/AGENTS.md, which the factory
// writes at boot (src/ui/fxEnvironment.ts).
const AGENTS_MD = PROJECT_AGENTS_MD;

// Files in this repo that go onto the guest disk: the starter's DESIGN.md and NOTES.md, and
// the guides in ~/.factory/skills (packages/guest/skills/README.md lists their sources and licences).
const GUEST = fileURLToPath(new URL("../../../packages/guest/", import.meta.url));
const filesUnder = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? filesUnder(`${dir}/${e.name}`, base) : [`${dir}/${e.name}`.slice(base.length + 1)]);
/** Bun on the disk: its wrapper, the npm/pnpm/yarn that map onto it, and the registry proxy (packages/guest/bun). */
const BUN = { version: "1.4.5", sha256: "d655765d3a0c0fdf707e27c7aa1a4f2c84f1bbc1f759db7e6e3d3c5be414396c" };
const BUN_FILES = { bun: readFileSync(GUEST + "bun/bun", "utf8"), pm: readFileSync(GUEST + "bun/pm", "utf8"), proxy: readFileSync(GUEST + "bun/registry-proxy.mjs", "utf8") };
/** The guest's network proxy and its pinned dependencies (packages/guest/net; src/guestNet.ts starts it). */
const NET_FILES = Object.fromEntries(["package.json", "package-lock.json", "proxy.mjs", "certs.mjs"].map((f) => [f, readFileSync(GUEST + "net/" + f, "utf8")]));
// Noveo's own guides (packages/guest/skills) and the published ones pinned in packages/guest/skills-lock.json,
// restored into packages/guest/.agents/skills (pnpm skills:install) before they are read.
execFileSync("pnpm", ["skills:install"], { stdio: "inherit", cwd: fileURLToPath(new URL("..", import.meta.url)) });
const VENDOR = GUEST + ".agents/skills";
const SKILLS = Object.fromEntries([
  ...filesUnder(GUEST + "skills").map((f) => [f, readFileSync(`${GUEST}skills/${f}`, "utf8")]),
  ...filesUnder(VENDOR).map((f) => [f, readFileSync(`${VENDOR}/${f}`, "utf8")]),
]);

const FILES = {
  "package.json": JSON.stringify({ name: "app", private: true, scripts: { dev: `next dev --turbopack -p ${PORT}` }, packageManager: "bun@1.4.5", dependencies: { next: "16.4.6", react: "19.2.9", "react-dom": "19.2.9", "lucide-react": "1.83.0", "@fontsource-variable/bricolage-grotesque": "5.3.0", "@fontsource-variable/fraunces": "5.3.0", "@fontsource-variable/geist": "5.3.0", "@fontsource-variable/geist-mono": "5.3.0", "@fontsource-variable/instrument-sans": "5.3.0", "@fontsource-variable/inter-tight": "5.3.0", "@fontsource-variable/space-grotesk": "5.3.0", "@fontsource/instrument-serif": "5.3.0" }, devDependencies: { tailwindcss: "4.3.5", "@tailwindcss/postcss": "4.3.5", postcss: "8.5.6" } }, null, 2) + "\n",
  "next.config.mjs": NEXT_CONFIG,
  "AGENTS.md": AGENTS_MD,
  "DESIGN.md": readFileSync(GUEST + "starter/DESIGN.md", "utf8"),
  "NOTES.md": readFileSync(GUEST + "starter/NOTES.md", "utf8"),
  "postcss.config.mjs": `export default { plugins: { "@tailwindcss/postcss": {} } };\n`,
  "jsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./*"] } } }, null, 2) + "\n",
  // data-v0id-starter: the factory shows its own empty state over the untouched starter.
  "app/layout.jsx": `import "./globals.css";

export const metadata = { title: "New app" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-v0id-starter>
      <body>{children}</body>
    </html>
  );
}
`,
  "app/page.jsx": `export default function Page() {
  return <main className="min-h-screen" />;
}
`,
  "app/globals.css": `@import "tailwindcss";

:root { color-scheme: light dark; }
body { @apply bg-white text-neutral-950 antialiased dark:bg-neutral-950 dark:text-neutral-50; }
`,
};

mkdirSync(OUT, { recursive: true });
// A new name per bake: a browser keeps its writes to the disk in IndexedDB by URL, and
// laying old writes over a new image would corrupt it. disk.json names the current one.
const version = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const name = `data-${version}.img`;
const img = OUT + name;
// Older images go only once this one is complete (see the end), so a failed bake leaves
// the current disk in place.
const wasm = fileURLToPath(import.meta.resolve("unkernel/unkernel.wasm"));
const { datadisk } = bundledBoot(await loadKernelModule(wasm));
await createImageFromKwsparse(img, datadisk);
const distro = await fetchDistro("alpine");
copyFileSync(distro, OUT + "alpine.erofs");
console.log(T(), "images in", OUT);

let vm = await createKernel({ distro, disks: [{ kind: "file", path: img }], net: { kind: "net", backend: { kind: "direct" } }, cpus: 4, worker: true, memoryMiB: 4096 });
async function sh(cmd, input, quiet = false) {
  const t = Date.now();
  const r = await vm.exec("sh", ["-lc", cmd], { input, timeout: 1_200_000 });
  if (!quiet) console.log(`${T()} [${((Date.now() - t) / 1000).toFixed(1)}s] $ ${cmd.split("\n")[0].slice(0, 80)}`);
  if (r.exitCode) throw new Error(`failed (${r.exitCode}): ${cmd}\n${r.stdout}${r.stderr}`);
  return r.stdout;
}

// Everything that is downloaded, unpacked or installed goes to tmpfs (guest memory)
// first, is pruned there, and only what runs is copied onto the data disk: a block
// written to the disk stays in the sparse image even after the file is deleted.
// bun installs packages in the tab, so npm, its cache, Node's headers, source maps and the
// image optimizer (sharp) are dead weight. Licence files and Next's own docs (next/dist/docs,
// which agents read for API lookups) stay.
await sh("sudo apk add --no-cache libgcc libstdc++ >/dev/null");
// git (apk: git and its libcurl, pcre2, expat; ~9 MiB). The GitHub CLI is not baked: GitHub's
// API refuses browser requests, so it would work only with Noveo Relay paired.
await sh("sudo apk add --no-cache git >/dev/null && git --version");
// No mise: the tools it installs come from GitHub and nodejs.org, which the tab cannot
// reach (see NET_ROUTES in src/linux.ts), so it was 159 MiB of disk that could do nothing.
await sh("mkdir -p /tmp/h && HOME=/tmp/h node --version"); // the node shim fetches Node's current LTS into /tmp/h
await sh("mkdir -p ~/app");
for (const [path, content] of Object.entries(FILES)) await sh(`mkdir -p "$(dirname ~/app/${path})" && cat > ~/app/${path}`, content);
// Bun is the package manager: it installs about 13 times faster than pnpm on the emulated CPU
// (33 s against 2.6 s to add a package, measured 2026-12-13). Its static musl build, checked
// against the release's SHA-256. It installs a flat node_modules (what the tab's in-page bundler
// and most tools expect) as hard links into its cache on the same disk (~/.bun/install/cache), so
// the cache costs little and a later `bun add` fetches only the new packages. Node still runs
// next dev; bun only installs. The bake has the internet, so this install uses the registry as is.
await sh([
  `curl -sSfL -o /tmp/bun.zip https://github.com/oven-sh/bun/releases/download/bun-v${BUN.version}/bun-linux-aarch64-musl.zip`,
  `echo '${BUN.sha256}  /tmp/bun.zip' | sha256sum -c -s`,
  "cd /tmp && unzip -oq bun.zip",
  "mkdir -p ~/.local/share/bun ~/.local/bin && mv /tmp/bun-linux-aarch64-musl/bun ~/.local/share/bun/bun && chmod +x ~/.local/share/bun/bun",
  "rm -rf /tmp/bun.zip /tmp/bun-linux-aarch64-musl",
  "~/.local/share/bun/bun --version",
].join(" && "));
await sh("cd ~/app && PATH=/tmp/h/.local/bin:$PATH ~/.local/share/bun/bun install; s=$?; df -h /tmp; test $s = 0 && test -d node_modules/next");
// The same pruning in node_modules and in bun's cache: they are hard links to the same files.
await sh([
  "cd ~/app/node_modules && rm -rf sharp @img",
  "rm -rf ~/.bun/install/cache/sharp@* ~/.bun/install/cache/@img",
  "find ~/app/node_modules ~/.bun/install/cache -name '*.map' -type f -delete",
  "find ~/app/node_modules ~/.bun/install/cache -type f \\( -name '*.md' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \\) -not -iname 'license*' -not -path '*/next/dist/compiled/*' -not -path '*/next/dist/docs/*' -delete",
  "rm -rf /tmp/npm-cache",
].join(" && "));
// The guest's network proxy (packages/guest/net/proxy.mjs), installed with the bake's npm before npm goes
// below. No CA here: each disk makes its own the first time the proxy runs in a tab, so no two
// visitors share one. It needs Node's NODE_USE_ENV_PROXY (24.5 and later) for Node's own fetch.
await sh("/tmp/h/.local/share/node/v*/bin/node -e 'const [a, b] = process.versions.node.split(\".\").map(Number); if (a < 24 || (a === 24 && b < 5)) { console.error(\"Node \" + process.version + \" has no NODE_USE_ENV_PROXY\"); process.exit(1); }'");
for (const [path, content] of Object.entries(NET_FILES)) await sh(`mkdir -p /tmp/noveo-net && cat > /tmp/noveo-net/${path}`, content, true);
await sh([
  "cd /tmp/noveo-net && HOME=/tmp/h PATH=/tmp/h/.local/bin:$PATH npm_config_cache=/tmp/npm-cache /tmp/h/.local/share/node/v*/bin/npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error",
  "find node_modules -type f \\( -name '*.md' -o -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \\) -not -iname 'license*' -delete",
  "mkdir -p ~/.local/share/noveo-net && cp -a /tmp/noveo-net/. ~/.local/share/noveo-net/",
  "rm -rf /tmp/noveo-net /tmp/npm-cache",
  "du -sh ~/.local/share/noveo-net",
].join(" && "));
// Node without npm, its headers or docs, linked where the shim would put it.
await sh([
  "cd /tmp/h/.local/share/node/v*",
  "rm -rf include share CHANGELOG.md README.md lib/node_modules/npm lib/node_modules/corepack bin/npm bin/npx bin/corepack",
  // Node's release binary carries its symbol tables: stripped, it is ~35 MiB smaller and runs the same.
  "sudo apk add --no-cache binutils >/dev/null && strip bin/node && sudo apk del binutils >/dev/null",
  "mkdir -p ~/.local/share/node ~/.local/bin",
  "cp -a /tmp/h/.local/share/node/v* ~/.local/share/node/",
  "ln -sf ~/.local/share/node/$(basename $(pwd))/bin/node ~/.local/bin/node",
].join(" && "));
// bun's wrapper (starts the registry proxy for the commands that fetch), bunx and npx, and npm,
// pnpm and yarn as bun (one script, linked under each name: packages/guest/bun/pm).
await sh("cat > ~/.local/bin/bun && chmod +x ~/.local/bin/bun", BUN_FILES.bun);
await sh("cat > ~/.local/share/bun/pm && chmod +x ~/.local/share/bun/pm && for n in npm pnpm yarn; do ln -sf ~/.local/share/bun/pm ~/.local/bin/$n; done", BUN_FILES.pm);
await sh("cat > ~/.local/share/bun/registry-proxy.mjs", BUN_FILES.proxy);
await sh("printf '#!/bin/sh\\nexec \"$HOME/.local/bin/bun\" x \"$@\"\\n' > ~/.local/bin/bunx && chmod +x ~/.local/bin/bunx && ln -sf ~/.local/bin/bunx ~/.local/bin/npx");
await sh("node --version && bun --version && npm --version && yarn --version && pnpm --version && du -sh ~/.local/share/node ~/.local/share/bun ~/.bun/install/cache ~/app/node_modules");

// How the tab starts next dev (startNext in src/linux.ts: keep the two the same). Node's
// compile cache keeps V8's compiled code of next and Turbopack's JS on the disk, so a start
// does not compile them again on the emulated CPU.
const START_NEXT = `cd /home/user/app && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 NODE_COMPILE_CACHE=/home/user/.cache/node setsid nohup node_modules/.bin/next dev --turbopack -p ${PORT} >> /tmp/next.log 2>&1 &)`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Loads /preview the way a first visit does: the page, then its scripts and styles. */
async function warmPage() {
  let html = "";
  for (let i = 0; ; i++) {
    try {
      const r = await vm.fetch(`http://localhost:${PORT}/preview`);
      html = await r.text();
      console.log(T(), "warmed /preview:", r.status);
      break;
    } catch {
      if (i > 900) throw new Error("next dev did not answer");
      await sleep(1000);
    }
  }
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/preview\/_next\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))];
  for (const a of assets) await (await vm.fetch(`http://localhost:${PORT}${a}`)).arrayBuffer();
  await (await vm.fetch(`http://localhost:${PORT}/preview`)).text();
  console.log(T(), `warmed ${assets.length} scripts and styles`);
}

/**
 * Waits until Turbopack has written its cache and the disk is quiet. Turbopack persists
 * its cache a while after a compile, in the background: stopped before that (as an
 * earlier bake did, 4 s after the first page), the cache on the disk stays empty and every
 * start compiles from scratch (~20 s of the first page).
 */
async function settle(label) {
  let last = "", same = 0;
  for (let i = 0; i < 150; i++) {
    await sleep(2000);
    const kb = (await sh("du -sk /home/user/app/.next/dev/cache/turbopack | cut -f1", undefined, true)).trim();
    const now = `${kb} ${vm.stats().block.writes}`;
    same = now === last ? same + 1 : 0;
    last = now;
    if (+kb > 1024 && same >= 3) break;
  }
  console.log(T(), `${label}: Turbopack cache ${last.split(" ")[0]} KiB, the disk quiet`);
}

// Warm Turbopack's and Node's caches with the exact runtime config, then stop next dev
// cleanly (Node writes its compile cache as a process exits).
await sh(START_NEXT);
await warmPage();
await settle("first start");
await sh("pkill -INT -f '[n]ext dev'; for i in $(seq 120); do pgrep -f '[n]ext-server|[n]ext dev|[p]ool_entry' >/dev/null || break; sleep 0.5; done; pkill -9 -f '[n]ext-server|[p]ool_entry'; rm -f /tmp/next.log; sync");
console.log(T(), "caches:", (await sh("du -sh /home/user/app/.next/dev/cache/turbopack /home/user/.cache/node | tr '\\n' ' '")).trim());

// restart-next: what an agent runs when next dev is down (the factory's watchdog does the same).
await sh("cat > ~/.local/bin/restart-next && chmod +x ~/.local/bin/restart-next", `#!/bin/sh
# Stops next dev (if it is still there) and starts it again, as the factory does; waits until it answers.
pkill -9 -f 'next-serve[r]|bin/nex[t] dev|[p]ool_entry'
cd /home/user/app && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 NODE_COMPILE_CACHE=/home/user/.cache/node setsid nohup node_modules/.bin/next dev --turbopack -p ${PORT} >> /tmp/next.log 2>&1 &)
for i in $(seq 240); do
  curl -s -o /dev/null -m 5 localhost:${PORT}/preview && { echo "next dev is up"; exit 0; }
  sleep 1
done
echo "next dev did not come up; see /tmp/next.log" >&2; tail -20 /tmp/next.log >&2; exit 1
`);

// The registry is the default one, https://registry.npmjs.org, through the guest's proxy like
// everything else, and the @jsr scope is JSR's npm layer (`bun add @jsr/std__path`). Only when the
// tab's network isn't up does the bun wrapper use the registry proxy on NET_ROUTES' plain HTTP
// instead (packages/guest/bun).
await sh(`printf '[install.scopes]\\njsr = "https://npm.jsr.io/"\\n' > ~/.bunfig.toml && cat ~/.bunfig.toml`);
await sh("rm -f ~/.npmrc");

// The guides, outside the app so they stay out of the user's project (src/skills.ts reads them).
for (const [path, content] of Object.entries(SKILLS)) await sh(`mkdir -p "$(dirname ~/.factory/skills/${path})" && cat > ~/.factory/skills/${path}`, content, true);
console.log(T(), "guides:", (await sh("cd ~/.factory/skills && find . -type f | wc -l && du -sh .", undefined, true)).replace(/\s+/g, " ").trim());

// The starter's own files (not node_modules), for "New project" (resetDisk in src/linux.ts).
await sh("mkdir -p ~/.factory/starter && cd ~/app && tar cf - --exclude=./node_modules --exclude=./.next . | tar xf - -C ~/.factory/starter");
await sh("rm -rf /tmp/* /var/cache/apk/*; sync");
// A block written once stays in the image after its file is deleted (apk's packages, the
// npm cache, binutils...), and scripts/split-disk.mjs ships every block that is not all
// zeros. Filling the free space with zeros and deleting the fill makes those blocks empty
// again (~100 MiB fewer to download). dd stops when the disk is full, by design.
await sh("sudo dd if=/dev/zero of=/data/.zero bs=4M 2>/dev/null; sudo rm -f /data/.zero; sync");
console.log(T(), "data disk used:", (await sh("df -m /data | awk 'NR==2{print $3}'")).trim(), "MiB");
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
await Promise.race([vm.exited, sleep(20_000)]).catch(() => {});

// The snapshot: the disk booted as the tab boots it (the same CPUs, memory and devices:
// vsock and a network card with the default MAC; its backend is not saved), next dev started as the tab starts it and its page loaded, then the
// whole machine saved. A restore needs these disks unchanged, so nothing boots this image
// after it. The distro is known by its SHA-256, so the tab's copy over HTTP matches it.
const SNAP_CPUS = 4;
const SNAP_MEMORY_MIB = 2048; // the default (src/linuxConfig.ts): a first boot resumes it
const distroSha256 = createHash("sha256").update(readFileSync(OUT + "alpine.erofs")).digest("hex");
vm = await createKernel({ distro: { kind: "file", path: OUT + "alpine.erofs", sha256: distroSha256 }, disks: [{ kind: "file", path: img }], net: { kind: "net", backend: { kind: "direct" } }, cpus: SNAP_CPUS, worker: true, memoryMiB: SNAP_MEMORY_MIB, jit: true });
const ts = Date.now();
await sh(START_NEXT);
await warmPage();
console.log(T(), `next dev up and warm in ${((Date.now() - ts) / 1000).toFixed(1)} s (a cold start in the tab)`);
// How much of the snapshot's memory a warm next dev leaves free (the default must have room).
console.log(T(), "memory with next dev warm:\n" + (await sh("free -m; grep -E '^(MemAvailable|Committed_AS):' /proc/meminfo", undefined, true)));
await settle("snapshot boot");
// Free what the kernel can rebuild before saving: the clean page cache (left out of a snapshot
// anyway), dentries and inodes (not), then compact what is left, so fewer pages are in it.
const before = (await sh("free -m | awk 'NR==2{print $3}'", undefined, true)).trim();
await vm.exec("sh", ["-c", "sync; echo 3 > /proc/sys/vm/drop_caches; echo 1 > /proc/sys/vm/compact_memory; true"], { user: "root" });
console.log(T(), `caches dropped: ${before} → ${(await sh("free -m | awk 'NR==2{print $3}'", undefined, true)).trim()} MiB used`);
let encoded;
// A snapshot refuses while vsock packets are in flight, and the last `sh` (settle's) can
// still have some: wait and try again rather than lose the bake.
for (let i = 1; ; i++) {
  try { await vm.snapshot({ commit: (s) => { encoded = encodeSnapshot(s); } }); break; }
  catch (e) {
    if (i >= 10 || !/in flight/.test(String(e?.message))) throw e;
    console.log(T(), `snapshot: ${e.message}; again in 2 s (${i})`);
    await sleep(2000);
  }
}
const snapName = `next-${version}.snap.gz`;
const gz = gzipSync(encoded, { level: 9 });
writeFileSync(OUT + snapName, gz);
rmSync(img + ".kwsnap", { force: true });
console.log(T(), `snapshot ${snapName}: ${(encoded.length / 2 ** 20).toFixed(0)} MiB, ${(gz.length / 2 ** 20).toFixed(0)} MiB gzipped`);

for (const f of readdirSync(OUT)) if ((/^data(-.+)?\.img(\.kwsnap)?$/.test(f) && f !== name) || (/^next-.+\.snap\.gz$/.test(f) && f !== snapName)) rmSync(OUT + f);
writeFileSync(OUT + "disk.json", JSON.stringify({
  version, distro: "alpine.erofs", distroSha256, data: name, size: statSync(img).size, port: PORT,
  snapshot: { file: snapName, cpus: SNAP_CPUS, memoryMiB: SNAP_MEMORY_MIB, bytes: gz.length, raw: encoded.length },
}, null, 2) + "\n");
console.log(T(), `baked ${img}: ${(statSync(img).size / 2 ** 30).toFixed(0)} GiB sparse; public/unk/disk.json points at it`);
process.exit(0);
