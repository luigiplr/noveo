// The Mistral sign-in's flow (./mistral.ts): Vibe's device flow, the workspace lookup and the
// refresh, through the extension or the paired Relay. Loaded on first use.
import { netFetch, relayedFetch } from "@/net";
import { jsonOrThrow, messageOf, publicClient, type Tokens } from "./core";
import { API, store } from "./mistral";
import type { OAuthProvider } from "./types";

/** Mistral Vibe's registration for auth.mistral.ai (_oidc_config.py _CLI_REGISTRATIONS). */
const VIBE_CLIENT_ID = "829da7e7-628f-4795-829a-8cca609c76d4";
const SCOPE = "openid offline_access email profile";

// https://auth.mistral.ai/.well-known/openid-configuration
const client = publicClient(
  {
    issuer: "https://auth.mistral.ai",
    device_authorization_endpoint: "https://auth.mistral.ai/oauth2/device/auth",
    token_endpoint: "https://auth.mistral.ai/oauth2/token",
  },
  () => VIBE_CLIENT_ID,
  { fetch: relayedFetch },
);

/** The ID token and when it expires, from a token response, or a plain error. */
function idTokenOf(response: { id_token?: string }, claims: { exp: number } | undefined) {
  if (!response.id_token || !claims) throw new Error("Mistral sent no ID token. Sign in again.");
  return { accessToken: response.id_token, expiresAt: claims.exp * 1000 };
}

/** The organization and workspace the token acts in, as Vibe picks them: the first one listed. */
async function workspaceHeaders(idToken: string, signal?: AbortSignal): Promise<Record<string, string>> {
  const body = await jsonOrThrow(await netFetch(`${API}/v1/users/me/workspaces?limit=100&offset=0`, { headers: { authorization: `Bearer ${idToken}` }, signal }));
  const list = (Array.isArray(body?.workspaces) ? body.workspaces : []) as Array<{ id?: unknown; organization_id?: unknown } | null>;
  const w = list.find((x) => typeof x?.id === "string" && typeof x?.organization_id === "string");
  if (!w) throw new Error("This Mistral account has no workspace yet. Make one at console.mistral.ai, then sign in again.");
  return { "x-external-organization-id": w.organization_id as string, "x-external-workspace-id": w.id as string };
}

/** The refresh grant, for the token store: a new ID token. */
export async function refresh(old: Tokens): Promise<Tokens> {
  const { response, claims } = await client.refreshGrant(old.refreshToken!);
  return { ...old, ...idTokenOf(response, claims), refreshToken: response.refresh_token ?? old.refreshToken };
}

export const start: OAuthProvider["start"] = async ({ signal, onDeviceCode } = {}) => {
  try {
    const { response, claims } = await client.device(SCOPE, { signal, onDeviceCode, params: { audience: API } });
    const id = idTokenOf(response, claims);
    const headers = await workspaceHeaders(id.accessToken, signal);
    const who = typeof claims?.email === "string" ? claims.email : undefined;
    await store.save({ ...id, refreshToken: response.refresh_token, account: who ?? "Mistral", detail: "Unofficial sign-in", headers });
    return store.status();
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error(messageOf(e), { cause: e });
  }
};
