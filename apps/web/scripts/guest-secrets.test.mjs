// A harness's keys go into Linux as placeholders the page swaps back (src/guestSecrets.ts).
//   node --test scripts/guest-secrets.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { sealLaunch, setPageNet, unseal } from "../src/guestSecrets.ts";

const KEY = "sk-ant-api03-abcdefghijklmnop";
const TOKEN = "or-token-0123456789abcdef";

test("without the page's network nothing is sealed", async () => {
  setPageNet(false);
  assert.equal(await sealLaunch({ args: [], env: { ANTHROPIC_API_KEY: KEY } }), null);
  // Nothing secret: the launch as it was.
  const plain = { args: ["-p"], env: { ANTHROPIC_BASE_URL: "https://example.com" } };
  assert.equal(await sealLaunch(plain), plain);
});

test("keys, and keys inside a JSON config, become placeholders that unseal", async () => {
  setPageNet(true);
  const config = JSON.stringify({ provider: { x: { options: { baseURL: "https://api.example.com", apiKey: TOKEN, headers: { "X-Org": "org-secret-value" } } } } });
  const sealed = await sealLaunch({ args: ["--x", KEY], env: { OPENAI_API_KEY: KEY, OPENCODE_CONFIG_CONTENT: config, ANTHROPIC_BASE_URL: "https://example.com" } });
  assert.ok(sealed);
  const all = JSON.stringify(sealed);
  for (const s of [KEY, TOKEN, "org-secret-value"]) assert.ok(!all.includes(s), `${s} left in`);
  assert.match(sealed.env.OPENAI_API_KEY, /^noveo-sealed-[0-9a-f]{40}$/);
  assert.equal(sealed.env.ANTHROPIC_BASE_URL, "https://example.com");
  assert.equal(unseal(`Bearer ${sealed.env.OPENAI_API_KEY}`), `Bearer ${KEY}`);
  assert.equal(JSON.parse(unseal(sealed.env.OPENCODE_CONFIG_CONTENT)).provider.x.options.apiKey, TOKEN);
  // The same key, the same placeholder.
  assert.equal((await sealLaunch({ args: [], env: { K_KEY: KEY } })).env.K_KEY, sealed.env.OPENAI_API_KEY);
  assert.equal(unseal("noveo-sealed-" + "0".repeat(40)), "noveo-sealed-" + "0".repeat(40));
});

test("a token the program reads itself goes in as it is", async () => {
  setPageNet(true);
  assert.equal(await sealLaunch({ args: [], env: { NOVEO_SIGNIN_OPENAI: "eyJhbGciOi.payload.sig" } }), null);
});
