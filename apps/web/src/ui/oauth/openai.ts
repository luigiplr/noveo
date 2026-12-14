// Sign in with ChatGPT, two ways.
// The agent's sign-in (`openai` below) is experimental, after Pi's openai-codex provider: Codex
// CLI's public client, whose sign-in ends on localhost:1455 (a page that doesn't load), and the
// visitor pastes that address back, as with Anthropic's. Settings shows its warning before
// every sign-in. Model calls go to Codex (src/ui/chatgpt.ts) through the extension or Relay.
// The Noveo account's sign-in (src/account/signIn.ts) uses OpenAI's dynamic-client helpers
// below. OpenAI accepts only a loopback redirect_uri for that client now (checked 2026-12-14),
// so it can't come back to noveo.dev.
// simple-icons dropped OpenAI's mark after 10.4.0; providerMarks.ts keeps a vendored copy.
import { MARKS } from "@/components/factory/providerMarks";
import { finishSignIn, refreshCredentials, startSignIn } from "libfx/chatgpt";
import { relayedFetch, relayFirstFetch } from "@/net";
import { relayCallback, relayCallbacks } from "@/relay";
import { kv } from "../kv";
import { account, codexModels, loadCredentials, onAccountChange, saveCredentials, signOut as codexSignOut } from "../chatgpt";
import { challengeOf, jsonOrThrow, messageOf, redirectUri, tokenStore, type Tokens } from "./core";
import type { OAuthProvider, OAuthStatus } from "./types";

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

const codexNet = { fetch: relayFirstFetch };

function codexStatus(c: Awaited<ReturnType<typeof loadCredentials>>): OAuthStatus {
  if (!c) return { signedIn: false };
  const who = account(c);
  return { signedIn: true, account: who?.email ?? "ChatGPT", detail: who?.plan ? `ChatGPT ${who.plan}` : "Unofficial sign-in" };
}
let status: OAuthStatus = { signedIn: false };
onAccountChange(() => void loadCredentials().then((c) => { status = codexStatus(c); }));

/** A current Codex access token, refreshed first when it has under a minute left. */
async function codexToken() {
  let c = await loadCredentials();
  if (!c) throw new Error("Sign in with ChatGPT in Settings first.");
  if (c.expiresAt && c.expiresAt - Date.now() < 60_000) {
    c = await refreshCredentials(c, codexNet);
    await saveCredentials(c);
  }
  return c.accessToken;
}

export const openai: OAuthProvider = {
  id: "oauth-openai",
  label: "ChatGPT",
  logo: { path: MARKS.openai, title: "OpenAI" },
  flow: "paste",
  pastes: "address",
  note: "ChatGPT Plus or Pro. Unofficial.",
  warning: {
    title: "This ChatGPT sign-in is unofficial",
    points: [
      "It signs in through Codex CLI's OAuth client and calls Codex the way Codex does. OpenAI didn't give Noveo one.",
      "OpenAI can revoke the token, limit your account or suspend your ChatGPT access, even if signing in works.",
      "You take responsibility and liability for using it, including if you lose access.",
    ],
    acknowledge: "I understand, and I take responsibility and liability for it.",
    confirm: "Continue to OpenAI",
  },
  available: () => true,
  status: () => status,
  load: async () => (status = codexStatus(await loadCredentials())),
  onChange: (listener) => onAccountChange(() => void loadCredentials().then((c) => { status = codexStatus(c); listener(); })),
  async start({ signal, onPaste } = {}) {
    try {
      if (!onPaste) throw new Error("This sign-in needs the address prompt.");
      const signIn = await startSignIn();
      // A paired Relay answers on localhost:1455 and hands the address back by itself; pasting
      // stays open alongside, for when there's no Relay or it misses the page.
      const relayWait = new AbortController();
      signal?.addEventListener("abort", () => relayWait.abort(), { once: true });
      const fromRelay = (await relayCallbacks()).includes(1455)
        ? relayCallback(relayWait.signal).then((url) => url ?? new Promise<string>(() => {}), () => new Promise<string>(() => {}))
        : new Promise<string>(() => {});
      const address = await Promise.race([
        fromRelay,
        onPaste({
          url: signIn.url,
          message: "Sign in at OpenAI. It then opens a page that doesn't load: copy that page's address and paste it here.",
          placeholder: "http://localhost:1455/auth/callback?code=…",
        }),
      ]).finally(() => relayWait.abort());
      await saveCredentials(await finishSignIn(signIn, address, { ...codexNet, signal }));
      return (status = codexStatus(await loadCredentials()));
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  signOut: codexSignOut,
  baseUrl: "https://chatgpt.com/backend-api/codex",
  defaultModel: "gpt-6.1-sol",
  token: codexToken,
  headers: () => ({}),
  models: () => codexModels(),
};
