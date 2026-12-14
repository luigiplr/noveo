// The labs (lab/*.html: the preview path, the network, the disk) on plain Vite, without
// vinext: `pnpm lab` → http://localhost:5190/lab/preview.html. Same isolation as the app.
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5190,
    strictPort: true,
    headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" },
    watch: { ignored: ["**/.smoke-profile/**", "**/.ui-profile*/**", "**/dist-disk/**"] },
  },
  optimizeDeps: { exclude: ["libfx", "unkernel"] },
});
