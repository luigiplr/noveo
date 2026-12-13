// Renders the link-preview card (Open Graph and X) to app/opengraph-image.png, which vinext
// serves at /opengraph-image with og:image and twitter:image tags (app/layout.tsx).
// The layout is scripts/og/card.svg; scripts/og/card.py sets its text in Geist as outlines.
// Needs uv (https://docs.astral.sh/uv/) for the Python step. Run after changing either:
//   node scripts/og-image.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(import.meta.url);
const woff2 = (pkg, file) => require.resolve(`${pkg}/files/${file}`);

const svg = execFileSync(
  "uvx",
  ["--quiet", "--from", "fonttools[woff]==4.55.0", "--with", "uharfbuzz==0.41.0", "python", "-I", here("./og/card.py"),
    woff2("@fontsource-variable/geist", "geist-latin-wght-normal.woff2"),
    woff2("@fontsource-variable/geist-mono", "geist-mono-latin-wght-normal.woff2"),
    here("./og/card.svg")],
  { encoding: "utf8", maxBuffer: 16 << 20 },
);

await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
writeFileSync(here("../app/opengraph-image.png"), png);
console.log(`app/opengraph-image.png  1200×630  ${(png.length / 1024).toFixed(0)} KB`);
