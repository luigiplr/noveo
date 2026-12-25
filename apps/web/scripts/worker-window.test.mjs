// A worker has no window. vinext folds `typeof window` to "object" in everything built for the
// client, which took three.js's own guard out of the scenes' worker: it died as it loaded, on
// every visit. Builds a page and a worker the way vite.config.ts does, and reads both.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "vite";
import { workerWindow } from "../vite-worker-window.ts";

test("a worker's bundle still asks whether there's a window; the page's doesn't", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "noveo-worker-window-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "page.js"), 'new Worker(new URL("./w.js", import.meta.url), { type: "module" }); if (typeof window !== "undefined") window.PAGE = typeof window;');
  writeFileSync(join(root, "w.js"), 'if (typeof window !== "undefined") window.WORKER = 1; new Worker(new URL("./nested.js", import.meta.url), { type: "module" });');
  writeFileSync(join(root, "nested.js"), 'if (typeof window !== "undefined") window.NESTED = 1;');
  await build({
    root, configFile: false, logLevel: "silent",
    // What vinext sets (vinext:typeof-window).
    plugins: [{ name: "fold", configEnvironment: () => ({ define: { "typeof window": '"object"' } }) }],
    worker: { format: "es", plugins: () => [workerWindow()] },
    build: { rolldownOptions: { input: join(root, "page.js") } },
  });
  const out = join(root, "dist/assets");
  const files = readdirSync(out).map((f) => readFileSync(join(out, f), "utf8"));
  const having = (word) => files.find((s) => s.includes(word)) ?? assert.fail(`no bundle has ${word}`);
  assert.doesNotMatch(having("PAGE"), /typeof window/);
  assert.match(having("WORKER"), /typeof window/);
  assert.match(having("NESTED"), /typeof window/);
});

test("the site's own build uses it", () => {
  assert.match(readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8"), /worker: \{ plugins: \(\) => \[workerWindow\(\)\] \}/);
});
