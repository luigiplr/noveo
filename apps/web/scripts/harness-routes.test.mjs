// CLI gateway routing, with the browser-only modules replaced in memory. The real launch and
// gateway modules run here: a configured gateway must be a route for pi before discovery answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = new Map(Object.entries({
  "@/linux": `
    export const APP_DIR = "/app";
    export const holdSnapshots = () => {};
    export const spawnProgram = () => { throw new Error("not used"); };
    export const guestExec = async () => ({ code: 0, stdout: "", stderr: "" });
  `,
  "@/guestSecrets": `export const sealLaunch = async (launch) => launch;`,
  "@/guestBun": `export const GUEST_BUN = "/bin/bun";`,
  "@/ui/modelNetwork": `export const modelFetch = async () => { throw new Error("not used"); };`,
  "@/ui/settings": `
    export const loadSettings = () => globalThis.__activeSettings;
    export const configFor = (id) => globalThis.__providerConfigs[id];
    export const isConfigured = (id) => !!globalThis.__providerConfigs[id] && (id === "aperture" || !!globalThis.__providerConfigs[id].apiKey.trim());
    export const presetOf = (id) => ({ label: id === "aperture" ? "Tailscale Aperture" : id === "gateway" ? "Vercel AI Gateway" : id });
    export const headerRecord = () => ({});
  `,
  "@/ui/catalogue": `export const getCatalogue = () => globalThis.__catalogue ?? {};`,
  "@/ui/oauth": `export const oauthOf = () => null;`,
  "./install": `
    export const cliBin = () => "/bin/cli";
    export const ensureTools = async () => {};
    export const prepareCli = async () => {};
  `,
  "./state": `
    export const harnessState = () => globalThis.__harnessState;
    export const modelFor = (state, id) => state.model[id] ?? "";
    export const setHarnessState = (patch) => Object.assign(globalThis.__harnessState, patch);
  `,
  "./signIns": `
    export const signInsFor = () => [];
    export const piSignIns = async () => ({ env: {}, model: null, providers: {} });
    export const opencodeSignIns = async () => ({ provider: {}, model: null });
  `,
}));

const realTsImports = new Set(["./catalog", "./gateways", "./guestScripts", "./piModels"]);
const realUi = new Set(["@/ui/modelCatalogue", "@/ui/modelNames"]);
registerHooks({
  resolve(specifier, context, next) {
    if (stubs.has(specifier)) return { url: `noveo-test:${specifier}`, shortCircuit: true };
    if (realUi.has(specifier)) return next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return next(realTsImports.has(specifier) ? `${specifier}.ts` : specifier, context);
  },
  load(url, context, next) {
    const specifier = url.slice("noveo-test:".length);
    if (stubs.has(specifier)) return { format: "module", source: stubs.get(specifier), shortCircuit: true };
    return next(url, context);
  },
});

globalThis.location = new URL("https://noveo.test/app");
globalThis.__APERTURE_HOST__ = "";
const { launchFor, modelsFor, routeFor, startModel } = await import("../src/harness/launch.ts");

const source = (preset, baseUrl, apiKey = "") => ({ preset, baseUrl, apiKey, headers: [], model: "" });
function setup({ active = source("openai", "https://api.openai.com/v1"), configs = {}, detected = [], apertureHost = "" } = {}) {
  globalThis.__activeSettings = active;
  globalThis.__providerConfigs = configs;
  globalThis.__harnessState = { gateways: detected, model: {} };
  globalThis.__APERTURE_HOST__ = apertureHost;
}

test("pi and OpenCode use the active Aperture before model discovery", async () => {
  setup({ active: source("aperture", "https://aperture.example.ts.net/v1") });
  for (const id of ["pi", "opencode"]) {
    const route = routeFor(id);
    assert.equal(route?.via, "gateway");
    assert.equal(route.gateway.base, "https://aperture.example.ts.net/v1");
    assert.equal(route.gateway.name, "Tailscale Aperture");
  }

  const route = routeFor("pi");
  const launch = await launchFor("pi", route, "");
  assert.equal(launch.env.ANTHROPIC_BASE_URL, "https://aperture.example.ts.net");
  assert.equal(launch.env.ANTHROPIC_API_KEY, "aperture");
  assert.equal(launch.env.OPENAI_BASE_URL, "https://aperture.example.ts.net/v1");
  assert.deepEqual(launch.providers, {
    anthropic: { baseUrl: "https://aperture.example.ts.net" },
    openai: { baseUrl: "https://aperture.example.ts.net/v1" },
  });
});

