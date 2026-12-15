// The page's half of the guest's network: Linux's proxy (packages/guest/net/proxy.mjs) runs the host
// command noveo-net-fetch once per request, and this answers it with the page's own fetch
// (src/guestNet.ts registers it). Only programs in this tab's Linux can run a host command, so
// nothing else (another page, a frame, the preview) can make the page fetch for it.
//
// The wire format is the proxy's and ours alone: a JSON head line each way, then the body
// bytes. Pure (no imports), so scripts/guest-net.test.mjs runs it in Node.

export type GuestRequest = { method: string; url: string; headers: [string, string][] };
type GuestAnswer = { status: number; statusText: string; headers: [string, string][] };
/** What a host command gets (unkernel's HostCommandContext, the parts used here). */
export type CommandIo = { stdin: ReadableStream<Uint8Array>; stdout: WritableStream<Uint8Array | string>; signal: AbortSignal };
export type FetchDeps = {
  /** The browser's own fetch. */
  fetch: typeof fetch;
  /** What netFetch does when the browser can't: the extension, then the paired Relay (src/net.ts). */
  beyond: typeof fetch;
  /** Whether the paired Relay is the default for this URL, so Linux HTTP skips the browser attempt. */
  preferBeyond?: (url: string) => boolean;
  /** The one line a blocked request answers with (src/net.ts blockedLine). */
  blocked: (url: string, err: unknown) => string;
  /** Whether the page is https: then it can't fetch plain http (mixed content), except loopback. */
  secure: boolean;
  /** Puts back the keys a harness was given placeholders for (src/guestSecrets.ts). */
  unseal?: (text: string) => string;
};

const MAX_HEAD = 1 << 20;
const MAX_BODY = 512 * 2 ** 20;
// Never sent on: hop-by-hop headers, what the browser sets itself, and the guest's cookies
// (credentials stay "omit"). Conditional GETs are left to the browser's own cache.
const DROP = new Set([
  "connection", "keep-alive", "proxy-connection", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade",
  "host", "content-length", "cookie", "cookie2", "origin", "referer", "user-agent", "accept-encoding", "accept-charset", "expect", "date", "via",
]);
const CONDITIONAL = new Set(["if-none-match", "if-modified-since", "if-range"]);
const CREDENTIALS = /^(authorization|x-api-key|api-key|private-token|x-auth-token|x-github-token)$/;
const RESPONSE_DROP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "set-cookie"]);

/** The request head the proxy wrote, checked. */
export function parseHead(line: string): GuestRequest {
  const r = JSON.parse(line) as GuestRequest;
  if (typeof r?.method !== "string" || !/^[A-Z][A-Z-]{0,19}$/.test(r.method)) throw new Error("bad method");
  if (["CONNECT", "TRACE", "TRACK"].includes(r.method)) throw new Error(`${r.method} isn't supported`);
  const u = new URL(r.url);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http and https");
  if (!Array.isArray(r.headers) || !r.headers.every((h) => Array.isArray(h) && typeof h[0] === "string" && typeof h[1] === "string")) throw new Error("bad headers");
  return { method: r.method, url: u.href, headers: r.headers };
}

const loopback = (host: string) => host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") || host === "[::1]";

/**
 * Where the page fetches: an https page cannot fetch plain http (mixed content) except on
 * loopback, so http:// goes as https://, which nearly every public site serves.
 */
export function targetUrl(url: string, secure: boolean): string {
  const u = new URL(url);
  if (secure && u.protocol === "http:" && !loopback(u.hostname)) {
    u.protocol = "https:";
    if (u.port === "80") u.port = "";
  }
  return u.href;
}

/** The headers worth sending: hop-by-hop, browser-owned and cookie headers dropped. */
export function sendable(method: string, headers: [string, string][]): [string, string][] {
  const out: [string, string][] = [];
  const get = method === "GET" || method === "HEAD";
  const hasIfRange = headers.some(([k]) => k.toLowerCase() === "if-range");
  for (const [k, v] of headers) {
    const name = k.toLowerCase();
    if (DROP.has(name) || name.startsWith("proxy-") || name.startsWith("sec-")) continue;
    if (get && CONDITIONAL.has(name)) continue;
    // A range only holds for the version If-Range names; without it, ask for the whole body.
    if (name === "range" && hasIfRange) continue;
    out.push([name, v]);
  }
  return out;
}

