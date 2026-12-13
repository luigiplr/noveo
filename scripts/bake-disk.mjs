#!/usr/bin/env node
// Bakes the Linux disk the tab boots: Alpine (unkernel's release image) plus a data disk
// holding Node.js and the starter Next.js app with its node_modules and a warm Turbopack
// cache. The tab then runs `next dev --turbopack` with no network at all.
//
//   node scripts/bake-disk.mjs            # writes public/unk/{alpine.erofs, data-<version>.img, disk.json}
//   PORT=5173 node scripts/bake-disk.mjs  # the port the factory is served on (next dev listens on it)
//
// Needs Node 24.20+ (unkernel uses JSPI) and network access while baking.
import { createKernel, fetchDistro, createImageFromKwsparse, bundledBoot, loadKernelModule } from "unkernel/node";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../public/unk/", import.meta.url));
const PORT = Number(process.env.PORT ?? 5173);
const t0 = Date.now();
const T = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

// Must match NEXT_CONFIG in src/linux.ts, so the tab does not rewrite it (which would
// throw away the warm Turbopack cache).
const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
export default {
  basePath: "/preview",
  devIndicators: false,
  experimental: {
    turbopackFileSystemCacheForDev: true,
    serverActions: { allowedOrigins: ["localhost:${PORT}", "127.0.0.1:${PORT}"] },
  },
};
`;

// The environment guide every agent in the tab reads (fx loads AGENTS.md).
const AGENTS_MD = `# This environment

You are editing a Next.js 16 app (App Router, React 19, JavaScript .jsx) in /home/user/app.
It runs on Linux inside the user's browser tab (unkernel: Alpine, aarch64, emulated, so it
is correct but several times slower than a laptop).

- \`next dev --turbopack\` is already running on port ${PORT} with basePath /preview, and the
  user's preview panel hot-reloads every file you save (about 0.1 s once warm). Never start,
  stop or restart it.
- Its log is /tmp/next.log: read the end of it after a change to see compile and runtime
  errors. \`curl -s localhost:${PORT}/preview\` (or /preview/<route>) shows what a page renders.
- There is no network: do not install packages or fetch from the internet. Use next, react,
  react-dom and Tailwind CSS v4 (utility classes in className; app/globals.css starts with
  \`@import "tailwindcss"\`, add theme tokens there with @theme), and your own code. pnpm is
  the package manager (\`pnpm exec\`, \`pnpm run\`); there is no npm.
- All of Next.js works: server components (async too), "use client" components, server
  actions, route handlers (app/**/route.js), metadata, loading.jsx and error.jsx.
- Leave next.config.mjs alone. Prefer small, complete files; make the UI look designed.
`;

