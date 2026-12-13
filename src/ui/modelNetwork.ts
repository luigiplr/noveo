// How a model source reaches its API. Automatic is the browser first, with the extension or
// paired Relay as a CORS fallback. Relay skips the browser attempt and works for any public
// provider, including a custom OpenAI-compatible server. A few sign-ins always require it.

export type ModelNetwork = "direct" | "relay";
/** "tunnel" is the name older saved configurations used for the relay. */
export type SavedModelNetwork = ModelNetwork | "tunnel";
export type NetworkSettings = { preset: string; baseUrl: string; network?: SavedModelNetwork };

/** Providers whose OAuth/API setup must use the extension or paired app, with no direct mode. */
export function relayRequired(s: Pick<NetworkSettings, "preset">): boolean {
  return s.preset === "chatgpt" || s.preset === "oauth-openai" || s.preset === "oauth-anthropic";
}

/** Whether every model request uses the extension or paired Relay app. */
export function viaRelay(s: NetworkSettings): boolean {
  return relayRequired(s) || s.network === "relay" || s.network === "tunnel";
}

export function isCrossOrigin(s: NetworkSettings): boolean {
  if (s.preset === "chatgpt") return false;
  try { return new URL(s.baseUrl).origin !== location.origin; } catch { return false; }
}

/** Automatic mode: direct browser fetch first, then the local network fallback for CORS. */
export function viaTunnel(s: NetworkSettings): boolean {
  return isCrossOrigin(s);
}

/** The transport shared by model discovery, Chat and the fx terminal. */
export async function modelFetch(s: NetworkSettings): Promise<typeof fetch> {
  const net = await import("@/net");
  return viaRelay(s) ? net.relayedFetch : viaTunnel(s) ? net.tunnelFetch : (i, n) => fetch(i, n);
}
