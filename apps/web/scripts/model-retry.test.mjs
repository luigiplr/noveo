// Which failed model requests are worth a retry (src/modelRetry.ts): a dropped connection is,
// a refusal is not. A probe can't tell them apart in the page (its cross-origin isolation blocks
// a no-cors request whatever the host does), so the error itself has to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refused } from "../src/refused.ts";

const err = (name, message) => Object.assign(new TypeError(message), { name });

test("a refusal ends the wait; a dropped connection is retried", () => {
  assert.equal(refused(err("BlockedByBrowser", "api.example.com doesn't allow requests from a browser tab.")), true);
  assert.equal(refused(err("ExtensionError", "The extension could not reach api.anthropic.com: Noveo Network is turned off in its toolbar button.")), true);
  assert.equal(refused(err("ExtensionError", "The extension could not reach api.anthropic.com: Failed to fetch")), false);
  assert.equal(refused(err("ExtensionError", "The extension could not reach api.anthropic.com: net::ERR_INTERNET_DISCONNECTED")), false);
  assert.equal(refused(new TypeError("Failed to fetch")), false);
});
