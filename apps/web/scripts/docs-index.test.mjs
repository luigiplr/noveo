// search_docs's sources (scripts/build-docs-index.mjs): each has its licence and version and a
// file named by its hash on docs.noveo.dev, the tool's enum lists them all, every kind's sources
// exist, and what a kind loads stays small. With the built files on hand (after a build), their
// hashes match and Tailwind's text stays out.   node --test scripts/docs-index.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { TARGETS } from "../src/targets.ts";

const manifest = JSON.parse(readFileSync(new URL("../src/mcp/docs-manifest.json", import.meta.url), "utf8"));
const ids = Object.keys(manifest.sources);
const OUT = new URL("../node_modules/.cache/docs-out/", import.meta.url);

test("each source carries its licence, version and a hashed file on the docs host", () => {
  assert.equal(manifest.base, "https://docs.noveo.dev/");
  for (const [id, s] of Object.entries(manifest.sources)) {
    assert.ok(s.license && s.version && s.label, `${id} has a licence, version and label`);
    assert.match(s.file, new RegExp(`^${id}\\.[0-9a-f]{12}\\.json\\.gz$`), `${id}'s file is named by its hash`);
  }
});

test("search_docs's enum lists every source", () => {
  const tools = readFileSync(new URL("../src/mcp/webTools.ts", import.meta.url), "utf8");
  const listed = JSON.parse(tools.match(/source: \{ type: "string", enum: (\[[^\]]*\])/)[1]);
  assert.deepEqual([...listed].sort(), [...ids].sort());
});

test("each kind's sources exist, and what it loads stays small", () => {
  for (const t of Object.values(TARGETS)) {
    for (const id of t.docs) assert.ok(ids.includes(id), `${t.kind}: ${id} is a source`);
    const bytes = t.docs.reduce((n, id) => n + manifest.sources[id].bytes, 0);
    assert.ok(bytes < 2.5 * 2 ** 20, `${t.kind} loads ${(bytes / 2 ** 20).toFixed(2)} MB gzipped`);
  }
});

test("the built files match their hashes, and Tailwind's text isn't in them", { skip: !existsSync(OUT) && "not built here" }, () => {
  for (const [id, s] of Object.entries(manifest.sources)) {
    const url = new URL(s.file, OUT);
    if (!existsSync(url)) continue;
    const json = gunzipSync(readFileSync(url));
    assert.equal(createHash("sha256").update(json).digest("hex").slice(0, 12), s.file.split(".")[1], `${id}'s name is its hash`);
    if (id === "tailwind") assert.ok(JSON.parse(json).docs.every((d) => d.text === ""));
  }
});
