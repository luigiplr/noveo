// The optional Noveo Relay desktop companion. Only a browser/CORS failure comes here.
// Requests go from this tab to 127.0.0.1, then from the user's own network to the target;
// nothing goes through Noveo's infrastructure. The random pairing token stays in IndexedDB.
import { kv } from "@/ui/kv";

export const RELAY_URL = "http://127.0.0.1:47832";
export const RELAY_EVENT = "v0id:relay-needed";
const TOKEN_KEY = "network.relayToken";

export class RelayUnavailable extends Error {
  constructor(message: string) { super(message); this.name = "RelayUnavailable"; }
}

const announce = (url: string) => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url } }));
const token = () => kv.get<string>(TOKEN_KEY);

export async function relayToken(): Promise<string> { return (await token())?.trim() ?? ""; }
export async function saveRelayToken(value: string): Promise<void> {
  const trimmed = value.trim();
  if (trimmed) await kv.set(TOKEN_KEY, trimmed);
  else await kv.del(TOKEN_KEY);
}

/**
 * Whether the companion is running, optionally checking a pairing token too.
 *
 * A request to 127.0.0.1 makes Chrome ask the visitor for local network access, so this
 * never runs unprompted: only once the visitor has paired a Relay (a saved token), or when
 * they ask for a check themselves (`userAsked`), after Settings has said why.
 */
export async function relayHealthy(pairing?: string, userAsked = false): Promise<boolean> {
  try {
    const t = pairing ?? await relayToken();
    if (!t && !userAsked) return false;
    const r = await fetch(`${RELAY_URL}/health`, {
      method: t ? "POST" : "GET",
      headers: t ? { "x-v0id-relay": t } : {},
      cache: "no-store",
      signal: AbortSignal.timeout(1200),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** The sign-in ports a paired, running Relay can wait on ([] without one; [1455] from a Relay older than the list). */
export async function relayCallbacks(): Promise<number[]> {
  try {
    const t = await relayToken();
    if (!t) return [];
    const r = await fetch(`${RELAY_URL}/health`, { method: "POST", headers: { "x-v0id-relay": t }, cache: "no-store", signal: AbortSignal.timeout(1200) });
    if (!r.ok) return [];
    const { callbacks } = (await r.json()) as { callbacks?: unknown };
    return Array.isArray(callbacks) ? callbacks.filter((p): p is number => typeof p === "number") : [1455];
  } catch {
    return [];
  }
}

/**
 * Pairs with a running Relay without pasting: it hands its token to a Noveo page only (its
 * Origin, which a page can't forge). The token is saved here like a pasted one. False when no
 * Relay answers, or one from before 0.1.15 that has no /pair.
 */
export async function relayPair(): Promise<boolean> {
  try {
    const r = await fetch(`${RELAY_URL}/pair`, { cache: "no-store", signal: AbortSignal.timeout(1200) });
    if (!r.ok) return false;
    const { token: t } = await r.json() as { token?: string };
    if (!t || !/^[0-9a-f]{64}$/i.test(t)) return false;
    await saveRelayToken(t);
    return relayHealthy(t);
  } catch {
    return false;
  }
}

function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/**
 * Waits (up to 5 min) for a ChatGPT sign-in to come back to localhost:1455: the Relay listens
 * there and returns the address OpenAI opened, so nobody pastes it. Null without a paired Relay.
 * `port` 8976 waits for wrangler's sign-in (localhost:8976/oauth/callback) instead; a Relay from
 * before it knew that port would wait on 1455, so check /health's `callbacks` first (relayCallbacks).
 */
export async function relayCallback(signal?: AbortSignal, port: 1455 | 8976 = 1455): Promise<string | null> {
  const pairing = await relayToken();
  if (!pairing) return null;
  const r = await fetch(`${RELAY_URL}/oauth/wait${port === 1455 ? "" : `?port=${port}`}`, { method: "POST", headers: { "x-v0id-relay": pairing }, signal });
  if (!r.ok) throw new Error(r.status === 408 ? "The sign-in timed out. Try again." : (await r.text()) || `Noveo Relay answered ${r.status}.`);
  const { url } = (await r.json()) as { url?: string };
  if (!url) throw new Error("Noveo Relay sent no address.");
  return url;
}

/** A request through the paired companion, or RelayUnavailable with a Settings prompt. */
export async function relayFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const pairing = await relayToken();
  if (!pairing) {
    announce(req.url);
    throw new RelayUnavailable("Install Noveo Relay and paste its pairing token in Settings.");
  }
  const headers: Record<string, string> = {};
  // Keep explicit init.headers (including User-Agent) that Request itself strips in a page.
  const supplied = init?.headers ? new Headers(init.headers) : req.headers;
  supplied.forEach((value, key) => { headers[key] = value; });
  const bytes = req.method === "GET" || req.method === "HEAD" ? new Uint8Array() : new Uint8Array(await req.arrayBuffer());
  let res: Response;
  try {
    res = await fetch(`${RELAY_URL}/fetch`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-v0id-relay": pairing },
      body: JSON.stringify({ url: req.url, method: req.method, headers, bodyBase64: bytes.length ? base64(bytes) : undefined }),
      signal: req.signal,
    });
  } catch (e) {
    // A stopped turn (Stop, a timeout) is not a missing Relay.
    if ((e as Error)?.name === "AbortError" || req.signal.aborted) throw e;
    announce(req.url);
    throw new RelayUnavailable("Noveo Relay isn't running. Start it, or check its pairing token in Settings.");
  }
  if (res.status === 401 || res.status === 403) {
    announce(req.url);
    throw new RelayUnavailable("Noveo Relay rejected the pairing token. Paste the current token from the app.");
  }
  // The companion streams upstream bytes through. Never carry its connection headers or cookies back.
  const outHeaders = new Headers(res.headers);
  for (const key of ["connection", "content-length", "content-encoding", "transfer-encoding", "set-cookie"]) outHeaders.delete(key);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: outHeaders });
}
