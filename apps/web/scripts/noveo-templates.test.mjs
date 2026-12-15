// The nine independently published packages mirrored from github.com/luigiplr/noveo-templates,
// checked with Noveo's own manifest parser and part rules.
//   node --test apps/web/scripts/noveo-templates.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { parseManifest, isCompatible, requested, KEYWORDS } = await import("../src/plugins/manifest.ts");
const { resolveParts } = await import("../src/plugins/parts.ts");
const { partFilePaths } = await import("../src/plugins/partFiles.ts");
const { TemplateMetaSchema } = await import("../src/plugins/templates.ts");
const { onWarmStarter } = await import("../src/plugins/warmStarter.ts");

const ROOT = fileURLToPath(new URL("../../../packages/", import.meta.url));
const names = ["noveo-devcanvas", "noveo-agentflow", "noveo-swarmkit", "noveo-tempo", "noveo-vantage", "noveo-northstar", "noveo-morgan-lee", "noveo-release-notes", "noveo-form-function"];
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.name === "node_modules" || entry.name === ".next" || entry.name === "out" ? [] :
    entry.isDirectory() ? walk(`${dir}${entry.name}/`, base) : [`${dir}${entry.name}`.slice(base.length)]);
const packages = names.map((name) => {
  const dir = `${ROOT}${name}/`;
  const pkg = JSON.parse(readFileSync(`${dir}package.json`, "utf8"));
  return { name, dir, pkg, files: walk(dir), parsed: parseManifest(pkg) };
});
const read = (dir, path) => readFileSync(dir + path, "utf8");

test("all nine mirrored packages are valid and ask for no access", () => {
  assert.equal(packages.length, 9);
  for (const { name, pkg, parsed } of packages) {
    assert.equal(parsed.ok, true, `${name}: ${JSON.stringify(parsed.errors)}`);
    assert.equal(pkg.name, name);
    assert.ok(KEYWORDS.some((k) => pkg.keywords.includes(k)));
    assert.ok(isCompatible(parsed.manifest));
    assert.equal(pkg.repository.url, "git+https://github.com/luigiplr/noveo-templates.git");
    assert.equal(pkg.repository.directory, `packages/${name}`);
    assert.deepEqual(requested(parsed.manifest), { permissions: [], net: [] });
  }
});

test("each mirror publishes exactly one instant Next.js template and gallery image", () => {
  for (const { name, dir, pkg, files, parsed } of packages) {
    const parts = resolveParts(parsed.manifest, files);
    assert.equal(parts.templates.length, 1, `${name} must contain one template`);
    assert.deepEqual({ ...parts, templates: [] }, { tools: [], skills: [], templates: [], commands: [], design: [] });
    for (const path of partFilePaths(parts, files)) {
      assert.ok(pkg.files.some((file) => path === file || path.startsWith(`${file}/`)), `${name}: ${path} wouldn't be published`);
    }
    const folder = parts.templates[0];
    const meta = TemplateMetaSchema.parse(JSON.parse(read(dir, `${folder}/template.json`)));
    assert.equal(meta.kind, "next");
    assert.ok(onWarmStarter(JSON.parse(read(dir, `${folder}/package.json`))), `${name} should open instantly`);
    assert.ok(meta.image && files.includes(`${folder}/${meta.image}`), `${name} needs its gallery image`);
    assert.ok(!files.some((path) => /node_modules|\.next\/|\/out\/|next\.config/.test(path)));
  }
});
