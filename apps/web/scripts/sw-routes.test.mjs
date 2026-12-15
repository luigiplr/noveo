// The Service Worker's routes (sw/routes-sw.js): which part answers which request, in the order
// the worker's fetch handler tried them before it ran on Workbox's Router.
//   node --test scripts/sw-routes.test.mjs
import "./sw-node.mjs";
import { createRouter } from "../sw/routes-sw.js";
import { test } from "node:test";
import assert from "node:assert/strict";

const ORIGIN = "https://noveo.dev";
const NAMES = ["preview", "instant", "imageProxy", "previewRoot", "disk", "image", "largeFile", "harnessPart", "shellShare", "shellFile", "shellPage"];
const router = createRouter(Object.fromEntries(NAMES.map((name) => [name, { name, handle: async () => new Response(name) }])), "https://assets.test");

/** The route that answers `path` (undefined: the network, untouched). */
function routeOf(path, { method = "GET", mode, clientId = "", headers } = {}) {
  const request = new Request(new URL(path, ORIGIN), { method, headers });
  if (mode) Object.defineProperty(request, "mode", { value: mode }); // "navigate" can't be constructed
  const url = new URL(request.url);
  return router.findMatchingRoute({ url, request, sameOrigin: url.origin === ORIGIN, event: { request, clientId } }).route?.handler.name;
}

test("the preview and the in-tab build take every method", () => {
  for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    assert.equal(routeOf("/preview/api/x?y=1", { method }), "preview", method);
    assert.equal(routeOf("/instant", { method }), "instant", method);
  }
  assert.equal(routeOf("/preview"), "preview");
  assert.equal(routeOf("/previewer"), undefined, "only /preview and under it");
  assert.equal(routeOf("/preview-image?url=x"), "imageProxy");
  assert.equal(routeOf("/preview-image", { method: "POST" }), undefined);
});

test("another origin goes to the network", () => {
  assert.equal(routeOf("https://example.com/preview/x"), undefined);
  assert.equal(routeOf("https://example.com/_next/static/a.js"), undefined);
});

test("Metro's root paths go to the preview only when a page asks, not a navigation", () => {
  assert.equal(routeOf("/node_modules/expo-router/entry.bundle", { clientId: "c1" }), "previewRoot");
  assert.equal(routeOf("/assets/a.png", { clientId: "c1" }), "previewRoot", "before the shell's files: the handler checks which page asked");
  assert.equal(routeOf("/hot", { clientId: "c1", method: "POST" }), "previewRoot");
  assert.equal(routeOf("/assets/a.js"), "shellFile", "no client");
  assert.equal(routeOf("/assets/x", { clientId: "c1", mode: "navigate" }), "shellFile", "a navigation");
});

test("the disk answers GET and HEAD under /unk/", () => {
  assert.equal(routeOf("/unk/data-1.img", { headers: { range: "bytes=0-1" } }), "disk");
  assert.equal(routeOf("/unk/disk.json", { method: "HEAD" }), "disk");
  assert.equal(routeOf("/unk/x", { method: "POST" }), undefined);
});

test("the kernel and fx's Wasm are kept by URL", () => {
  assert.equal(routeOf("/node_modules/unkernel/unkernel.wasm"), "image");
  assert.equal(routeOf("/x/fx-core.wasm", { headers: { range: "bytes=0-9" } }), "image");
  assert.equal(routeOf("/x/fx-term.wasm", { method: "HEAD" }), undefined);
});

test("the asset host's big Wasm is kept by URL; nothing else of its is routed", () => {
  assert.equal(routeOf("https://assets.test/assets/duckdb-coi-0123456789abcdef.wasm"), "largeFile");
  assert.equal(routeOf("https://assets.test/assets/x.wasm", { headers: { range: "bytes=0-9" } }), undefined);
  assert.equal(routeOf("https://assets.test/unk/1/blocks/0"), undefined, "the disk's pieces are fetched by sw/disk-sw.js, keyed by their same-origin URLs");
  assert.equal(routeOf("https://example.com/assets/x.wasm"), undefined);
});

test("harness parts, shared files and the shell", () => {
  assert.equal(routeOf("/harness/claude-2/0"), "harnessPart");
  assert.equal(routeOf("/harness/claude-2/0", { headers: { range: "bytes=0-1" } }), undefined);
  assert.equal(routeOf("/harness/index.json"), undefined);
  assert.equal(routeOf("/app/share", { method: "POST" }), "shellShare");
  assert.equal(routeOf("/_next/static/chunks/a.js"), "shellFile");
  assert.equal(routeOf("/_next/static/chunks/a.js", { headers: { range: "bytes=0-1" } }), undefined);
  assert.equal(routeOf("/app/p1", { mode: "navigate" }), "shellPage");
  assert.equal(routeOf("/app/p1"), undefined, "not a navigation");
  assert.equal(routeOf("/", { mode: "navigate" }), undefined, "the landing page");
  assert.equal(routeOf("/src/main.tsx"), undefined, "Vite's dev files");
});
