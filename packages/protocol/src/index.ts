// The messages between a Noveo page and the Noveo browser extension (apps/extension), shared by
// both so neither can drift. The page and the extension's content script talk with
// window.postMessage (any browser); the content script and the extension's background talk
// over a runtime port, one per request, whose messages are JSON in every browser (so bytes
// travel as base64).

/** Marks every message, so each side ignores other scripts' postMessage traffic. */
export const PAGE = "v0id-page" as const;
export const EXTENSION = "v0id-extension" as const;
/** The runtime port's name, content script to background. */
export const PORT = "v0id-fetch" as const;
/** Bumped when a message changes shape: a page and an extension that differ say so. */
export const PROTOCOL_VERSION = 1;

/** Origins the extension serves (its content script runs only there). vøid.dev and v0id.build redirect to noveo.dev now; they stay for pages still open there. */
export const PAGE_ORIGINS = ["https://noveo.dev", "https://xn--vid-0na.dev", "https://v0id.build", "http://localhost", "http://127.0.0.1", "https://noveo.localhost"] as const;

export type FetchRequest = { url: string; method: string; headers: [string, string][]; bodyBase64?: string };

/** Page → extension (window.postMessage). */
export type PageMessage =
  | { source: typeof PAGE; type: "ping" }
  | { source: typeof PAGE; type: "fetch"; id: string; request: FetchRequest }
  | { source: typeof PAGE; type: "abort"; id: string };

/** Background → content script (port), and content script → page (window.postMessage, with `id`). */
export type FetchEvent =
  | { type: "head"; status: number; statusText: string; headers: [string, string][] }
  | { type: "chunk"; base64: string }
  | { type: "end" }
  | { type: "error"; message: string };

/** Extension → page (window.postMessage). */
export type ExtensionMessage =
  | { source: typeof EXTENSION; type: "hello"; version: string; protocol: number }
  | ({ source: typeof EXTENSION; id: string } & FetchEvent);

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Response headers never handed back: the browser's own connection and encoding, and cookies. */
export const DROPPED_RESPONSE_HEADERS = ["connection", "content-length", "content-encoding", "transfer-encoding", "set-cookie", "set-cookie2"];
