// A package's non-extension parts (src/plugins/): the files install keeps, and the skills,
// templates, prompts and themes read back from the store, with the person's part filters and
// on/off switch. The example package (packages/noveo-saas-starter) is installed into a store on
// a Map, as install would after checking it; nothing touches the network or Linux.
//   node --test scripts/plugins-parts.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";

const { createPluginStore } = await import("../src/plugins/store.ts");
const { parseManifest } = await import("../src/plugins/manifest.ts");
const { resolveParts } = await import("../src/plugins/parts.ts");
const { partFilePaths, filesInParts } = await import("../src/plugins/partFiles.ts");
const { activePlugins } = await import("../src/plugins/active.ts");
const { listTemplates, templateFiles } = await import("../src/plugins/templates.ts");
const { listPrompts, expandPrompt, expandPromptCommand, parsePrompt } = await import("../src/plugins/prompts.ts");
const { listThemes, applyTheme, applyToCss, applyToDesign, applyToLayout, themeCss, ThemeSchema } = await import("../src/plugins/themes.ts");
const { connectPluginSkills, skillFilesOf } = await import("../src/plugins/pluginSkills.ts");
const { WARM_PACKAGES, onWarmStarter } = await import("../src/plugins/warmStarter.ts");

const DIR = fileURLToPath(new URL("../../../packages/noveo-saas-starter/", import.meta.url));
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(`${dir}${e.name}/`, base) : [`${dir}${e.name}`.slice(base.length)]);

function memoryKv() {
  const m = new Map();
  return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k), m };
}

/** The example package as install hands it to the store: parts and their files only. */
function verifiedExample(extra = {}) {
  const all = new Map(walk(DIR).map((p) => [p, new Uint8Array(readFileSync(DIR + p))]));
  for (const [p, t] of Object.entries(extra)) all.set(p, new TextEncoder().encode(t));
  const manifest = parseManifest(JSON.parse(readFileSync(DIR + "package.json", "utf8"))).manifest;
  const parts = resolveParts(manifest, [...all.keys()]);
  return {
    source: { kind: "npm", name: manifest.name, version: manifest.version },
    name: manifest.name, version: manifest.version, integrity: "sha512-test", manifest, parts,
    bundles: Object.fromEntries(partFilePaths(parts, all.keys()).map((p) => [p, all.get(p)])),
  };
}

async function installed(extra) {
  const kv = memoryKv();
  const store = createPluginStore(kv, () => 1);
  await store.install(verifiedExample(extra), { permissions: [], net: [] });
  return { store, kv, id: "npm:noveo-saas-starter" };
}

test("install keeps every part's files, and leaves out node_modules, .next and the package's other files", () => {
  const parts = { extensions: ["dist/a.js"], skills: ["skills/x"], templates: ["templates/t"], prompts: ["prompts/p.md"], themes: ["themes/z.json"] };
  const files = ["dist/a.js", "dist/b.js", "skills/x/SKILL.md", "skills/x/ref/a.md", "skills/y/SKILL.md", "templates/t/app/page.jsx",
    "templates/t/node_modules/react/index.js", "templates/t/.next/cache", "templates/t/.DS_Store", "prompts/p.md", "themes/z.json", "README.md"];
  assert.deepEqual(partFilePaths(parts, files), ["dist/a.js", "prompts/p.md", "skills/x/SKILL.md", "skills/x/ref/a.md", "templates/t/app/page.jsx", "themes/z.json"]);
  const bytes = Object.fromEntries(files.map((f) => [f, new Uint8Array([1])]));
  assert.deepEqual(Object.keys(filesInParts({ ...parts, templates: [] }, bytes)).sort(), ["dist/a.js", "prompts/p.md", "skills/x/SKILL.md", "skills/x/ref/a.md", "themes/z.json"]);
});

test("the store gives the files of the parts that are on, and nothing for a package that's off", async () => {
  const { store, id } = await installed();
  const files = await store.files(id);
  assert.ok(files["templates/saas-starter/app/page.jsx"]);
  assert.ok(files["skills/saas-pages/SKILL.md"]);
  assert.ok(!files["package.json"] && !files["README.md"], "only parts are kept");
  assert.deepEqual(await store.bundles(id), {}, "no extension bundles");

  await store.setFilter(id, { templates: [], themes: ["!themes/ember.json"] });
  const narrowed = await store.files(id);
  assert.ok(!Object.keys(narrowed).some((p) => p.startsWith("templates/") || p.startsWith("themes/")));
  assert.ok(narrowed["prompts/pricing-page.md"]);

  await store.setEnabled(id, false);
  assert.deepEqual(await activePlugins(store), []);
});