test("saved Aperture works while another source is active", () => {
  setup({ configs: { aperture: source("aperture", "https://aperture.example.ts.net/v1") } });
  const route = routeFor("pi");
  assert.equal(route?.via, "gateway");
  assert.equal(route.gateway.base, "https://aperture.example.ts.net/v1");
  assert.equal(route.gateway.name, "Tailscale Aperture");
});

test("a dev Aperture proxy gives the CLI its real tailnet address", () => {
  setup({ active: source("aperture", "https://old.noveo.localhost/aperture/v1"), apertureHost: "aperture.example.ts.net" });
  assert.equal(routeFor("pi")?.gateway.base, "https://aperture.example.ts.net/v1");
});

test("provider-specific CLIs still require detected compatible models", () => {
  const detected = { preset: "aperture", name: "Tailscale Aperture", base: "https://aperture.example.ts.net/v1", key: "", anthropic: ["claude-sonnet-5-5"], openai: [] };
  setup({ active: source("aperture", "https://aperture.example.ts.net/v1"), detected: [detected] });
  assert.equal(routeFor("claude")?.gateway, detected);
  assert.equal(routeFor("codex"), null);
});

test("invalid or incomplete gateway settings do not become routes", () => {
  for (const active of [
    source("aperture", "https://noveo.test/v1"),
    source("aperture", "http://aperture.example.ts.net/v1"),
    source("gateway", "https://gateway.example/v1"),
    source("aperture", "not a URL"),
  ]) {
    setup({ active });
    assert.equal(routeFor("pi"), null);
  }
});

const claude = (family, released) => ({ released, family: `claude-${family}` });
const CATALOGUE = { anthropic: {
  "claude-opus-5-5": claude("opus", "2026-09-28"), "claude-opus-5-6": claude("opus", "2026-12-21"),
  "claude-sonnet-5-5": claude("sonnet", "2026-09-28"), "claude-sonnet-5-6": claude("sonnet", "2026-12-21"),
  "claude-haiku-5-5": claude("haiku", "2026-10-15"),
} };

test("Claude Code offers each model's newest version, and starts on it", (t) => {
  globalThis.__catalogue = CATALOGUE;
  t.after(() => { delete globalThis.__catalogue; });
  setup({ configs: { anthropic: source("anthropic", "https://api.anthropic.com/v1/", "k") } });
  assert.deepEqual(modelsFor("claude").map((m) => m.label), ["Opus 5.6", "Sonnet 5.6", "Haiku 5.5"]);
  assert.equal(startModel("claude"), "claude-opus-5-6");
});

test("Claude Code keeps an older model someone picked", (t) => {
  globalThis.__catalogue = CATALOGUE;
  t.after(() => { delete globalThis.__catalogue; });
  setup({ configs: { anthropic: source("anthropic", "https://api.anthropic.com/v1/", "k") } });
  globalThis.__harnessState.model.claude = "claude-sonnet-5-5";
  assert.equal(startModel("claude"), "claude-sonnet-5-5");
  assert.equal(modelsFor("claude").at(-1).note, "Older");
});

test("a gateway without the newest version yet still offers the one it has", (t) => {
  globalThis.__catalogue = CATALOGUE;
  t.after(() => { delete globalThis.__catalogue; });
  setup({ detected: [{ preset: "aperture", name: "Tailscale Aperture", base: "https://aperture.example.ts.net/v1", key: "", anthropic: ["anthropic/claude-opus-5.6", "claude-sonnet-5-5"], openai: [] }] });
  assert.deepEqual(modelsFor("claude").map((m) => m.id), ["claude-opus-5-6", "claude-sonnet-5-5"]);
});
