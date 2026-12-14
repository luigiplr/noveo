// Connecting a deploy target by signing in, with a pasted token as the fallback (Connect.tsx).
// The tokens are kept like a pasted one (./store, this browser's IndexedDB), plus a refresh
// token and expiry; freshCredential renews them before a deploy.
//
// Cloudflare: wrangler's own OAuth client (wrangler 4.169.0, wrangler-dist/cli.js: client id,
//   dash.cloudflare.com/oauth2/{auth,token}, PKCE, redirect http://localhost:8976/oauth/callback).
//   It isn't Noveo's client, so it is opt-in behind CLOUDFLARE_WARNING. Its token endpoint has no
//   CORS (checked 2026-12-13) and the sign-in returns to localhost, so it needs a paired Noveo
//   Relay: the Relay catches the 8976 callback (desktop relay.rs /oauth/wait?port=8976) and makes
//   the token requests (relayFirstFetch).
// Railway: Noveo's own OAuth app ("Login with Railway", a native/public client with PKCE), from
//   VITE_RAILWAY_CLIENT_ID. Its OAuth endpoints allow CORS from noveo.dev, so it runs in the tab
//   with the usual popup and callback page (src/ui/oauth/core.ts). Without that app, the Railway
//   CLI's own client and its device-code sign-in (railwayapp/cli src/oauth.rs), opt-in behind
//   RAILWAY_WARNING like Cloudflare's: the visitor confirms a code at Railway, nothing comes back
//   to localhost, so it needs no Relay.
import { netFetch, relayFirstFetch } from "@/net";
import { relayCallback, relayCallbacks } from "@/relay";
import { messageOf, publicClient, randomSecret, type Tokens } from "@/ui/oauth/core";
import type { OAuthWarning } from "@/ui/oauth/types";
import type { SignInTab } from "@/ui/signInTab";
import { credentials, type CredentialProvider, type Credentials, type Renewal } from "./store";
import { LOGO_PATHS, WORKERS_PATH } from "./logos";
import { DeployError } from "./types";

// --- Cloudflare, through wrangler's client ------------------------------------------------

const WRANGLER_CLIENT_ID = "54d11594-84e4-41aa-b438-e81b8fa78ee7";
const WRANGLER_REDIRECT = "http://localhost:8976/oauth/callback";
const WRANGLER_PORT = 8976;
// What a deploy uses (./cloudflare.ts), as the token path's Workers Scripts: Edit and Account
// Settings: Read, plus the email to show who is connected.
const CLOUDFLARE_SCOPE = "account:read user:read workers_scripts:write offline_access";

const cloudflare = publicClient(
  // https://dash.cloudflare.com/.well-known/openid-configuration
  { issuer: "https://dash.cloudflare.com", authorization_endpoint: "https://dash.cloudflare.com/oauth2/auth", token_endpoint: "https://dash.cloudflare.com/oauth2/token" },
  () => WRANGLER_CLIENT_ID,
  { fetch: relayFirstFetch, redirect: () => WRANGLER_REDIRECT },
);

export const CLOUDFLARE_WARNING: OAuthWarning = {
  title: "Sign in the way wrangler does",
  points: [
    "It uses the sign-in of wrangler, Cloudflare's command-line tool, and the same API. Cloudflare hasn't given Noveo a sign-in of its own.",
    "Cloudflare could revoke the token at any time. A pasted API token avoids that.",
    "The token can change Workers on the accounts you allow. It stays in this browser.",
  ],
  acknowledge: "By continuing, you take responsibility and liability for using it.",
  confirm: "Continue to Cloudflare",
  notice: true,
  picture: { provider: "Cloudflare", providerMark: LOGO_PATHS.cloudflare, cli: "wrangler", cliMark: WORKERS_PATH },
};

/** Whether a paired, running Relay can catch wrangler's callback. Remembered, so the button doesn't pop in each time. */
let relayCan: boolean | undefined;
export const cloudflareSignInKnown = () => relayCan;
export async function cloudflareSignInReady(): Promise<boolean> {
  relayCan = (await relayCallbacks()).includes(WRANGLER_PORT);
  return relayCan;
}

