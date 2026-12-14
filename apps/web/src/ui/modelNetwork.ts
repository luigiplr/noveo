// How a model source reaches its API. Automatic is the browser first, with the extension or
// paired Relay as a CORS fallback. Relay skips the browser attempt and works for any public
// provider, including a custom OpenAI-compatible server. A few sign-ins always require it.
// Once the desktop Relay is paired it is the default for every source, unless the person chose
// the extension (wayPreference).

let relayUp: boolean | null = null;
/**
 * Set by every paired Relay answer (src/relay.ts). Null is unknown; only true makes Relay the
 * default. Model requests read it each time (sourceFetch in src/net.ts), so nothing restarts on it.
 */
export function setRelayUp(next: boolean | null): void { relayUp = next; }
/** A connected Relay, rather than an unchecked or unavailable one. */
export function relayIsUp(): boolean { return relayUp === true; }

// Which of the two ways around a blocked request this browser uses (Settings → Network).
// "auto": the menu bar app whenever it is open (it reaches more: any site, plus databases and
// other servers), else the extension. "relay" or "extension": only that one.
export type WayPreference = "auto" | "relay" | "extension";
const WAY_KEY = "noveo.network.way";
const wayListeners = new Set<() => void>();
let way: WayPreference = (() => {
  try { const v = localStorage.getItem(WAY_KEY); return v === "relay" || v === "extension" ? v : "auto"; } catch { return "auto"; }
})();
export const wayPreference = (): WayPreference => way;
export function setWayPreference(next: WayPreference) {
  way = next;
  try { localStorage.setItem(WAY_KEY, next); } catch {}
  for (const l of wayListeners) l();
}
export const onWayPreference = (l: () => void) => { wayListeners.add(l); return () => wayListeners.delete(l); };
/** The menu bar app carries requests: it is up, and the person hasn't chosen the extension. */
export const relayPreferred = (): boolean => relayIsUp() && way !== "extension";

type ModelNetwork = "direct" | "relay";
/** "tunnel": an older saved choice, from when a hosted tunnel was used only while it was up. It means Automatic now (the browser first, the relay as a fallback), so a visitor without the extension or Relay keeps working. */
export type SavedModelNetwork = ModelNetwork | "tunnel";
export type NetworkSettings = { preset: string; baseUrl: string; network?: SavedModelNetwork };

/** Providers whose OAuth/API setup must use the extension or paired app, with no direct mode. */
export function relayRequired(s: Pick<NetworkSettings, "preset">): boolean {
  return s.preset === "chatgpt" || s.preset === "oauth-openai" || s.preset === "oauth-anthropic" || s.preset === "oauth-kimi" || s.preset === "oauth-grok";
}

/** Settings alone send every model request through the extension or paired Relay app. */
export function relayOnly(s: NetworkSettings): boolean {
  return relayRequired(s) || s.network === "relay";
}

/** Whether this model request uses the extension or paired Relay app: by settings, or a connected Relay. Read it per request. */
export function viaRelay(s: NetworkSettings): boolean {
  return relayOnly(s) || relayPreferred();
}

function isCrossOrigin(s: NetworkSettings): boolean {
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
  return net.sourceFetch(s);
}
