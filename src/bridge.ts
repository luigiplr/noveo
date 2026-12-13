// The page's half of the preview. The Service Worker hands us every request the panel
// makes under /preview (the guest's next dev) and /instant (the in-tab build); we answer
// /preview over vsock to the guest and /instant from the page's latest build.

import { WS_SHIM } from "./guestws";

export type Answer = { status: number; headers: Record<string, string>; body: ArrayBuffer | string };
export type PreviewRequest = { method: string; path: string; headers: Record<string, string>; body: ArrayBuffer | null };
export let previewRequests = 0;

const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "host"]);

export function listenForPreview(instant: (path: string) => Answer, preview: (r: PreviewRequest) => Promise<Response>) {
  navigator.serviceWorker.addEventListener("message", async (e: MessageEvent) => {
    const port = e.ports[0];
    if (e.data?.type === "instant-request") return port.postMessage(instant(e.data.path));
    if (e.data?.type !== "preview-request") return;
    previewRequests++;
    try {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(e.data.headers as Record<string, string>)) if (!HOP.has(k)) headers[k] = v;
      const res = await preview({ method: e.data.method, path: e.data.path, headers, body: e.data.body });
      const out: Record<string, string> = {};
      res.headers.forEach((v, k) => { if (!HOP.has(k)) out[k] = v; });
      let body = await res.arrayBuffer();
      // Next's client needs a WebSocket to the guest; the page's own cannot get there.
      if ((out["content-type"] ?? "").includes("text/html")) {
        const html = new TextDecoder().decode(body);
        const at = html.search(/<head[^>]*>/i);
        const withShim = at < 0 ? WS_SHIM + html : html.replace(/<head[^>]*>/i, (m) => m + WS_SHIM);
        body = new TextEncoder().encode(withShim).buffer as ArrayBuffer;
      }
      port.postMessage({ status: res.status, headers: out, body } satisfies Answer, [body]);
    } catch (err) {
      port.postMessage({ status: 502, headers: { "content-type": "text/plain; charset=utf-8" }, body: `next dev in the tab is not answering yet: ${err}` } satisfies Answer);
    }
  });
}
