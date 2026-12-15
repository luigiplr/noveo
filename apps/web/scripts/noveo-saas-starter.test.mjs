// The example package in packages/noveo-saas-starter, checked with Noveo's own manifest parser
// and part rules (src/plugins/), so what's in the repo is what a published copy would install.
//   node --test scripts/noveo-saas-starter.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { parseManifest, isCompatible, requested, KEYWORDS } = await import("../src/plugins/manifest.ts");
const { resolveParts } = await import("../src/plugins/parts.ts");
const { partFilePaths } = await import("../src/plugins/partFiles.ts");
const { ThemeSchema } = await import("../src/plugins/themes.ts");
const { TemplateMetaSchema } = await import("../src/plugins/templates.ts");
const { parsePrompt } = await import("../src/plugins/prompts.ts");
const { onWarmStarter } = await import("../src/plugins/warmStarter.ts");

const DIR = fileURLToPath(new URL("../../../packages/noveo-saas-starter/", import.meta.url));
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(`${dir}${e.name}/`, base) : [`${dir}${e.name}`.slice(base.length)]);
const files = walk(DIR);
const read = (p) => readFileSync(DIR + p, "utf8");
const pkg = JSON.parse(read("package.json"));
const parsed = parseManifest(pkg);

test("its package.json is a valid manifest that this Noveo runs", () => {
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.ok(KEYWORDS.some((k) => pkg.keywords.includes(k)));
  assert.ok(isCompatible(parsed.manifest));
  assert.ok(["MIT", "Apache-2.0"].includes(pkg.license));
  assert.deepEqual(requested(parsed.manifest), { permissions: [], net: [] }, "it runs no code, so it asks for nothing");
});

test("it has one template, one skill, one prompt and one theme, and no extension", () => {
  const parts = resolveParts(parsed.manifest, files);
  assert.deepEqual(parts, {
    tools: [],
    skills: ["skills/saas-pages"],
    templates: ["templates/saas-starter"],
    commands: ["prompts/pricing-page.md"],
    design: ["themes/ember.json"],
  });
  // npm publishes what `files` lists: every part is in it.
  for (const p of partFilePaths(parts, files)) assert.ok(pkg.files.some((f) => p === f || p.startsWith(`${f}/`)), `${p} wouldn't be published`);
});

test("each part checks out", () => {
  const t = TemplateMetaSchema.parse(JSON.parse(read("templates/saas-starter/template.json")));
  assert.equal(t.kind, "next");
  assert.ok(onWarmStarter(JSON.parse(read("templates/saas-starter/package.json"))), "the template should be instant");
  assert.ok(files.includes("templates/saas-starter/app/layout.jsx") && files.includes("templates/saas-starter/app/page.jsx"));
  assert.ok(!files.some((f) => f.startsWith("templates/saas-starter/next.config.")), "Noveo supplies next.config itself");
  const theme = ThemeSchema.safeParse(JSON.parse(read("themes/ember.json")));
  assert.equal(theme.success, true, JSON.stringify(theme.error?.issues));
  const prompt = parsePrompt(read("prompts/pricing-page.md"), "pricing-page.md");
  assert.equal(prompt.name, "pricing-page");
  assert.match(prompt.body, /\$ARGUMENTS/);
  const skill = read("skills/saas-pages/SKILL.md");
  assert.match(skill, /^---\nname: saas-pages\ndescription: .+\n/, "the skill's name is its folder's");
});
