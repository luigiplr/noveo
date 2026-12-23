// How Vercel builds each kind of project (src/deploy/vercelBuild.ts).
//   node --test scripts/vercel-build.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { vercelBuild } from "../src/deploy/vercelBuild.ts";

test("Next.js uses Vercel's own preset, with nothing added", () => {
  assert.deepEqual(vercelBuild("next"), { create: { framework: "nextjs" }, settings: { framework: "nextjs" }, extra: [] });
});

test("a Vite app is built for the root, not the preview's /preview/ base, and its routes fall back to the app", () => {
  const { create, settings, extra } = vercelBuild("vite");
  assert.match(create.buildCommand, /^npx vite build .*--base=\/( |$)/);
  assert.equal(create.outputDirectory, "dist");
  assert.deepEqual(settings, { framework: null, ...create });
  assert.deepEqual(extra.map((f) => [f.path, JSON.parse(f.text)]), [["vercel.json", { rewrites: [{ source: "/(.*)", destination: "/" }] }]]);
});

test("an Expo app is exported for the web", () => {
  assert.equal(vercelBuild("expo").settings.buildCommand, "npx expo export --platform web");
});
