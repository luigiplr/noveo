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
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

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

// The environment guide every agent in the tab reads (fx loads AGENTS.md).
const AGENTS_MD = `# This environment

You are editing a Next.js 16 app (App Router, React 19, JavaScript .jsx) in /home/user/app.
It runs on Linux inside the user's browser tab (unkernel: Alpine, aarch64, emulated, so it
is correct but several times slower than a laptop).

- \`next dev --turbopack\` is already running on port ${PORT} with basePath /preview, and the
  user's preview panel hot-reloads every file you save (about 0.1 s once warm). Do not start
  a second one. If it is down (\`curl -s localhost:${PORT}/preview\` fails), the factory
  restarts it within a few seconds; if it stays down, run \`restart-next\` (it waits until
  next dev answers).
- Its log is /tmp/next.log: read the end of it after a change to see compile and runtime
  errors. \`curl -s localhost:${PORT}/preview\` (or /preview/<route>) shows what a page renders.
- \`git\` is installed for local history. The only network is the npm registry:
  \`pnpm add <pkg>\` works (slowly; prefer what is installed). Other hosts (GitHub,
  nodejs.org, apk mirrors) are unreachable, so do not fetch from the internet. Use next, react,
  react-dom, Tailwind CSS v4 (utility classes in className; app/globals.css starts with
  \`@import "tailwindcss"\`, add theme tokens there with @theme), lucide-react (icons), the
  @fontsource fonts listed in DESIGN.md, and your own code. pnpm is the package manager
  (\`pnpm exec\`, \`pnpm run\`); there is no npm.
- The React Compiler is on: write plain components; no manual useMemo/useCallback needed.
- All of Next.js works: server components (async too), "use client" components, server
  actions, route handlers (app/**/route.js), metadata, loading.jsx and error.jsx.
- Leave next.config.mjs alone. Prefer small, complete files; make the UI look designed.

## Guides (~/.factory/skills; read them with read_file)

- Before designing a new app or page, read ~/.factory/skills/design/SKILL.md. It points to
  DESIGN.md (the house rules, the installed fonts) and to Anthropic's and Vercel's guides.
- Before using a Next.js API you are unsure of, read NOTES.md, then
  ~/.factory/skills/nextjs/SKILL.md (the bundled docs, Vercel's React performance rules).
- ~/.factory/skills/README.md lists the built-in guides with their sources and licences. The
  user adds their own under ~/.factory/skills/user/ and turns guides on and off in Settings;
  your instructions list the ones that are on, and read_file refuses the rest.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in \`node_modules/next/dist/docs/\` (resolved from this file's directory; in monorepos the \`next\` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by \`next dev\` — verify at \`node_modules/next/dist/server/lib/generate-agent-files.js\`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
`;

// Files in this repo that go onto the guest disk: the starter's DESIGN.md and NOTES.md, and
// the guides in ~/.factory/skills (guest/skills/README.md lists their sources and licences).
const GUEST = fileURLToPath(new URL("../guest/", import.meta.url));
const filesUnder = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? filesUnder(`${dir}/${e.name}`, base) : [`${dir}/${e.name}`.slice(base.length + 1)]);
const SKILLS = Object.fromEntries(filesUnder(GUEST + "skills").map((f) => [f, readFileSync(`${GUEST}skills/${f}`, "utf8")]));

