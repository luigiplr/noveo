// The Noveo Network browser extension (apps/extension): when it is installed, a request the
// browser blocks (CORS) is made by the extension instead, from the same browser and network.
// The page talks to it with window.postMessage (its content script runs on Noveo's pages only;
// packages/protocol has the messages). Responses stream back as they arrive.
import { EXTENSION, PAGE, PROTOCOL_VERSION, fromBase64, toBase64, type ExtensionMessage, type PageMessage } from "@noveo/protocol";

let found: { version: string; protocol: number } | null = null;
let looking: Promise<boolean> | null = null;
const handlers = new Map<string, (m: ExtensionMessage) => void>();

window.addEventListener("message", (e: MessageEvent<ExtensionMessage>) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== EXTENSION) return;
  const m = e.data;
  if ("type" in m && m.type === "hello") { found = { version: m.version, protocol: m.protocol }; return; }
  if ("id" in m) handlers.get(m.id)?.(m);
});

const post = (m: PageMessage) => window.postMessage(m, location.origin);

/** Whether the extension is installed and speaks this page's protocol (asked once, briefly). */
export function extensionPresent(): Promise<boolean> {
  if (found) return Promise.resolve(found.protocol === PROTOCOL_VERSION);
  return (looking ??= new Promise<boolean>((resolve) => {
    post({ source: PAGE, type: "ping" });
    setTimeout(() => { looking = null; resolve(!!found && found.protocol === PROTOCOL_VERSION); }, 400);
  }));
}
/**
 * Whether the app offers the extension (its card in Network, its name in the copy). Off while the
 * Chrome Web Store reviews it: until then only the menu bar app is offered. One already installed
 * keeps working and shows as it is.
 */
export const EXTENSION_OFFERED = false;

/** The installed extension's version, once seen. */
export const extensionVersion = () => found?.version ?? null;

/** A newer published version than the installed one (this site's /extension/version.json), or null. */
export async function extensionUpdate(): Promise<string | null> {
  const mine = extensionVersion();
  if (!mine) return null;
  try {
    const { version } = (await (await fetch("/extension/version.json", { cache: "no-cache" })).json()) as { version?: string };
    const a = (version ?? "").split(".").map(Number), b = mine.split(".").map(Number);
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0) ? version! : null;
    return null;
  } catch {
    return null;
  }
}

/** The extension answered, with a refusal or the reason its own request failed (a TypeError, as fetch's are). */
class ExtensionError extends TypeError {
  constructor(message: string) { super(message); this.name = "ExtensionError"; }
}

/** A fetch made by the extension, streamed back. Rejects as a fetch would (TypeError, AbortError). */
export async function extensionFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const body = req.method === "GET" || req.method === "HEAD" ? null : new Uint8Array(await req.arrayBuffer());
  const id = crypto.randomUUID();
  const headers: [string, string][] = [];
  // Request strips User-Agent and friends, while Headers keeps them. Preserve explicit
  // init.headers for the extension (OAuth client fingerprints); connection headers drop there.
  const supplied = init?.headers ? new Headers(init.headers) : req.headers;
  supplied.forEach((v, k) => headers.push([k, v]));
  return new Promise<Response>((resolve, reject) => {
    let stream: ReadableStreamDefaultController<Uint8Array> | null = null;
    const finish = () => { handlers.delete(id); req.signal.removeEventListener("abort", onAbort); };
    const onAbort = () => {
      post({ source: PAGE, type: "abort", id });
      const err = new DOMException("The request was aborted.", "AbortError");
      if (stream) stream.error(err);
      else reject(err);
      finish();
    };
    if (req.signal.aborted) { reject(new DOMException("The request was aborted.", "AbortError")); return; }
    req.signal.addEventListener("abort", onAbort, { once: true });
    handlers.set(id, (m) => {
      if (!("type" in m)) return;
      if (m.type === "head") {
        const out = new ReadableStream<Uint8Array>({ start: (c) => { stream = c; }, cancel: () => { post({ source: PAGE, type: "abort", id }); finish(); } });
        const nullBody = m.status === 204 || m.status === 304 || req.method === "HEAD";
        const headers = new Headers(m.headers);
        headers.set("x-noveo-via", "extension");
        resolve(new Response(nullBody ? null : out, { status: m.status, statusText: m.statusText, headers }));
      } else if (m.type === "chunk") stream?.enqueue(fromBase64(m.base64));
      else if (m.type === "end") { try { stream?.close(); } catch {} finish(); }
      else if (m.type === "error") { const e = new ExtensionError(`The extension could not reach ${new URL(req.url).host}: ${m.message}`); if (stream) stream.error(e); else reject(e); finish(); }
    });
    post({ source: PAGE, type: "fetch", id, request: { url: req.url, method: req.method, headers, ...(body?.length ? { bodyBase64: toBase64(body) } : {}) } });
  });
}
