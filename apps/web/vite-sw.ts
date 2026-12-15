// The Service Worker: sw/preview-sw.js and everything it imports (Workbox's modules, fzstd and
// src/download/core.js) bundled into one classic script, served at /preview-sw.js, the URL it
// has always had (the page registers it with scope /). A build emits it next to the app; dev
// (`vite dev`, and the labs) bundles it again on each request, so an edit lands on the next
// update check.
//
// Why our own Vite build of the entry, not workbox-build's injectManifest: nothing is precached
// (sw/shell-sw.js says why), so there's no manifest to inject, and injectManifest would still
// need a bundler for the imports. Why a classic script (IIFE), not a module worker: the page
// registers it without { type: "module" } (app/layout.tsx, src/ui/factory/boot.ts), and nothing
// it needs is loaded later, so there's nothing to import at run time.
//
// A build's worker fetches the disk's pieces and the harnesses' parts from the asset host
// (src/assetHost.ts, as __NOVEO_ASSET_ORIGIN__); dev's gets "" and fetches them from its own origin.
import { build, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ASSET_ORIGIN } from "./src/assetHost.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const ENTRY = fileURLToPath(new URL("./sw/preview-sw.js", import.meta.url));
const FILE = "preview-sw.js";

/**
 * `virtual:brotli-dec-wasm`: brotli-dec-wasm's Wasm as base64 (sw/brotli-sw.js), read from the
 * package at build time. The Service Worker is one classic script with nothing loaded later, and
 * Rolldown won't inline a .wasm import itself.
 */
function brotliWasm(): Plugin {
  const ID = "virtual:brotli-dec-wasm";
  return {
    name: "noveo-brotli-wasm",
    resolveId: (id) => (id === ID ? "\0" + ID : null),
    load(id) {
      if (id !== "\0" + ID) return null;
      const file = createRequire(import.meta.url).resolve("brotli-dec-wasm/web/bg.wasm");
      return `export default ${JSON.stringify(readFileSync(file).toString("base64"))};`;
    },
  };
}

/** The zstd decoder's Wasm (@bokuweb/zstd-wasm), served beside the Service Worker as /zstd-dict.wasm. */
const ZSTD_WASM = "zstd-dict.wasm";
const zstdWasmFile = () => createRequire(import.meta.url).resolve("@bokuweb/zstd-wasm").replace(/index\.node\.js$/, "zstd.wasm");

/**
 * @bokuweb/zstd-wasm's browser build finds its Wasm at `new URL("./zstd.wasm", import.meta.url)`,
 * which a library build inlines as base64 (650 KiB of Service Worker for every visitor). It's
 * served as /zstd-dict.wasm instead, and fetched only to apply a patch.
 */
function zstdWasmUrl(): Plugin {
  return {
    name: "noveo-zstd-wasm-url",
    transform(code, id) {
      if (!id.includes("@bokuweb/zstd-wasm") || !code.includes("./zstd.wasm")) return null;
      return code.replace(/new URL\(\s*[`'"]\.\/zstd\.wasm[`'"]\s*,\s*import\.meta\.url\s*\)\.href/g, JSON.stringify(`/${ZSTD_WASM}`));
    },
  };
}

/** The bundled Service Worker's code. Workbox leaves its dev-only logging out when NODE_ENV is production. */
async function bundle(minify: boolean, assets: string): Promise<string> {
  const result = await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    logLevel: "warn",
    define: { "process.env.NODE_ENV": JSON.stringify("production"), __NOVEO_ASSET_ORIGIN__: JSON.stringify(assets) },
    plugins: [brotliWasm(), zstdWasmUrl()],
    build: {
      write: false,
      minify,
      target: "es2022",
      copyPublicDir: false,
      emptyOutDir: false,
      lib: { entry: ENTRY, formats: ["iife"], name: "noveoServiceWorker", fileName: () => FILE },
    },
  });
  for (const out of Array.isArray(result) ? result : [result]) {
    if (!("output" in out)) continue;
    for (const chunk of out.output) if (chunk.type === "chunk" && chunk.isEntry) return chunk.code;
  }
  throw new Error("The Service Worker build produced no script.");
}

/** Emits /preview-sw.js in a build, and serves it in dev. */
export function serviceWorker(): Plugin[] {
  return [
    {
      name: "noveo-service-worker",
      apply: "build",
      async generateBundle() {
        if (this.environment?.name !== "client") return;
        this.emitFile({ type: "asset", fileName: FILE, source: await bundle(true, ASSET_ORIGIN) });
        // zstd's decoder for snapshot patches, fetched by the Service Worker only to apply one (sw/zstd-dict-sw.js).
        this.emitFile({ type: "asset", fileName: ZSTD_WASM, source: readFileSync(zstdWasmFile()) });
      },
    },
    {
      name: "noveo-service-worker-dev",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use(`/${ZSTD_WASM}`, (_req, res) => {
          res.setHeader("content-type", "application/wasm");
          res.setHeader("cross-origin-resource-policy", "same-origin");
          res.end(readFileSync(zstdWasmFile()));
        });
        server.middlewares.use(`/${FILE}`, (_req, res, next) => {
          bundle(false, "").then((code) => {
            res.setHeader("content-type", "text/javascript");
            res.setHeader("cache-control", "no-cache");
            // The worker is cross-origin isolated like its pages (the app's dev server sets these on everything already).
            if (!res.hasHeader("cross-origin-embedder-policy")) res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
            if (!res.hasHeader("cross-origin-opener-policy")) res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
            res.end(code);
          }, next);
        });
      },
    },
  ];
}