test("templates: listed with their metadata, instant on the warm starter, files without template.json", async () => {
  const { store, id } = await installed();
  const list = await listTemplates(store);
  assert.deepEqual(list.map(({ bytes: _b, fileCount: _c, ...t }) => t), [{
    spec: id, slug: "saas-starter", name: "SaaS starter", description: "Landing page, pricing and a dashboard shell",
    kind: "next", instant: true, pluginLabel: "SaaS starter",
  }]);
  const t = await templateFiles(`${id}@0.1.0`, "saas-starter", store);
  assert.ok(t.files["app/layout.jsx"] && t.files["package.json"]);
  assert.equal(t.files["template.json"], undefined);
  await assert.rejects(templateFiles(id, "nope", store), /no template called nope/);
  await assert.rejects(templateFiles("npm:other", "saas-starter", store), /isn't installed/);
  await store.setFilter(id, { templates: [] });
  assert.deepEqual(await listTemplates(store), []);
});

test("templates: one that needs more than the warm starter isn't instant", async () => {
  assert.equal(onWarmStarter({ dependencies: { next: WARM_PACKAGES.next, zod: "4.0.0" } }), false);
  assert.equal(onWarmStarter({ dependencies: { next: WARM_PACKAGES.next, react: "^19.0.0" } }), true);
  assert.equal(onWarmStarter({ dependencies: { next: "15.0.0" } }), false);
  assert.equal(onWarmStarter(null), true);
});

test("prompts: listed as commands, with $ARGUMENTS filled in", async () => {
  const { store } = await installed({ "prompts/help.md": "---\ndescription: Clashes with a built-in\n---\nHelp me." });
  const list = await listPrompts(store);
  assert.deepEqual(list.map((p) => p.command).sort(), ["noveo-saas-starter-help", "pricing-page"]);
  const out = await expandPromptCommand("/pricing-page two plans, $9 and $29", store);
  assert.match(out, /What the person said about the plans: two plans, \$9 and \$29/);
  assert.equal(await expandPromptCommand("/help", store), null, "built-in commands stay the composer's");
  assert.equal(await expandPromptCommand("/unknown x", store), null);
  assert.equal(expandPrompt("Do it.", "now"), "Do it.\n\nnow");
  assert.equal(expandPrompt("Say $ARGUMENTS", "$$ and $&"), "Say $$ and $&", "arguments go in as typed");
  assert.deepEqual(parsePrompt("Just a body", "plain.md"), { name: "plain", description: "", body: "Just a body" });
  assert.throws(() => parsePrompt("---\nname: x\n---\n", "x.md"), /no prompt/);
});

test("themes: validated, and written into globals.css, the layout, package.json and DESIGN.md", async () => {
  const { store, id } = await installed();
  const [theme] = await listThemes(store);
  assert.equal(theme.id, `${id}#ember`);
  assert.equal(ThemeSchema.safeParse({ name: "x", colors: { brand: "red; } body { display:none" } }).success, false, "no CSS injection");
  assert.equal(ThemeSchema.safeParse({ name: "x", colors: { brand: "#fff" }, fonts: { sans: "some-remote-font" } }).success, false, "only the starter's fonts");

  const disk = new Map(Object.entries({
    "app/globals.css": '@import "tailwindcss";\n\n@theme {\n  --color-brand: blue;\n}\n',
    "app/layout.jsx": 'import "./globals.css";\n\nexport default function L({ children }) { return children; }\n',
    "package.json": JSON.stringify({ dependencies: { next: "16.4.6" } }),
    "DESIGN.md": "# Design\n\n## This app\n\nA thing.\n\n## Colour\n\nRules.\n",
  }));
  const files = { readFile: async (p) => disk.get(p) ?? null, writeFile: async (p, t) => void disk.set(p, t) };
  const r = await applyTheme(theme.id, { files, store });
  assert.equal(r.theme, "Ember");
  assert.deepEqual(r.changed.sort(), ["DESIGN.md", "app/globals.css", "app/layout.jsx", "package.json"]);
  const css = disk.get("app/globals.css");
  assert.ok(css.indexOf("--color-brand: blue") < css.indexOf("--color-brand: oklch(0.58"), "the theme comes last, so it wins");
  assert.match(css, /--font-display: "Fraunces Variable"/);
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(disk.get("app/layout.jsx"), /^import "\.\/globals\.css";\nimport "@fontsource-variable\/instrument-sans";\nimport "@fontsource-variable\/fraunces";/);
  assert.equal(JSON.parse(disk.get("package.json")).dependencies["@fontsource-variable/fraunces"], WARM_PACKAGES["@fontsource-variable/fraunces"]);
  assert.ok(disk.get("DESIGN.md").indexOf("## Theme: Ember") < disk.get("DESIGN.md").indexOf("## Colour"));

  // Applying it again changes nothing; another theme replaces it in place.
  const again = await applyTheme(theme.id, { files, store });
  assert.deepEqual(again.changed, []);
  const other = ThemeSchema.parse({ name: "Mono", colors: { brand: "#111111" } });
  const swapped = applyToCss(disk.get("app/globals.css"), other);
  assert.equal(swapped.split("noveo-theme:start").length, 2);
  assert.ok(!swapped.includes("Ember") && swapped.includes("--color-brand: #111111"));
  assert.equal(applyToDesign(applyToDesign("", other), other).split("## Theme: Mono").length, 2);
  assert.equal(applyToLayout('import "@fontsource-variable/fraunces/wght.css";\n', ThemeSchema.parse({ name: "F", colors: { a: "#000" }, fonts: { display: "@fontsource-variable/fraunces" } })).split("fraunces").length, 2);
  assert.match(themeCss(other), /^\/\* noveo-theme:start \*\//);
  await assert.rejects(applyTheme("npm:x#y", { files, store }), /isn't installed/);
  await assert.rejects(applyTheme(theme.id, { files: { readFile: async () => null, writeFile: async () => {} }, store }), /no app\/globals\.css/);
});

test("skills: served over MCP from the stored files, checked by SkillsClient, only the folders left on", async () => {
  const { store, id } = await installed({ "skills/second/SKILL.md": "---\nname: second\ndescription: Another one.\n---\nBody.", "skills/mismatch/SKILL.md": "---\nname: other-name\ndescription: x\n---\n" });
  let [a] = await activePlugins(store);
  assert.deepEqual(Object.keys(skillFilesOf(a)).sort(), ["mismatch/SKILL.md", "saas-pages/SKILL.md", "second/SKILL.md"]);
  const warn = console.warn;
  console.warn = () => {};
  const conn = await connectPluginSkills(a);
  console.warn = warn;
  const reader = new SkillsClient(conn.client, { skipInvalid: true });
  assert.equal(reader.supported, true);
  const { skills } = await reader.list();
  assert.deepEqual(skills.map((s) => s.uri).sort(), [
    "skill://package/noveo-saas-starter/saas-pages/SKILL.md",
    "skill://package/noveo-saas-starter/second/SKILL.md",
  ], "a skill whose name isn't its folder's is left out");
  const saas = skills.find((s) => s.uri.includes("saas-pages"));
  assert.match((await reader.read(saas)).text, /## Pricing/);
  await conn.close();

  await store.setFilter(id, { skills: ["!skills/second", "!skills/mismatch"] });
  [a] = await activePlugins(store);
  assert.deepEqual(Object.keys(skillFilesOf(a)), ["saas-pages/SKILL.md"]);
  await store.setFilter(id, { skills: [] });
  [a] = await activePlugins(store);
  assert.equal(await connectPluginSkills(a), null);
});

test("the warm starter list matches what scripts/bake-disk.mjs installs", () => {
  const bake = readFileSync(fileURLToPath(new URL("./bake-disk.mjs", import.meta.url)), "utf8");
  const deps = /dependencies: (\{[^}]*\}), devDependencies: (\{[^}]*\})/.exec(bake);
  assert.ok(deps, "bake-disk.mjs should still write the starter's package.json inline");
  const obj = (s) => Object.fromEntries([...s.matchAll(/"?([@\w/.-]+)"?: "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(WARM_PACKAGES, { ...obj(deps[1]), ...obj(deps[2]) });
});


test("extensions keep the WebAssembly beside them, and the store hands it over by path from the bundle's folder", async () => {
  const { toolAssetPaths, toolAssets } = await import("../src/plugins/partFiles.ts");
  const files = ["extensions/sculta.js", "extensions/wasm/sculta.wasm", "extensions/node_modules/x/y.wasm", "other/z.wasm", "README.md"];
  const parts = { extensions: ["extensions/sculta.js"], skills: [], templates: [], prompts: [], themes: [] };
  assert.deepEqual(toolAssetPaths("extensions/sculta.js", files), ["extensions/wasm/sculta.wasm"]);
  assert.deepEqual(partFilePaths(parts, files), ["extensions/sculta.js", "extensions/wasm/sculta.wasm"]);
  const bytes = new Uint8Array([0, 97, 115, 109]);
  assert.deepEqual(Object.keys(toolAssets("extensions/sculta.js", { "extensions/wasm/sculta.wasm": bytes, "other/z.wasm": bytes })), ["wasm/sculta.wasm"]);
});
