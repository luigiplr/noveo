// The framework starters (src/frameworks.ts): pinned exactly, and each one reachable by the
// preview (port 3000, base path /preview). Starting them for real needs npm and a few seconds
// each; this checks what can go wrong without that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FRAMEWORKS } from "../src/frameworks.ts";

for (const f of Object.values(FRAMEWORKS)) {
  test(`${f.label}: exact versions, port 3000, base /preview`, () => {
    const files = f.files("Café & Co");
    const pkg = JSON.parse(files["package.json"]);
    for (const [name, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      assert.match(v, /^\d+\.\d+\.\d+$/, `${name} is pinned to an exact version`);
    }
    assert.match(f.dev, /--port 3000/);
    assert.match(f.dev, /127\.0\.0\.1/);
    const config = Object.entries(files).find(([p]) => /(vite|astro|nuxt)\.config\.|react-router\.config\./.test(p));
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
