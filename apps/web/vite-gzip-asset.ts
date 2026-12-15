import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/**
 * `import asset from "<file>?gzip"`: `{ url, gzip }`. A build emits the file gzipped (DuckDB's
 * Wasm is 34 MB, over Workers Static Assets' 25 MiB per file) and the page unpacks it with
 * DecompressionStream; dev serves the file as it is. Vite has no built-in for this.
 * Only the page loads these: the Worker's and the server's builds get an empty stand-in, since
 * Cloudflare's plugin turns a .wasm import there into a Wasm module, not a file this can read.
 */
export function gzipAsset(): Plugin {
  const PREFIX = "\0gzip-asset:";
  const STUB = "\0gzip-asset-stub";
  let build = false;
  return {
    name: "factory-gzip-asset",
    enforce: "pre",
    configResolved(config) { build = config.command === "build"; },
    async resolveId(id, importer) {
      if (!id.endsWith("?gzip")) return null;
      if (this.environment.config.consumer !== "client") return STUB;
      const target = await this.resolve(id.slice(0, -"?gzip".length), importer, { skipSelf: true });
      return target ? PREFIX + target.id : null;
    },
    load(id) {
      if (id === STUB) return `export default { url: "", gzip: false };`;
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length);
      if (!build) return `import url from ${JSON.stringify(`${file}?url`)};\nexport default { url, gzip: false };`;
      const ref = this.emitFile({ type: "asset", name: `${basename(file)}.gz`, source: gzipSync(readFileSync(file), { level: 9 }) });
      return `export default { url: import.meta.ROLLUP_FILE_URL_${ref}, gzip: true };`;
    },
  };
}
