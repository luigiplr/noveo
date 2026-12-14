// Sign in to Mistral the way Mistral Vibe does (mistralai/mistral-vibe, vibe/setup/auth): an
// unofficial, opt-in sign-in with Vibe's public OIDC client, never the default. RFC 8628 device
// flow at auth.mistral.ai with the audience https://api.mistral.ai; the ID token (not the access
// token) is the bearer, sent with the workspace headers Mistral's API gateway asks for
// (_oidc_tenant.py: the first workspace from /v1/users/me/workspaces). Refreshing returns a new
// ID token. auth.mistral.ai allows no browser requests (checked 2026-12-14), so the sign-in and
// refresh go through the extension or the paired Relay; api.mistral.ai allows CORS, so model calls
// take the source's usual way. Settings shows the notice before every sign-in. The sign-in and
// refresh (./mistralFlow.ts) load on first use.
import { siMistralai } from "simple-icons";
import { netFetch } from "@/net";
import { jsonOrThrow, lazyStart, modelIds, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

export const API = "https://api.mistral.ai";
const flow = () => import("./mistralFlow");
export const store = tokenStore("mistral", async (old) => (await flow()).refresh(old));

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
  start: lazyStart(async () => (await flow()).start),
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