/** Cloudflare's sign-in page in `tab` (reserved inside the click), back through the Relay, then the accounts. */
export async function cloudflareSignIn(net: typeof fetch, tab: SignInTab, signal?: AbortSignal): Promise<void> {
  const state = await randomSecret();
  const verifier = await randomSecret();
  const url = await cloudflare.authorizeUrl(state, verifier, CLOUDFLARE_SCOPE);
  // The Relay starts listening before the page opens.
  const waiting = relayCallback(signal, WRANGLER_PORT);
  tab.go(url);
  const address = await waiting;
  if (!address) throw new DeployError("Pair Noveo Relay in Settings first.");
  const { tokens } = await cloudflare.finish(new URL(address).searchParams, state, verifier, signal).catch(oauthFailure);
  const cf = await import("./cloudflare");
  const [accounts, user] = await Promise.all([cf.cloudflareAccounts(net, tokens.accessToken), cf.cloudflareUser(net, tokens.accessToken)]);
  const first = accounts[0];
  if (!first) throw new DeployError("Signed in, but Cloudflare shared no account.", "Sign in again and allow an account.");
  await credentials.set("cloudflare", { token: tokens.accessToken, ...renewal(tokens), user, accountId: first.id, accountName: first.name, choices: accounts });
}

// --- Railway, through Noveo's own app -------------------------------------------------------

const RAILWAY_CLIENT_ID = (import.meta.env.VITE_RAILWAY_CLIENT_ID as string | undefined)?.trim() ?? "";
// Refresh tokens need offline_access and prompt=consent; workspace queries need email and profile.
const RAILWAY_SCOPE = "openid email profile offline_access workspace:member";

const railway = publicClient(
  // https://backboard.railway.com/.well-known/openid-configuration
  {
    issuer: "https://backboard.railway.com",
    authorization_endpoint: "https://backboard.railway.com/oauth/auth",
    token_endpoint: "https://backboard.railway.com/oauth/token",
    userinfo_endpoint: "https://backboard.railway.com/oauth/me",
    authorization_response_iss_parameter_supported: true,
    id_token_signing_alg_values_supported: ["ES256"],
  },
  () => RAILWAY_CLIENT_ID,
  { fetch: netFetch },
);

// The Railway CLI's client and the scopes it asks for, less ssh_keys (railwayapp/cli src/oauth.rs).
const RAILWAY_CLI_CLIENT_ID = "rlwy_oaci_onEklvmksh1hRUiCo7E2zX12";
const RAILWAY_CLI_SCOPE = "openid email profile offline_access workspace:admin project:admin";
const railwayCli = publicClient(
  {
    issuer: "https://backboard.railway.com",
    authorization_endpoint: "https://backboard.railway.com/oauth/auth",
    token_endpoint: "https://backboard.railway.com/oauth/token",
    device_authorization_endpoint: "https://backboard.railway.com/oauth/device/auth",
    authorization_response_iss_parameter_supported: true,
    id_token_signing_alg_values_supported: ["ES256"],
  },
  () => RAILWAY_CLI_CLIENT_ID,
  { fetch: netFetch },
);

export const RAILWAY_WARNING: OAuthWarning = {
  title: "Sign in the way the Railway CLI does",
  points: [
    "It uses the sign-in of the Railway CLI and the same API. Railway hasn't given Noveo a sign-in of its own.",
    "Railway could revoke the token at any time. A pasted token avoids that.",
    "The token can manage the projects and workspaces you allow. It stays in this browser.",
  ],
  acknowledge: "By continuing, you take responsibility and liability for using it.",
  confirm: "Continue to Railway",
  notice: true,
  picture: { provider: "Railway", providerMark: LOGO_PATHS.railway, cli: "the Railway CLI", cliMark: LOGO_PATHS.railway },
};

export const railwaySignInAvailable = () => true;
/** Without Noveo's own Railway app, the sign-in is the CLI's (behind RAILWAY_WARNING). */
export const railwayUsesCli = () => !RAILWAY_CLIENT_ID;

/**
 * The Railway CLI's device-code sign-in: `tab` (reserved inside the click) goes to Railway's page
 * with the code filled in, `onCode` shows it here too, and this waits until it's confirmed.
 */
