// The sign-in flows (src/ui/oauth) without real accounts, in real Chrome against the dev
// server: each authorize address carries the right parameters, the popup's return to
// /oauth/callback reaches the page (BroadcastChannel, under COOP), and a made-up code is
// refused over each provider's transport. A mocked extension also proves OpenAI and Anthropic
// never fall back to a direct page fetch.
// node scripts/oauth-check.mjs   (URL=http://localhost:5173/ by default)
import { chromium } from "playwright-core";

const URL_ = (process.env.URL ?? "http://localhost:5173/app").replace(/\/?$/, "/");
const browser = await chromium.launch({ channel: "chrome", headless: !process.argv.includes("--headed") });
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
await page.goto(URL_);
// Optional: exercise the Rust companion for OpenAI and Anthropic instead of the pairing prompt.
if (process.env.RELAY_TOKEN) await page.evaluate(async (token) => (await import("/src/relay.ts")).saveRelayToken(token), process.env.RELAY_TOKEN);
let failed = 0;
const check = (name, ok, info = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${info ? `: ${info}` : ""}`); if (!ok) failed++; };

/** Starts a sign-in in the page, takes over its popup and sends it back to the callback with a bad code. */
async function popupWithBadCode(name, startExpr, stateOf, callbackExtra = "") {
  const popup = ctx.waitForEvent("page");
  const result = page.evaluate(startExpr).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e?.message ?? e) }));
  const w = await popup;
  await w.waitForURL((u) => u.href !== "about:blank", { timeout: 30_000 });
  const authorize = new URL(w.url());
  const state = stateOf(authorize);
  check(`${name}: popup went to the provider`, !!state, authorize.origin);
  await w.goto(`${URL_}oauth/callback?code=not-a-real-code&state=${encodeURIComponent(state)}${callbackExtra}`);
  const r = await result;
  return { authorize, r };
}

// --- Relay-only OAuth transport: a mocked extension, with direct fetch made to fail ----------
{
  const result = await page.evaluate(async () => {
    const requests = [];
    const listen = (e) => {
      const m = e.data;
      if (e.source !== window || m?.source !== "v0id-page") return;
      if (m.type === "ping") { window.postMessage({ source: "v0id-extension", type: "hello", version: "test", protocol: 1 }, location.origin); return; }
      if (m.type !== "fetch") return;
      requests.push(m.request);
      const bytes = new TextEncoder().encode(JSON.stringify({ error: { message: "relay probe" } }));
      const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
      for (const event of [
        { type: "head", status: 400, statusText: "Bad Request", headers: [["content-type", "application/json"]] },
        { type: "chunk", base64 }, { type: "end" },
      ]) window.postMessage({ source: "v0id-extension", id: m.id, ...event }, location.origin);
    };
    window.addEventListener("message", listen);
    const direct = [];
    const realFetch = window.fetch;
    window.fetch = (...args) => {
      const url = args[0] instanceof Request ? args[0].url : String(args[0]);
      if (["auth.openai.com", "api.openai.com", "chatgpt.com", "console.anthropic.com", "api.anthropic.com", "models.example"].includes(new URL(url, location.href).hostname)) {
        direct.push(url);
        return Promise.reject(new Error("direct provider fetch attempted"));
      }
      return realFetch(...args); // the app's unrelated model-price and disk requests carry on
    };
    try {
      const { exchange: openAIExchange } = await import("/src/ui/oauth/openai.ts");
      const { exchange: anthropicExchange } = await import("/src/ui/oauth/anthropicOAuth.ts");
      const { openAIResponsesFetch } = await import("/src/ui/oauth/openaiResponses.ts");
      const { modelFetch } = await import("/src/ui/modelNetwork.ts");
      const { anthropicMessagesFetch } = await import("/src/ui/oauth/anthropicMessages.ts");
      const openai = await openAIExchange("bad", "v".repeat(43), "client").then(() => "accepted", (e) => e.message);
      const anthropic = await anthropicExchange("bad#verifier", "verifier").then(() => "accepted", (e) => e.message);
      const response = await openAIResponsesFetch("https://chatgpt.com/backend-api/codex/responses", { method: "POST", body: "{}" });
      const customNet = await modelFetch({ preset: "custom", baseUrl: "https://models.example/v1", network: "relay" });
      const customResponse = await customNet("https://models.example/v1/models");
      const anthropicMessages = anthropicMessagesFetch(customNet, { subscription: true });
      const anthropicResponse = await anthropicMessages("https://api.anthropic.com/v1/chat/completions", {
        method: "POST", headers: { authorization: "Bearer sk-ant-oat-test" },
        body: JSON.stringify({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "Hi" }], stream: true }),
      });
      return { openai, anthropic, status: response.status, customStatus: customResponse.status, anthropicStatus: anthropicResponse.status, anthropicHeaders: requests.at(-1).headers, urls: requests.map((r) => r.url), direct };
    } finally {
      window.fetch = realFetch;
      window.removeEventListener("message", listen);
    }
  });
  check("openai, anthropic + any custom provider: relay transport, never direct fetch",
    result.openai === "relay probe" && result.anthropic === "relay probe" && result.status === 400 && result.customStatus === 400 && result.anthropicStatus === 400 && result.direct.length === 0 &&
    result.anthropicHeaders.some(([k, v]) => k === "user-agent" && v.startsWith("claude-cli/")) &&
    JSON.stringify(result.urls) === JSON.stringify(["https://auth.openai.com/api/accounts/oauth/token", "https://console.anthropic.com/v1/oauth/token", "https://api.openai.com/v1/responses", "https://models.example/v1/models", "https://api.anthropic.com/v1/messages"]),
    JSON.stringify(result));
  // Clear the mocked extension and its cached presence before the live provider checks.
  await page.reload();
}

// --- ChatGPT: the account's dynamic public client, the agent's Codex sign-in -----------------
{
  const installation = "00000000-0000-0000-0000-000000000001";
  const u = new URL(await page.evaluate(async (id) => (await import("/src/ui/oauth/openai.ts")).authorizeUrl("openai-state", "v".repeat(43), "n".repeat(43), id), installation));
  check("openai: authorize URL", u.origin + u.pathname === "https://auth.openai.com/api/accounts/authorize" && u.searchParams.get("client_id") === "dynamic_agent_client" && u.searchParams.get("redirect_uri") === `${URL_}oauth/callback` && u.searchParams.get("resource") === "https://api.openai.com/v1" && u.searchParams.get("code_challenge_method") === "S256" && u.searchParams.get("ext_agent_host_id") === `urn:uuid:${installation}`, u.search);
  // The agent's sign-in is Codex's (paste back the localhost:1455 address): another sign-in's address is refused.
  const codex = await page.evaluate(async () => {
    let url = "";
    const e = await (await import("/src/ui/oauth/openai.ts")).openai.start({ onPaste: async (req) => { url = req.url; return "http://localhost:1455/auth/callback?code=not-a-real-code&state=another-sign-in"; } })
      .then(() => "", (err) => String(err?.message ?? err));
    return { url, e };
  });
  const cu = new URL(codex.url);
  check("openai: Codex sign-in page", cu.hostname === "auth.openai.com" && cu.searchParams.get("redirect_uri") === "http://localhost:1455/auth/callback" && cu.searchParams.get("code_challenge_method") === "S256", codex.url);
  check("openai: another sign-in's address refused", /state|different|match/i.test(codex.e), codex.e);
  const responses = await page.evaluate(async () => {
    const { openAIResponsesFetch } = await import("/src/ui/oauth/openaiResponses.ts");
    return openAIResponsesFetch("https://chatgpt.com/backend-api/codex/responses", { method: "POST", headers: { authorization: "Bearer invalid-oauth-probe", "content-type": "application/json", "chatgpt-account-id": "not-sent" }, body: "{}" })
      .then((r) => ({ status: r.status }), (e) => ({ error: String(e?.message ?? e) }));
  });
  check("openai: Codex protocol uses the available relay", process.env.RELAY_TOKEN ? responses.status === 401 : /Install Noveo Relay/i.test(responses.error ?? ""), JSON.stringify(responses));
}


// --- Anthropic: the Pi example's Claude Code client and copy-code grant -------------------
{
  const u = new URL(await page.evaluate(async () => (await import("/src/ui/oauth/anthropicOAuth.ts")).authorizeUrl("anthropic-state", "v".repeat(43))));
  check("anthropic oauth: authorize URL", u.origin + u.pathname === "https://claude.ai/oauth/authorize" && u.searchParams.get("client_id") === "9d1c250a-e61b-44d9-88ed-5944d1962f5e" && u.searchParams.get("redirect_uri") === "https://console.anthropic.com/oauth/code/callback" && u.searchParams.get("code_challenge_method") === "S256" && u.searchParams.get("state") === "anthropic-state", u.search);
  const result = await page.evaluate(async () => {
    const { anthropic } = await import("/src/ui/oauth/anthropicOAuth.ts");
    return anthropic.start({ onPaste: ({ url }) => Promise.resolve(`not-a-real-code#${new URL(url).searchParams.get("state")}`) })
      .then(() => ({ ok: true }), (e) => ({ ok: false, error: String(e?.message ?? e) }));
  });
  check("anthropic oauth: bad code follows the available route", !result.ok && (process.env.RELAY_TOKEN ? /invalid_grant/i.test(result.error ?? "") : /Install Noveo Relay/i.test(result.error ?? "")), result.error ?? "");
  const mismatch = await page.evaluate(async () => {
    const { exchange } = await import("/src/ui/oauth/anthropicOAuth.ts");
    return exchange("anything#wrong-state", "expected-state").then(() => "accepted", (e) => String(e?.message ?? e));
  });
  check("anthropic oauth: state mismatch refused", /different sign-in/.test(mismatch), mismatch);
  const status = await page.evaluate(async () => {
    const { anthropic } = await import("/src/ui/oauth/anthropicOAuth.ts");
    const r = await fetch("https://api.anthropic.com/v1/models?limit=1000", { headers: { ...anthropic.headers(), authorization: "Bearer invalid-oauth-probe" } });
    return r.status;
  });
  check("anthropic oauth: browser can reach the model endpoint", status === 401, `HTTP ${status}`);
}

