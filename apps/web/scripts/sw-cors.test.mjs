// The preview's requests to other sites (sw/cors-sw.js): the browser's way first, the factory
// page's (extension or Relay) when CORS blocks it, and the origin remembered for next time.
//   node --test scripts/sw-cors.test.mjs
import "./sw-node.mjs";
import { swGlobals } from "./sw-node.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const stored = new Map();
const caches = { open: async () => ({ match: async (k) => stored.get(k)?.clone(), put: async (k, r) => void stored.set(k, r) }) };
let direct = 0;
swGlobals({
  self: { location: new URL("https://noveo.dev") },
  caches,
  fetch: async () => { direct++; throw new TypeError("Failed to fetch"); },
});
const { corsFetch } = await import("../sw/cors-sw.js");

/** A factory page that answers through its "Relay". */
const factory = async () => ({
  postMessage: (msg, [port]) => {
    assert.equal(msg.type, "preview-cors-request");
    port.postMessage({ status: 200, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(`{"url":"${msg.url}"}`).buffer });
  },
});

test("a blocked call is answered through the page, and the origin goes that way first after", async () => {
  const url = "https://api.inaturalist.org/v1/observations/1";
  const event = () => ({ request: new Request(url), clientId: "frame" });
  const first = await corsFetch(event(), factory);
  assert.deepEqual(await first.json(), { url });
  assert.equal(first.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(direct, 1);
  // Remembered (Cache Storage): straight to the page, no second blocked attempt.
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(await (await stored.get("/origins.json").clone()).json(), ["https://api.inaturalist.org"]);
  await corsFetch(event(), factory);
  assert.equal(direct, 1);
});

test("with no way around, the app sees the browser's own error", async () => {
  const none = async () => undefined;
  await assert.rejects(corsFetch({ request: new Request("https://other.example/x"), clientId: "frame" }, none), /Failed to fetch/);
});
