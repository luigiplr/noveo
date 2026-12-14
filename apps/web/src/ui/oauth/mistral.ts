// Sign in to Mistral the way Mistral Vibe does (mistralai/mistral-vibe, vibe/setup/auth): an
// unofficial, opt-in sign-in with Vibe's public OIDC client, never the default. RFC 8628 device
// flow at auth.mistral.ai with the audience https://api.mistral.ai; the ID token (not the access
// token) is the bearer, sent with the workspace headers Mistral's API gateway asks for
// (_oidc_tenant.py: the first workspace from /v1/users/me/workspaces). Refreshing returns a new
// ID token. auth.mistral.ai allows no browser requests (checked 2026-12-14), so the sign-in and
// refresh go through the extension or the paired Relay; api.mistral.ai allows CORS, so model calls
// take the source's usual way. Settings shows the notice before every sign-in.
import { siMistralai } from "simple-icons";
import { netFetch, relayedFetch } from "@/net";
import { jsonOrThrow, messageOf, modelIds, publicClient, tokenStore, type Tokens } from "./core";
import type { OAuthProvider } from "./types";

/** Mistral Vibe's registration for auth.mistral.ai (_oidc_config.py _CLI_REGISTRATIONS). */
const VIBE_CLIENT_ID = "829da7e7-628f-4795-829a-8cca609c76d4";
const SCOPE = "openid offline_access email profile";
const API = "https://api.mistral.ai";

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

const store = tokenStore("mistral", async (old): Promise<Tokens> => {
  const { response, claims } = await client.refreshGrant(old.refreshToken!);
  return { ...old, ...idTokenOf(response, claims), refreshToken: response.refresh_token ?? old.refreshToken };
});

export const mistral: OAuthProvider = {
  id: "oauth-mistral",
  label: "Mistral",
  logo: { path: siMistralai.path, title: siMistralai.title },
  flow: "device",
  note: "Your Mistral workspace. Unofficial.",
  warning: {
    title: "Sign in the way Mistral Vibe does",
    points: [
      "It uses the sign-in of Mistral Vibe, Mistral's coding agent, and the same API. Mistral hasn't given Noveo a sign-in of its own.",
      "Mistral could revoke the token at any time. An API key avoids that.",
      "The token can use Mistral's API as you, in your first workspace. It stays in this browser.",
    ],
    acknowledge: "By continuing, you take responsibility and liability for using it.",
    confirm: "Continue to Mistral",
    notice: true,
    picture: { provider: "Mistral", providerMark: siMistralai.path, cli: "Mistral Vibe", cliMark: siMistralai.path },
  },
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal, onDeviceCode } = {}) {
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
  },
  signOut: () => store.clear(),
  baseUrl: `${API}/v1`,
  defaultModel: "mistral-large-latest",
  token: () => store.token("Mistral"),
  headers: () => ({ ...store.current()?.headers }),
  async models(net = netFetch) {
    const token = await store.token("Mistral");
    return modelIds(await jsonOrThrow(await net(`${API}/v1/models`, { headers: { ...store.current()?.headers, authorization: `Bearer ${token}` } })));
  },
};
