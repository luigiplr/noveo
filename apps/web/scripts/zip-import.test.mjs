// src/zipImport.ts: a .zip as the files the Import folder dialog takes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { fromZip } from "../src/zipImport.ts";

const zip = (files) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const paths = (p) => p.files.map((f) => f.path).sort();

test("one top folder becomes the root and names the project", async () => {
  const p = fromZip("download.zip", zip({ "my-app/package.json": "{}", "my-app/app/page.tsx": "x", "__MACOSX/my-app/._page.tsx": "junk" }));
  assert.equal(p.name, "my-app");
  assert.deepEqual(paths(p), ["app/page.tsx", "package.json"]);
  const page = p.files.find((f) => f.path === "app/page.tsx");
  assert.equal(page.size, 1);
  const file = await page.file();
  assert.equal(file.name, "page.tsx");
  assert.equal(await file.text(), "x");
});

test("loose files keep their paths and the zip's name", () => {
  const p = fromZip("Site.ZIP", zip({ "index.html": "<p>", "css/a.css": "a" }));
  assert.equal(p.name, "Site");
  assert.deepEqual(paths(p), ["css/a.css", "index.html"]);
});

test("skips dependencies, build output and unsafe paths; notes .git", () => {
  const p = fromZip("a.zip", zip({ "r/node_modules/x/i.js": "1", "r/.next/b": "1", "r/.git/HEAD": "ref", "r/.DS_Store": "", "r/ok.ts": "1", "r/../evil": "1" }));
  assert.deepEqual(paths(p), [".git/HEAD", "ok.ts"]);
  assert.ok(p.hasGit);
  assert.deepEqual([...p.skipped.keys()].sort(), [".next", "node_modules"]);
});