const FILES = {
  "package.json": JSON.stringify({ name: "app", private: true, scripts: { dev: `next dev --turbopack -p ${PORT}` }, packageManager: "pnpm@10.34.9", dependencies: { next: "16.4.6", react: "19.2.9", "react-dom": "19.2.9", "lucide-react": "1.83.0", "@fontsource-variable/bricolage-grotesque": "5.3.0", "@fontsource-variable/fraunces": "5.3.0", "@fontsource-variable/geist": "5.3.0", "@fontsource-variable/geist-mono": "5.3.0", "@fontsource-variable/instrument-sans": "5.3.0", "@fontsource-variable/inter-tight": "5.3.0", "@fontsource-variable/space-grotesk": "5.3.0", "@fontsource/instrument-serif": "5.3.0" }, devDependencies: { tailwindcss: "4.3.5", "@tailwindcss/postcss": "4.3.5", postcss: "8.5.6" } }, null, 2) + "\n",
  "next.config.mjs": NEXT_CONFIG,
  "AGENTS.md": AGENTS_MD,
  "DESIGN.md": readFileSync(GUEST + "starter/DESIGN.md", "utf8"),
  "NOTES.md": readFileSync(GUEST + "starter/NOTES.md", "utf8"),
  ".npmrc": "node-linker=hoisted\n",
  // Tailwind's WebAssembly build is a fallback for platforms without a native one; the
  // native arm64 musl build is always there, so the fallback is 7 MiB never read.
  "pnpm-workspace.yaml": "ignoredOptionalDependencies:\n  - \"@tailwindcss/oxide-wasm32-wasi\"\n",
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
// The tab has no network, so npm, its cache, Node's headers, source maps and the image
// optimizer (sharp) are dead weight. Licence files and Next's own docs (next/dist/docs,
// which agents read for API lookups) stay.
await sh("sudo apk add --no-cache libgcc libstdc++ >/dev/null");
// git (apk: git and its libcurl, pcre2, expat; ~9 MiB): local history works offline. The
// GitHub CLI is not baked: the guest has no network (no relay; see src/linux.ts).
await sh("sudo apk add --no-cache git >/dev/null && git --version");
// No mise: the tools it installs come from GitHub and nodejs.org, which the tab cannot
// reach (see NET_ROUTES in src/linux.ts), so it was 159 MiB of disk that could do nothing.
await sh("mkdir -p /tmp/h && HOME=/tmp/h node --version"); // the node shim fetches Node's current LTS into /tmp/h
await sh("mkdir -p ~/app");
for (const [path, content] of Object.entries(FILES)) await sh(`mkdir -p "$(dirname ~/app/${path})" && cat > ~/app/${path}`, content);
// pnpm is the package manager (node-linker=hoisted: a flat node_modules, which the tab's
// in-page bundler and most tools resolve without pnpm's symlink layout): installed with npm into tmpfs, it installs the app (its
// store stays in tmpfs, so only the app's own files reach the disk) and ships in the image.
await sh("HOME=/tmp/h PATH=/tmp/h/.local/bin:$PATH npm_config_cache=/tmp/npm-cache /tmp/h/.local/share/node/v*/bin/npm install -g --prefix /tmp/pnpm pnpm@10.34.9 --no-audit --no-fund --loglevel=error");
// The app is installed in place, its pnpm store on the same disk (~/.local/share/pnpm/store,
// pnpm's default there): node_modules are hard links into it, so the store costs little, and a
// later `pnpm add` in the tab fetches only the new packages (a store in tmpfs, gone after the
// bake, made the first one fetch the whole tree again, ~1 GB).
await sh("cd ~/app && HOME=/tmp/h PATH=/tmp/pnpm/bin:/tmp/h/.local/bin:$PATH pnpm install --store-dir /home/user/.local/share/pnpm/store --config.node-linker=hoisted --config.confirmModulesPurge=false --reporter=append-only; s=$?; df -h /tmp; test $s = 0 && test -d node_modules/next");
await sh([
  "cd ~/app/node_modules && rm -rf .pnpm/sharp@* .pnpm/@img+* sharp @img",
  "find ~/app/node_modules -name '*.map' -type f -delete",
  "find ~/app/node_modules -type f \\( -name '*.md' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \\) -not -iname 'license*' -not -path '*/next/dist/compiled/*' -not -path '*/next/dist/docs/*' -delete",
  "rm -rf /tmp/npm-cache",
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
  // pnpm itself, without its docs.
  "mkdir -p ~/.local/share/pnpm && cp -a /tmp/pnpm/lib/node_modules/pnpm/. ~/.local/share/pnpm/",
  "find ~/.local/share/pnpm -name '*.md' -not -iname 'license*' -delete",
  "printf '#!/bin/sh\\nexec node ~/.local/share/pnpm/bin/pnpm.cjs \"$@\"\\n' > ~/.local/bin/pnpm && chmod +x ~/.local/bin/pnpm",
].join(" && "));
await sh("node --version && pnpm --version && du -sh ~/.local/share/node ~/.local/share/pnpm ~/app/node_modules");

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

// The npm registry over plain HTTP: the tab answers http://registry.npmjs.org with the page's
// own fetch() (unkernel's fetchRoutes; the registry allows CORS), so \`pnpm add\` works there.
await sh("printf 'registry=http://registry.npmjs.org/\\nstore-dir=/home/user/.local/share/pnpm/store\\n' > ~/.npmrc && cat ~/.npmrc");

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
const SNAP_MEMORY_MIB = 3072;
const distroSha256 = createHash("sha256").update(readFileSync(OUT + "alpine.erofs")).digest("hex");
vm = await createKernel({ distro: { kind: "file", path: OUT + "alpine.erofs", sha256: distroSha256 }, disks: [{ kind: "file", path: img }], net: { kind: "net", backend: { kind: "direct" } }, cpus: SNAP_CPUS, worker: true, memoryMiB: SNAP_MEMORY_MIB, jit: true });
const ts = Date.now();
await sh(START_NEXT);
await warmPage();
console.log(T(), `next dev up and warm in ${((Date.now() - ts) / 1000).toFixed(1)} s (a cold start in the tab)`);
await settle("snapshot boot");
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
