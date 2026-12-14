// Provider-agnostic model transport: any saved source can opt into the extension/Relay,
// while the sign-ins that require it can never accidentally fall back to a direct request.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relayRequired, setRelayUp, viaRelay } from "../src/ui/modelNetwork.ts";

const source = (preset = "custom", network) => ({ preset, baseUrl: "https://models.example/v1", network });

test("providers are automatic/direct-first by default", () => {
  for (const preset of ["openai", "openrouter", "oauth-openrouter", "custom"]) assert.equal(viaRelay(source(preset)), false);
  assert.equal(viaRelay(source("custom", "direct")), false);
});

test("any provider, including a custom server, can use the extension or Relay", () => {
  for (const preset of ["openai", "anthropic", "openrouter", "oauth-openrouter", "oauth-huggingface", "custom"]) {
    assert.equal(viaRelay(source(preset, "relay")), true, preset);
  }
});

test("a connected Relay is the default for every automatic provider", (t) => {
  t.after(() => setRelayUp(false));
  setRelayUp(true);
  for (const preset of ["openai", "anthropic", "openrouter", "oauth-openrouter", "custom"]) {
    assert.equal(viaRelay(source(preset)), true, preset);
    assert.equal(viaRelay(source(preset, "direct")), true, `${preset} direct setting`);
  }
});

test("an older saved tunnel choice is automatic, so it never needs a relay the visitor may not have", () => {
  assert.equal(viaRelay(source("custom", "tunnel")), false);
});

test("OpenAI, Anthropic, Kimi and Grok OAuth always require the relay", () => {
  for (const preset of ["chatgpt", "oauth-openai", "oauth-anthropic", "oauth-kimi", "oauth-grok"]) {
    assert.equal(relayRequired(source(preset)), true, preset);
    assert.equal(viaRelay(source(preset, "direct")), true, preset);
  }
  // Mistral's sign-in needs it, but its model API allows browser requests.
  for (const preset of ["oauth-openrouter", "oauth-mistral"]) assert.equal(relayRequired(source(preset)), false, preset);
});
