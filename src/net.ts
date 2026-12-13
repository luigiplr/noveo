// A fetch with no CORS: libcurl (curl and TLS compiled to WebAssembly) in the page,
// tunnelled over a WebSocket to a Wisp relay (/wisp/ on the factory's own origin: the dev
// server locally, the Worker when hosted). The browser only sees a WebSocket to our origin,
// so an API without CORS headers works; TLS is end to end inside the Wasm, so the relay
// sees only encrypted bytes (and the host name it is asked to connect to).
//
// Loaded on first use (~1 MB of Wasm).
import wasmURL from "libcurl.js/libcurl.wasm?url";

type Libcurl = {
  load_wasm(url: string): Promise<void>;
  set_websocket(url: string): void;
  fetch(input: string, init?: RequestInit & Record<string, unknown>): Promise<Response>;
};

let ready: Promise<Libcurl> | undefined;

/** The relay's URL: ws(s)://<this origin>/wisp/ (it must end with a slash). */
export const wispUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`;

function load(): Promise<Libcurl> {
  return (ready ??= (async () => {
    const { libcurl } = (await import("libcurl.js")) as unknown as { libcurl: Libcurl };
    await libcurl.load_wasm(wasmURL);
    libcurl.set_websocket(wispUrl());
    return libcurl;
  })());
}

/** True when the relay answers (checked once per page). */
let relayCheck: Promise<boolean> | undefined;
export function relayAvailable(): Promise<boolean> {
  return (relayCheck ??= new Promise((resolve) => {
    try {
      const ws = new WebSocket(wispUrl());
      const done = (ok: boolean) => { try { ws.close(); } catch {} resolve(ok); };
      ws.onopen = () => done(true);
      ws.onerror = () => done(false);
      setTimeout(() => done(false), 4000);
    } catch {
      resolve(false);
    }
  }));
}

/**
 * fetch(), but over the tunnel: same arguments, a standard Response (streamed body,
 * AbortSignal honoured). Use it for any API the browser would block by CORS.
 */
export const tunnelFetch: typeof fetch = async (input, init) => {
  const curl = await load();
  const req = new Request(input, init);
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k] = v));
  // The browser added these for its own fetch; a server-to-server request has none.
  delete headers["origin"];
  delete headers["referer"];
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  return curl.fetch(req.url, { method: req.method, headers, body, signal: init?.signal ?? req.signal, redirect: req.redirect });
};
