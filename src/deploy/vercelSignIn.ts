// Sign in to Vercel for deploys, as `vercel login` does: Vercel's OAuth device flow (RFC 8628)
// with the Vercel CLI's public client and scope `openid offline_access`. Its tokens are the ones
// the CLI deploys with. Noveo has no Vercel OAuth client of its own, so this is unofficial: opt-in
// behind VERCEL_SIGN_IN_WARNING, and a pasted token stays the default. Vercel's device, token and
// deployment endpoints allow CORS (checked 2026-12-13), so it all runs in the tab.
//
// The tokens live in the deploy credential (./store, IndexedDB), next to a pasted token's place.
import type { DeviceCode, OAuthWarning } from "@/ui/oauth";
import { messageOf, publicClient } from "@/ui/oauth/core";
import { deployNet } from "./index";
import { credentials, type Credentials } from "./store";
import { DeployError } from "./types";
import { needsRenewal, withTokens } from "./vercelTokens";

/** The Vercel CLI's OAuth client, the one `vercel login` uses. Not Noveo's. */
const CLI_CLIENT_ID = "cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp";
const SCOPE = "openid offline_access";
const REVOKE = "https://api.vercel.com/login/oauth/token/revoke";

export const VERCEL_SIGN_IN_WARNING: OAuthWarning = {
  title: "This Vercel sign-in is unofficial",
  points: [
    "It signs in through the Vercel CLI's OAuth client, so Noveo deploys as if it were the CLI. Vercel didn't give Noveo a client of its own.",
    "The token can do anything the CLI can on your account, not just deploy. It stays in this browser.",
    "Vercel can revoke the token, or limit or suspend your account, even if signing in works.",
    "You take responsibility and liability for using it, including anything that happens to your account. A pasted token is the supported way.",
  ],
  acknowledge: "I understand, and I take responsibility and liability for it.",
  confirm: "Continue to Vercel",
};

// The deploy network at call time (fixtures in fixture mode, else the browser's fetch).
const client = publicClient(
  {
    issuer: "https://vercel.com",
    device_authorization_endpoint: "https://api.vercel.com/login/oauth/device-authorization",
    token_endpoint: "https://api.vercel.com/login/oauth/token",
    revocation_endpoint: REVOKE,
  },
  () => CLI_CLIENT_ID,
  { fetch: (input, init) => deployNet()(input, init) },
);

/** An OAuth error's RFC 6749 code (oauth4webapi's errors carry it), else undefined. */
const oauthCode = (e: unknown) => (e as { error?: unknown })?.error;

/**
 * Device flow, then the same check a pasted token gets (vercelConnect), then saved as the
 * Vercel credential. `onDeviceCode` shows the code and sends the sign-in tab to Vercel.
 */
export async function signInToVercel({ signal, onDeviceCode }: { signal?: AbortSignal; onDeviceCode?: (c: DeviceCode) => void } = {}): Promise<void> {
  let tokens;
  try {
    ({ tokens } = await client.device(SCOPE, { signal, onDeviceCode }));
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new DeployError(messageOf(e));
  }
  let checked;
  try {
    checked = await (await import("./vercel")).vercelConnect(deployNet(), tokens.accessToken);
  } catch (e) {
    void revoke(tokens.refreshToken);
    throw e;
  }
  const first = checked.scopes[0];
  await credentials.set("vercel", {
    token: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    user: checked.user,
    teamId: first?.id ?? undefined,
    teamName: first?.name,
    choices: checked.scopes.map((s) => ({ id: s.id, name: s.name })),
  });
}

let renewing: Promise<Credentials["vercel"]> | undefined;

/** The credential to deploy with: a sign-in's access token renewed first when it is close to expiry. A pasted token as is. */
export function freshVercelCredential(cred: Credentials["vercel"]): Promise<Credentials["vercel"]> {
  if (!needsRenewal(cred)) return Promise.resolve(cred);
  return (renewing ??= renew(cred).finally(() => { renewing = undefined; }));
}

async function renew(cred: Credentials["vercel"]) {
  let next;
  try {
    next = await client.refresh({ accessToken: cred.token, refreshToken: cred.refreshToken });
  } catch (e) {
    // invalid_grant: the refresh token is spent or revoked. Forget it, so Deploy asks again.
    if (oauthCode(e) === "invalid_grant") {
      await credentials.forget("vercel");
      throw new DeployError("Your Vercel sign-in expired.", "Sign in again.");
    }
    throw new DeployError("Couldn't renew the Vercel sign-in.", messageOf(e));
  }
  // Read again: the team may have changed while the refresh was out.
  const saved = withTokens((await credentials.get("vercel")) ?? cred, next);
  await credentials.set("vercel", saved);
  return saved;
}

/** Ends a sign-in at Vercel too (as `vercel logout` does). A pasted token has nothing to revoke. */
export function revokeVercel(cred: Credentials["vercel"]) {
  return revoke(cred.refreshToken);
}

async function revoke(refreshToken: string | undefined) {
  if (!refreshToken) return;
  // A failure still leaves this browser signed out.
  await deployNet()(REVOKE, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLI_CLIENT_ID, token: refreshToken, token_type_hint: "refresh_token" }),
  }).catch(() => {});
}
