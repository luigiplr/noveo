import { defineConfig } from "vite";

// BrowserPod needs SharedArrayBuffer, so the page must be cross-origin isolated.
// vercel.json sends the same headers when this is deployed as static files.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers: isolation, port: 5173, strictPort: true },
  preview: { headers: isolation, port: 4173, strictPort: true },
  // libfx finds fx-core.wasm with `new URL(..., import.meta.url)`, and BrowserPod's
  // loader imports its runtime from the CDN with top-level await: keep both out of
  // the dependency pre-bundle so neither is rewritten.
  optimizeDeps: { exclude: ["libfx", "@leaningtech/browserpod"] },
  build: { target: "es2022" },
});
