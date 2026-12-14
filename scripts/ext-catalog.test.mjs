// The extension catalog, the integrity check and the install store (src/ext/).
// npm is faked: no network.   node --test scripts/ext-catalog.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "fflate";
import { packTar } from "modern-tar";

const { integrityOf, parseIntegrity, verifyIntegrity } = await import("../src/ext/integrity.ts");
const { cdnUrl, fetchPackage, latestCompatible, searchCatalog, versionInfo } = await import("../src/ext/catalog.ts");
const { createExtensionStore } = await import("../src/ext/store.ts");
const { parseManifest } = await import("../src/ext/manifest.ts");

const enc = (s) => new TextEncoder().encode(s);

test("integrity: npm's sha512 SRI, strongest hash wins, anything else fails", async () => {
  const bytes = enc("hello");
  const sri = await integrityOf(bytes);
  assert.match(sri, /^sha512-[A-Za-z0-9+/]+=*$/);
  assert.equal(await verifyIntegrity(bytes, sri), true);
  assert.equal(await verifyIntegrity(enc("hellO"), sri), false);
  assert.equal(await verifyIntegrity(bytes, undefined), false);
  assert.equal(await verifyIntegrity(bytes, "md5-abc"), false);
  const both = `${await integrityOf(bytes, "sha256")} ${sri}`;
  assert.equal(parseIntegrity(both).algorithm, "sha512");
  assert.equal(await verifyIntegrity(bytes, both), true);
  // A weak hash beside a wrong strong one doesn't pass.
  assert.equal(await verifyIntegrity(bytes, `${await integrityOf(bytes, "sha256")} sha512-AAAA`), false);
});

const pkgJson = (version, over = {}) => ({
  name: "noveo-fly", version, keywords: ["noveo-extension"], engines: { noveo: "^1.0.0" },
  noveo: { main: "dist/server.js", permissions: ["files:read"] }, ...over,
});

async function tarball(files) {
  const tar = await packTar(Object.entries(files).map(([name, body]) => ({ header: { name: `package/${name}`, size: enc(body).length, type: "file" }, body: enc(body) })));
  return gzipSync(tar);
}

