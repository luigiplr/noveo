// The "OAuth for apps" shape OpenRouter introduced and EUrouter copies: no client id and
// no registration. The user approves on the router's site, which sends a code back to
// /oauth/callback; the code and its PKCE verifier buy a user-controlled API key
// (POST {api}/auth/keys -> {key}). No refresh token: the key lasts until the user deletes
// it there (or until the expiry they picked). PKCE itself is oauth4webapi's (core.ts).
import { netFetch } from "@/net";
import { challengeOf, jsonOrThrow, modelIds, popupSignIn, randomSecret, redirectUri, tokenStore } from "./core";
import type { OAuthLogo, OAuthProvider } from "./types";

type KeyApp = {
  id: `oauth-${string}`;
  label: string;
  logo: OAuthLogo;
  note: string;
  /** The consent page. */
  authorize: string;
  /** The OpenAI-compatible API prefix; {api}/auth/keys trades the code. */
  api: string;
  defaultModel: string;
  /** Whether the site sends `state` back; if not, it rides in callback_url's query. */
  echoesState: boolean;
  /** Extra authorize parameters. */
  extra?: Record<string, string>;
  headers?: () => Record<string, string>;
  /** Who the key belongs to, for the account line. */
  describe?: (key: string) => Promise<{ account?: string; detail?: string }>;
};

export function keyApp(o: KeyApp) {
  const store = tokenStore(o.id.slice("oauth-".length));

  /** The authorize address (exported for the e2e check). */
  async function authorizeUrl(state: string, verifier: string) {
    const u = new URL(o.authorize);
    u.searchParams.set("callback_url", o.echoesState ? redirectUri() : `${redirectUri()}?state=${encodeURIComponent(state)}`);
    u.searchParams.set("code_challenge", await challengeOf(verifier));
    u.searchParams.set("code_challenge_method", "S256");
    if (o.echoesState) u.searchParams.set("state", state);
    for (const [k, v] of Object.entries(o.extra ?? {})) u.searchParams.set(k, v);
    return u.href;
  }

  /** Trades the callback's code for a key (exported for the e2e check of a bad code). */
  async function exchange(code: string, verifier: string, signal?: AbortSignal): Promise<string> {
    const r = await netFetch(`${o.api}/auth/keys`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
      signal,
      redirect: "manual",
    });
    const body = await jsonOrThrow(r);
    if (typeof body.key !== "string" || !body.key) throw new Error(`${o.label} sent no key.`);
    return body.key;
  }

  const provider: OAuthProvider = {
    id: o.id,
    label: o.label,
    logo: o.logo,
    flow: "popup",
    note: o.note,
    available: () => true,
    status: store.status,
    load: async () => (await store.load(), store.status()),
    onChange: store.onChange,
    async start({ signal } = {}) {
      // The window opens first (inside the click); the verifier is made once it has.
      let verifier = "";
      const back = await popupSignIn(async (state) => { verifier = await randomSecret(); return authorizeUrl(state, verifier); }, { signal });
      const code = back.get("code");
      if (!code) throw new Error(back.get("error") === "access_denied" ? "Sign-in cancelled." : "No code came back.");
      const key = await exchange(code, verifier, signal);
      const who: { account?: string; detail?: string } = (await o.describe?.(key).catch(() => undefined)) ?? {};
      await store.save({ accessToken: key, account: who.account ?? `${o.label} key`, detail: who.detail });
      return store.status();
    },
    // The key stays valid at the router until the user deletes it there.
    signOut: () => store.clear(),
    baseUrl: o.api,
    defaultModel: o.defaultModel,
    token: () => store.token(o.label),
    headers: () => o.headers?.() ?? {},
    async models(net = netFetch) {
      return modelIds(await jsonOrThrow(await net(`${o.api}/models`)));
    },
  };
  return { provider, authorizeUrl, exchange };
}
