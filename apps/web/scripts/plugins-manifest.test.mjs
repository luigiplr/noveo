// An extension's package.json as its manifest (src/plugins/manifest.ts).
//   node --test scripts/plugins-manifest.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostAllowed, isCompatible, NOVEO_API_VERSION, parseManifest, requested, widened } from "../src/plugins/manifest.ts";

const base = (over = {}) => ({
  name: "noveo-fly",
  version: "1.2.0",
  keywords: ["noveo-package", "fly"],
  engines: { noveo: "^1.0.0", node: ">=20" },
  ...over,
});

test("a minimal declarative extension parses, with defaults filled in", () => {
  const r = parseManifest(base());
  assert.equal(r.ok, true);
  assert.deepEqual(r.manifest.noveo.permissions, []);
  assert.deepEqual(r.manifest.contributes.deployTargets, []);
  assert.equal(r.manifest.description, "");
});

test("a full manifest parses", () => {
  const r = parseManifest(base({
    noveo: { tools: ["dist/server.js"], displayName: "Fly.io", categories: ["deploy"], permissions: ["files:read", "net", "secrets:request"], net: ["api.fly.io", "*.fly.dev"] },
    contributes: {
      deployTargets: [{ id: "fly", label: "Fly.io", blurb: "Machines", tool: "deploy" }],
      providers: [{ id: "acme", label: "Acme AI", baseUrl: "https://api.acme.ai/v1", models: [{ id: "acme-1" }] }],
      panes: [{ id: "logs", title: "Fly logs", resource: "ui://fly/logs" }],
      commands: [{ id: "fly-status", description: "Show the app's machines", prompt: "status" }],
      templates: [{ id: "fly-next", label: "Next on Fly", tool: "template" }],
      kinds: [{ id: "astro", label: "Astro", starts: [{ id: "blank", label: "Blank", tool: "create_astro" }] }],
      backends: [{ id: "turso", label: "Turso", envNames: ["DATABASE_URL"], connect: "turso_connect" }],
    },
  }));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.manifest.contributes.deployTargets[0].host, true);
  assert.deepEqual(r.manifest.contributes.providers[0].auth, { type: "bearer" });
  assert.deepEqual(requested(r.manifest), { permissions: ["files:read", "net", "secrets:request"], net: ["api.fly.io", "*.fly.dev"] });
});

test("mistakes are named by path", () => {
  const r = parseManifest(base({
    keywords: ["fly"],
    engines: { noveo: "one point oh" },
    noveo: { permissions: ["net", "root"], net: [] },
    contributes: { panes: [{ id: "Logs", title: "x", resource: "https://evil.example/" }], deployTargets: [{ id: "fly", label: "Fly", tool: "deploy" }, { id: "fly", label: "Fly 2", tool: "deploy" }] },
  }));
  assert.equal(r.ok, false);
  const text = r.errors.join("\n");
  assert.match(text, /^engines\.noveo: /m);
  assert.match(text, /^noveo\.permissions\.1: /m);
  assert.match(text, /^contributes\.panes\.0\.id: /m);
  assert.match(text, /^contributes\.panes\.0\.resource: A pane is a ui:\/\/ resource/m);
});

test("cross-field rules: net needs hosts, tools need a server, ids are unique", () => {
  const r = parseManifest(base({
    noveo: { permissions: ["net"], tools: [] },
    contributes: { deployTargets: [{ id: "fly", label: "Fly", tool: "deploy" }, { id: "fly", label: "Again", tool: "deploy" }] },
  }));
  assert.equal(r.ok, false);
  const text = r.errors.join("\n");
  assert.match(text, /noveo\.net: The net permission needs the hosts/);
  assert.match(text, /noveo\.tools: Contributions that run tools need a tool server/);
  assert.match(text, /contributes\.deployTargets\.1\.id: fly is used twice/);
});

test("hosts are public names, never URLs, IPs or paths", () => {
  for (const bad of ["https://api.fly.io", "api.fly.io/v1", "127.0.0.1", "localhost", "*", "*.io.", "a..b.com"]) {
    const r = parseManifest(base({ noveo: { permissions: ["net"], net: [bad] } }));
    assert.equal(r.ok, false, bad);
  }
  assert.equal(parseManifest(base({ noveo: { permissions: ["net"], net: ["API.Fly.io"] } })).manifest.noveo.net[0], "api.fly.io");
});

test("paths stay inside the package", () => {
  for (const bad of ["../x.js", "/etc/passwd", "dist/../../x.js"]) assert.equal(parseManifest(base({ noveo: { image: bad } })).ok, false, bad);
  assert.equal(parseManifest(base({ noveo: { image: "media/shot.png", tools: ["extensions/*.js", "!extensions/old.js"] } })).ok, true);
});

test("engines.noveo is checked against the API version", () => {
  assert.equal(isCompatible({ engines: { noveo: "^1.0.0" } }), true);
  assert.equal(isCompatible({ engines: { noveo: ">=2" } }), false);
  assert.equal(isCompatible({ engines: { noveo: "^1.0.0" } }, "2.0.0"), false);
  assert.match(NOVEO_API_VERSION, /^\d+\.\d+\.\d+$/);
});

test("an update that asks for more needs a new grant", () => {
  const granted = { permissions: ["files:read", "net"], net: ["api.fly.io", "*.fly.dev"] };
  assert.deepEqual(widened(granted, granted), { permissions: [], net: [] });
  assert.deepEqual(widened(granted, { permissions: ["files:read"], net: ["a.fly.dev", "*.x.fly.dev"] }), { permissions: [], net: [] });
  assert.deepEqual(widened(granted, { permissions: ["files:read", "guest:exec"], net: ["api.fly.io", "fly.dev", "evil.com"] }), { permissions: ["guest:exec"], net: ["fly.dev", "evil.com"] });
});

