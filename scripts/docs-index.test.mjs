// The bundled docs index (scripts/build-docs-index.mjs): every source has its licence and
// version, Tailwind's text stays out, and it stays a reasonable size.   node --test scripts/docs-index.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const raw = readFileSync(new URL("../src/mcp/docs-index.json", import.meta.url));
const index = JSON.parse(raw);
const search = readFileSync(new URL("../src/mcp/docsSearch.ts", import.meta.url), "utf8");
const listed = JSON.parse(search.match(/DOC_SOURCES = (\[[^\]]*\])/)[1]);

test("each source is searchable and carries its licence and version", () => {
  const sources = new Set(index.docs.map((d) => d.source));
  assert.deepEqual([...sources].sort(), [...listed].sort());
  for (const s of sources) {
    assert.ok(index.licenses[s], `${s} has no licence`);
    assert.ok(index.versions[s], `${s} has no version`);
  }
});

test("Tailwind's text isn't bundled (not openly licensed)", () => {
  assert.ok(index.docs.filter((d) => d.source === "tailwind").every((d) => d.text === ""));
});

test("the index stays small enough to fetch on the first search", () => {
  assert.ok(gzipSync(raw).length < 2.5 * 2 ** 20, `${(gzipSync(raw).length / 2 ** 20).toFixed(2)} MB gzipped`);
});
