// Builds the plugin's tool server: src/server.mjs and culori into one ES module (tools/design.js).
// Runs before npm pack and publish (prepack).
import { build } from "esbuild";

await build({
  entryPoints: ["src/server.mjs"],
  outfile: "tools/design.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  logLevel: "warning",
});
console.log("built tools/design.js");
