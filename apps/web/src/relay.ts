// The optional Noveo Relay desktop companion. Only a browser/CORS failure comes here.
// Requests go from this tab to 127.0.0.1, then from the user's own network to the target;
// nothing goes through Noveo's infrastructure.
//
// Pairing gives this browser a key of its own (/pair), kept in IndexedDB as a non-extractable
// WebCrypto key: script can sign with it but never read it. Every request is signed, never
// carrying the key (apps/relay/src-tauri/src/pairing.rs has the format), and each signature works
// once, within a minute. A token pasted from the Relay's menu becomes the key for id "main".
//
// A Relay from before signed requests (0.1.19 and older) takes its token as a bearer header
// instead. Its /pair hands out that token, so this page keeps it as it is ("legacy") and sends it
// the old way; once that Relay updates, the same token signs as "main" and the plain copy is dropped.
// It goes when no Mac is left on 0.1.19 (Mac updates wait on notarization).
import { kv } from "@/ui/kv";
// Every answer from the Relay (or the lack of one) updates whether it counts as connected, so a
// Relay started, paired or stopped after load is seen without a reload (routing, Aperture, fx).
import { setRelayUp } from "@/ui/modelNetwork";

/**
 * Safari and other WebKit browsers block http://127.0.0.1 from an https page as mixed content.
 * The Relay answers them over HTTPS too, with this Mac's own certificate, once the visitor
 * chooses "Set up Safari" in its menu (apps/relay/src-tauri/src/local_tls.rs). Chromium (it has
 * userAgentData) and Firefox allow plain loopback, so they keep it.
 */
export const RELAY_NEEDS_TLS = typeof navigator !== "undefined" && typeof location !== "undefined" && location.protocol === "https:"
  && /AppleWebKit/.test(navigator.userAgent) && !("userAgentData" in navigator) && !/Firefox|FxiOS/.test(navigator.userAgent);
export const RELAY_URL = RELAY_NEEDS_TLS ? "https://127.0.0.1:47834" : "http://127.0.0.1:47832";
export const RELAY_EVENT = "v0id:relay-needed";
const AUTH_HEADER = "x-noveo-relay";
const LEGACY_HEADER = "x-v0id-relay";
const KEY_KEY = "network.relayKey";
/** Where a pasted token was kept before signed requests; moved to KEY_KEY on first use. */
const LEGACY_TOKEN_KEY = "network.relayToken";

type Signed = { id: string; key: CryptoKey };
type Legacy = { id: "legacy"; token: string };
type Credential = Signed | Legacy;
const isLegacy = (c: Credential): c is Legacy => "token" in c;

/**
 * Long enough for a Relay the Mac has napped, or one from 0.1.28 or older that answers after the
 * request ahead of it, short enough that a stopped one is noticed quickly (it refuses at once).
 */
const HEALTH_TIMEOUT = 4000;

/**
 * One check at a time: focus, visibility, a poll and several components often ask together, and
 * each /pair mints a new key, so parallel pairings would save over each other.
 */
function shared<T>(run: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => (pending ??= run().finally(() => { pending = null; }));
}

export class RelayUnavailable extends Error {
  constructor(message: string) { super(message); this.name = "RelayUnavailable"; }
}

const announce = (url: string) => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url } }));

const toKey = (secret: string) =>
  crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function credential(): Promise<Credential | null> {
  const saved = await kv.get<Credential>(KEY_KEY);
  if (saved?.id && ("key" in saved || "token" in saved)) return saved;
  const token = (await kv.get<string>(LEGACY_TOKEN_KEY))?.trim();
  if (!token) return null;
  const moved: Legacy = { id: "legacy", token };
  await kv.set(KEY_KEY, moved);
  await kv.del(LEGACY_TOKEN_KEY);
  return moved;
}

const save = (cred: Credential) => kv.set(KEY_KEY, cred);

