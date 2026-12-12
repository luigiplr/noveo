import { defineConfig } from "vite";
import { SocksProxyAgent } from "socks-proxy-agent";
import { RUNNER_PORT, turboRunner } from "./runner/plugin";

// BrowserPod needs SharedArrayBuffer, so the page must be cross-origin isolated.
// vercel.json sends the same headers when this is deployed as static files.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// Local model access through Tailscale Aperture: APERTURE_URL=https://<aperture host>
// (the ideasforchange tailnet's is https://aperture.my-tailnet.ts.net). The dev server
// forwards /aperture/* to it, so the page calls its own origin, Aperture sees this
// machine's tailnet identity, and no key is in the page. Tailnet names resolve only
// through Tailfuse's router, so the proxy goes through its SOCKS port
// (TAILFUSE_SOCKS, default the router's 127.0.0.1:43100; "off" to connect directly).
const aperture = process.env.APERTURE_URL?.replace(/\/+$/, "");
const socks = process.env.TAILFUSE_SOCKS ?? "socks5h://127.0.0.1:43100";

// TURBO=off skips the turbo runner (real next dev --turbopack on this machine).
const turbo = process.env.TURBO !== "off";

export default defineConfig({
  plugins: [
    ...(turbo ? [turboRunner(import.meta.dirname)] : []),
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
  server: {
    headers: isolation,
    port: 5173,
    strictPort: true,
    // The runner's files and the smoke tests' browser profile are not the factory's source.
    watch: { ignored: ["**/.runner/**", "**/.smoke-profile/**"] },
    proxy: {
      // Host stays the factory's, so Next's server-action origin check sees one origin.
      ...(turbo ? { "/turbo": { target: `http://127.0.0.1:${RUNNER_PORT}`, ws: true, changeOrigin: false } } : {}),
      ...(aperture
      ? {
          "/aperture": {
            target: aperture,
            changeOrigin: true,
            secure: true,
            rewrite: (p) => p.replace(/^\/aperture/, ""),
            agent: socks === "off" ? undefined : new SocksProxyAgent(socks),
          },
        }
      : {}),
    },
  },
  preview: { headers: isolation, port: 4173, strictPort: true },
  define: { __APERTURE__: JSON.stringify(Boolean(aperture)), __TURBO__: JSON.stringify(turbo) },
  // libfx finds fx-core.wasm with `new URL(..., import.meta.url)`, and BrowserPod's
  // loader imports its runtime from the CDN with top-level await: keep both out of
  // the dependency pre-bundle so neither is rewritten.
  optimizeDeps: { exclude: ["libfx", "@leaningtech/browserpod"] },
  build: { target: "es2022" },
});