// --- OpenRouter: no client id, a code for a key -------------------------------------------
{
  const u = new URL(await page.evaluate(async () => (await import("/src/ui/oauth/openrouter.ts")).authorizeUrl("s1", "v".repeat(43))));
  check("openrouter: authorize URL", u.origin + u.pathname === "https://openrouter.ai/auth" && u.searchParams.get("callback_url") === `${URL_}oauth/callback` && u.searchParams.get("code_challenge_method") === "S256" && (u.searchParams.get("code_challenge") ?? "").length === 43 && u.searchParams.get("state") === "s1", u.search);
  const { r } = await popupWithBadCode(
    "openrouter",
    async () => (await import("/src/ui/oauth/openrouter.ts")).openrouter.start(),
    // Signed out, openrouter.ai sends the visitor to sign up with the whole request in redirect_url.
    (a) => a.searchParams.get("state") ?? new URL(a.searchParams.get("redirect_url") ?? "about:blank").searchParams.get("state"),
  );
  check("openrouter: callback relayed, bad code refused", !r.ok && /invalid code/i.test(r.e), r.e ?? JSON.stringify(r.v));
}

// --- Hugging Face: a public client (made-up id), code grant with PKCE ----------------------
{
  const start = async () => {
    const { publicClient } = await import("/src/ui/oauth/core.ts");
    const hf = publicClient({ issuer: "https://huggingface.co", authorization_endpoint: "https://huggingface.co/oauth/authorize", token_endpoint: "https://huggingface.co/oauth/token", device_authorization_endpoint: "https://huggingface.co/oauth/device" }, () => "00000000-0000-0000-0000-000000000000");
    return hf.popup("openid profile inference-api").catch((e) => { throw new Error(`${e.error}: ${e.error_description ?? ""}`); });
  };
  const { authorize, r } = await popupWithBadCode("huggingface", start, (a) => {
    // HF may show its sign-in page first, carrying the authorize request in `next`.
    const next = a.searchParams.get("next");
    return a.searchParams.get("state") ?? (next ? new URL(next, a.origin).searchParams.get("state") : null);
  });
  console.log("     huggingface authorize page:", authorize.href.slice(0, 160));
  check("huggingface: callback relayed, bad code refused", !r.ok && /invalid|client|grant/i.test(r.e), r.e);
  const d = await page.evaluate(async () => {
    const { publicClient } = await import("/src/ui/oauth/core.ts");
    const hf = publicClient({ issuer: "https://huggingface.co", token_endpoint: "https://huggingface.co/oauth/token", device_authorization_endpoint: "https://huggingface.co/oauth/device" }, () => "00000000-0000-0000-0000-000000000000");
    return hf.device("inference-api").then(() => "no error", (e) => String(e?.error ?? e?.message ?? e));
  });
  check("huggingface: device flow refuses an unknown client", d !== "no error", d);
}

