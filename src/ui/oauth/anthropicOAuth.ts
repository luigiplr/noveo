// Experimental Claude Pro/Max sign-in, after Pi's custom-provider-anthropic example.
// This uses Claude Code's public OAuth client and Anthropic's copy-code callback. It is
// not an Anthropic-issued Noveo integration: Settings requires the visitor to accept that
// risk before every sign-in. The extension or paired local Relay app exchanges and refreshes
// tokens and makes model calls; tokens are kept in IndexedDB.
import { siAnthropic } from "simple-icons";
import { relayedFetch } from "@/net";
import { challengeOf, jsonOrThrow, messageOf, modelIds, randomSecret, tokenStore, type Tokens } from "./core";
import type { OAuthProvider } from "./types";

const API = "https://api.anthropic.com";
const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const AUTHORIZE = "https://claude.ai/oauth/authorize";
const TOKEN = "https://console.anthropic.com/v1/oauth/token";
const REDIRECT = "https://console.anthropic.com/oauth/code/callback";
const SCOPE = "org:create_api_key user:profile user:inference";

export async function authorizeUrl(state: string, verifier: string) {
  const u = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({
    code: "true", client_id: CLIENT_ID, response_type: "code", redirect_uri: REDIRECT,
    scope: SCOPE, code_challenge: await challengeOf(verifier), code_challenge_method: "S256", state,
  })) u.searchParams.set(k, v);
  return u.href;
}

function readCode(input: string, expectedState: string) {
  const value = input.trim();
  let code = "", state = "";
  if (value.includes("://")) {
    const u = new URL(value);
    code = u.searchParams.get("code") ?? "";
    state = u.searchParams.get("state") ?? "";
  } else {
    [code = "", state = ""] = value.split("#", 2);
  }
  if (!code) throw new Error("Paste the authorization code Anthropic showed.");
  if (state !== expectedState) throw new Error("That code is from a different sign-in. Start again.");
  return { code, state };
}

async function tokenRequest(body: Record<string, string>, signal?: AbortSignal) {
  const r = await relayedFetch(TOKEN, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return jsonOrThrow(r);
}

function tokensOf(body: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } | null | undefined, keep?: Tokens): Tokens {
  if (!body || typeof body.access_token !== "string" || !body.access_token || typeof body.refresh_token !== "string" || !body.refresh_token || typeof body.expires_in !== "number" || !Number.isFinite(body.expires_in))
    throw new Error("Anthropic sent an incomplete token response.");
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
    account: keep?.account ?? "Claude Pro/Max",
    detail: "Unofficial sign-in",
  };
}

export async function exchange(input: string, verifier: string, signal?: AbortSignal): Promise<Tokens> {
  const { code, state } = readCode(input, verifier);
  const body = await tokenRequest({ grant_type: "authorization_code", client_id: CLIENT_ID, code, state, redirect_uri: REDIRECT, code_verifier: verifier }, signal);
  return tokensOf(body);
}

const store = tokenStore("anthropic", async (old) => {
  if (!old.refreshToken) throw new Error("Anthropic sign-in expired. Sign in again.");
  const body = await tokenRequest({ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: old.refreshToken });
  return tokensOf(body, old);
});

const headers = () => ({
  accept: "application/json",
  "anthropic-version": "2023-06-01",
  "anthropic-dangerous-direct-browser-access": "true",
  "anthropic-beta": "claude-code-20250219,oauth-2025-04-20,fine-grained-tool-streaming-2025-05-14,interleaved-thinking-2025-05-14",
  "x-app": "cli",
});

export const anthropic: OAuthProvider = {
  id: "oauth-anthropic",
  label: "Anthropic",
  logo: { path: siAnthropic.path, title: siAnthropic.title },
  flow: "paste",
  note: "Claude Pro/Max. Unofficial.",
  warning: {
    title: "This Anthropic sign-in is unofficial",
    points: [
      "It signs in through Claude Code's OAuth client and uses its request headers and layout. Anthropic didn't give Noveo one.",
      "Anthropic can revoke the token, slow your account down or suspend your Claude access, even if signing in works.",
      "You take responsibility and liability for using it, including if you lose access.",
    ],
    acknowledge: "I understand, and I take responsibility and liability for it.",
    confirm: "Continue to Anthropic",
  },
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal, onPaste } = {}) {
    try {
      if (!onPaste) throw new Error("This sign-in needs the authorization-code prompt.");
      const verifier = await randomSecret();
      const url = await authorizeUrl(verifier, verifier);
      const input = await onPaste({ url, message: "Sign in at Anthropic, then paste the authorization code it shows.", placeholder: "code#state" });
      await store.save(await exchange(input, verifier, signal));
      return store.status();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  signOut: () => store.clear(),
  baseUrl: `${API}/v1`,
  defaultModel: "claude-sonnet-5-5",
  token: () => store.token("Anthropic"),
  headers,
  async models(net = relayedFetch) {
    const token = await store.token("Anthropic");
    const body = await jsonOrThrow(await net(`${API}/v1/models?limit=1000`, { headers: { ...headers(), authorization: `Bearer ${token}` } }));
    return modelIds(body);
  },
};