function fakeNpm(routes) {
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

test("search asks npm for the keyword and keeps only real extensions", async () => {
  const f = fakeNpm({
    "https://registry.npmjs.org/-/v1/search?text=keywords%3Anoveo-extension%20fly&size=50&from=0": {
      total: 2,
      objects: [
        { package: { name: "noveo-fly", version: "1.0.0", description: "Fly", keywords: ["noveo-extension"], links: { npm: "https://www.npmjs.com/package/noveo-fly" } } },
        { package: { name: "not-one", version: "1.0.0", keywords: ["other"] } },
      ],
    },
  });
  const r = await searchCatalog({ text: "fly" }, { fetch: f });
  assert.deepEqual(r.entries.map((e) => e.name), ["noveo-fly"]);
  assert.equal(r.total, 2);
});

test("a version's metadata, manifest and integrity; the newest compatible version", async () => {
  const tgz = await tarball({ "package.json": "{}", "dist/server.js": "export {}" });
  const integrity = await integrityOf(tgz);
  const v = (version, over) => ({ ...pkgJson(version, over), dist: { integrity, tarball: `https://registry.npmjs.org/noveo-fly/-/noveo-fly-${version}.tgz` } });
  const f = fakeNpm({
    "https://registry.npmjs.org/noveo-fly": {
      versions: {
        "1.0.0": { engines: { noveo: "^1.0.0" } },
        "1.1.0": { engines: { noveo: "^1.0.0" } },
        "1.2.0": { engines: { noveo: "^1.0.0" }, deprecated: "broken" },
        "2.0.0": { engines: { noveo: "^2.0.0" } },
        "1.3.0-beta.1": { engines: { noveo: "^1.0.0" } },
      },
    },
    "https://registry.npmjs.org/noveo-fly/1.1.0": v("1.1.0"),
  });
  const info = await latestCompatible("noveo-fly", { fetch: f });
  assert.equal(info.version, "1.1.0");
  assert.equal(info.compatible, true);
  assert.equal(info.manifest.ok, true);
  assert.equal(f.calls[0].accept, "application/vnd.npm.install-v1+json");
  await assert.rejects(versionInfo("../etc", "1.0.0", { fetch: f }), /isn't an npm package name/);
  await assert.rejects(versionInfo("noveo-fly", "latest", { fetch: f }), /isn't an exact version/);
});

test("the tarball is checked before it's unpacked", async () => {
  const tgz = await tarball({ "package.json": "{}", "dist/server.js": "export const x = 1" });
  const integrity = await integrityOf(tgz);
  const tarballUrl = "https://registry.npmjs.org/noveo-fly/-/noveo-fly-1.0.0.tgz";
  const f = fakeNpm({ [tarballUrl]: tgz });
  const files = await fetchPackage({ name: "noveo-fly", version: "1.0.0", integrity, tarball: tarballUrl }, { fetch: f });
  assert.equal(new TextDecoder().decode(files.get("dist/server.js")), "export const x = 1");
  await assert.rejects(fetchPackage({ name: "noveo-fly", version: "1.0.0", integrity: await integrityOf(enc("other")), tarball: tarballUrl }, { fetch: f }), /doesn't match what npm published/);
  await assert.rejects(fetchPackage({ name: "noveo-fly", version: "1.0.0", integrity, tarball: "https://evil.example/x.tgz" }, { fetch: f }), /isn't on npm's registry/);
});

test("jsDelivr links are for display, and stay inside the package", () => {
  assert.equal(cdnUrl("@acme/noveo-fly", "1.0.0", "./icon.svg"), "https://cdn.jsdelivr.net/npm/@acme/noveo-fly@1.0.0/icon.svg");
  assert.throws(() => cdnUrl("noveo-fly", "1.0.0", "../../x"), /leaves the package/);
});

function memKv() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) };
}
const verified = (version, noveo) => {
  const r = parseManifest(pkgJson(version, { noveo: { main: "dist/server.js", ...noveo } }));
  assert.equal(r.ok, true, r.errors?.join("\n"));
  return { name: "noveo-fly", version, integrity: "sha512-x", manifest: r.manifest, bundle: enc(`bundle ${version}`) };
};

test("install keeps the exact version, the bundle and only what was asked for", async () => {
  const kv = memKv();
  const s = createExtensionStore(kv, () => 1);
  const e = await s.install(verified("1.0.0", { permissions: ["files:read", "net"], net: ["api.fly.io"] }), { permissions: ["files:read", "net", "guest:exec"], net: ["api.fly.io", "evil.com"] });
  assert.deepEqual(e.grant, { permissions: ["files:read", "net"], net: ["api.fly.io"] });
  assert.equal(new TextDecoder().decode(await s.bundle("noveo-fly")), "bundle 1.0.0");
  await s.setEnabled("noveo-fly", false);
  assert.equal((await s.get("noveo-fly")).enabled, false);
});

test("an update asking for nothing new applies; one asking for more waits for a grant", async () => {
  const kv = memKv();
  const s = createExtensionStore(kv);
  await s.install(verified("1.0.0", { permissions: ["files:read"] }), { permissions: ["files:read"], net: [] });
  assert.equal(await s.update(verified("1.1.0", { permissions: ["files:read"] })), "updated");
  assert.equal((await s.get("noveo-fly")).version, "1.1.0");
  assert.equal(kv.m.has("ext.bundle.noveo-fly@1.0.0"), false, "the old bundle goes");

  assert.equal(await s.update(verified("1.2.0", { permissions: ["files:read", "files:write"] })), "needs-grant");
  const e = await s.get("noveo-fly");
  assert.equal(e.version, "1.1.0", "the installed version keeps running");
  assert.deepEqual(e.pending.asks, { permissions: ["files:write"], net: [] });
  const done = await s.approve("noveo-fly", { permissions: ["files:read", "files:write"], net: [] });
  assert.equal(done.version, "1.2.0");
  assert.equal(done.pending, undefined);
  assert.equal(new TextDecoder().decode(await s.bundle("noveo-fly")), "bundle 1.2.0");

  assert.equal(await s.update(verified("1.3.0", { permissions: ["guest:exec"] })), "needs-grant");
  await s.decline("noveo-fly");
  assert.equal((await s.get("noveo-fly")).pending, undefined);
  assert.equal(kv.m.has("ext.bundle.noveo-fly@1.3.0"), false);
});

test("uninstall removes the entry, its bundles and its storage", async () => {
  const kv = memKv();
  const s = createExtensionStore(kv);
  await s.install(verified("1.0.0", {}), { permissions: [], net: [] });
  kv.m.set("ext.data.noveo-fly", { a: 1 });
  await s.uninstall("noveo-fly");
  assert.deepEqual([...kv.m.keys()], ["ext.installed"]);
  assert.deepEqual(await s.list(), []);
});
