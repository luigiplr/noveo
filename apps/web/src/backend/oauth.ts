// Signing in to the backends instead of pasting a token. The tokens are kept like a pasted one
// (./credential.ts: this browser's IndexedDB), with a refresh token and expiry.
//
// Supabase: Noveo's own client. api.supabase.com offers dynamic client registration
//   (/.well-known/oauth-authorization-server, checked 2026-12-14), so each browser registers a
//   client named Noveo with this page's callback (src/ui/oauth/core.ts redirectUri) and keeps its
//   id and secret here; its token endpoint takes only client_secret_basic or _post. The sign-in is
//   the usual popup. The API allows CORS only for supabase.com, so registration and the token
//   requests go through netFetch (the Network extension or a paired Relay), as every other
//   Supabase call already does.
// Neon: neonctl's OAuth client (neondatabase/neonctl 2.27.0, src/auth.ts: client `neonctl`, PKCE,
//   no secret, oauth2.neon.tech). It isn't Noveo's client, so it is opt-in behind NEON_WARNING.
//   Neon's Hydra takes that client's redirect on any 127.0.0.1 port, but only at /callback
//   (checked 2026-12-14), and has no device grant or CORS, so it needs a paired Noveo Relay: the
//   Relay catches 127.0.0.1:47836/callback (apps/relay relay.rs CALLBACKS) and makes the token
//   requests (relayFirstFetch).
import { siNeon } from "simple-icons";
import { netFetch, relayFirstFetch } from "@/net";
import { relayCallback, relayCallbacks } from "@/relay";
import { kv } from "@/ui/kv";
import { jsonOrThrow, messageOf, popupSignIn, publicClient, randomSecret, challengeOf, redirectUri, type Tokens } from "@/ui/oauth/core";
import type { OAuthWarning } from "@/ui/oauth/types";
import type { SignInTab } from "@/ui/signInTab";
import { storeCredential } from "./credential";
import type { BackendProvider } from "./format";

const signedIn = (p: BackendProvider, t: Tokens) =>
  storeCredential(p, { token: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt, signedIn: true });

const failure = (e: unknown): never => {
  if ((e as Error)?.name === "AbortError") throw e;
  throw new Error(messageOf(e));
};

// --- Supabase, through Noveo's own registered client -------------------------------------------

const SUPABASE = "https://api.supabase.com";
const supabaseServer = {
  issuer: SUPABASE,
  authorization_endpoint: `${SUPABASE}/v1/oauth/authorize`,
  token_endpoint: `${SUPABASE}/v1/oauth/token`,
};
// What the card and run_sql use (api.supabase.com/api/v1-json x-oauth-scope): organizations and
// projects (list, create), the project's API keys (its browser key), and SQL and the advisors.
// Since sites have environments, also the sign-in addresses (auth), Edge Functions, and branches
// (environment) for a Preview or Development database.
const SUPABASE_SCOPE = "organizations:read projects:read projects:write secrets:read database:read database:write auth:read auth:write edge_functions:read edge_functions:write environment:read environment:write";
const CLIENT_KEY = "backend.supabase.client";
type Registered = { redirect: string; clientId: string; clientSecret?: string; post?: boolean; scope?: string };

