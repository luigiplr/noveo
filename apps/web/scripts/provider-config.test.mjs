// Each provider's saved settings (src/ui/settings.ts), with the browser-only modules replaced in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = new Map(Object.entries({
  "./chatgpt": `export const codexModels = async () => []; export const signedIn = () => false;`,
  "@/account/session": `export const PRO_LIVE = false;`,
  "react": `export const useSyncExternalStore = () => null;`,
  "./oauth": `export const OAUTH_PROVIDERS = []; export const oauthOf = () => null;`,
}));
const realTsImports = new Set(["./baseUrl", "./modelNames", "./modelNetwork", "./catalogue", "./modelCatalogue"]);
registerHooks({
  resolve(specifier, context, next) {
    if (stubs.has(specifier)) return { url: `noveo-test:${specifier}`, shortCircuit: true };
    return next(realTsImports.has(specifier) ? `${specifier}.ts` : specifier, context);
  },
  load(url, context, next) {
    const specifier = url.slice("noveo-test:".length);
    if (stubs.has(specifier)) return { format: "module", source: stubs.get(specifier), shortCircuit: true };
    return next(url, context);
  },
});

const store = new Map();
const sonnet = (released) => ({ released, family: "claude-sonnet" });
store.set("factory.catalogue.v1", JSON.stringify({ at: Date.now(), data: {
  anthropic: { "claude-sonnet-5-5": sonnet("2026-09-28"), "claude-sonnet-5-6": sonnet("2026-12-21") },
  openrouter: { "anthropic/claude-sonnet-5.5": sonnet("2026-09-28"), "anthropic/claude-sonnet-5.6": sonnet("2026-12-21") },
} }));
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
globalThis.location = new URL("https://noveo.test/app");
globalThis.__APERTURE__ = false;
globalThis.__APERTURE_HOST__ = "";
const { configFor, saveProviderConfig } = await import("../src/ui/settings.ts");

const aperture = (baseUrl) => ({ preset: "aperture", baseUrl, apiKey: "", headers: [], model: "m" });

test("a provider saved without being made the active one has its address repaired", () => {
  store.clear();
  saveProviderConfig(aperture("https://aperture.example.ts.net/"));
  assert.equal(JSON.parse(store.get("factory.providerConfigs.v1")).aperture.baseUrl, "https://aperture.example.ts.net/v1");
});

test("an address saved before that is repaired as it's read", () => {
  store.clear();
  store.set("factory.providerConfigs.v1", JSON.stringify({ aperture: aperture("https://aperture.example.ts.net/") }));
  assert.equal(configFor("aperture").baseUrl, "https://aperture.example.ts.net/v1");
});

test("a source starts on the newest version of its model; one already picked is kept", () => {
  store.clear();
  assert.equal(configFor("anthropic").model, "claude-sonnet-5-6");
  assert.equal(configFor("openrouter").model, "anthropic/claude-sonnet-5.6");
  assert.equal(configFor("aperture").model, "anthropic/claude-sonnet-5.5");
  saveProviderConfig({ preset: "anthropic", baseUrl: "https://api.anthropic.com/v1/", apiKey: "k", headers: [], model: "claude-sonnet-5-5" });
  assert.equal(configFor("anthropic").model, "claude-sonnet-5-5");
});
