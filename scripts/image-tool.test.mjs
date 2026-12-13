// generate_image's provider check and file naming.   node --test scripts/image-tool.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { extensionOf, imageEndpoint, slugOf } from "../src/tools/imageApi.ts";

test("only an OpenAI or xAI key has an images endpoint, and the key is the visitor's", async () => {
  const ep = imageEndpoint({ kind: "openai", name: "openai", baseUrl: "https://api.openai.com/v1/", apiKey: " sk-visitor " });
  assert.equal(ep.url, "https://api.openai.com/v1/images/generations");
  assert.equal(await ep.key(), "sk-visitor");
  assert.equal(imageEndpoint({ kind: "openai", name: "xai", baseUrl: "https://api.x.ai/v1" }).model, "grok-2-image");
  assert.equal(imageEndpoint({ kind: "openai", name: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }), null);
  assert.equal(imageEndpoint({ kind: "gateway", apiKey: "k" }), null);
  assert.equal(imageEndpoint({ kind: "codex", credentials: async () => ({}), onCredentials() {} }), null);
});

test("file names and types", () => {
  assert.equal(slugOf("Hero: café interior!"), "hero-caf-interior");
  assert.equal(extensionOf(new Uint8Array([0xff, 0xd8, 0xff])), "jpg");
  assert.equal(extensionOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), "png");
  assert.equal(extensionOf(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "webp");
});
