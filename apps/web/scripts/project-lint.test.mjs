// The lint a project gets by default (src/projectLint.ts): which kind's config it picks, and that a
// project's own config wins. A stand-in oxlint prints the config it was given.   node --test scripts/project-lint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LINT_CONFIGS, lintCommand } from "../src/projectLint.ts";

function run(pkg, ownConfig = false) {
  const root = mkdtempSync(join(tmpdir(), "noveo-lint-"));
  const fake = join(root, "oxlint");
  writeFileSync(fake, '#!/bin/sh\nfor a; do case "$prev" in -c) echo "config=$a";; esac; prev="$a"; done\n[ "$prev" = "." ] && echo "args-ok"\n');
  chmodSync(fake, 0o755);
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  if (ownConfig) writeFileSync(join(root, ".oxlintrc.json"), "{}");
  const out = execFileSync("sh", ["-c", lintCommand(fake, join(root, "tools"))], { cwd: root, encoding: "utf8" });
  const config = /config=(.+)/.exec(out)?.[1];
  return { out, flavor: config?.match(/(\w+)\.json$/)?.[1] ?? null, written: config ? JSON.parse(readFileSync(config, "utf8")) : null };
}

test("each kind of project gets its own rules", () => {
  assert.equal(run({ dependencies: { next: "16.0.0", react: "19.0.0" } }).flavor, "next");
  assert.equal(run({ dependencies: { react: "19.0.0", vite: "8.0.0" } }).flavor, "react");
  assert.equal(run({ dependencies: { astro: "7.0.0", react: "19.0.0" } }).flavor, "astro");
  assert.equal(run({ dependencies: { expo: "58.0.0", react: "19.0.0" } }).flavor, "expo");
  assert.equal(run({ dependencies: { nuxt: "4.0.0" } }).flavor, "vue");
  assert.equal(run({ devDependencies: { "@sveltejs/kit": "2.0.0", svelte: "5.0.0" } }).flavor, "svelte");
  assert.equal(run({ dependencies: {} }).flavor, "plain");
});

test("the config written is the one in the page", () => {
  const r = run({ dependencies: { next: "16.0.0" } });
  assert.deepEqual(r.written, LINT_CONFIGS.next);
  assert.ok(r.out.includes("args-ok"));
});

test("a project's own config wins", () => {
  const r = run({ dependencies: { next: "16.0.0" } }, true);
  assert.equal(r.flavor, null);
  assert.ok(r.out.includes("args-ok"));
});

test("hooks, keys and missing alt text are errors; style isn't", () => {
  const next = LINT_CONFIGS.next.rules;
  assert.equal(next["react/rules-of-hooks"], "error");
  assert.equal(next["react/jsx-key"], "error");
  assert.equal(next["jsx-a11y/alt-text"], "error");
  assert.equal(next["typescript/no-explicit-any"], "off");
  assert.ok(!("jsx-a11y/alt-text" in LINT_CONFIGS.expo.rules), "React Native has no <img>");
});
