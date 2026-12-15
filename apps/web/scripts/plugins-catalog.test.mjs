// Packages: sources, parts, the integrity checks, the hub index and the install store
// (src/plugins/). npm, GitHub and jsDelivr are faked: no network.
//   node --test scripts/plugins-catalog.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "fflate";
import { packTar } from "modern-tar";

const { integrityOf, parseIntegrity, verifyIntegrity } = await import("../src/plugins/integrity.ts");
const { cdnUrl, fetchGitPackage, fetchPackage, gitBlobSha, latestCompatible, versionInfo } = await import("../src/plugins/catalog.ts");
const { createPluginStore } = await import("../src/plugins/store.ts");
const { parseManifest } = await import("../src/plugins/manifest.ts");
const { resolveParts, selectParts } = await import("../src/plugins/parts.ts");
const { formatSource, installLink, pluginId, pagePath, parseSource } = await import("../src/plugins/source.ts");
const { paginate, queryFrom, queryIndex, recentlyPublished } = await import("../src/plugins/hubIndex.ts");

const enc = (s) => new TextEncoder().encode(s);
const SHA = "0123456789abcdef0123456789abcdef01234567";

test("sources: npm and git specs, pinned or not", () => {
  assert.deepEqual(parseSource("npm:@acme/kit@1.2.0"), { kind: "npm", name: "@acme/kit", version: "1.2.0" });
  assert.deepEqual(parseSource("npm:noveo-fly"), { kind: "npm", name: "noveo-fly" });
  assert.equal(parseSource("npm:noveo-fly", { pinned: true }), null);
  assert.equal(parseSource("npm:noveo-fly@^1.0.0"), null, "ranges aren't pins");
  assert.deepEqual(parseSource(`git:github.com/acme/kits@${SHA}/packages/fly`), { kind: "git", host: "github.com", owner: "acme", repo: "kits", ref: SHA, subdir: "packages/fly" });
  assert.deepEqual(parseSource("git:github.com/acme/kits"), { kind: "git", host: "github.com", owner: "acme", repo: "kits" });
  for (const bad of ["git:github.com/acme/kits@main", `git:github.com/acme/kits@${SHA}/../x`, "git:gitlab.com/a/b", "npm:../x", "https://evil"]) assert.equal(parseSource(bad), null, bad);
  const s = parseSource(`git:github.com/acme/kits@${SHA}/fly`);
  assert.equal(formatSource(s), `git:github.com/acme/kits@${SHA}/fly`);
  assert.equal(pluginId(s), "git:github.com/acme/kits/fly");
  assert.equal(pagePath(parseSource("npm:@acme/kit@1.0.0")), "/packages/npm/@acme/kit");
  assert.equal(installLink(parseSource("npm:@acme/kit@1.0.0")), "https://noveo.dev/app?install=npm:@acme/kit");
});

const files = [
  "package.json", "README.md",
  "extensions/deploy.js", "extensions/old.js", "extensions/helper.ts",
  "skills/design/SKILL.md", "skills/design/references/a.md", "skills/design/examples/x/SKILL.md", "skills/notes.md",
  "templates/blog/app/page.tsx", "templates/blog/package.json", "templates/shop/README.md",
  "prompts/review.md", "prompts/readme.txt", "themes/dusk.json", "node_modules/x/extensions/a.js",
];

test("parts: convention folders, or the manifest's globs with ! exclusions", () => {
  const byConvention = resolveParts({ noveo: {} }, files);
  assert.deepEqual(byConvention, {
    extensions: ["extensions/deploy.js", "extensions/old.js"],
    skills: ["skills/design"],
    templates: ["templates/blog", "templates/shop"],
    prompts: ["prompts/review.md"],
    themes: ["themes/dusk.json"],
  });
  const declared = resolveParts({ noveo: { extensions: ["extensions/*.js", "!extensions/old.js"], templates: ["templates/blog"], skills: [] } }, files);
  assert.deepEqual(declared.extensions, ["extensions/deploy.js"]);
  assert.deepEqual(declared.templates, ["templates/blog"]);
  assert.deepEqual(declared.skills, []);
});

