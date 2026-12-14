// Sign in with Pollinations ("Bring Your Own Pollen",
// https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md): a
// standard code grant with PKCE whose access token is a key on the user's own Pollen
// balance. An app key (VITE_POLLINATIONS_APP_KEY, pk_…) is optional: "without one,
// sign-in still works in every flow"; with one, the consent page names the app. Keys last
// 7 days by default and have no refresh token, so the user signs in again after.
import { netFetch } from "@/net";
import { jsonOrThrow, messageOf, modelIds, publicClient, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

const API = "https://gen.pollinations.ai/v1";
const SCOPE = "profile usage";
const appKey = (import.meta.env.VITE_POLLINATIONS_APP_KEY as string | undefined)?.trim() ?? "";

// oauth4webapi always sends a client_id. Without an app key there is none to send, so the
// placeholder is dropped from the token request (the authorize address leaves it out too).
const NO_APP = "v0id-no-app-key";
const withoutPlaceholder: typeof fetch = async (input, init) => {
  if (appKey || !(init?.body instanceof URLSearchParams)) return netFetch(input, init);
  const body = new URLSearchParams(init.body);
  if (body.get("client_id") === NO_APP) body.delete("client_id");
  return netFetch(input, { ...init, body });
};

export const pollinationsClient = publicClient(
  {
    issuer: "https://enter.pollinations.ai",
    authorization_endpoint: "https://enter.pollinations.ai/authorize",
    token_endpoint: "https://enter.pollinations.ai/api/oauth/token",
  },
  () => appKey || NO_APP,
  { fetch: withoutPlaceholder },
);

const store = tokenStore("pollinations");

export const pollinations: OAuthProvider = {
  id: "oauth-pollinations",
  label: "Pollinations",
  // No mark in simple-icons: a neutral flower glyph.
  logo: { path: "M12 2a4 4 0 0 1 4 4 4 4 0 0 1 4 4 4 4 0 0 1-4 4 4 4 0 0 1-8 0 4 4 0 0 1-4-4 4 4 0 0 1 4-4 4 4 0 0 1 4-4zm0 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", title: "Pollinations" },
  flow: "popup",
  note: "Uses your Pollen.",
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal } = {}) {
    try {
      const extra: Record<string, string> = appKey ? {} : { client_id: "" };
      const { tokens } = await pollinationsClient.popup(SCOPE, { signal, extra });
      await store.save({ ...tokens, account: "Pollinations key", detail: tokens.expiresAt ? `Until ${new Date(tokens.expiresAt).toLocaleDateString()}` : undefined });
      return store.status();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  // Revoked on the user's Pollinations dashboard; signing out here forgets it.
  signOut: () => store.clear(),
  baseUrl: API,
  defaultModel: "openai/gpt-6.3-astra",
  token: () => store.token("Pollinations"),
  headers: () => ({}),
  async models(net = netFetch) {
    return modelIds(await jsonOrThrow(await net(`${API}/models`)));
  },
};
