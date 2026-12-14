// Experimental Claude Pro/Max sign-in, after Pi's custom-provider-anthropic example.
// This uses Claude Code's public OAuth client and Anthropic's copy-code callback. It is
// not an Anthropic-issued Noveo integration: Settings requires the visitor to accept that
// risk before every sign-in. The extension or paired local Relay app exchanges and refreshes
// tokens and makes model calls; tokens are kept in IndexedDB. The sign-in and refresh
// (./anthropicFlow.ts) load on first use.
import { siAnthropic } from "simple-icons";
import { relayedFetch } from "@/net";
import { jsonOrThrow, lazyStart, modelIds, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

const API = "https://api.anthropic.com";
const flow = () => import("./anthropicFlow");
export const store = tokenStore("anthropic", async (old) => (await flow()).refresh(old));
/** The authorize address (exported for the e2e check). */
export const authorizeUrl = async (state: string, verifier: string) => (await flow()).authorizeUrl(state, verifier);
/** The code exchange (exported for the e2e check of a bad code). */
export const exchange = async (input: string, verifier: string, signal?: AbortSignal) => (await flow()).exchange(input, verifier, signal);

const headers = () => ({
  accept: "application/json",
  "anthropic-version": "2023-06-01",
  "anthropic-dangerous-direct-browser-access": "true",
  "anthropic-beta": "claude-code-20250219,oauth-2025-04-20,fine-grained-tool-streaming-2025-05-14,interleaved-thinking-2025-05-14",
  "x-app": "cli",
});

export const anthropic: OAuthProvider = {
  id: "oauth-anthropic",
  label: "Anthropic",
  logo: { path: siAnthropic.path, title: siAnthropic.title },
  flow: "paste",
  note: "Claude Pro/Max. Unofficial.",
  warning: {
    title: "This Anthropic sign-in is unofficial",
    points: [
      "It signs in through Claude Code's OAuth client and uses its request headers and layout. Anthropic didn't give Noveo one.",
      "Anthropic can revoke the token, slow your account down or suspend your Claude access, even if signing in works.",
      "You take responsibility and liability for using it, including if you lose access.",
    ],
    acknowledge: "I understand, and I take responsibility and liability for it.",
    confirm: "Continue to Anthropic",
  },
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  start: lazyStart(async () => (await flow()).start),
  signOut: () => store.clear(),
  baseUrl: `${API}/v1`,
  defaultModel: "claude-sonnet-5-5",
  token: () => store.token("Anthropic"),
  headers,
  async models(net = relayedFetch) {
    const token = await store.token("Anthropic");
    const body = await jsonOrThrow(await net(`${API}/v1/models?limit=1000`, { headers: { ...headers(), authorization: `Bearer ${token}` } }));
    return modelIds(body);
  },
};
