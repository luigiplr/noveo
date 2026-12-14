// The "OAuth for apps" shape OpenRouter introduced and EUrouter copies: no client id and
// no registration. The user approves on the router's site, which sends a code back to
// /oauth/callback; the code and its PKCE verifier buy a user-controlled API key
// (POST {api}/auth/keys -> {key}). No refresh token: the key lasts until the user deletes
// it there (or until the expiry they picked). PKCE itself is oauth4webapi's (core.ts).
// The sign-in itself (./keyAppFlow.ts) loads on first use.
import { netFetch } from "@/net";
import { jsonOrThrow, lazyStart, modelIds, tokenStore } from "./core";
import type { OAuthLogo, OAuthProvider } from "./types";

export type KeyApp = {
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

  const flow = () => import("./keyAppFlow");
  /** The authorize address (exported for the e2e check). */
  const authorizeUrl = async (state: string, verifier: string) => (await flow()).authorizeUrl(o, state, verifier);
  /** Trades the callback's code for a key (exported for the e2e check of a bad code). */
  const exchange = async (code: string, verifier: string, signal?: AbortSignal) => (await flow()).exchange(o, code, verifier, signal);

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
    start: lazyStart(async () => (await flow()).start(o, store), true),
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
