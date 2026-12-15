// The instant lane's module resolution, which its esbuild and Rolldown bundlers share (src/instantResolve.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { builtin, isShim, join, loaderFor, pickExport, podResolver } from "../src/instantResolve.ts";

const pod = (files) => ({ read: async (p) => (p in files ? files[p] : null), routeFiles: async () => [] });
const pkg = (json) => JSON.stringify(json);

test("paths join and climb like POSIX ones", () => {
  assert.equal(join("app", "./ui/../lib", "x.js"), "app/lib/x.js");
  assert.equal(join("", "/components/a"), "components/a");
  assert.equal(join("app/a", "../../.."), "");
});

test("each file gets the loader its extension asks for", () => {
  assert.equal(loaderFor("app/page.js"), "jsx");
  assert.equal(loaderFor("node_modules/x/index.mjs"), "js");
  assert.equal(loaderFor("app/page.tsx"), "tsx");
  assert.equal(loaderFor("app/globals.css"), "css");
  assert.equal(loaderFor("app/page.module.css"), "local-css");
  assert.equal(loaderFor("public/logo.svg"), "dataurl");
  assert.equal(loaderFor("README.md"), "text");
});

test("next/* is shimmed and Node built-ins are empty", () => {
  assert.ok(isShim("next/link") && isShim("next"));
  assert.ok(!isShim("next-themes"));
  assert.equal(builtin("node:fs/promises"), "fs/promises");
  assert.equal(builtin("path"), "path");
  assert.equal(builtin("react"), null);
});

test("exports pick the browser's conditions first", () => {
  assert.equal(pickExport({ node: "./n.js", browser: { import: "./b.mjs" }, default: "./d.js" }), "./b.mjs");
  assert.equal(pickExport([{ require: "./r.cjs" }]), "./r.cjs");
  assert.equal(pickExport({ types: "./t.d.ts" }), null);
});

test("app imports resolve by extension, index file and the @/ alias", async () => {
  const { resolve } = podResolver(pod({ "app/ui/button.tsx": "", "lib/index.ts": "", "app/data.json": "" }));
  assert.equal(await resolve("./ui/button", "app"), "app/ui/button.tsx");
  assert.equal(await resolve("@/lib", "app/ui"), "lib/index.ts");
  assert.equal(await resolve("../data.json", "app/ui"), "app/data.json");
  assert.equal(await resolve("./missing", "app"), null);
});

test("packages resolve through exports, subpaths, module and nested node_modules", async () => {
  const { resolve } = podResolver(pod({
    "node_modules/rx-exports/package.json": pkg({ exports: { ".": { browser: "./dist/browser.js", default: "./dist/node.js" }, "./client": "./dist/client.js" } }),
    "node_modules/rx-exports/dist/browser.js": "",
    "node_modules/rx-exports/dist/client.js": "",
    "node_modules/@rx/scoped/package.json": pkg({ module: "esm/index.mjs", main: "cjs/index.js" }),
    "node_modules/@rx/scoped/esm/index.mjs": "",
    "node_modules/@rx/scoped/util/x.js": "",
    "node_modules/rx-outer/package.json": pkg({ main: "index.js" }),
    "node_modules/rx-outer/index.js": "",
    "node_modules/rx-outer/node_modules/rx-dep/package.json": pkg({}),
    "node_modules/rx-dep/package.json": pkg({ main: "top.js" }),
    "node_modules/rx-outer/node_modules/rx-dep/index.js": "",
    "node_modules/rx-dep/top.js": "",
  }));
  assert.equal(await resolve("rx-exports", "app"), "node_modules/rx-exports/dist/browser.js");
  assert.equal(await resolve("rx-exports/client", "app"), "node_modules/rx-exports/dist/client.js");
  assert.equal(await resolve("@rx/scoped", "app"), "node_modules/@rx/scoped/esm/index.mjs");
  assert.equal(await resolve("@rx/scoped/util/x", "app"), "node_modules/@rx/scoped/util/x.js");
  // A package's own node_modules wins over the app's, as in Node.
  assert.equal(await resolve("rx-dep", "node_modules/rx-outer"), "node_modules/rx-outer/node_modules/rx-dep/index.js");
  assert.equal(await resolve("rx-dep", "app"), "node_modules/rx-dep/top.js");
  assert.equal(await resolve("rx-none", "app"), null);
});
