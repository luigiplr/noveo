// The labs (lab/*.html: the preview path, the network, the disk) on plain Vite, without
// vinext: `pnpm lab` → http://localhost:5190/lab/preview.html. Same isolation as the app.
import { defineConfig } from "vite";
import { serviceWorker } from "./vite-sw";

export default defineConfig({
  // The Service Worker at /preview-sw.js (lab/preview.ts registers it), as the app's dev server serves it.
  plugins: [serviceWorker()],
  server: {
    port: 5190,
    strictPort: true,
    headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" },
    watch: { ignored: ["**/.smoke-profile/**", "**/.ui-profile*/**", "**/dist-disk/**"] },
  },
  optimizeDeps: { exclude: ["libfx", "unkernel"] },
});