/** This browser's registration for this page's callback, made on the first sign-in. */
async function supabaseClient(): Promise<Registered> {
  const redirect = redirectUri();
  const saved = await kv.get<Registered>(CLIENT_KEY).catch(() => undefined);
  // A registration made for fewer scopes is made again, so the next sign-in can ask for them all.
  if (saved?.clientId && saved.redirect === redirect && (saved.scope ?? "") === SUPABASE_SCOPE) return saved;
  const body = await jsonOrThrow(await netFetch(`${SUPABASE}/platform/oauth/apps/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Noveo",
      client_uri: "https://noveo.dev",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: SUPABASE_SCOPE,
    }),
  }));
  if (typeof body.client_id !== "string") throw new Error("Supabase didn't set up the sign-in. Paste a token instead.");
  const reg: Registered = {
    redirect,
    scope: SUPABASE_SCOPE,
    clientId: body.client_id,
    ...(typeof body.client_secret === "string" ? { clientSecret: body.client_secret } : {}),
    ...(body.token_endpoint_auth_method === "client_secret_post" ? { post: true } : {}),
  };
  await kv.set(CLIENT_KEY, reg);
  return reg;
}

/** The library and this client's authentication at the token endpoint. */
async function supabaseSetup(reg: Registered) {
  const oauth = await import("oauth4webapi");
  const auth = !reg.clientSecret ? oauth.None() : reg.post ? oauth.ClientSecretPost(reg.clientSecret) : oauth.ClientSecretBasic(reg.clientSecret);
  return { oauth, auth, client: { client_id: reg.clientId }, net: { [oauth.customFetch]: netFetch } as const };
}

/** A registration Supabase no longer knows is dropped, so the next sign-in makes a new one. */
async function forgetStaleClient(e: unknown): Promise<never> {
  if ((e as { error?: string })?.error === "invalid_client") await kv.del(CLIENT_KEY).catch(() => {});
  throw e;
}

const tokensOf = (r: { access_token: string; refresh_token?: string; expires_in?: number }, keep?: string): Tokens => ({
  accessToken: r.access_token,
  refreshToken: r.refresh_token ?? keep,
  ...(typeof r.expires_in === "number" ? { expiresAt: Date.now() + r.expires_in * 1000 } : {}),
});

/** The popup opens at once, so call this inside the click, before any await. */
export function supabaseSignIn(signal?: AbortSignal): Promise<void> {
  let reg: Registered | undefined, sent = "", verifier = "";
  const back = popupSignIn(async (state) => {
    reg = await supabaseClient();
    sent = state;
    verifier = await randomSecret();
    const u = new URL(supabaseServer.authorization_endpoint);
    u.search = new URLSearchParams({
      response_type: "code", client_id: reg.clientId, redirect_uri: reg.redirect, scope: SUPABASE_SCOPE, state,
      code_challenge: await challengeOf(verifier), code_challenge_method: "S256",
    }).toString();
    return u.href;
  }, { signal });
  return back.then(async (params) => {
    const r = reg!;
    const { oauth, auth, client, net } = await supabaseSetup(r);
    const checked = oauth.validateAuthResponse(supabaseServer, client, params, sent);
    const res = await oauth.authorizationCodeGrantRequest(supabaseServer, client, auth, checked, r.redirect, verifier, { ...net, signal }).catch(forgetStaleClient);
    const t = await oauth.processAuthorizationCodeResponse(supabaseServer, client, res).catch(forgetStaleClient);
    await signedIn("supabase", tokensOf(t));
  }).catch(failure);
}

async function renewSupabase(refreshToken: string): Promise<Tokens> {
  const reg = await kv.get<Registered>(CLIENT_KEY);
  // Without the registration that issued it, the refresh token can't be used: sign in again.
  if (!reg?.clientId) throw Object.assign(new Error("Sign in again."), { error: "invalid_grant" });
  const { oauth, auth, client, net } = await supabaseSetup(reg);
  const res = await oauth.refreshTokenGrantRequest(supabaseServer, client, auth, refreshToken, net);
  return tokensOf(await oauth.processRefreshTokenResponse(supabaseServer, client, res), refreshToken);
}

// --- Neon, through neonctl's client ------------------------------------------------------------

/** The Relay's port for it (apps/relay/src-tauri/src/relay.rs CALLBACKS). */
const NEON_PORT = 47836;
const NEON_REDIRECT = `http://127.0.0.1:${NEON_PORT}/callback`;
// neonctl's own scopes, less deleting projects and managing organizations: the card lists
// organizations and projects, creates one, and reads its connection string.
const NEON_SCOPE = "openid offline offline_access urn:neoncloud:projects:create urn:neoncloud:projects:read urn:neoncloud:projects:update urn:neoncloud:orgs:read";

const neon = publicClient(
  // https://oauth2.neon.tech/.well-known/openid-configuration
  { issuer: "https://oauth2.neon.tech/", authorization_endpoint: "https://oauth2.neon.tech/oauth2/auth", token_endpoint: "https://oauth2.neon.tech/oauth2/token", id_token_signing_alg_values_supported: ["RS256"] },
  () => "neonctl",
  { fetch: relayFirstFetch, redirect: () => NEON_REDIRECT },
);

export const NEON_WARNING: OAuthWarning = {
  title: "Sign in the way neonctl does",
  points: [
    "It uses the sign-in of neonctl, Neon's command-line tool, and the same API. Neon hasn't given Noveo a sign-in of its own.",
    "Neon could revoke the token at any time. A pasted API key avoids that.",
    "The token can create and change projects in the organizations you allow. It stays in this browser.",
  ],
  acknowledge: "By continuing, you take responsibility and liability for using it.",
  confirm: "Continue to Neon",
  notice: true,
  picture: { provider: "Neon", providerMark: siNeon.path, cli: "neonctl", cliMark: siNeon.path },
};

/** Whether a paired, running Relay can catch neonctl's callback. Remembered, so the button doesn't pop in each time. */
let relayCan: boolean | undefined;
export const neonSignInKnown = () => relayCan;
export async function neonSignInReady(): Promise<boolean> {
  relayCan = (await relayCallbacks()).includes(NEON_PORT);
  return relayCan;
}

/** Neon's sign-in page in `tab` (reserved inside the click), back through the Relay. */
export async function neonSignIn(tab: SignInTab, signal?: AbortSignal): Promise<void> {
  const state = await randomSecret();
  const verifier = await randomSecret();
  const url = await neon.authorizeUrl(state, verifier, NEON_SCOPE);
  // The Relay starts listening before the page opens.
  const waiting = relayCallback(signal, NEON_PORT);
  tab.go(url);
  const address = await waiting;
  if (!address) throw new Error("Pair Noveo Relay in Settings first.");
  const { tokens } = await neon.finish(new URL(address).searchParams, state, verifier, signal).catch(failure);
  await signedIn("neon", tokens);
}

// --- renewal -----------------------------------------------------------------------------------

/** The refresh grant for a sign-in (./credential.ts freshToken). Errors keep their OAuth `error` code. */
export const renewSignIn = (p: BackendProvider, refreshToken: string): Promise<Tokens> =>
  p === "supabase" ? renewSupabase(refreshToken) : neon.refresh({ accessToken: "", refreshToken });
