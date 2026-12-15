// The model settings: saving them, and the route a turn takes to the model they name (a
// sign-in, a key, AI Gateway, through the relay or the tunnel).
import type { ModelRoute } from "@/agent";
import { repairBaseUrl } from "../baseUrl";
import { ANTHROPIC_BROWSER, headerRecord, saveSettings, type ModelSettings } from "../settings";
import { relayOnly, viaTunnel } from "../modelNetwork";
import { loadCredentials, saveCredentials } from "../chatgpt";
import { loadCredentials as loadGrokCredentials, saveCredentials as saveGrokCredentials } from "../oauth/grok";
import { oauthOf } from "../oauth";
import { pluginKeyHeader } from "@/plugins/providers";
import { chatAgent } from "./conversation";
import { set } from "./store";

export function updateSettings(next: ModelSettings) {
  saveSettings(next);
  chatAgent.pair = undefined; // the next turn starts an agent on the new provider
  set({ settings: next });
}

export function routeOf(s: ModelSettings): ModelRoute | null {
  const headers = { ...headerRecord(s), ...(s.preset === "anthropic" ? ANTHROPIC_BROWSER : {}) };
  // ChatGPT (Codex's sign-in, src/ui/oauth/openai.ts): libfx's Codex provider.
  if (s.preset === "chatgpt" || s.preset === "oauth-openai") {
    return {
      kind: "codex",
      async credentials() {
        const c = await loadCredentials();
        if (!c) throw new Error("Sign in with ChatGPT in Settings first.");
        return c;
      },
      onCredentials: saveCredentials,
    };
  }
  // Grok's own plan: libfx's native provider refreshes and authorizes its Responses API calls.
  if (s.preset === "oauth-grok") {
    return {
      kind: "grok",
      async credentials() {
        const c = await loadGrokCredentials();
        if (!c) throw new Error("Sign in with Grok in Settings first.");
        return c;
      },
      onCredentials: saveGrokCredentials,
      forceRelay: relayOnly(s),
    };
  }
  // Sign in with Vercel: AI Gateway, as fx login uses it, with the login's token for a key (AI Gateway allows CORS: no tunnel).
  if (s.preset === "oauth-vercel") {
    const v = oauthOf("oauth-vercel")!;
    return { kind: "gateway", token: () => v.token(), headers, forceRelay: relayOnly(s) };
  }
  // Every signed-in or keyed source uses the same saved transport choice (modelNetwork.ts).
  const signIn = oauthOf(s.preset);
  if (signIn) {
    return { kind: "openai", name: signIn.id, baseUrl: signIn.baseUrl, token: () => signIn.token(), headers: { ...signIn.headers(), ...headers }, tunnel: true, forceRelay: relayOnly(s) };
  }
  // The connected Relay is read per request (agent.ts), so a cached agent needn't start over when it comes or goes.
  const tunnel = viaTunnel(s), forceRelay = relayOnly(s);
  if (s.preset === "gateway") return s.apiKey.trim() ? { kind: "gateway", apiKey: s.apiKey.trim(), headers, tunnel, forceRelay } : null;
  // libfx reserves the provider names gateway, google, codex and grok; a plugin's provider (plugin:…) gets a plain name.
  const name = s.preset === "google" ? "gemini" : s.preset.replace(/[^\w-]/g, "_");
  // A plugin's provider may take its key in a header of its own (src/plugins/providers.ts).
  const keyHeader = pluginKeyHeader(s.preset);
  if (keyHeader) return { kind: "openai", name, baseUrl: repairBaseUrl(s.baseUrl), apiKey: "", headers: { ...headers, [keyHeader]: s.apiKey.trim() }, tunnel, forceRelay };
  return { kind: "openai", name, baseUrl: repairBaseUrl(s.baseUrl), apiKey: s.apiKey, headers, tunnel, forceRelay };
}
