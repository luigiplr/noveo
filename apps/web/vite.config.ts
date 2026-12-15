import { defineConfig, type Plugin } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { SocksProxyAgent } from "socks-proxy-agent";
import { devtools } from "./vite-devtools";
import { gzipAsset } from "./vite-gzip-asset";
import { e2eModel } from "./e2e/mockModel";

// BrowserPod needs SharedArrayBuffer, so the page must be cross-origin isolated.
// vercel.json sends the same headers when this is deployed as static files.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  // Dev only: the extension sandbox (public/ext-sandbox.html) is framed from the dev server's
  // other name (src/plugins/host.ts), and an isolated page frames another origin only with this.
  "Cross-Origin-Resource-Policy": "cross-origin",
};

// Local model access through Tailscale Aperture: APERTURE_URL=https://<aperture host>
// (your tailnet's Aperture, e.g. https://aperture.<tailnet>.ts.net). The dev server
// forwards /aperture/* to it, so the page calls its own origin, Aperture sees this
// machine's tailnet identity, and no key is in the page. Tailnet names resolve only
// through Tailfuse's router, so the proxy goes through its SOCKS port
// (TAILFUSE_SOCKS, default the router's 127.0.0.1:43100; "off" to connect directly).
// APERTURE_URL can live in a gitignored .env.local, so a plain `pnpm dev` uses Aperture
// (Node's own loader; a variable already set in the shell wins). Never for `vite build`: a
// production bundle must not think a dev proxy is there (__APERTURE__ below).
if (!process.argv.slice(2).includes("build")) try { process.loadEnvFile(fileURLToPath(new URL("./.env.local", import.meta.url))); } catch {}
const aperture = process.env.APERTURE_URL?.replace(/\/+$/, "");
const socks = process.env.TAILFUSE_SOCKS ?? "socks5h://127.0.0.1:43100";

/**
 * In a build, public/ is not copied (public/unk holds the 4 GiB dev disk images; production
 * serves them as static pieces that scripts/stage-assets.mjs adds after the build). The
 * public files the site needs are emitted into the client output here.
 */
/** fzstd's classic-script build, which disk-sw.js importScripts as /fzstd-sw.js (a Service Worker can't import a module). */
const FZSTD_UMD = fileURLToPath(new URL("./node_modules/fzstd/umd/index.js", import.meta.url));
/** The download code the page and the Service Worker share (a classic script): importScripts'd as /download-sw.js. */
const DOWNLOAD_CORE = fileURLToPath(new URL("./src/download/core.js", import.meta.url));

function publicForBuild(): Plugin {
  return {
    name: "factory-public-for-build",
    apply: "build",
    generateBundle() {
      if (this.environment?.name !== "client") return;
      this.emitFile({ type: "asset", fileName: "preview-sw.js", source: readFileSync(new URL("./public/preview-sw.js", import.meta.url)) });
      // The Service Worker's disk answers (importScripts'd by preview-sw.js).
      this.emitFile({ type: "asset", fileName: "disk-sw.js", source: readFileSync(new URL("./public/disk-sw.js", import.meta.url)) });
      this.emitFile({ type: "asset", fileName: "fzstd-sw.js", source: readFileSync(FZSTD_UMD) });
      this.emitFile({ type: "asset", fileName: "download-sw.js", source: readFileSync(DOWNLOAD_CORE) });
      // The packed CLI harnesses, kept and warmed (importScripts'd by preview-sw.js).
      this.emitFile({ type: "asset", fileName: "harness-sw.js", source: readFileSync(new URL("./public/harness-sw.js", import.meta.url)) });
      // The app's shell, kept for offline (importScripts'd by preview-sw.js).
      this.emitFile({ type: "asset", fileName: "shell-sw.js", source: readFileSync(new URL("./public/shell-sw.js", import.meta.url)) });
      // The web app manifest and its icons (app/layout.tsx); notifications use the mark and badge too (src/ui/notify.ts).
      for (const f of ["manifest.webmanifest", "noveo-mark.png", "noveo-mark.svg", "noveo-badge.png"]) this.emitFile({ type: "asset", fileName: f, source: readFileSync(new URL(`./public/${f}`, import.meta.url)) });
      // Where sign-in popups come back (src/ui/oauth/core.ts).
      this.emitFile({ type: "asset", fileName: "oauth/callback.html", source: readFileSync(new URL("./public/oauth/callback.html", import.meta.url)) });
      // The Noveo Connect plugin (scripts/build-wp-plugin.mjs, run before this build), which
      // Link a live site offers for download.
      this.emitFile({ type: "asset", fileName: "wp/noveo-connect.zip", source: readFileSync(new URL("./public/wp/noveo-connect.zip", import.meta.url)) });
      // Hugging Face sign-in's client id on noveo.dev (src/ui/oauth/huggingface.ts).
      this.emitFile({ type: "asset", fileName: ".well-known/oauth-cimd", source: readFileSync(new URL("./public/.well-known/oauth-cimd", import.meta.url)) });
    },
  };
}