// --- EUrouter: OpenRouter's flow, the state in the callback address -----------------------
{
  const { r } = await popupWithBadCode(
    "eurouter",
    async () => (await import("/src/ui/oauth/eurouter.ts")).eurouter.start(),
    (a) => {
      for (const v of [a.searchParams.get("callback_url"), ...[...a.searchParams.values()].map((x) => { try { return new URL(x).searchParams.get("callback_url"); } catch { return null; } })]) {
        if (v) { try { return new URL(v).searchParams.get("state"); } catch {} }
      }
      return null;
    },
  );
  check("eurouter: callback relayed, bad code refused", !r.ok && /code|invalid|verifier/i.test(r.e), r.e);
}

// --- Pollinations: code grant with PKCE, no app key -------------------------------------
{
  const u = new URL(await page.evaluate(async () => (await import("/src/ui/oauth/pollinations.ts")).pollinationsClient.authorizeUrl("s2", "v".repeat(43), "profile usage", { client_id: "" })));
  check("pollinations: authorize URL", u.origin + u.pathname === "https://enter.pollinations.ai/authorize" && !u.searchParams.has("client_id") && u.searchParams.get("code_challenge_method") === "S256" && u.searchParams.get("redirect_uri") === `${URL_}oauth/callback`, u.search);
  const { r } = await popupWithBadCode("pollinations", async () => (await import("/src/ui/oauth/pollinations.ts")).pollinations.start(), (a) => a.searchParams.get("state"));
  check("pollinations: callback relayed, bad code refused", !r.ok && /code unknown|invalid/i.test(r.e), r.e);
}