const FILES = {
  "package.json": JSON.stringify({ name: "app", private: true, scripts: { dev: `next dev --turbopack -p ${PORT}` }, packageManager: "pnpm@10.34.9", dependencies: { next: "16.4.6", react: "19.2.9", "react-dom": "19.2.9" }, devDependencies: { tailwindcss: "4.3.5", "@tailwindcss/postcss": "4.3.5", postcss: "8.5.6" } }, null, 2) + "\n",
  "next.config.mjs": NEXT_CONFIG,
  "AGENTS.md": AGENTS_MD,
  ".npmrc": "node-linker=hoisted\n",
  "postcss.config.mjs": `export default { plugins: { "@tailwindcss/postcss": {} } };\n`,
  "jsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./*"] } } }, null, 2) + "\n",
  "app/layout.jsx": `import "./globals.css";

export const metadata = { title: "New app" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  "app/page.jsx": `export default function Page() {
  return (
    <main className="grid min-h-screen place-content-center gap-1.5 p-8 text-center">
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">Ready</p>
      <h1 className="text-balance text-2xl font-semibold tracking-tight">Describe an app to build it here.</h1>
      <p className="text-neutral-500">It runs on Linux in this tab, with Next.js, Turbopack and Tailwind.</p>
    </main>
  );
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

const vm = await createKernel({ distro, disks: [{ kind: "file", path: img }], net: { kind: "net", backend: { kind: "direct" } }, cpus: 4, worker: true, memoryMiB: 4096 });
async function sh(cmd, input) {
  const t = Date.now();
  const r = await vm.exec("sh", ["-lc", cmd], { input, timeout: 1_200_000 });
  console.log(`${T()} [${((Date.now() - t) / 1000).toFixed(1)}s] $ ${cmd.split("\n")[0].slice(0, 80)}`);
  if (r.exitCode) throw new Error(`failed (${r.exitCode}): ${cmd}\n${r.stdout}${r.stderr}`);
  return r.stdout;
}

// Everything that is downloaded, unpacked or installed goes to tmpfs (guest memory)
// first, is pruned there, and only what runs is copied onto the data disk: a block
// written to the disk stays in the sparse image even after the file is deleted.
// The tab has no network, so npm, its cache, Node's headers, source maps and the image
// optimizer (sharp) are dead weight. Licence files stay.
await sh("sudo apk add --no-cache libgcc libstdc++ >/dev/null");
await sh("mkdir -p /tmp/h && HOME=/tmp/h node --version"); // the node shim fetches Node's current LTS into /tmp/h
await sh("mkdir -p /tmp/app");
for (const [path, content] of Object.entries(FILES)) await sh(`mkdir -p "$(dirname /tmp/app/${path})" && cat > /tmp/app/${path}`, content);
// pnpm is the package manager (node-linker=hoisted: a flat node_modules, which the tab's
// in-page bundler and most tools resolve without pnpm's symlink layout): installed with npm into tmpfs, it installs the app (its
// store stays in tmpfs, so only the app's own files reach the disk) and ships in the image.
await sh("HOME=/tmp/h PATH=/tmp/h/.local/bin:$PATH npm_config_cache=/tmp/npm-cache /tmp/h/.local/share/node/v*/bin/npm install -g --prefix /tmp/pnpm pnpm@10.34.9 --no-audit --no-fund --loglevel=error");
await sh("cd /tmp/app && HOME=/tmp/h PATH=/tmp/pnpm/bin:/tmp/h/.local/bin:$PATH pnpm install --store-dir /tmp/pnpm-store --config.node-linker=hoisted --config.confirmModulesPurge=false --reporter=silent");
await sh([
  "cd /tmp/app/node_modules && rm -rf .pnpm/sharp@* .pnpm/@img+* sharp @img",
  "find /tmp/app/node_modules -name '*.map' -type f -delete",
  "find /tmp/app/node_modules -type f \\( -name '*.md' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \\) -not -iname 'license*' -not -path '*/next/dist/compiled/*' -delete",
  "cp -a /tmp/app ~/app && rm -rf /tmp/app /tmp/npm-cache /tmp/pnpm-store",
].join(" && "));
// Node without npm, its headers or docs, linked where the shim would put it.
await sh([
  "cd /tmp/h/.local/share/node/v*",
  "rm -rf include share CHANGELOG.md README.md lib/node_modules/npm lib/node_modules/corepack bin/npm bin/npx bin/corepack",
  "mkdir -p ~/.local/share/node ~/.local/bin",
  "cp -a /tmp/h/.local/share/node/v* ~/.local/share/node/",
  "ln -sf ~/.local/share/node/$(basename $(pwd))/bin/node ~/.local/bin/node",
  // pnpm itself, without its docs.
  "mkdir -p ~/.local/share/pnpm && cp -a /tmp/pnpm/lib/node_modules/pnpm/. ~/.local/share/pnpm/",
  "find ~/.local/share/pnpm -name '*.md' -not -iname 'license*' -delete",
  "printf '#!/bin/sh\\nexec node ~/.local/share/pnpm/bin/pnpm.cjs \"$@\"\\n' > ~/.local/bin/pnpm && chmod +x ~/.local/bin/pnpm",
].join(" && "));
await sh("node --version && pnpm --version && du -sh ~/.local/share/node ~/.local/share/pnpm ~/app/node_modules");

// Warm Turbopack's cache with the exact runtime config, then stop next dev cleanly.
await sh(`cd ~/app && (NEXT_TELEMETRY_DISABLED=1 setsid nohup node_modules/.bin/next dev --turbopack -p ${PORT} > /tmp/next.log 2>&1 &)`);
for (let i = 0; ; i++) {
  try {
    const r = await vm.fetch(`http://localhost:${PORT}/preview`);
    await r.text();
    console.log(T(), "warmed /preview:", r.status);
    break;
  } catch {
    if (i > 600) throw new Error("next dev did not answer");
    await new Promise((r) => setTimeout(r, 1000));
  }
}
await sh("pkill -INT -f next-server; pkill -INT -f 'next dev'; sleep 4; rm -f /tmp/next.log; sync");

// The starter's own files (not node_modules), for "New project" (resetDisk in src/linux.ts).
await sh("mkdir -p ~/.factory/starter && cd ~/app && tar cf - --exclude=./node_modules --exclude=./.next . | tar xf - -C ~/.factory/starter");
await sh("rm -rf /tmp/* /var/cache/apk/*; sync");
console.log(T(), "data disk used:", (await sh("df -m /data | awk 'NR==2{print $3}'")).trim(), "MiB");
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
for (const f of readdirSync(OUT)) if (/^data(-.+)?\.img$/.test(f) && f !== name) rmSync(OUT + f);
writeFileSync(OUT + "disk.json", JSON.stringify({ version, distro: "alpine.erofs", data: name, port: PORT }, null, 2) + "\n");
console.log(T(), `baked ${img}: ${(statSync(img).size / 2 ** 30).toFixed(0)} GiB sparse; public/unk/disk.json points at it`);
process.exit(0);