test("host matching", () => {
  assert.equal(hostAllowed("api.fly.io", ["api.fly.io"]), true);
  assert.equal(hostAllowed("API.fly.io.", ["api.fly.io"]), true);
  assert.equal(hostAllowed("x.fly.dev", ["*.fly.dev"]), true);
  assert.equal(hostAllowed("fly.dev", ["*.fly.dev"]), false);
  assert.equal(hostAllowed("evilfly.dev", ["*.fly.dev"]), false);
  assert.equal(hostAllowed("api.fly.io.evil.com", ["api.fly.io"]), false);
});

test("plugins published before 1.1 still read: extensions are tools, prompts are commands, themes are design systems", async () => {
  const { resolveParts } = await import("../src/plugins/parts.ts");
  const { withTodaysKinds } = await import("../src/plugins/hubIndex.ts");
  const old = parseManifest(base({ keywords: ["noveo-package"], noveo: { extensions: ["dist/server.js"], prompts: [], themes: ["looks/*.json"] } }));
  assert.equal(old.ok, true, JSON.stringify(old.errors));
  assert.deepEqual([old.manifest.noveo.tools, old.manifest.noveo.commands, old.manifest.noveo.design], [["dist/server.js"], [], ["looks/*.json"]]);
  // Today's key wins over its old name.
  assert.deepEqual(parseManifest(base({ noveo: { tools: ["a.js"], extensions: ["b.js"] } })).manifest.noveo.tools, ["a.js"]);
  // The old convention folders still count.
  assert.deepEqual(resolveParts({ noveo: {} }, ["extensions/x.js", "prompts/p.md", "themes/t.json"]), { tools: ["extensions/x.js"], skills: [], commands: ["prompts/p.md"], templates: [], design: ["themes/t.json"] });
  // An index entry an older indexer wrote.
  const e = withTodaysKinds({ id: "npm:x", parts: { extensions: 1, skills: 0, templates: 0, prompts: 2, themes: 0 }, types: ["extensions", "prompts"] });
  assert.deepEqual([e.parts, e.types], [{ tools: 1, skills: 0, commands: 2, templates: 0, design: 0 }, ["tools", "commands"]]);
});

test("an installed plugin saved before 1.1 is read with today's kinds", async () => {
  const { createPluginStore } = await import("../src/plugins/store.ts");
  const m = parseManifest(base({ noveo: { extensions: ["extensions/a.js"] } })).manifest;
  const saved = [{ id: "npm:noveo-fly", source: "npm:noveo-fly@1.0.0", name: "noveo-fly", version: "1.0.0", integrity: "x", manifest: { ...m, noveo: { ...m.noveo, tools: undefined, extensions: ["extensions/a.js"] } },
    parts: { extensions: ["extensions/a.js"], skills: [], templates: [], prompts: ["prompts/r.md"], themes: [] }, filter: { prompts: [] }, grant: { permissions: [], net: [] }, enabled: true, installedAt: 1, updatedAt: 1 }];
  const kv = { get: async (k) => (k === "ext.installed" ? saved : undefined), set: async () => {}, del: async () => {} };
  const [e] = await createPluginStore(kv).list();
  assert.deepEqual(e.parts, { tools: ["extensions/a.js"], skills: [], commands: ["prompts/r.md"], templates: [], design: [] });
  assert.deepEqual(e.filter, { commands: [] });
  assert.deepEqual(e.manifest.noveo.tools, ["extensions/a.js"]);
});

test("hooks need the hooks permission; settings and actions are checked", () => {
  const hook = { event: "tool:after", tool: "lint", match: "write_file|edit_file" };
  const no = parseManifest(base({ noveo: { tools: ["tools/a.js"] }, contributes: { hooks: [hook] } }));
  assert.equal(no.ok, false);
  assert.match(no.errors.join("\n"), /Hooks need the hooks permission/);
  const yes = parseManifest(base({ noveo: { tools: ["tools/a.js"], permissions: ["hooks"] }, contributes: { hooks: [hook], actions: [{ id: "lint", label: "Lint", tool: "lint" }], settings: { strict: { type: "boolean", title: "Strict", default: true }, brand: { type: "string", title: "Brand", enum: ["a", "b"] } } } }));
  assert.equal(yes.ok, true, JSON.stringify(yes.errors));
  assert.equal(parseManifest(base({ noveo: { permissions: ["hooks"] }, contributes: { hooks: [{ ...hook, match: "(" }] } })).ok, false, "a bad regular expression");
  assert.equal(parseManifest(base({ contributes: { settings: { x: { type: "color", title: "X" } } } })).ok, false, "an unknown setting type");
});

test("settings: the person's values over the defaults, only the ones that fit", async () => {
  const { effectiveSettings } = await import("../src/plugins/settings.ts");
  const fields = { strict: { type: "boolean", title: "Strict", default: true }, size: { type: "number", title: "Size", minimum: 1, maximum: 10 }, brand: { type: "string", title: "Brand", enum: ["a", "b"], default: "a" } };
  assert.deepEqual(effectiveSettings(fields, { strict: false, size: 99, brand: "c", gone: 1 }), { strict: false, brand: "a" });
  assert.deepEqual(effectiveSettings(fields, { size: 4, brand: "b" }), { strict: true, size: 4, brand: "b" });
});