export async function railwayCliSignIn(net: typeof fetch, tab: SignInTab, signal: AbortSignal, onCode: (code: string) => void): Promise<void> {
  const { tokens } = await railwayCli.device(RAILWAY_CLI_SCOPE, { signal, onDeviceCode: (c) => { tab.go(c.verificationUrl); onCode(c.userCode); } }).catch(oauthFailure);
  const { railwayConnect } = await import("./railway");
  const { user, workspaces } = await railwayConnect(net, tokens.accessToken);
  const first = workspaces[0];
  await credentials.set("railway", { token: tokens.accessToken, ...renewal(tokens), cli: true, user, workspaceId: first?.id, workspaceName: first?.name, choices: workspaces });
}

/** The popup opens at once, so call this inside the click, before any await. */
export function railwaySignIn(net: typeof fetch, signal?: AbortSignal): Promise<void> {
  const signedIn = railway.popup(RAILWAY_SCOPE, { signal, extra: { prompt: "consent" } });
  return signedIn.then(async ({ tokens }) => {
    const { railwayConnect } = await import("./railway");
    const { user, workspaces } = await railwayConnect(net, tokens.accessToken);
    const first = workspaces[0];
    await credentials.set("railway", { token: tokens.accessToken, ...renewal(tokens), user, workspaceId: first?.id, workspaceName: first?.name, choices: workspaces });
  }, oauthFailure);
}

// --- renewal -----------------------------------------------------------------------------------

const renewal = (t: Tokens): Renewal => ({ refreshToken: t.refreshToken, expiresAt: t.expiresAt });

const oauthFailure = (e: unknown): never => {
  if ((e as Error)?.name === "AbortError" || e instanceof DeployError) throw e;
  throw new DeployError(messageOf(e));
};

/** Renew this long before expiry: a Railway build is watched for many minutes with one token. */
const AHEAD_MS = 15 * 60_000;
const clients = { cloudflare, railway } as const;
type Renewable = keyof typeof clients;

/**
 * The credential to deploy with: a sign-in's access token renewed first when it is close to
 * expiry; a pasted token as it is. A Web Lock keeps two tabs from spending one refresh token
 * (Railway revokes the whole sign-in when a used one comes back).
 */
export async function freshCredential<P extends CredentialProvider>(p: P, cred: Credentials[P]): Promise<Credentials[P]> {
  if (!(p in clients)) return cred;
  const provider = p as Renewable;
  const { refreshToken, expiresAt } = cred as Renewal;
  if (!refreshToken && expiresAt && expiresAt < Date.now()) throw new DeployError(`The ${provider === "cloudflare" ? "Cloudflare" : "Railway"} sign-in expired.`, "Forget it and sign in again.");
  if (!due(cred)) return cred;
  return navigator.locks.request(`v0id-deploy-renew-${provider}`, async () => {
    const now = (await credentials.get(provider)) ?? (cred);
    if (!due(now)) return now as Credentials[P];
    const label = provider === "cloudflare" ? "Cloudflare" : "Railway";
    let next: Tokens;
    try {
      // A sign-in through the Railway CLI's client renews with that client.
      const client = provider === "railway" && (now as Credentials["railway"]).cli ? railwayCli : clients[provider];
      next = await client.refresh({ accessToken: now.token, refreshToken: now.refreshToken, expiresAt: now.expiresAt });
    } catch (e) {
      // invalid_grant: the refresh token is spent or revoked, so Connect asks again.
      if ((e as { error?: string })?.error === "invalid_grant") {
        await credentials.forget(provider);
        throw new DeployError(`The ${label} sign-in expired.`, "Sign in again.");
      }
      throw new DeployError(`Couldn't renew the ${label} sign-in.`, messageOf(e));
    }
    const saved = { ...now, token: next.accessToken, ...renewal(next) };
    await credentials.set(provider, saved);
    return saved as Credentials[P];
  });
}

const due = (c: Renewal) => !!c.refreshToken && !!c.expiresAt && c.expiresAt - AHEAD_MS < Date.now();
