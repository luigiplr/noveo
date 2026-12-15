// The files make_pdf hands Typst, found in the document's source (src/media/typstRefs.ts), and
// typst.ts's real compiler with the bundled fonts (src/media/typstWork.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createTypstCompiler, CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler";
import { loadFonts } from "@myriaddreamin/typst.ts/dist/esm/options.init.mjs";
import { resolveRef, typstRefs, wrapperSource } from "../src/media/typstRefs.ts";

const file = (spec) => readFileSync(new URL(import.meta.resolve(spec)));

test("file-reading calls and keywords, not packages or URLs", () => {
  const src = `#import "@preview/cetz:0.3.0": canvas
#import "lib/util.typ": *
#include "chapters/one.typ"
#image("figs/a.png", width: 50%)
#let data = json( "data.json" )
#bibliography("refs.bib")
#image("https://example.com/x.png")
Plain "text.png" is not a reference.`;
  assert.deepEqual(typstRefs(src), ["lib/util.typ", "chapters/one.typ", "figs/a.png", "data.json", "refs.bib"]);
});

test("paths resolve from the file's folder, or the root with a leading slash", () => {
  assert.equal(resolveRef("docs/report.typ", "figs/a.png"), "docs/figs/a.png");
  assert.equal(resolveRef("docs/report.typ", "../logo.svg"), "logo.svg");
  assert.equal(resolveRef("docs/report.typ", "/public/logo.svg"), "public/logo.svg");
  assert.equal(resolveRef(".noveo-inline.typ", "a.png"), "a.png");
  assert.equal(resolveRef("report.typ", "../../etc/passwd"), null);
});

test("the wrapper includes the document from the root", () => {
  assert.match(wrapperSource("docs/report.typ"), /#include "\/docs\/report\.typ"\n$/);
});

/** The fonts a PDF embeds, from its (deflated) font dictionaries. */
function pdfFonts(pdf) {
  const text = Buffer.from(pdf).toString("latin1");
  const names = new Set();
  for (const m of text.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    let body = text.slice(start, text.indexOf("endstream", start));
    try { body = inflateSync(Buffer.from(body, "latin1")).toString("latin1"); } catch { /* not deflated */ }
    for (const f of body.matchAll(/\/BaseFont\s*\/[A-Z]{6}\+([\w-]+)/g)) names.add(f[1]);
  }
  for (const f of text.matchAll(/\/BaseFont\s*\/[A-Z]{6}\+([\w-]+)/g)) names.add(f[1]);
  return [...names].sort();
}

test("equations set in the bundled STIX Two Math, with no download", async () => {
  const fonts = [
    "@expo-google-fonts/libertinus-serif/400Regular/LibertinusSerif_400Regular.ttf",
    "@expo-google-fonts/libertinus-mono/400Regular/LibertinusMono_400Regular.ttf",
    "@expo-google-fonts/stix-two-math/400Regular/STIXTwoMath_400Regular.ttf",
  ].map(file);
  const c = createTypstCompiler();
  await c.init({ getModule: () => file("@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm"), beforeBuild: [loadFonts(fonts, { assets: false })] });
  c.mapShadow("/doc.typ", new TextEncoder().encode("The sum $sum_(i=1)^n i = (n(n+1))/2$ and `code`.\n"));
  c.mapShadow("/main.typ", new TextEncoder().encode(wrapperSource("doc.typ")));
  const out = await c.compile({ mainFilePath: "/main.typ", format: CompileFormatEnum.pdf, diagnostics: "unix" });
  assert.deepEqual(out.diagnostics ?? [], []);
  assert.ok(out.result);
  assert.equal(Buffer.from(out.result.subarray(0, 5)).toString(), "%PDF-");
  assert.deepEqual(pdfFonts(out.result), ["LibertinusMono-Regular", "LibertinusSerif-Regular", "STIXTwoMath-Regular"]);
});
