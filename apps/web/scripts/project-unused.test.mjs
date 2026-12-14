// The find_unused tool (src/projectUnused.ts): knip installed once, run only on an installed
// project, and its report passed on readably. A stand-in knip prints a report.   node --test scripts/project-unused.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KNIP_VERSION, formatUnused, unusedCommand } from "../src/projectUnused.ts";
import { STARTERS } from "../src/frameworkFiles.ts";

const REPORT = "Unused files (1)\nsrc/dead.js\nUnused exports (1)\nb  src/a.js:2:14\n";

function setup({ installed = true, packages = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "noveo-knip-"));
  const tools = join(root, "tools");
  const app = join(root, "app");
  mkdirSync(join(tools, "node_modules", ".bin"), { recursive: true });
  mkdirSync(app);
  if (installed) {
    writeFileSync(join(tools, ".version"), KNIP_VERSION);
    const knip = join(tools, "node_modules", ".bin", "knip");
    writeFileSync(knip, `#!/bin/sh\nprintf '${REPORT.replace(/\n/g, "\\n")}'\n`);
    chmodSync(knip, 0o755);
  }
  writeFileSync(join(app, "package.json"), "{}");
  if (packages) mkdirSync(join(app, "node_modules"));
  // No bun here: an install attempt fails, which is what the not-installed case checks.
  const r = spawnSync("sh", ["-c", unusedCommand(tools)], { cwd: app, encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });
  return { code: r.status, output: r.stdout + r.stderr };
}

test("an installed knip runs and its report reaches the agent", () => {
  const r = setup();
  assert.equal(r.code, 0);
  const text = formatUnused(r.code, r.output);
  assert.ok(text.includes("src/dead.js") && text.includes("b  src/a.js:2:14"));
  assert.ok(text.includes("knip.jsonc"), "says how to handle a wrong finding");
});

test("a project whose packages aren't installed isn't checked", () => {
  const r = setup({ packages: false });
  assert.match(formatUnused(r.code, r.output), /packages aren't installed/);
});

test("a missing knip is installed, and a failed install says so", () => {
  const r = setup({ installed: false });
  assert.match(formatUnused(r.code, r.output), /couldn't be installed/);
});

test("a clean project, a timeout and a crash read plainly", () => {
  assert.equal(formatUnused(0, ""), "Nothing unused.");
  assert.match(formatUnused(null, ""), /too long/);
  assert.match(formatUnused(2, "ERROR: Error loading vite.config.js"), /^knip failed:/);
});

test("a long report is cut, not dropped", () => {
  const long = "Unused files (200)\n" + Array.from({ length: 200 }, (_, i) => `src/f${i}.js`).join("\n");
  assert.match(formatUnused(0, long, 10), /…and 191 more lines/);
});

test("each starter's knip.jsonc is valid JSON once its comments are gone", () => {
  for (const [kind, files] of Object.entries(STARTERS)) {
    const text = files("Demo")["knip.jsonc"];
    if (!text) continue;
    const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));
    assert.ok(config.entry || config.ignoreDependencies, `${kind} says something`);
  }
});
