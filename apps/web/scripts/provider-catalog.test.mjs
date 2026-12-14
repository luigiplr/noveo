// The AI providers page's labs (src/ui/providerCatalog.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { brandsOf, waysLabel } from "../src/ui/providerCatalog.ts";

const presets = [
  { id: "gateway", label: "Vercel AI Gateway", group: "key" },
  { id: "openai", label: "OpenAI", group: "key" },
  { id: "oauth-openai", label: "ChatGPT", group: "signin" },
  { id: "aperture", label: "Tailscale Aperture", group: "selfhosted" },
  { id: "anthropic", label: "Anthropic", group: "key" },
  { id: "oauth-anthropic", label: "Anthropic", group: "signin" },
  { id: "google", label: "Google Gemini", group: "key" },
  { id: "xai", label: "xAI", group: "key" },
  { id: "oauth-grok", label: "Grok", group: "signin" },
  { id: "oauth-somethingnew", label: "New", group: "signin" },
];

test("the big labs come first, a sign-in joins its lab, and the lab names it", () => {
  const b = brandsOf(presets);
  assert.deepEqual(b.map((x) => x.id), ["anthropic", "openai", "google", "xai", "gateway", "aperture", "oauth-somethingnew"]);
  const openai = b.find((x) => x.id === "openai");
  assert.equal(openai.label, "OpenAI");
  assert.deepEqual(openai.ways, [{ way: "signin", preset: "oauth-openai" }, { way: "key", preset: "openai" }]);
  const xai = b.find((x) => x.id === "xai");
  assert.equal(xai.label, "xAI");
  assert.deepEqual(xai.ways, [{ way: "signin", preset: "oauth-grok" }, { way: "key", preset: "xai" }]);
});

test("a tile says how a lab is reached", () => {
  assert.equal(waysLabel(["signin", "key"]), "Sign in or API key");
  assert.equal(waysLabel(["key"]), "API key");
  assert.equal(waysLabel(["server"]), "Your server");
});