/** The auth value for one request: `<id>.<ms>.<nonce>.<hex HMAC>` over method, path, time, nonce and the body's hash. */
async function sign(cred: Signed, method: string, path: string, body: Uint8Array<ArrayBuffer> = new Uint8Array()): Promise<string> {
  const ts = String(Date.now());
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const bodyHash = hex(await crypto.subtle.digest("SHA-256", body));
  const sig = await crypto.subtle.sign("HMAC", cred.key, new TextEncoder().encode(`${method}\n${path}\n${ts}\n${nonce}\n${bodyHash}`));
  return `${cred.id}.${ts}.${nonce}.${hex(sig)}`;
}

/** Whether this browser is paired with a Relay (it may not be running). */
export async function relayPaired(): Promise<boolean> { return !!(await credential().catch(() => null)); }

/** The header that authorizes one request. */
async function authHeader(cred: Credential, method: string, path: string, body?: Uint8Array<ArrayBuffer>): Promise<Record<string, string>> {
  return isLegacy(cred) ? { [LEGACY_HEADER]: cred.token } : { [AUTH_HEADER]: await sign(cred, method, path, body) };
}

/** The Wisp WebSocket's query (src/guestWisp.ts): a one-time signature, or an old Relay's token. */
export async function relayWispQuery(path = "/"): Promise<string | null> {
  const cred = await credential().catch(() => null);
  if (!cred) return null;
  return isLegacy(cred) ? `token=${encodeURIComponent(cred.token)}` : `auth=${encodeURIComponent(await sign(cred, "GET", path))}`;
}

export type Health = { wisp?: number; wispTls?: number; callbacks?: unknown; host?: unknown };