// CORS-safelisted request headers (Fetch, "CORS-safelisted request-header"): a request with
// only these goes without a preflight, which many sites (the npm registry among them) don't answer.
const UNSAFE_BYTE = /[\x00-\x08\x0a-\x1f"():<>?@[\\\]{}\x7f]/;
export function safelisted(name: string, value: string): boolean {
  if (value.length > 128) return false;
  switch (name) {
    case "accept": return !UNSAFE_BYTE.test(value);
    case "accept-language":
    case "content-language": return /^[0-9A-Za-z *,\-.;=]*$/.test(value);
    case "content-type": return !UNSAFE_BYTE.test(value) && /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\s*(;|$)/i.test(value);
    case "range": return /^bytes=\d+-\d*$/.test(value);
    default: return false;
  }
}

/** The same request without a preflight, when that drops only headers a GET can do without; else null. */
export function simpleVariant(method: string, headers: [string, string][]): [string, string][] | null {
  if (method !== "GET" && method !== "HEAD") return null;
  if (headers.some(([k]) => CREDENTIALS.test(k))) return null;
  const simple = headers.filter(([k, v]) => safelisted(k, v));
  return simple.length === headers.length ? null : simple;
}

/** The response head for the proxy: the body comes decoded, so its length and coding go. */
function answerHead(res: Response): GuestAnswer {
  const headers: [string, string][] = [];
  res.headers.forEach((v, k) => { if (!RESPONSE_DROP.has(k)) headers.push([k, v]); });
  return { status: res.status, statusText: res.statusText, headers };
}

/** Reads up to the first newline: the head line, and the bytes after it. */
async function readHead(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<{ line: string; rest: Uint8Array[] }> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error("no request");
    const nl = value.indexOf(10);
    if (nl >= 0) {
      parts.push(value.subarray(0, nl));
      const line = new TextDecoder().decode(concat(parts));
      return { line, rest: nl + 1 < value.length ? [value.subarray(nl + 1)] : [] };
    }
    parts.push(value);
    size += value.length;
    if (size > MAX_HEAD) throw new Error("request head too large");
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function readBody(reader: ReadableStreamDefaultReader<Uint8Array>, parts: Uint8Array[]): Promise<Uint8Array> {
  let size = parts.reduce((n, p) => n + p.length, 0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return concat(parts);
    size += value.length;
    if (size > MAX_BODY) throw new Error("The request body is over 512 MiB.");
    parts.push(value);
  }
}

const isAbort = (e: unknown) => (e as Error)?.name === "AbortError";

/** Relay first when one is the default; otherwise browser, preflight-free retry, then fallback. */
async function fetchFor(req: GuestRequest, body: Uint8Array | null, deps: FetchDeps, signal: AbortSignal): Promise<Response> {
  const url = targetUrl(req.url, deps.secure);
  const headers = sendable(req.method, req.headers);
  // Anthropic's API answers a browser only when asked to (as fx asks, src/ui/settings.ts
  // ANTHROPIC_BROWSER). A CLI in Linux doesn't know it runs behind one, so the page asks for it.
  if (new URL(url).hostname === "api.anthropic.com" && !headers.some(([k]) => k === "anthropic-dangerous-direct-browser-access")) headers.push(["anthropic-dangerous-direct-browser-access", "true"]);
  const init = (h: [string, string][]): RequestInit => ({
    method: req.method, headers: h, body: body as BodyInit | null, signal,
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow",
  });
  // A Claude subscription request's Claude Code user agent is part of its contract. Browsers
  // own that header, so only the extension or Relay can carry it (as fx's OAuth transport does).
  const claudeOAuth = new URL(url).hostname === "api.anthropic.com" && req.headers.some(([k, v]) => k.toLowerCase() === "authorization" && v.startsWith("Bearer sk-ant-oat"));
  if (claudeOAuth) {
    const userAgent = req.headers.find(([k]) => k.toLowerCase() === "user-agent")?.[1];
    if (userAgent) headers.push(["user-agent", userAgent]);
    return deps.beyond(url, init(headers));
  }
  if (deps.preferBeyond?.(url)) return deps.beyond(url, init(headers));
  try {
    return await deps.fetch(url, init(headers));
  } catch (e) {
    if (isAbort(e)) throw e;
  }
  const simple = simpleVariant(req.method, headers);
  if (simple) {
    try {
      return await deps.fetch(url, init(simple));
    } catch (e) {
      if (isAbort(e)) throw e;
    }
  }
  return deps.beyond(url, init(headers));
}

/** The host command: one request from the guest's proxy, answered on its stdout. */
export async function answerGuest(io: CommandIo, deps: FetchDeps): Promise<number> {
  const enc = new TextEncoder();
  const reader = io.stdin.getReader();
  const out = io.stdout.getWriter();
  const head = (a: GuestAnswer) => out.write(enc.encode(JSON.stringify(a) + "\n"));
  const refuse = async (status: number, line: string) => {
    await head({ status, statusText: line, headers: [["content-type", "text/plain; charset=utf-8"], ["x-noveo-net", "blocked"]] });
    await out.write(enc.encode(line + "\n"));
    await out.close();
  };
  let req: GuestRequest;
  let body: Uint8Array | null = null;
  try {
    const { line, rest } = await readHead(reader);
    req = parseHead(line);
    const u = deps.unseal;
    if (u) req = { ...req, url: u(req.url), headers: req.headers.map(([k, v]) => [k, u(v)]) };
    if (req.method !== "GET" && req.method !== "HEAD") body = await readBody(reader, rest);
  } catch (e) {
    await refuse(400, `Bad request: ${(e as Error).message}`).catch(() => {});
    return 0;
  } finally {
    reader.releaseLock();
  }
  let res: Response;
  try {
    res = await fetchFor(req, body, deps, io.signal);
  } catch (e) {
    if (io.signal.aborted) return 0;
    await refuse(502, deps.blocked(req.url, e)).catch(() => {});
    return 0;
  }
  try {
    await head(answerHead(res));
    out.releaseLock();
    if (res.body && req.method !== "HEAD") await res.body.pipeTo(io.stdout, { signal: io.signal });
    else { await io.stdout.close(); await res.body?.cancel(); }
  } catch {
    // The guest went away, or the body broke off: the proxy sees the stream end early.
    await res.body?.cancel().catch(() => {});
  }
  return 0;
}
