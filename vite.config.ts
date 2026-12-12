import { defineConfig } from "vite";

// BrowserPod needs SharedArrayBuffer, so the page must be cross-origin isolated.
// vercel.json sends the same headers when this is deployed as static files.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// Local model access through Tailscale Aperture: APERTURE_URL=https://<aperture host>
// (reached from this Mac through Tailfuse). The dev server forwards /aperture/* to it,
// so the page calls its own origin, Aperture sees this machine's tailnet identity, and
// no key is in the page.
const aperture = process.env.APERTURE_URL?.replace(/\/+$/, "");

export default defineConfig({
  server: {
    headers: isolation,
    port: 5173,
    strictPort: true,
    proxy: aperture
      ? {
          "/aperture": {
            target: aperture,
            changeOrigin: true,
            secure: true,
            rewrite: (p) => p.replace(/^\/aperture/, ""),
          },
        }
      : undefined,
  },
  preview: { headers: isolation, port: 4173, strictPort: true },
  define: { __APERTURE__: JSON.stringify(Boolean(aperture)) },
  // libfx finds fx-core.wasm with `new URL(..., import.meta.url)`, and BrowserPod's
  // loader imports its runtime from the CDN with top-level await: keep both out of
  // the dependency pre-bundle so neither is rewritten.
  optimizeDeps: { exclude: ["libfx", "@leaningtech/browserpod", "esbuild-wasm"] },
  build: { target: "es2022" },
});
