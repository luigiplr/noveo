import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { Plugin } from "vite";
import { ASSET_ORIGIN } from "./src/assetHost.ts";

/** Where a build leaves the files for the asset host (scripts/stage-assets.mjs lists them, scripts/upload-assets.mjs uploads them). */
export const LARGE_DIR = "dist/large";

// Workers Static Assets' per-file limit (scripts/stage-assets.mjs checks the build against it).
const STATIC_LIMIT = 25 * 2 ** 20;

/**
 * `import url from "<file>?large"`: the file's URL. A build gives it a content-hashed name on the
 * asset host (src/assetHost.ts, `assets/<name>-<hash><ext>`) and writes it to dist/large/ for the
 * deploy to upload, since Workers Static Assets refuses anything over 25 MiB (DuckDB's Wasm is
 * 34 MB, ffmpeg's 32 MB, Biome's 70 MB, Typst's 28 MB). Dev serves the file from its own origin,
 * as `?url` does. Vite has no built-in for a file served from another host.
 * Only the page loads these: the Worker's and the server's builds get an empty stand-in, since
 * Cloudflare's plugin turns a .wasm import there into a Wasm module, not a file. A Web Worker's
 * bundle doesn't run this plugin either, so a worker gets the URL from the page (src/media/typst.ts).
 */
export function largeAsset(): Plugin {
  const PREFIX = "\0large-asset:";
  const STUB = "\0large-asset-stub";
  let build = false;
  let out = "";
  return {
    name: "noveo-large-asset",
    enforce: "pre",
    configResolved(config) {
      build = config.command === "build";
      out = join(config.root, LARGE_DIR);
    },
    buildStart() {
      if (build && this.environment.name === "client") rmSync(out, { recursive: true, force: true });
    },
    async resolveId(id, importer) {
      if (!id.endsWith("?large")) return null;
      if (this.environment.config.consumer !== "client") return STUB;
      const target = await this.resolve(id.slice(0, -"?large".length), importer, { skipSelf: true });
      return target ? PREFIX + target.id : null;
    },
    load(id) {
      if (id === STUB) return `export default "";`;
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length);
      if (!build) return `export { default } from ${JSON.stringify(`${file}?url`)};`;
      const bytes = readFileSync(file);
      const ext = extname(file);
      const name = `${basename(file, ext)}-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}${ext}`;
      mkdirSync(join(out, "assets"), { recursive: true });
      writeFileSync(join(out, "assets", name), bytes);
      return `export default ${JSON.stringify(`${ASSET_ORIGIN}/assets/${name}`)};`;
    },
    // wasm-bindgen's glue (Biome's, for one) falls back to `new URL("<name>.wasm", import.meta.url)`
    // when it isn't handed the Wasm, and Vite copies whatever that names into the static assets,
    // where a file this size can't go. The page always hands it the `?large` URL, so a build marks
    // that fallback @vite-ignore for a file over the limit, and Vite leaves it alone.
    transform: {
      filter: { id: /node_modules/, code: /import\.meta\.url/ },
      handler(code, id) {
        if (!build || this.environment.config.consumer !== "client") return null;
        let changed = false;
        const next = code.replace(/\bnew\s+URL\s*\(\s*(['"])([^'"]+\.wasm)\1(\s*,\s*import\.meta\.url\s*\))/g, (whole, q: string, file: string, rest: string) => {
          let size = 0;
          try { size = statSync(join(dirname(id.split("?")[0]), file)).size; } catch { return whole; }
          if (size <= STATIC_LIMIT) return whole;
          changed = true;
          return `new URL(/* @vite-ignore */ ${q}${file}${q}${rest}`;
        });
        return changed ? { code: next, map: null } : null;
      },
    },
  };
}
