// The optional Noveo Relay desktop companion. Only a browser/CORS failure comes here.
// Requests go from this tab to 127.0.0.1, then from the user's own network to the target;
// nothing goes through Noveo's infrastructure.
//
// Pairing gives this browser a key of its own (/pair), kept in IndexedDB as a non-extractable
// WebCrypto key: script can sign with it but never read it. Every request is signed, never
// carrying the key (desktop/src-tauri/src/pairing.rs has the format), and each signature works
// once, within a minute. A token pasted from the Relay's menu becomes the key for id "main".
import { kv } from "@/ui/kv";

export const RELAY_URL = "http://127.0.0.1:47832";
export const RELAY_EVENT = "v0id:relay-needed";
const AUTH_HEADER = "x-noveo-relay";
const KEY_KEY = "network.relayKey";
/** Where a pasted token was kept before signed requests; moved to KEY_KEY on first use. */
const LEGACY_TOKEN_KEY = "network.relayToken";

type Credential = { id: string; key: CryptoKey };

export class RelayUnavailable extends Error {
  constructor(message: string) { super(message); this.name = "RelayUnavailable"; }
}

const announce = (url: string) => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url } }));

const toKey = (secret: string) =>
  crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function credential(): Promise<Credential | null> {
  const saved = await kv.get<Credential>(KEY_KEY);
  if (saved?.id && saved.key) return saved;
  const legacy = (await kv.get<string>(LEGACY_TOKEN_KEY))?.trim();
  if (!legacy) return null;
  const moved = { id: "main", key: await toKey(legacy) };
  await kv.set(KEY_KEY, moved);
  await kv.del(LEGACY_TOKEN_KEY);
  return moved;
}

/** The auth value for one request: `<id>.<ms>.<nonce>.<hex HMAC>` over method, path, time, nonce and the body's hash. */
async function sign(cred: Credential, method: string, path: string, body: Uint8Array<ArrayBuffer> = new Uint8Array()): Promise<string> {
  const ts = String(Date.now());
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const bodyHash = hex(await crypto.subtle.digest("SHA-256", body));
  const sig = await crypto.subtle.sign("HMAC", cred.key, new TextEncoder().encode(`${method}\n${path}\n${ts}\n${nonce}\n${bodyHash}`));
  return `${cred.id}.${ts}.${nonce}.${hex(sig)}`;
}

/** Whether this browser is paired with a Relay (it may not be running). */
export async function relayPaired(): Promise<boolean> { return !!(await credential().catch(() => null)); }

/** A signed auth value for the Wisp WebSocket's query (src/guestWisp.ts): "GET" and `path`, good once. */
export async function relayWispAuth(path = "/"): Promise<string | null> {
  const cred = await credential().catch(() => null);
  return cred ? sign(cred, "GET", path) : null;
}

/** Pairs by hand with the token from the Relay's menu; an empty value unpairs. */
export async function saveRelayToken(value: string): Promise<void> {
  const trimmed = value.trim();
  await kv.del(LEGACY_TOKEN_KEY);
  if (trimmed) await kv.set(KEY_KEY, { id: "main", key: await toKey(trimmed) });
  else await kv.del(KEY_KEY);
}

/** A paired POST to /health, with what it answers; null when the Relay isn't there or refuses. */
async function pairedHealth(cred: Credential): Promise<{ wisp?: number; callbacks?: unknown } | null> {
  try {
    const r = await fetch(`${RELAY_URL}/health`, {
      method: "POST",
      headers: { [AUTH_HEADER]: await sign(cred, "POST", "/health") },
      cache: "no-store",
      signal: AbortSignal.timeout(1200),
    });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** The paired Relay's /health answer (wisp port, sign-in ports), or null. */
export async function relayHealth(): Promise<{ wisp?: number; callbacks?: unknown } | null> {
  const cred = await credential().catch(() => null);
  return cred ? pairedHealth(cred) : null;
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
    const cred = pairing ? { id: "main", key: await toKey(pairing.trim()) } : await credential();
    if (cred) return !!(await pairedHealth(cred));
    if (!userAsked) return false;
    const r = await fetch(`${RELAY_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(1200) });
    return r.ok;
  } catch {
    return false;
  }
}

/** The sign-in ports a paired, running Relay can wait on ([] without one; [1455] from a Relay older than the list). */
export async function relayCallbacks(): Promise<number[]> {
  const health = await relayHealth();
  if (!health) return [];
  const { callbacks } = health;
  return Array.isArray(callbacks) ? callbacks.filter((p): p is number => typeof p === "number") : [1455];
}

/**
 * Pairs with a running Relay without pasting: it gives a key of its own to a Noveo page only
 * (its Origin, which a page can't forge). False when no Relay answers, or one from before signed
 * requests, which this page can't use.
 */
export async function relayPair(): Promise<boolean> {
  try {
    const r = await fetch(`${RELAY_URL}/pair`, { cache: "no-store", signal: AbortSignal.timeout(1200) });
    if (!r.ok) return false;
    const { id, key } = await r.json() as { id?: string; key?: string };
    if (!id || !/^[0-9a-f]{16,32}$/i.test(id) || !key || !/^[0-9a-f]{64}$/i.test(key)) return false;
    const cred = { id, key: await toKey(key) };
    await kv.del(LEGACY_TOKEN_KEY);
    await kv.set(KEY_KEY, cred);
    return !!(await pairedHealth(cred));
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
  const cred = await credential();
  if (!cred) return null;
  const path = `/oauth/wait${port === 1455 ? "" : `?port=${port}`}`;
  const r = await fetch(`${RELAY_URL}${path}`, { method: "POST", headers: { [AUTH_HEADER]: await sign(cred, "POST", path) }, signal });
  if (!r.ok) throw new Error(r.status === 408 ? "The sign-in timed out. Try again." : (await r.text()) || `Noveo Relay answered ${r.status}.`);
  const { url } = (await r.json()) as { url?: string };
  if (!url) throw new Error("Noveo Relay sent no address.");
  return url;
}

/** A request through the paired companion, or RelayUnavailable with a Settings prompt. */
export async function relayFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const cred = await credential();
  if (!cred) {
    announce(req.url);
    throw new RelayUnavailable("Install Noveo Relay and paste its pairing token in Settings.");
  }
  const headers: Record<string, string> = {};
  // Keep explicit init.headers (including User-Agent) that Request itself strips in a page.
  const supplied = init?.headers ? new Headers(init.headers) : req.headers;
  supplied.forEach((value, key) => { headers[key] = value; });
  const bytes = req.method === "GET" || req.method === "HEAD" ? new Uint8Array() : new Uint8Array(await req.arrayBuffer());
  // The signature covers these exact bytes, so the Relay can tell nothing was changed on the way.
  const payload = new TextEncoder().encode(JSON.stringify({ url: req.url, method: req.method, headers, bodyBase64: bytes.length ? base64(bytes) : undefined }));
  let res: Response;
  try {
    res = await fetch(`${RELAY_URL}/fetch`, {
      method: "POST",
      headers: { "content-type": "application/json", [AUTH_HEADER]: await sign(cred, "POST", "/fetch", payload) },
      body: payload,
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
    throw new RelayUnavailable("Noveo Relay rejected the pairing. Connect it again in Settings.");
  }
  // The companion streams upstream bytes through. Never carry its connection headers or cookies back.
  const outHeaders = new Headers(res.headers);
  for (const key of ["connection", "content-length", "content-encoding", "transfer-encoding", "set-cookie"]) outHeaders.delete(key);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: outHeaders });
}
