// Tailscale Aperture straight from the tab. A visitor on their tailnet reaches its Aperture
// by name (MagicDNS, a real HTTPS cert), and Aperture knows them by their tailnet login, so
// there is no key. Aperture refuses browser requests ("cross-origin request rejected")
// unless an admin adds a CORS grant for this site:
// https://tailscale.com/docs/aperture/configuration (set_cors, cors_paths).
//
// The dev server's /aperture proxy (vite.config.ts) stays the default under `pnpm dev`.
//
// A browser says nothing readable about why a cross-origin request failed, so the probe
// goes by what it can tell apart: a readable answer (it works), an HTTP status (it answers,
// no access), or a network error. A network error is either a name that doesn't resolve,
// which Chrome caches and fails again within a few ms, or a host that answered and was
// refused (CORS, or a cert for another name), which costs a round trip every time.
//
// With a connected Noveo Relay the probe goes through it, as chat turns do (netFetch): CORS
// doesn't apply there, so Aperture works without the admin's grant.
import { relayIsUp } from "./modelNetwork";

type ProbeResult =
  /** Lists models: ready to use. */
  | "works"
  /** Answers with 401/403: up, CORS allowed, but this login has no grant. */
  | "noaccess"
  /** Something answers by this name, but the browser can't read it (CORS, or a cert for another name). */
  | "blocked"
  /** Nothing by this name. */
  | "none"
  /** No answer in time. */
  | "timeout"
  /** The browser won't let this page reach the local network. */
  | "denied";

/** `relayed`: the answer came through the paired Relay rather than the browser. */
export type Probe = { url: string; result: ProbeResult; models?: number; relayed?: boolean };

/** `https://host/v1` -> `https://host`. */
export const apertureOrigin = (baseUrl: string) => baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");

/** "my-tailnet", "my-tailnet.ts.net" or a full Aperture URL -> "my-tailnet.ts.net". */
export function tailnetName(input: string): string {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/:]/)[0]!;
  if (s.startsWith("aperture.")) s = s.slice("aperture.".length);
  if (!s) return "";
  return s.endsWith(".ts.net") ? s : `${s.replace(/\.$/, "")}.ts.net`;
}

const TAILNET_KEY = "factory.tailnet.v1";
export const savedTailnet = () => { try { return localStorage.getItem(TAILNET_KEY) ?? ""; } catch { return ""; } };
export const saveTailnet = (t: string) => { try { localStorage.setItem(TAILNET_KEY, t); } catch {} };

/** Chrome's Local Network Access permission (tailnet addresses count as local), when the browser has one. */
async function localNetwork(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: "local-network-access" as PermissionName })).state;
  } catch {
    return null;
  }
}

async function attempt(url: string, ms: number): Promise<{ res?: Response; ms: number; aborted?: boolean }> {
  const t = performance.now();
  try {
    const res = await fetch(`${url}/v1/models`, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(ms) });
    return { res, ms: performance.now() - t };
  } catch (e) {
    const name = (e as Error)?.name;
    return { ms: performance.now() - t, aborted: name === "TimeoutError" || name === "AbortError" };
  }
}

/** What an answer to `/v1/models` says: up and listing, up with no access, or unreadable. */
async function read(url: string, res: Response, relayed?: boolean): Promise<Probe> {
  if (res.status === 401 || res.status === 403) return { url, result: "noaccess", relayed };
  if (!res.ok) return { url, result: "blocked", relayed };
  try {
    const body = await res.json();
    const list = body?.data ?? body?.models;
    return Array.isArray(list) ? { url, result: "works", models: list.length, relayed } : { url, result: "blocked", relayed };
  } catch {
    return { url, result: "blocked", relayed };
  }
}

/** The probe through the paired Relay; null when the Relay itself can't be used, so the browser tries. */
async function viaRelay(url: string, timeoutMs: number): Promise<Probe | null> {
  const { relayFetch } = await import("@/relay");
  try {
    const res = await relayFetch(`${url}/v1/models`, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    // The Relay marks what came from the target; a bare 502 is its own "couldn't reach it".
    if (res.headers.has("x-v0id-final-url")) return read(url, res, true);
    if (res.status !== 502) return null;
    const why = await res.text().catch(() => "");
    return { url, result: /timed out/.test(why) ? "timeout" : "none", relayed: true };
  } catch (e) {
    const name = (e as Error)?.name;
    return name === "TimeoutError" || name === "AbortError" ? { url, result: "timeout", relayed: true } : null;
  }
}

/**
 * Whether to go through the Relay. A paired Relay that isn't known to be up yet (started since
 * load, say) is asked here; a health check updates the flag. Unpaired, nothing calls loopback.
 */
async function relayReady(): Promise<boolean> {
  if (relayIsUp()) return true;
  const { relayPaired, relayHealthy } = await import("@/relay");
  return (await relayPaired()) && (await relayHealthy());
}

/** One cheap GET of `{url}/v1/models`, through the Relay when one is connected. */
export async function probeAperture(url: string, timeoutMs = 4000): Promise<Probe> {
  url = apertureOrigin(url);
  if (await relayReady()) {
    const relayed = await viaRelay(url, timeoutMs);
    if (relayed) return relayed;
  }
  if (location.protocol === "https:" && url.startsWith("http:")) return { url, result: "none" }; // mixed content: never sent
  if ((await localNetwork()) === "denied") return { url, result: "denied" };
  const first = await attempt(url, timeoutMs);
  if (first.res) return read(url, first.res);
  if (first.aborted) return { url, result: "timeout" };
  // The name is now in Chrome's host cache: a second miss that fast means it didn't resolve.
  const again = await attempt(url, timeoutMs);
  if (again.res) return read(url, again.res);
  return { url, result: again.aborted ? "timeout" : again.ms < 8 ? "none" : "blocked" };
}

/** The likely addresses, best first. */
export function apertureCandidates(tailnet: string): string[] {
  const t = tailnetName(tailnet);
  const out = t ? [`https://aperture.${t}`] : [];
  out.push("https://aperture");
  if (location.protocol === "http:") out.push("http://aperture"); // an https page can't call http
  return out;
}

const RANK: ProbeResult[] = ["works", "noaccess", "blocked"];

/** Probes every candidate at once; the pick is the best answer, in candidate order. */
export async function findAperture(tailnet: string): Promise<{ tried: Probe[]; pick: Probe | null }> {
  // While Chrome's local-network prompt is up, the request waits for the visitor's answer.
  const wait = !(await relayReady()) && (await localNetwork()) === "prompt" ? 30_000 : 4000;
  const tried = await Promise.all(apertureCandidates(tailnet).map((u) => probeAperture(u, wait)));
  for (const r of RANK) {
    const hit = tried.find((p) => p.result === r);
    if (hit) return { tried, pick: hit };
  }
  return { tried, pick: null };
}

/** The grant an Aperture admin adds so this site may call it (Aperture's Settings > Grants). */
export function corsGrant(origin = location.origin): string {
  return `{
  "src": ["*"],
  "app": {
    "tailscale.com/cap/aperture": [{
      "set_cors": true,
      "cors_paths": ["/v1/**"],
      "Access-Control-Allow-Origin": ${JSON.stringify(origin)},
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "*, Authorization"
    }]
  }
}`;
}