test("parts: the person's filter only narrows (omit = all, [] = none, ! excludes)", () => {
  const declared = resolveParts({ noveo: {} }, files);
  assert.deepEqual(selectParts(declared, undefined), declared);
  const narrowed = selectParts(declared, { templates: ["!templates/shop"], prompts: [], extensions: ["extensions/deploy.js", "extensions/not-declared.js"] });
  assert.deepEqual(narrowed.templates, ["templates/blog"]);
  assert.deepEqual(narrowed.prompts, []);
  assert.deepEqual(narrowed.extensions, ["extensions/deploy.js"]);
  assert.deepEqual(narrowed.skills, declared.skills);
});

test("integrity: npm's sha512 SRI, strongest hash wins, anything else fails", async () => {
  const bytes = enc("hello");
  const sri = await integrityOf(bytes);
  assert.equal(await verifyIntegrity(bytes, sri), true);
  assert.equal(await verifyIntegrity(enc("hellO"), sri), false);
  assert.equal(await verifyIntegrity(bytes, undefined), false);
  assert.equal(await verifyIntegrity(bytes, "md5-abc"), false);
  assert.equal(parseIntegrity(`${await integrityOf(bytes, "sha256")} ${sri}`).algorithm, "sha512");
  assert.equal(await verifyIntegrity(bytes, `${await integrityOf(bytes, "sha256")} sha512-AAAA`), false);
});

const pkgJson = (version, over = {}) => ({ name: "noveo-fly", version, keywords: ["noveo-package"], engines: { noveo: "^1.0.0" }, noveo: { permissions: ["files:read"] }, ...over });

async function tarball(map) {
  const tar = await packTar(Object.entries(map).map(([name, body]) => ({ header: { name: `package/${name}`, size: enc(body).length, type: "file" }, body: enc(body) })));
  return gzipSync(tar);
}

function fake(routes) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url: String(url), accept: init?.headers?.accept });
    const r = routes[String(url)];
    if (!r) return new Response("not found", { status: 404 });
    return r instanceof Uint8Array ? new Response(r, { headers: { "content-length": String(r.length) } }) : Response.json(r);
  };
  f.calls = calls;
  return f;
}

