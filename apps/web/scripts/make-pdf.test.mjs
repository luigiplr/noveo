// The files make_pdf hands Typst, found in the document's source (src/media/typstRefs.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveRef, typstRefs, usesMath, wrapperSource } from "../src/media/typstRefs.ts";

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

test("math is an unescaped $", () => {
  assert.equal(usesMath("Area $pi r^2$."), true);
  assert.equal(usesMath("$x$"), true);
  assert.equal(usesMath("Costs \\$5."), false);
  assert.equal(usesMath("No math here."), false);
});

test("the wrapper includes the document from the root", () => {
  assert.match(wrapperSource("docs/report.typ"), /#include "\/docs\/report\.typ"\n$/);
});