// --- ChatGPT (Codex): does chatgpt.com allow a browser request? ---------------------------
{
  const r = await page.evaluate(() => fetch("https://chatgpt.com/backend-api/codex/models?client_version=0.99.0", { headers: { authorization: "Bearer x" } }).then((x) => `HTTP ${x.status}`, (e) => `blocked: ${e.message}`));
  console.log(`info chatgpt codex from a browser: ${r}`);
  const a = await page.evaluate(() => fetch("https://auth.openai.com/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=x" }).then((x) => `HTTP ${x.status}`, (e) => `blocked: ${e.message}`));
  console.log(`info chatgpt sign-in token endpoint from a browser: ${a}`);
}

// --- Anthropic: the API key check ------------------------------------------------------------
{
  const r = await page.evaluate(async () => {
    const { checkAnthropicKey } = await import("/src/ui/oauth/anthropic.ts");
    return [await checkAnthropicKey("sk-ant-api03-not-a-real-key"), await checkAnthropicKey("sk-ant-oat01-x"), await checkAnthropicKey("hello")];
  });
  check("anthropic: bad key rejected", r[0].ok === false && r[0].reason === "Key rejected.", JSON.stringify(r[0]));
  check("anthropic: plan token refused", r[1].ok === false && /plan token/.test(r[1].reason), r[1].reason);
  check("anthropic: not a key", r[2].ok === false, r[2].reason);
}

// --- model lists that need no sign-in ---------------------------------------------------------
for (const [id, mod, name] of [["openrouter", "/src/ui/oauth/openrouter.ts", "openrouter"], ["huggingface", "/src/ui/oauth/huggingface.ts", "huggingface"], ["pollinations", "/src/ui/oauth/pollinations.ts", "pollinations"], ["eurouter", "/src/ui/oauth/eurouter.ts", "eurouter"]]) {
  const n = await page.evaluate(async ([m, k]) => (await (await import(m))[k].models()).length, [mod, name]);
  check(`${id}: models listed`, n > 0, `${n} models`);
}

await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