test("npm: the newest compatible version, and the tarball checked before unpacking", async () => {
  const tgz = await tarball({ "package.json": "{}", "extensions/deploy.js": "export const x = 1" });
  const integrity = await integrityOf(tgz);
  const tarballUrl = "https://registry.npmjs.org/noveo-fly/-/noveo-fly-1.1.0.tgz";
  const f = fake({
    "https://registry.npmjs.org/noveo-fly": { versions: {
      "1.0.0": { engines: { noveo: "^1.0.0" } }, "1.1.0": { engines: { noveo: "^1.0.0" } },
      "1.2.0": { engines: { noveo: "^1.0.0" }, deprecated: "broken" }, "2.0.0": { engines: { noveo: "^2.0.0" } },
      "1.3.0-beta.1": { engines: { noveo: "^1.0.0" } },
    } },
    "https://registry.npmjs.org/noveo-fly/1.1.0": { ...pkgJson("1.1.0"), dist: { integrity, tarball: tarballUrl } },
    [tarballUrl]: tgz,
  });
  const info = await latestCompatible("noveo-fly", { fetch: f });
  assert.equal(info.version, "1.1.0");
  assert.equal(info.compatible, true);
  assert.equal(f.calls[0].accept, "application/vnd.npm.install-v1+json");
  const unpacked = await fetchPackage(info, { fetch: f });
  assert.equal(new TextDecoder().decode(unpacked.get("extensions/deploy.js")), "export const x = 1");
  await assert.rejects(fetchPackage({ ...info, integrity: await integrityOf(enc("other")) }, { fetch: f }), /doesn't match what npm published/);
  await assert.rejects(fetchPackage({ ...info, tarball: "https://evil.example/x.tgz" }, { fetch: f }), /isn't on npm's registry/);
  await assert.rejects(versionInfo("../etc", "1.0.0", { fetch: f }), /isn't an npm package name/);
  await assert.rejects(versionInfo("noveo-fly", "latest", { fetch: f }), /isn't an exact version/);
});

test("git: each file from jsDelivr must match the pinned commit's blob hash", async () => {
  const body = enc("export default 1");
  assert.equal(await gitBlobSha(enc("")), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "git's empty blob");
  const tree = new Map([["extensions/a.js", { path: "pkgs/fly/extensions/a.js", type: "blob", sha: await gitBlobSha(body), size: body.length }]]);
  const g = { owner: "acme", repo: "kits", ref: SHA, subdir: "pkgs/fly" };
  const url = `https://cdn.jsdelivr.net/gh/acme/kits@${SHA}/pkgs/fly/extensions/a.js`;
  const got = await fetchGitPackage(g, ["extensions/a.js"], tree, { fetch: fake({ [url]: body }) });
  assert.deepEqual(got.get("extensions/a.js"), body);
  await assert.rejects(fetchGitPackage(g, ["extensions/a.js"], tree, { fetch: fake({ [url]: enc("tampered") }) }), /doesn't match/);
  await assert.rejects(fetchGitPackage({ ...g, ref: "main" }, ["extensions/a.js"], tree, { fetch: fake({}) }), /pinned to a commit/);
  await assert.rejects(fetchGitPackage(g, ["extensions/b.js"], tree, { fetch: fake({}) }), /isn't in acme\/kits/);
});

test("jsDelivr links for display stay inside the package", () => {
  assert.equal(cdnUrl("@acme/noveo-fly", "1.0.0", "./icon.svg"), "https://cdn.jsdelivr.net/npm/@acme/noveo-fly@1.0.0/icon.svg");
  assert.throws(() => cdnUrl("noveo-fly", "1.0.0", "../../x"), /leaves the package/);
});

const entry = (name, over = {}) => ({
  id: `npm:${name}`, source: `npm:${name}@1.0.0`, name, description: `${name} package`, version: "1.0.0", keywords: [], categories: [],
  parts: { extensions: 1, skills: 0, templates: 0, prompts: 0, themes: 0 }, types: ["extensions"], templates: [], permissions: [], net: [],
  downloads: 0, published: "2026-12-01T00:00:00Z", reviewed: false, compatible: true, ...over,
});

test("the hub index: search, type filter, sorts and real pages", () => {
  const all = [
    entry("noveo-fly", { downloads: 50, published: "2026-12-10T00:00:00Z", author: "ana" }),
    entry("noveo-blog", { types: ["templates"], downloads: 5, published: "2026-12-12T00:00:00Z" }),
    entry("alpha-skills", { types: ["skills"], downloads: 500, description: "Design skills by ana" }),
  ];
  assert.deepEqual(queryIndex(all).entries.map((e) => e.name), ["alpha-skills", "noveo-fly", "noveo-blog"]);
  assert.deepEqual(queryIndex(all, { sort: "recent" }).entries.map((e) => e.name), ["noveo-blog", "noveo-fly", "alpha-skills"]);
  assert.deepEqual(queryIndex(all, { sort: "az" }).entries.map((e) => e.name), ["alpha-skills", "noveo-blog", "noveo-fly"]);
  assert.deepEqual(queryIndex(all, { q: "ana" }).entries.map((e) => e.name), ["alpha-skills", "noveo-fly"]);
  assert.deepEqual(queryIndex(all, { type: "templates" }).entries.map((e) => e.name), ["noveo-blog"]);
  const paged = queryIndex(all, { perPage: 2, page: 2 });
  assert.deepEqual([paged.page, paged.pages, paged.total, paged.entries.length], [2, 2, 3, 1]);
  assert.equal(queryIndex(all, { perPage: 2, page: 99 }).page, 2);
  assert.equal(recentlyPublished(all, 1)[0].name, "noveo-blog");
  assert.deepEqual(queryFrom(new URLSearchParams("page=2&type=template&sort=recent&q=fly")), { q: "fly", type: undefined, sort: "recent", page: 2 });
  assert.equal(queryFrom({ type: "templates", page: "x" }).type, "templates");
  const { meta, pages } = paginate(all, 2, new Date("2026-12-13T00:00:00Z"));
  assert.deepEqual(meta, { generated: "2026-12-13T00:00:00.000Z", total: 3, pages: 2, pageSize: 2 });
  assert.equal(pages[1].entries[0].name, "alpha-skills");
});

function memKv() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) };
}
const verified = (version, noveo = {}, extensions = ["extensions/deploy.js"]) => {
  const r = parseManifest(pkgJson(version, { noveo }));
  assert.equal(r.ok, true, r.errors?.join("\n"));
  return {
    source: { kind: "npm", name: "noveo-fly", version }, name: "noveo-fly", version, integrity: "sha512-x", manifest: r.manifest,
    parts: { extensions, skills: ["skills/design"], templates: [], prompts: [], themes: [] },
    bundles: Object.fromEntries(extensions.map((p) => [p, enc(`${p} ${version}`)])),
  };
};

test("install pins the source, keeps the bundles, and grants only what was asked", async () => {
  const s = createPluginStore(memKv(), () => 1);
  const e = await s.install(verified("1.0.0", { permissions: ["files:read", "net"], net: ["api.fly.io"] }), { permissions: ["files:read", "net", "guest:exec"], net: ["api.fly.io", "evil.com"] });
  assert.equal(e.id, "npm:noveo-fly");
  assert.equal(e.source, "npm:noveo-fly@1.0.0");
  assert.deepEqual(e.grant, { permissions: ["files:read", "net"], net: ["api.fly.io"] });
  assert.deepEqual(Object.keys(await s.bundles("npm:noveo-fly")), ["extensions/deploy.js"]);
  await assert.rejects(s.install({ ...verified("1.0.1"), bundles: {} }, { permissions: [], net: [] }), /missing extensions\/deploy\.js/);
});

test("per-part enablement narrows what runs", async () => {
  const s = createPluginStore(memKv());
  await s.install(verified("1.0.0", {}, ["extensions/a.js", "extensions/b.js"]), { permissions: [], net: [] });
  await s.setFilter("npm:noveo-fly", { extensions: ["!extensions/b.js"], skills: [] });
  const e = await s.get("npm:noveo-fly");
  assert.deepEqual(s.activeParts(e).extensions, ["extensions/a.js"]);
  assert.deepEqual(s.activeParts(e).skills, []);
  assert.deepEqual(Object.keys(await s.bundles("npm:noveo-fly")), ["extensions/a.js"]);
  await s.setFilter("npm:noveo-fly", undefined);
  assert.deepEqual(Object.keys(await s.bundles("npm:noveo-fly")), ["extensions/a.js", "extensions/b.js"]);
});

test("an update asking for nothing new applies; one asking for more waits for a grant", async () => {
  const kv = memKv();
  const s = createPluginStore(kv);
  const id = "npm:noveo-fly";
  await s.install(verified("1.0.0", { permissions: ["files:read"] }), { permissions: ["files:read"], net: [] });
  assert.equal(await s.update(verified("1.1.0", { permissions: ["files:read"] })), "updated");
  assert.equal((await s.get(id)).version, "1.1.0");
  assert.equal(kv.m.has("ext.bundles.npm:noveo-fly@1.0.0"), false, "the old bundles go");

  assert.equal(await s.update(verified("1.2.0", { permissions: ["files:read", "files:write"] })), "needs-grant");
  assert.equal((await s.get(id)).version, "1.1.0", "the installed version keeps running");
  assert.deepEqual((await s.get(id)).pending.asks, { permissions: ["files:write"], net: [] });
  const done = await s.approve(id, { permissions: ["files:read", "files:write"], net: [] });
  assert.equal(done.source, "npm:noveo-fly@1.2.0");
  assert.equal(done.pending, undefined);

  assert.equal(await s.update(verified("1.3.0", { permissions: ["guest:exec"] })), "needs-grant");
  await s.decline(id);
  assert.equal((await s.get(id)).pending, undefined);
  assert.equal(kv.m.has("ext.bundles.npm:noveo-fly@1.3.0"), false);
});

test("uninstall removes the entry, its bundles and its storage", async () => {
  const kv = memKv();
  const s = createPluginStore(kv);
  await s.install(verified("1.0.0"), { permissions: [], net: [] });
  kv.m.set("ext.data.npm:noveo-fly", { a: 1 });
  await s.uninstall("npm:noveo-fly");
  assert.deepEqual([...kv.m.keys()], ["ext.installed"]);
  assert.deepEqual(await s.list(), []);
});
