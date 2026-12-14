// The framework starters (src/frameworks.ts, src/frameworkFiles.ts): pinned exactly, and each one reachable by the
// preview (port 3000, base path /preview). Starting them for real needs npm and a few seconds
// each; this checks what can go wrong without that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FRAMEWORKS } from "../src/frameworks.ts";
import { STARTERS } from "../src/frameworkFiles.ts";

for (const f of Object.values(FRAMEWORKS)) {
  test(`${f.label}: exact versions, port 3000, base /preview`, () => {
    const files = STARTERS[f.kind]("Café & Co");
    const pkg = JSON.parse(files["package.json"]);
    for (const [name, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      assert.match(v, /^\d+\.\d+\.\d+$/, `${name} is pinned to an exact version`);
    }
    assert.match(f.dev, /--port 3000/);
    // Bound to loopback: an IP, or Expo CLI's --localhost (which binds 127.0.0.1).
    assert.match(f.dev, /127\.0\.0\.1|--localhost/);
    const config = Object.entries(files).find(([p]) => /(vite|astro|nuxt)\.config\.|react-router\.config\.|^app\.json$/.test(p));
    assert.ok(config, "has a config file");
    assert.ok(Object.values(files).some((t) => t.includes('"/preview') || t.includes("'/preview")), "keeps the /preview base path");
    assert.ok(files["AGENTS.md"].includes("/preview"));
    // The process pattern finds the dev command but not itself (a bracket in it).
    const re = new RegExp(f.process);
    assert.ok(re.test(f.dev), "the process pattern matches the dev command");
    assert.ok(!re.test(f.process), "the pattern doesn't match its own text");
    // A name with markup in it is escaped in HTML.
    assert.ok(!Object.values(files).some((t) => t.includes("Café & Co<")), "names are escaped");
  });
}

// Metro serves from the root; the Service Worker (HTTP) and the WebSocket shim route the same paths.
test("Expo: the preview's worker and WebSocket shim route the same Metro paths", async () => {
  const { readFile } = await import("node:fs/promises");
  const pattern = (text) => /const METRO_ROOT = (\/.+\/);/.exec(text)?.[1];
  const sw = pattern(await readFile(new URL("../public/preview-sw.js", import.meta.url), "utf8"));
  const ws = pattern(await readFile(new URL("../src/guestws.ts", import.meta.url), "utf8"));
  assert.ok(sw && sw === ws, "one pattern in both");
  const re = new RegExp(sw.slice(1, -1));
  for (const p of ["/node_modules/expo-router/entry.bundle", "/hot", "/assets/", "/symbolicate", "/_expo/error-overlay-meta"]) assert.ok(re.test(p), p);
  for (const p of ["/preview/", "/_next/static/a.js", "/unk/disk.json", "/favicon.ico", "/hotel"]) assert.ok(!re.test(p), p);
});
