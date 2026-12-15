// Repository kind detection, including Turbo/pnpm workspaces and app selection.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectProject } from "../src/projectDetect.ts";

const detect = (files) => {
  const texts = new Map(Object.entries(files).filter(([path]) => path.endsWith("package.json")).map(([path, text]) => [path, text]));
  return detectProject(Object.keys(files), (path) => texts.get(path));
};
const pkg = (dependencies = {}, extra = {}) => JSON.stringify({ private: true, scripts: { dev: "dev" }, dependencies, ...extra });

test("root framework dependencies and configs choose the project kind", () => {
  assert.deepEqual(detect({ "package.json": pkg({ next: "1.0.0", react: "1.0.0" }), "app/page.tsx": "" }), { kind: "next", monorepo: false });
  assert.deepEqual(detect({ "package.json": pkg({ "@sveltejs/kit": "1.0.0", vite: "1.0.0" }) }), { kind: "sveltekit", monorepo: false });
  assert.deepEqual(detect({ "package.json": pkg({ nuxt: "1.0.0", vite: "1.0.0" }) }), { kind: "nuxt", monorepo: false });
  assert.deepEqual(detect({ "package.json": pkg({ "@react-router/dev": "1.0.0", vite: "1.0.0" }) }), { kind: "react-router", monorepo: false });
  assert.deepEqual(detect({ "package.json": pkg({ expo: "1.0.0", vite: "1.0.0" }) }), { kind: "expo", monorepo: false });
  assert.deepEqual(detect({ "package.json": pkg(), "astro.config.mjs": "" }), { kind: "astro", monorepo: false });
  assert.deepEqual(detect({ "index.html": "<h1>Hello</h1>" }), { kind: "static", monorepo: false });
});

test("Turborepo picks the web app, not its UI/config packages", () => {
  const result = detect({
    "package.json": JSON.stringify({ private: true, workspaces: ["apps/*", "packages/*"], devDependencies: { turbo: "1.0.0" } }),
    "turbo.json": "{}",
    "apps/web/package.json": pkg({ next: "1.0.0" }),
    "apps/web/app/page.tsx": "",
    "apps/docs/package.json": pkg({ next: "1.0.0" }),
    "packages/ui/package.json": pkg({ vite: "1.0.0" }),
    "packages/eslint-config/package.json": pkg(),
  });
  assert.deepEqual(result, { kind: "next", workdir: "apps/web", monorepo: true });
});

test("workspace config files detect apps without root framework dependencies", () => {
  assert.deepEqual(detect({
    "package.json": JSON.stringify({ private: true }),
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "turbo.jsonc": "{}",
    "apps/site/package.json": pkg(),
    "apps/site/astro.config.mjs": "",
  }), { kind: "astro", workdir: "apps/site", monorepo: true });
  assert.deepEqual(detect({
    "package.json": JSON.stringify({ private: true }),
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "apps/frontend/package.json": pkg({ vite: "1.0.0" }),
  }), { kind: "vite", workdir: "apps/frontend", monorepo: true });
});

test("a root app stays at the root when workspace libraries accompany it", () => {
  assert.deepEqual(detect({
    "package.json": JSON.stringify({ workspaces: ["packages/*"], dependencies: { next: "1.0.0" } }),
    "app/page.tsx": "",
    "packages/ui/package.json": pkg({ vite: "1.0.0" }),
  }), { kind: "next", monorepo: true });
});

test("a malformed root manifest and unknown repos still import", () => {
  assert.deepEqual(detect({ "package.json": "{bad", "README.md": "hello" }), { kind: "next", monorepo: false });
  assert.deepEqual(detect({ "package.json": JSON.stringify({ workspaces: ["packages/*"] }), "README.md": "hello" }), { kind: "next", monorepo: true });
});
