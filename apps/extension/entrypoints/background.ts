// Runs Noveo's requests that a page can't make (CORS): the extension's own fetch has no CORS check
// for hosts it may reach. Only Noveo's pages reach it, through the content script (content.ts),
// one port per request; the response streams back in chunks. Closing the port aborts the fetch.
import { DROPPED_RESPONSE_HEADERS, PAGE_ORIGINS, PORT, fromBase64, toBase64, type FetchEvent, type FetchRequest } from "@noveo/protocol";
import { settings } from "@/lib/settings";
import { updates } from "@/lib/updates";
import { nativeAvailable, nativeFetch } from "./shared/nativeRelay";

/** Request headers a fetch here can't or shouldn't send: the browser sets them, or they'd carry the page's identity. */
const DROPPED_REQUEST_HEADERS = new Set(["host", "origin", "referer", "cookie", "content-length", "connection", "accept-encoding"]);

/**
 * Hosts on this machine or the local network: never, as Noveo Relay refuses them, so a page can't
 * use the extension to reach a router or a service on the LAN. (A public name that resolves to a
 * private address can't be told apart here: extensions get no DNS answer before the request.)
 */
function privateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".home.arpa")) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  }
  return h === "::" || h === "::1" || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h) || h.startsWith("::ffff:");
}

const fromVoid = (url?: string) => {
  if (!url) return false;
  const origin = new URL(url).origin;
  return PAGE_ORIGINS.some((o) => origin === o || origin.startsWith(`${o}:`));
};

/** The extension's own fetch: no CORS check for hosts it may reach; the answer streams back. */
async function direct(r: FetchRequest, send: (e: FetchEvent) => void, signal: AbortSignal) {
  try {
    const headers = new Headers();
    for (const [k, v] of r.headers ?? []) if (!DROPPED_REQUEST_HEADERS.has(k.toLowerCase())) headers.append(k, v);
    const res = await fetch(r.url, {
      method: r.method,
      headers,
      body: r.bodyBase64 ? fromBase64(r.bodyBase64) : undefined,
      credentials: "omit", // never the person's cookies for that site
      signal,
    });
    // A redirect onto the local network: dropped before anything of it reaches the page.
    if (res.url && privateHost(new URL(res.url).hostname)) { await res.body?.cancel(); send({ type: "error", message: "It redirected to the local network." }); return; }
    const out: [string, string][] = [];
    res.headers.forEach((v, k) => { if (!DROPPED_RESPONSE_HEADERS.includes(k)) out.push([k, v]); });
    send({ type: "head", status: res.status, statusText: res.statusText, headers: out });
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        send({ type: "chunk", base64: toBase64(value) });
      }
    }
    send({ type: "end" });
  } catch (e) {
    if (!signal.aborted) send({ type: "error", message: String((e as Error)?.message ?? e) });
  }
}

export default defineBackground(() => {
  // A hand-installed copy checks for updates and reloads into a newer build between requests (lib/updates.ts).
  updates.start();
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== PORT || !fromVoid(port.sender?.url ?? port.sender?.origin)) { port.disconnect(); return; }
    const abort = new AbortController();
    let closed = false;
    updates.begin();
    port.onDisconnect.addListener(() => { closed = true; abort.abort(); updates.end(); });
    const send = (e: FetchEvent) => { if (!closed) port.postMessage(e); };

    port.onMessage.addListener(async (msg: { request: FetchRequest }) => {
      const r = msg?.request;
      if (!r?.url || !/^https?:/.test(r.url)) { send({ type: "error", message: "Only http(s) addresses." }); return; }
      if (!(await settings.get()).enabled) { send({ type: "error", message: "Noveo Network is turned off in its toolbar button." }); return; }
      void settings.count();
      if (privateHost(new URL(r.url).hostname)) { send({ type: "error", message: "Addresses on this computer or the local network are not reached." }); return; }
      // The Relay app over native messaging when it's installed; if it fails before any answer (an
      // older Relay, one that stopped), the extension makes the request itself, so a broken
      // Relay never takes the extension down with it.
      if (await nativeAvailable().catch(() => false)) {
        let answered = false;
        const viaRelay = (e: FetchEvent) => {
          if (e.type === "error" && !answered) { void direct(r, send, abort.signal); return; }
          answered = true;
          send(e);
        };
        nativeFetch(r, viaRelay, abort.signal);
        return;
      }
      await direct(r, send, abort.signal);
    });
  });
});
