// Sign in with ChatGPT through OpenAI's public dynamic-client flow. OpenAI issues a
// client id in the callback; its token and model calls use the extension or paired Relay app.
// This is OpenAI's third-party app flow, not the Codex CLI's client or token endpoint.
// simple-icons dropped OpenAI's mark after 10.4.0; providerMarks.ts keeps a vendored copy.
import { MARKS } from "@/components/factory/providerMarks";
import type { FxProviderCredentials } from "libfx/browser";
import { relayedFetch } from "@/net";
import { kv } from "../kv";
import { challengeOf, jsonOrThrow, messageOf, modelIds, popupSignIn, randomSecret, redirectUri, tokenStore, type Tokens } from "./core";
import type { OAuthProvider } from "./types";

const API = "https://api.openai.com/v1";
const AUTHORIZE = "https://auth.openai.com/api/accounts/authorize";
const TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
const SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const DIRECT_SCOPE = "chatgpt.tokens.use.direct";
const INSTALLATION_KEY = "oauth.openai.installation";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function installationId(): Promise<string> {
  const saved = await kv.get<string>(INSTALLATION_KEY);
  if (saved && UUID.test(saved)) return saved;
  const id = crypto.randomUUID();
  await kv.set(INSTALLATION_KEY, id);
  return id;
}

/** The authorize address for OpenAI's dynamic public client (also used by the live check). */
export async function authorizeUrl(state: string, verifier: string, nonce: string, installation: string) {
  if (!UUID.test(installation)) throw new Error("Invalid OpenAI installation id.");
  const u = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({
    client_id: "dynamic_agent_client",
    agent_name_hint: "Noveo",
    ext_agent_host_id: `urn:uuid:${installation.toLowerCase()}`,
    response_type: "code",
    redirect_uri: redirectUri(),
    resource: API,
    scope: SCOPE,
    state,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: "S256",
    nonce,
  })) u.searchParams.set(k, v);
  return u.href;
}

async function tokenRequest(fields: Record<string, string>, signal?: AbortSignal) {
  const r = await relayedFetch(TOKEN, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
    signal,
  });
  return jsonOrThrow(r);
}

function emailOf(idToken: unknown): string | undefined {
  // Display only. The token came from OpenAI over TLS; authorization never relies on this claim.
  if (typeof idToken !== "string") return undefined;
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return undefined;
    const part = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
    return typeof claims.email === "string" ? claims.email : undefined;
  } catch {
    return undefined;
  }
}

function tokensOf(json: unknown, clientId: string, keep?: Tokens): Tokens {
  const body = json as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown; id_token?: unknown } | null | undefined;
  if (!body || typeof body.access_token !== "string" || !body.access_token || typeof body.refresh_token !== "string" || !body.refresh_token || typeof body.expires_in !== "number" || !Number.isFinite(body.expires_in) || body.expires_in <= 0)
    throw new Error("OpenAI sent an incomplete token response.");
  const scopes = typeof body.scope === "string" ? body.scope.split(/\s+/) : [];
  if (!scopes.includes(DIRECT_SCOPE)) throw new Error("OpenAI did not allow direct API access.");
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
    clientId,
    account: emailOf(body.id_token) ?? keep?.account ?? "ChatGPT",
    detail: "ChatGPT plan",
  };
}

/** Trades the callback's code for user tokens (exported for the live bad-code check). */
export async function exchange(code: string, verifier: string, clientId: string, signal?: AbortSignal): Promise<Tokens> {
  if (!clientId.trim()) throw new Error("OpenAI sent no client id.");
  const body = await tokenRequest({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri(),
    resource: API,
  }, signal);
  return tokensOf(body, clientId);
}

const store = tokenStore("openai", async (old) => {
  if (!old.clientId || !old.refreshToken) throw new Error("ChatGPT sign-in expired. Sign in again.");
  const body = await tokenRequest({
    grant_type: "refresh_token",
    client_id: old.clientId,
    refresh_token: old.refreshToken,
    resource: API,
  });
  return tokensOf(body, old.clientId, old);
});

/**
 * Keeps tokens that came another way (a Noveo account sign-in with ChatGPT, src/account/signIn.ts,
 * whose Worker traded the code) as this browser's ChatGPT sign-in for the agent.
 */
export async function adoptTokens(body: unknown, clientId: string) {
  await store.save(tokensOf(body, clientId));
}

export const openai: OAuthProvider = {
  id: "oauth-openai",
  label: "ChatGPT",
  logo: { path: MARKS.openai, title: "OpenAI" },
  flow: "popup",
  note: "Uses your ChatGPT plan.",
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal } = {}) {
    try {
      let verifier = "", nonce = "";
      const back = await popupSignIn(async (state) => {
        [verifier, nonce] = await Promise.all([randomSecret(), randomSecret()]);
        return authorizeUrl(state, verifier, nonce, await installationId());
      }, { signal });
      if (back.get("error")) throw new Error(back.get("error") === "access_denied" ? "Sign-in cancelled." : back.get("error_description") ?? back.get("error")!);
      const code = back.get("code"), clientId = back.get("client_id");
      if (!code || !clientId) throw new Error("OpenAI sent no authorization code or client id.");
      await store.save(await exchange(code, verifier, clientId, signal));
      return store.status();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  signOut: () => store.clear(),
  baseUrl: API,
  defaultModel: "gpt-6.3-astra",
  token: () => store.token("ChatGPT"),
  headers: () => ({}),
  async models(net = relayedFetch) {
    const token = await store.token("ChatGPT");
    const body = await jsonOrThrow(await net(`${API}/models`, { headers: { authorization: `Bearer ${token}` } }));
    return modelIds(body).filter((id) => id.startsWith("gpt-") || /^o\d/.test(id));
  },
};

/** Credentials for libfx's Responses engine. It asks before every request, so tokenStore refreshes here. */
export async function openAICredentials(): Promise<FxProviderCredentials> {
  const accessToken = await store.token("ChatGPT");
  const t = await store.load();
  return {
    accessToken,
    // libfx's Codex refresh is for a different OpenAI client. tokenStore owns this refresh instead.
    accountId: "openai",
    ...(t?.expiresAt ? { expiresAt: t.expiresAt } : {}),
  };
}
