import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/**
 * `import asset from "<file>?gzip"`: `{ url, gzip }`. A build emits the file gzipped (DuckDB's
 * Wasm is 34 MB, over Workers Static Assets' 25 MiB per file) and the page unpacks it with
 * DecompressionStream; dev serves the file as it is. Vite has no built-in for this.
 */
export function gzipAsset(): Plugin {
  const PREFIX = "\0gzip-asset:";
  let build = false;
  return {
    name: "factory-gzip-asset",
    enforce: "pre",
    configResolved(config) { build = config.command === "build"; },
    async resolveId(id, importer) {
      if (!id.endsWith("?gzip")) return null;
      const target = await this.resolve(id.slice(0, -"?gzip".length), importer, { skipSelf: true });
      return target ? PREFIX + target.id : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length);
      if (!build) return `import url from ${JSON.stringify(`${file}?url`)};\nexport default { url, gzip: false };`;
      const ref = this.emitFile({ type: "asset", name: `${basename(file)}.gz`, source: gzipSync(readFileSync(file), { level: 9 }) });
      return `export default { url: import.meta.ROLLUP_FILE_URL_${ref}, gzip: true };`;
    },
  };
}
