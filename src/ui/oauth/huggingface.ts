// Sign in with Hugging Face (https://huggingface.co/docs/hub/oauth): a public OAuth app,
// authorization code with PKCE, scope `inference-api` ("Make inference requests to
// Inference Providers on behalf of the user"). Model calls go to HF's OpenAI-compatible
// router (https://router.huggingface.co/v1) and are billed to the user's HF account.
//
// The client id is either
// - VITE_HF_CLIENT_ID: an app made at huggingface.co/settings/applications/new without a
//   secret, with {origin}/oauth/callback as its redirect URI (see README), or
// - on https://vøid.dev, its Client ID Metadata Document (public/.well-known/oauth-cimd,
//   a static file), which HF reads itself: no app to register. The document names one
//   origin, so other hosts (localhost, previews) need VITE_HF_CLIENT_ID.
import { siHuggingface } from "simple-icons";
import { netFetch } from "@/net";
import { jsonOrThrow, messageOf, modelIds, publicClient, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

const ROUTER = "https://router.huggingface.co/v1";
const SCOPE = "openid profile inference-api";

const configured = (import.meta.env.VITE_HF_CLIENT_ID as string | undefined)?.trim() ?? "";
/** The origin public/.well-known/oauth-cimd is written for: vøid.dev as location.origin spells it (punycode). */
export const CIMD_ORIGIN = "https://xn--vid-0na.dev";
export const hfClientId = () => configured || (location.origin === CIMD_ORIGIN ? `${CIMD_ORIGIN}/.well-known/oauth-cimd` : "");

// https://huggingface.co/.well-known/openid-configuration
export const hf = publicClient(
  {
    issuer: "https://huggingface.co",
    authorization_endpoint: "https://huggingface.co/oauth/authorize",
    token_endpoint: "https://huggingface.co/oauth/token",
    device_authorization_endpoint: "https://huggingface.co/oauth/device",
    userinfo_endpoint: "https://huggingface.co/oauth/userinfo",
  },
  hfClientId,
);

const store = tokenStore("huggingface", (t) => hf.refresh(t));

export const huggingface: OAuthProvider = {
  id: "oauth-huggingface",
  label: "Hugging Face",
  logo: { path: siHuggingface.path, title: siHuggingface.title },
  flow: "popup",
  note: "Uses your Hugging Face credits.",
  available: () => !!hfClientId(),
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal } = {}) {
    try {
      const { tokens, claims } = await hf.popup(SCOPE, { signal });
      const name = (claims?.preferred_username ?? claims?.name) as string | undefined;
      await store.save({ ...tokens, account: name ?? "Hugging Face", detail: "Inference Providers" });
      return store.status();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e));
    }
  },
  // HF publishes no revoke endpoint: the app stays listed in the user's connected apps until removed there.
  signOut: () => store.clear(),
  baseUrl: ROUTER,
  defaultModel: "openai/gpt-oss-120b",
  token: () => store.token("Hugging Face"),
  headers: () => ({}),
  async models() {
    return modelIds(await jsonOrThrow(await netFetch(`${ROUTER}/models`)));
  },
};
