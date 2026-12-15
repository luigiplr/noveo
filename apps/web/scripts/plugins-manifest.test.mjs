// An extension's package.json as its manifest (src/plugins/manifest.ts).
//   node --test scripts/plugins-manifest.test.mjs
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
    noveo: { extensions: ["dist/server.js"], displayName: "Fly.io", categories: ["deploy"], permissions: ["files:read", "net", "secrets:request"], net: ["api.fly.io", "*.fly.dev"] },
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
    noveo: { permissions: ["net"], extensions: [] },
    contributes: { deployTargets: [{ id: "fly", label: "Fly", tool: "deploy" }, { id: "fly", label: "Again", tool: "deploy" }] },
  }));
  assert.equal(r.ok, false);
  const text = r.errors.join("\n");
  assert.match(text, /noveo\.net: The net permission needs the hosts/);
  assert.match(text, /noveo\.extensions: Contributions that run tools need an extension/);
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
  assert.equal(parseManifest(base({ noveo: { image: "media/shot.png", extensions: ["extensions/*.js", "!extensions/old.js"] } })).ok, true);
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
