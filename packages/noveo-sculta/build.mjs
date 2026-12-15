// Builds the extension: src/server.mjs and Sculta's browser glue into one ES module
// (extensions/sculta.js), with Sculta's WebAssembly beside it (extensions/sculta.wasm), which
// the bundle loads with noveoHost.wasm(). Runs before npm pack and publish (prepack).
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// Its package exports the engine as "sculta-3d/wasm".
const wasm = require.resolve("sculta-3d/wasm");

mkdirSync("extensions", { recursive: true });
await build({
  entryPoints: ["src/server.mjs"],
  outfile: "extensions/sculta.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  logLevel: "warning",
});
copyFileSync(wasm, "extensions/sculta.wasm");
console.log("built extensions/sculta.js and extensions/sculta.wasm");