/** A paired POST to /health: its answer, "refused" when the Relay is up but turns this pairing away, or null when it isn't there. */
async function pairedHealth(cred: Credential): Promise<Health | "refused" | null> {
  try {
    const r = await fetch(`${RELAY_URL}/health`, {
      method: "POST",
      headers: await authHeader(cred, "POST", "/health"),
      cache: "no-store",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT),
    });
    if (r.status === 401 || r.status === 403) return "refused";
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/**
 * A token from the menu: signs as "main" on a current Relay, or is sent as it is to an old one.
 * Returns the credential that worked (saved), "refused", or null when no Relay answered.
 */
async function tryToken(token: string): Promise<Credential | "refused" | null> {
  const signed: Signed = { id: "main", key: await toKey(token) };
  const first = await pairedHealth(signed);
  if (first && first !== "refused") { await save(signed); setRelayUp(true); return signed; }
  if (!first) return null;
  const legacy: Legacy = { id: "legacy", token };
  const old = await pairedHealth(legacy);
  if (old && old !== "refused") { await save(legacy); setRelayUp(true); return legacy; }
  // The Relay is up (it refused the signature): no answer to the old header is its CORS refusing it.
  return old ?? "refused";
}

/** Pairs by hand with the token from the Relay's menu; an empty value unpairs. */
export async function saveRelayToken(value: string): Promise<void> {
  const trimmed = value.trim();
  await kv.del(LEGACY_TOKEN_KEY);
  if (!trimmed) { await kv.del(KEY_KEY); setRelayUp(false); return; }
  // Kept as a key that can't be read back unless the Relay running now is an old one.
  if (!(await tryToken(trimmed))) await save({ id: "main", key: await toKey(trimmed) });
}

/**
 * The paired Relay's /health answer, or null. A Relay that turns the pairing away (it updated,
 * or this page's key predates it) is paired again once: an updated Relay keeps its menu token,
 * which then signs as "main", and /pair covers the rest.
 */
export const relayHealth: () => Promise<Health | null> = shared(checkHealth);

async function checkHealth(): Promise<Health | null> {
  const cred = await credential().catch(() => null);
  if (!cred) return null;
  const health = await pairedHealth(cred);
  // An updated Relay's CORS turns the old token header away before it can answer 401, which
  // looks like no Relay at all: an old pairing tries its token as a signing key either way.
  if (health !== "refused" && !(health === null && isLegacy(cred))) { setRelayUp(!!health); return health; }
  const fixed = isLegacy(cred) ? await tryToken(cred.token) : null;
  if (fixed && fixed !== "refused") return checkHealth();
  // Nothing answered the old pairing or its token: no Relay is running.
  if (health === null && !fixed) { setRelayUp(false); return null; }
  if (await relayPair()) return checkHealth();
  setRelayUp(false);
  return null;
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
    if (pairing) {
      const tried = await tryToken(pairing.trim());
      return !!tried && tried !== "refused";
    }
    if (await credential()) return !!(await relayHealth());
    if (!userAsked) return false;
    const r = await fetch(`${RELAY_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(HEALTH_TIMEOUT) });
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
 * (its Origin, which a page can't forge); an old Relay gives its token. False when no Relay
 * answers, or one from before /pair.
 */
export const relayPair: () => Promise<boolean> = shared(pairNow);

async function pairNow(): Promise<boolean> {
  try {
    const r = await fetch(`${RELAY_URL}/pair`, { cache: "no-store", signal: AbortSignal.timeout(HEALTH_TIMEOUT) });
    if (!r.ok) return false;
    const { id, key, token } = await r.json() as { id?: string; key?: string; token?: string };
    let cred: Credential;
    if (id && /^[0-9a-f]{16,32}$/i.test(id) && key && /^[0-9a-f]{64}$/i.test(key)) cred = { id, key: await toKey(key) };
    else if (token && /^[0-9a-f]{64}$/i.test(token)) cred = { id: "legacy", token };
    else return false;
    const health = await pairedHealth(cred);
    if (!health || health === "refused") return false;
    await kv.del(LEGACY_TOKEN_KEY);
    await save(cred);
    setRelayUp(true);
    return true;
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
 * `port` 8976 waits for wrangler's sign-in (localhost:8976/oauth/callback) instead, and 47836 for
 * neonctl's or Grok CLI's (127.0.0.1:47836/callback); a Relay from before it knew a port would
 * wait on 1455, so check /health's `callbacks` first (relayCallbacks).
 */
export async function relayCallback(signal?: AbortSignal, port: 1455 | 8976 | 47836 = 1455): Promise<string | null> {
  const cred = await credential();
  if (!cred) return null;
  const path = `/oauth/wait${port === 1455 ? "" : `?port=${port}`}`;
  const r = await fetch(`${RELAY_URL}${path}`, { method: "POST", headers: await authHeader(cred, "POST", path), signal });
  if (!r.ok) throw new Error(r.status === 408 ? "The sign-in timed out. Try again." : (await r.text()) || `Noveo Relay answered ${r.status}.`);
  const { url } = (await r.json()) as { url?: string };
  if (!url) throw new Error("Noveo Relay sent no address.");
  return url;
}

/** A signed native-workspace request (src/host.ts). Unlike /fetch, 403 can mean a withheld host grant. */
export async function relayHostPost(path: string, payload: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<Response> {
  if (!/^\/host\/[a-z]+$/.test(path)) throw new Error("Invalid native workspace route.");
  const cred = await credential();
  if (!cred) throw new RelayUnavailable("Connect Noveo Relay in Settings first.");
  try {
    return await fetch(`${RELAY_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await authHeader(cred, "POST", path, payload)) },
      body: payload,
      cache: "no-store",
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError" || signal?.aborted) throw e;
    setRelayUp(false);
    throw new RelayUnavailable("Noveo Relay isn't running. Start it and try again.");
  }
}

