// packages/noveo-sculta, checked with Noveo's own manifest parser and part rules (src/plugins/):
// its extension keeps its WebAssembly, asks only to write files, and its skill parses. The
// extension itself is build output; packages/noveo-sculta's own `npm test` runs it.
//   node --test scripts/noveo-sculta.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { parseManifest, isCompatible, requested, KEYWORDS } = await import("../src/plugins/manifest.ts");
const { resolveParts } = await import("../src/plugins/parts.ts");
const { partFilePaths } = await import("../src/plugins/partFiles.ts");

const DIR = fileURLToPath(new URL("../../../packages/noveo-sculta/", import.meta.url));
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.name === "node_modules" || e.name === "extensions" ? [] : e.isDirectory() ? walk(`${dir}${e.name}/`, base) : [`${dir}${e.name}`.slice(base.length)]);
// What `npm run build` adds before packing.
const files = [...walk(DIR), "extensions/sculta.js", "extensions/sculta.wasm"];
const pkg = JSON.parse(readFileSync(`${DIR}package.json`, "utf8"));
const parsed = parseManifest(pkg);

test("its package.json is a valid manifest that this Noveo runs, asking only to write files", () => {
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.ok(KEYWORDS.some((k) => pkg.keywords.includes(k)));
  assert.ok(isCompatible(parsed.manifest));
  assert.equal(pkg.license, "GPL-3.0-or-later", "it bundles Sculta, which is GPL-3.0-or-later");
  assert.deepEqual(requested(parsed.manifest), { permissions: ["files:write"], net: [] });
  for (const v of Object.values(pkg.devDependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, "pinned exactly");
});

test("install keeps the extension, its WebAssembly and the skill, and npm publishes them", () => {
  const parts = resolveParts(parsed.manifest, files);
  assert.deepEqual(parts, { tools: ["extensions/sculta.js"], skills: ["skills/sculta"], templates: [], commands: [], design: [] });
  const kept = partFilePaths(parts, files);
  assert.deepEqual(kept, ["extensions/sculta.js", "extensions/sculta.wasm", "skills/sculta/SKILL.md"]);
  for (const p of kept) assert.ok(pkg.files.some((f) => p === f || p.startsWith(`${f}/`)), `${p} wouldn't be published`);
});

test("the skill's name is its folder's", () => {
  const md = readFileSync(`${DIR}skills/sculta/SKILL.md`, "utf8");
  assert.match(md, /^---\nname: sculta\ndescription: .{40,}\n/);
});