export default defineConfig(({ command }) => ({
  // Dev serves public/ as before (public/unk included); a build ships only the Service Worker.
  publicDir: command === "build" ? false : "public",
  plugins: [
    // The App Router (app/) with React and RSC; the factory itself renders on the client only.
    // The React Compiler (oxc-transform-react): vinext ignores next.config's reactCompiler.
    vinext({ react: { compiler: true } }),
    // DevTools for the preview (chii's frontend + chobitsu), served from node_modules at /devtools/.
    devtools(isolation),
    // DuckDB's Wasm, gzipped in a build (src/data/duckdb.ts).
    gzipAsset(),
    // Production runs on Cloudflare Workers (wrangler.jsonc, worker/index.ts). Dev stays
    // vinext's own server with the dev-only plugins below.
    ...(command === "build" ? [cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } }), publicForBuild()] : []),
    {
      // COOP/COEP on every dev response, vinext's pages included (next.config.ts sets them
      // too, and the Worker in production).
      name: "factory-isolation-dev",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((_req, res, next) => {
          for (const [k, v] of Object.entries(isolation)) res.setHeader(k, v);
          next();
        });
      },
    },
    // The e2e run's scripted model (e2e/mockModel.ts): no spec spends tokens. Dev only.
    { name: "e2e-model", apply: "serve", configureServer(server) { server.middlewares.use("/e2e-model/v1", e2eModel); } },
    {
      name: "factory-fzstd-sw-dev",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use("/fzstd-sw.js", (_req, res) => {
          res.setHeader("content-type", "text/javascript");
          res.end(readFileSync(FZSTD_UMD));
        });
        server.middlewares.use("/download-sw.js", (_req, res) => {
          res.setHeader("content-type", "text/javascript");
          res.end(readFileSync(DOWNLOAD_CORE));
        });
      },
    },
    {
      // Sign-in popups come back to /oauth/callback (src/ui/oauth/core.ts): public/oauth/callback.html,
      // which the Worker's assets serve at that path in production.
      name: "factory-oauth-callback-dev",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === "/oauth/callback" || req.url?.startsWith("/oauth/callback?")) req.url = req.url.replace("/oauth/callback", "/oauth/callback.html");
          next();
        });
      },
    },
    {
      // A project's address, /app/<id> (src/projectUrl.ts), is the app's page: the Worker serves
      // /app for it in production (worker/index.ts), and this does the same in dev, so a reload
      // there (or its RSC request) doesn't 404.
      name: "factory-project-url-dev",
      apply: "serve",
      // Before vinext's own middleware, which would answer the path with its 404 first.
      enforce: "pre",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const m = req.method === "GET" || req.method === "HEAD" ? /^\/app\/[A-Za-z0-9_-]{1,64}\/?(\?.*)?$/.exec(req.url ?? "") : null;
          // Both: vinext reads the original URL as well as the one Connect routes by.
          if (m) req.url = (req as typeof req & { originalUrl?: string }).originalUrl = "/app" + (m[1] ?? "");
          next();
        });
      },
    },
    tailwindcss(),
    {
      // The extension's zips and installer under /extension/, as the deploy stages them
      // (scripts/stage-assets.mjs): under `pnpm dev` the zips come from the newest build in
      // apps/extension/.output, so "Download for Chrome" works here too.
      name: "extension-downloads",
      configureServer(server) {
        const ext = fileURLToPath(new URL("../extension", import.meta.url));
        server.middlewares.use("/extension", (req, res, next) => {
          const name = (req.url ?? "").split("?")[0].replace(/^\//, "");
          const m = /^noveo-network-(chrome|firefox)\.zip$/.exec(name);
          let file: string | undefined;
          if (m) {
            const out = join(ext, ".output");
            const zips = existsSync(out) ? readdirSync(out).filter((f) => f.endsWith(`-${m[1]}.zip`)).map((f) => join(out, f)) : [];
            file = zips.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
            if (!file) { res.statusCode = 404; res.end("No build yet: pnpm --filter @noveo/extension zip"); return; }
          } else if (name === "install.sh") file = join(ext, "install.sh");
          if (!file) return next();
          res.setHeader("content-type", m ? "application/zip" : "text/x-shellscript");
          res.end(readFileSync(file));
        });
      },
    },
    {
      // Aperture refuses any request that carries a browser Origin ("cross-origin request
      // rejected"). The hop is on this machine, so drop what the browser added before the
      // proxy (which runs after plugin middlewares) forwards it.
      name: "aperture-strip-browser-headers",
      configureServer(server) {
        server.middlewares.use("/aperture", (req, _res, next) => {
          for (const h of ["origin", "referer", "cookie"]) delete req.headers[h];
          next();
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // y-monaco imports Monaco's API by a path monaco-editor's exports map no longer resolves:
      // point it at the same module the editor loads, so there is one Monaco.
      "monaco-editor/esm/vs/editor/editor.api.js": fileURLToPath(new URL("./node_modules/monaco-editor/esm/vs/editor/editor.api.js", import.meta.url)),
    },
  },
  server: {
    headers: isolation,
    port: 5173,
    strictPort: true,
    // The smoke tests' browser profile and the Linux disk images are not the factory's source.
    // Build output and the deploy clones (scripts/deploy.mjs) are not source: watching them reloads every open tab on each deploy.
    watch: { ignored: ["**/.smoke-profile/**", "**/.ui-profile/**", "**/.ui-shots/**", "**/.deploy/**", "**/dist/**", "**/dist-disk/**"] },
    proxy: aperture
      ? {
          "/aperture": {
            target: aperture,
            changeOrigin: true,
            secure: true,
            rewrite: (p) => p.replace(/^\/aperture/, ""),
            agent: socks === "off" ? undefined : new SocksProxyAgent(socks),
          },
        }
      : {},
  },
  preview: { headers: isolation, port: 4173, strictPort: true },
  // The Aperture host only under `pnpm dev` (Settings fills it in); a build never carries a tailnet name.
  define: { __DEV_PORT__: JSON.stringify(command === "serve" ? process.env.PORT ?? "" : ""), __APERTURE__: JSON.stringify(command === "serve" && Boolean(aperture)), __APERTURE_HOST__: JSON.stringify(command === "serve" && aperture ? new URL(aperture).host : "") },
  // libfx, unkernel, @rolldown/browser, jSquash and Pyodide find their .wasm (ffmpeg.wasm its worker) next to their entry (`new URL(..., import.meta.url)`):
  // keep them out of the dependency pre-bundle so none is moved away from it.
  // Shiki and its Monaco bridge share one copy of vscode-textmate (its INITIAL state must be
  // the same object the grammars were built with), so they're pre-bundled together.
  optimizeDeps: { exclude: ["libfx", "unkernel", "@electric-sql/pglite", "@tsrs/wasm", "@rolldown/browser", "@jsquash/avif", "@jsquash/jpeg", "@jsquash/oxipng", "@jsquash/resize", "@jsquash/webp", "pyodide", "@ffmpeg/ffmpeg"], include: ["shiki", "shiki/engine/javascript", "@shikijs/monaco", "@shikijs/monaco > @shikijs/vscode-textmate"] },
  // The site's pages (app/plugins) read the extension manifest, which uses semver, a CommonJS
  // package: dev's server-side module runner can't run it raw, so it's pre-bundled there too.
  environments: { rsc: { optimizeDeps: { include: ["semver/functions/satisfies.js", "semver/functions/valid.js", "semver/ranges/valid.js", "semver/functions/rcompare.js"] } } },
  build: { target: "es2022" },
}));