/** A signed request to the Relay's bridge for agents on this computer (src/outsideAgents/bridge.ts). */
export async function relayAgentsPost(path: string, value: unknown = {}, signal?: AbortSignal): Promise<Response> {
  if (!/^\/agents\/[a-z]+$/.test(path)) throw new Error("Invalid agents route.");
  const cred = await credential();
  if (!cred || isLegacy(cred)) throw new RelayUnavailable("Connect Noveo Relay in Settings first.");
  const payload = new TextEncoder().encode(JSON.stringify(value));
  try {
    return await fetch(`${RELAY_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await authHeader(cred, "POST", path, payload)) },
      body: payload,
      cache: "no-store",
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError" || signal?.aborted) throw e;
    throw new RelayUnavailable("Noveo Relay isn't running. Start it and try again.");
  }
}

/** A request through the paired companion, or RelayUnavailable with a Settings prompt. */
export async function relayFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  // Not paired yet: a running Relay pairs now, so the request goes through instead of asking.
  let cred = await credential() ?? (await relayPair() ? await credential() : null);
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
  const send = async (c: Credential) => fetch(`${RELAY_URL}/fetch`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await authHeader(c, "POST", "/fetch", payload)) },
    body: payload,
    signal: req.signal,
  });
  const refused = (r: Response) => (r.status === 401 || r.status === 403) && !r.headers.has("x-v0id-final-url");
  let res: Response;
  try {
    res = await send(cred);
    // A Relay that no longer knows this key (reinstalled, or it let the key go): pair once and resend.
    if (refused(res) && await relayPair() && (cred = await credential())) res = await send(cred);
  } catch (e) {
    // A stopped turn (Stop, a timeout) is not a missing Relay.
    if ((e as Error)?.name === "AbortError" || req.signal.aborted) throw e;
    setRelayUp(false);
    announce(req.url);
    throw new RelayUnavailable("Noveo Relay isn't running. Start it, or check its pairing token in Settings.");
  }
  // The Relay's own 401/403 (no target address on it) is the pairing; the provider's is its own.
  if (refused(res)) {
    setRelayUp(false);
    announce(req.url);
    throw new RelayUnavailable("Noveo Relay rejected the pairing. Connect it again in Settings.");
  }
  // Only the target's answers carry its final address: anything else is the Relay's own refusal
  // (a body over its limit, a request it can't read), which must not pass for the provider's.
  if (!res.ok && !res.headers.has("x-v0id-final-url")) {
    const why = (await res.text().catch(() => "")).trim().slice(0, 160);
    announce(req.url);
    throw new RelayUnavailable(`Noveo Relay refused the request (HTTP ${res.status}${why ? `: ${why}` : ""}).`);
  }
  setRelayUp(true);
  // The companion streams upstream bytes through. Never carry its connection headers or cookies back.
  const outHeaders = new Headers(res.headers);
  outHeaders.set("x-noveo-via", "relay");
  for (const key of ["connection", "content-length", "content-encoding", "transfer-encoding", "set-cookie"]) outHeaders.delete(key);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: outHeaders });
}

/**
 * Hands the Relay the open session's join link, for the page it serves to a paired phone
 * (apps/relay/src-tauri/src/phone.rs). Best effort: false without a paired, running Relay.
 */
export async function relayOfferPhone(link: string): Promise<boolean> {
  const cred = await credential().catch(() => null);
  if (!cred || isLegacy(cred)) return false;
  try {
    const payload = new TextEncoder().encode(JSON.stringify({ link }));
    const r = await fetch(`${RELAY_URL}/phone/offer`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await authHeader(cred, "POST", "/phone/offer", payload)) },
      body: payload,
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export type PhonePairing = { code: string; left: number; qr: string | null; phones: number };

/**
 * Phone pairing on the Relay (apps/relay/src-tauri/src/phone.rs): "code" turns the phone server on and
 * returns the current code, its QR (SVG) and the seconds it has left; "stop" turns it off and forgets
 * every phone. Null when there's no paired, running Relay, or this one is too old to know it.
 */
export async function relayPhone(op: "code" | "stop", signal?: AbortSignal): Promise<PhonePairing | null> {
  const cred = await credential().catch(() => null);
  if (!cred || isLegacy(cred)) return null;
  const path = `/phone/${op}`;
  try {
    const r = await fetch(`${RELAY_URL}${path}`, { method: "POST", headers: await authHeader(cred, "POST", path), cache: "no-store", signal });
    if (!r.ok) return null;
    return op === "code" ? ((await r.json()) as PhonePairing) : null;
  } catch {
    return null;
  }
}
