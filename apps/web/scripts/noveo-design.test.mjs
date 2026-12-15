// packages/noveo-design, checked with Noveo's own manifest parser and part rules (src/plugins/):
// its tools, skill and command install and publish, its hooks need the permission it asks for,
// and its settings parse. The tool server is build output; the plugin's own `npm test` runs it.
//   node --test scripts/noveo-design.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { parseManifest, isCompatible, requested, KEYWORD } = await import("../src/plugins/manifest.ts");
const { resolveParts } = await import("../src/plugins/parts.ts");
const { partFilePaths } = await import("../src/plugins/partFiles.ts");
const { parsePrompt } = await import("../src/plugins/prompts.ts");

const DIR = fileURLToPath(new URL("../../../packages/noveo-design/", import.meta.url));
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  ["node_modules", "tools", "test", "src"].includes(e.name) && dir === base ? [] : e.isDirectory() ? walk(`${dir}${e.name}/`, base) : [`${dir}${e.name}`.slice(base.length)]);
// What `npm run build` adds before packing.
const files = [...walk(DIR), "tools/design.js"];
const pkg = JSON.parse(readFileSync(`${DIR}package.json`, "utf8"));
const parsed = parseManifest(pkg);

test("its package.json is a valid manifest that this Noveo runs", () => {
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.ok(pkg.keywords.includes(KEYWORD));
  assert.ok(isCompatible(parsed.manifest));
  assert.deepEqual(requested(parsed.manifest), { permissions: ["files:read", "files:write", "storage", "hooks", "preview:style"], net: [] });
  const c = parsed.manifest.contributes;
  assert.deepEqual(c.hooks.map((h) => h.event), ["tool:before", "tool:after"]);
  assert.ok(new RegExp(c.hooks[0].match).test("write_file") && !new RegExp(c.hooks[0].match).test("read_file"));
  assert.deepEqual(Object.keys(c.settings), ["notes", "strict"]);
  for (const v of Object.values(pkg.devDependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, "pinned exactly");
});

test("install keeps the tools, the skill and the command, and npm publishes them", () => {
  const parts = resolveParts(parsed.manifest, files);
  assert.deepEqual(parts, { tools: ["tools/design.js"], skills: ["skills/design-system"], commands: ["commands/design-system.md"], templates: [], design: [] });
  for (const p of partFilePaths(parts, files)) assert.ok(pkg.files.some((f) => p === f || p.startsWith(`${f}/`)), `${p} wouldn't be published`);
});

test("the skill and the command read", () => {
  assert.match(readFileSync(`${DIR}skills/design-system/SKILL.md`, "utf8"), /^---\nname: design-system\ndescription: .{40,}\n/);
  const cmd = parsePrompt(readFileSync(`${DIR}commands/design-system.md`, "utf8"), "design-system.md");
  assert.equal(cmd.name, "design-system");
  assert.match(cmd.body, /\$ARGUMENTS/);
});
