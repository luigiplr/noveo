// The page's half of the preview. The Service Worker hands us every request the panel
// makes under /preview (the guest's next dev) and /instant (the in-tab build); we answer
// /preview over vsock to the guest and /instant from the page's latest build.

import { WS_SHIM } from "./guestws";
import { PAINT_SHIM } from "./previewPaint";
import { relayedFetch } from "./net";

export type Answer = { status: number; headers: Record<string, string>; body: ArrayBuffer | string };
export type PreviewRequest = { method: string; path: string; headers: Record<string, string>; body: ArrayBuffer | null };
export let previewRequests = 0;
/** Preview requests being answered now, and when the last one ended (ms, performance.now()). */
let inflight = 0, lastEnded = 0;
/** ms since the preview last had a request in flight (0 while one is). A page still loading its chunks is not "blank". */
export const previewQuietMs = () => (inflight > 0 ? 0 : performance.now() - lastEnded);

const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "host"]);

// next dev drops what it is answering when it restarts itself (a project switch rewrites its
// config) and refuses connections until it listens again. A read is asked again for a few
// seconds before the frame gets the "down" page; a write is never repeated.
const SETTLE_TRIES = 15, SETTLE_MS = 1000;
const transient = (e: unknown) => /closed before a response|ECONNREFUSED|ECONNRESET/.test(String(e));
async function settled(preview: (r: PreviewRequest) => Promise<Response>, r: PreviewRequest): Promise<Response> {
  const read = r.method === "GET" || r.method === "HEAD";
  for (let i = 1; ; i++) {
    try { return await preview(r); } catch (e) {
      if (!read || i >= SETTLE_TRIES || !transient(e)) throw e;
      await new Promise((ok) => setTimeout(ok, SETTLE_MS));
    }
  }
}

export function listenForPreview(instant: (path: string) => Answer, preview: (r: PreviewRequest) => Promise<Response>) {
  navigator.serviceWorker.addEventListener("message", async (e: MessageEvent) => {
    const port = e.ports[0];
    if (!port) return; // every request below comes with the port to answer on
    if (e.data?.type === "instant-request") return port.postMessage(instant(e.data.path));
    if (e.data?.type === "preview-cors-request") return answerCors(port, e.data);
    if (e.data?.type !== "preview-request") return;
    previewRequests++;
    inflight++;
    try {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(e.data.headers as Record<string, string>)) if (!HOP.has(k)) headers[k] = v;
      const res = await settled(preview, { method: e.data.method, path: e.data.path, headers, body: e.data.body });
      const out: Record<string, string> = {};
      res.headers.forEach((v, k) => { if (!HOP.has(k)) out[k] = v; });
      let body = await res.arrayBuffer();
      // Next's client needs a WebSocket to the guest; the page's own cannot get there. The agent's
      // screenshots need canvases drawn (./previewPaint.ts).
      if ((out["content-type"] ?? "").includes("text/html")) {
        const html = new TextDecoder().decode(body);
        const at = html.search(/<head[^>]*>/i);
        const shims = WS_SHIM + PAINT_SHIM;
        const withShim = at < 0 ? shims + html : html.replace(/<head[^>]*>/i, (m) => m + shims);
        body = new TextEncoder().encode(withShim).buffer;
      }
      port.postMessage({ status: res.status, headers: out, body } satisfies Answer, [body]);
    } catch (err) {
      // The preview pane shows its own state over this (PreviewPane.tsx reads the marker); the page is for anyone who opens it directly.
      port.postMessage({ status: 502, headers: { "content-type": "text/html; charset=utf-8", "x-v0id-preview": "down" }, body: downPage(String(err)) } satisfies Answer);
    } finally {
      inflight--;
      lastEnded = performance.now();
    }
  });
}

// Never sent on through the extension or Relay: what the browser owns, and the preview's cookies.
const CORS_DROP = /^(host|origin|referer|cookie|user-agent|content-length|connection|accept-encoding|sec-.*|proxy-.*)$/;

/**
 * An app's call to another site that the browser blocked (no CORS grant), from the preview
 * (sw/cors-sw.js): fetched through the extension or the paired Relay. Status 0 when neither can.
 */
async function answerCors(port: MessagePort, r: { method: string; url: string; headers: Record<string, string>; body: ArrayBuffer | null }) {
  try {
    const u = new URL(r.url);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("only http and https");
    const headers = Object.entries(r.headers).filter(([k]) => !CORS_DROP.test(k.toLowerCase()));
    const res = await relayedFetch(u.href, { method: r.method, headers, body: r.body, credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow" });
    const out: Record<string, string> = {};
    res.headers.forEach((v, k) => { if (!HOP.has(k) && k !== "set-cookie") out[k] = v; });
    const body = await res.arrayBuffer();
    port.postMessage({ status: res.status, statusText: res.statusText, headers: out, body }, [body]);
  } catch {
    port.postMessage({ status: 0, headers: {}, body: "" });
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The guest's dev server refused: a quiet page in the app's own ground colour, the error folded away. */
function downPage(error: string) {
  return `<!doctype html><html lang="en" data-v0id-preview-down><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Preview isn't running</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 ui-sans-serif,system-ui,sans-serif;background:oklch(0.993 0 0);color:oklch(0.2 0.005 260)}
@media (prefers-color-scheme:dark){body{background:oklch(0.16 0.004 260);color:oklch(0.93 0.004 260)}}
main{padding:2rem;text-align:center}details{margin-top:.5rem;font-size:12px;opacity:.65}summary{cursor:pointer}
pre{max-width:36rem;margin:.5rem auto 0;text-align:left;white-space:pre-wrap;font:12px/1.5 ui-monospace,monospace}
</style></head><body><main><p>Preview isn't running</p><details><summary>Details</summary><pre id="v0id-preview-error">${esc(error)}</pre></details></main></body></html>`;
}
