// Which browsers are turned away before the app loads, and why (src/browserSupport.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { browserTrouble, isChromium } from "../src/browserSupport.ts";

const good = () => ({
  crossOriginIsolated: true,
  SharedArrayBuffer,
  WebAssembly: { Suspending() {}, promising() {} },
  indexedDB: {},
  navigator: { serviceWorker: {}, locks: {}, storage: { getDirectory: async () => ({}) } },
});

test("a browser with everything gets in", async () => assert.equal(await browserTrouble(good()), null));

test("one without JSPI, or without shared memory, can't run Noveo", async () => {
  assert.equal(await browserTrouble({ ...good(), WebAssembly: {} }), "browser");
  assert.equal(await browserTrouble({ ...good(), WebAssembly: undefined }), "browser");
  assert.equal(await browserTrouble({ ...good(), crossOriginIsolated: false }), "browser");
  assert.equal(await browserTrouble({}), "browser");
});

test("a window that won't keep files is told apart from an old browser", async () => {
  const refuses = good();
  refuses.navigator.storage.getDirectory = async () => { throw new DOMException("no", "SecurityError"); };
  assert.equal(await browserTrouble(refuses), "storage");
  const hidden = good();
  delete hidden.navigator.serviceWorker; // Firefox, in a private window
  assert.equal(await browserTrouble(hidden), "storage");
  const throws = good();
  Object.defineProperty(throws, "indexedDB", { get() { throw new DOMException("no", "SecurityError"); } });
  assert.equal(await browserTrouble(throws), "storage");
});

test("Chrome and Edge are asked to update; Safari and Firefox aren't", () => {
  assert.ok(isChromium("Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0"));
  assert.ok(!isChromium("Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"));
  assert.ok(!isChromium("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"));
});
