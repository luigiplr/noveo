// Requests the factory page answers, for the Service Worker (sw/preview-sw.js routes them here).
//
// Requests under /preview are answered by `next dev` on Linux in this tab: the request goes to
// the factory page over a MessageChannel, and the page asks the guest over vsock. Requests under
// /instant are answered from the page's own in-tab build, and /preview-image by the page's
// extension or Relay. Nothing leaves the machine. Our own code: no library answers a fetch from
// another context's MessageChannel.

export const PREFIX = "/preview"; // next dev on Linux in the tab
export const INSTANT = "/instant"; // the page's own in-tab build
export const IMAGE_PROXY = "/preview-image"; // a third-party image through the page's extension/Relay
const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);
// Metro (an Expo project's dev server) serves its bundles, assets and dev endpoints from the
// root, whatever experiments.baseUrl says. Asked for by the preview, these paths go to the guest
// too; nothing of Noveo's own lives there. The same pattern is in src/guestws.ts, for /hot.
export const METRO_ROOT = /^\/(node_modules|assets|_expo|\.expo)\/|^\/(symbolicate|hot|message|events|logs|open-stack-frame|status)$|\.(bundle|map)$/;

/** Whether `url`'s path is `p` or under it. */
export const under = (url, p) => url.pathname === p || url.pathname.startsWith(p + "/");

/** The factory page: the window that is not itself the preview, nor one of its pop-outs. */
export async function factoryWindow() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The factory page is the window that is not itself the preview, nor one of its pop-outs
  // (about:blank windows, src/ui/popout.ts) or the DevTools frontend, which answer nothing.
  return all.find((c) => {
    const u = new URL(c.url);
    if (u.origin !== self.location.origin) return false;
    const p = u.pathname;
    return !p.startsWith(PREFIX) && !p.startsWith(INSTANT) && !p.startsWith("/devtools/") && !p.startsWith("/oauth/");
  });
}

function text(status, body) {
  return new Response(body, { status, headers: { "content-type": "text/plain", "Cross-Origin-Embedder-Policy": "require-corp" } });
}

/** Asks the factory page to answer `request` (`type` says which of its answerers). */
export async function viaPage(request, url, type) {
  const host = await factoryWindow();
  if (!host) return text(503, "The factory page is not open.");
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const headers = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise((resolve) => {
    port1.onmessage = (e) => resolve(e.data);
    setTimeout(() => resolve({ status: 504, headers: { "content-type": "text/plain" }, body: "Linux did not answer in 120 s." }), 120_000);
  });
  host.postMessage({ type, method: request.method, path: url.pathname + url.search, headers, body }, [port2]);
  const res = await answer;
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers || {})) if (!HOP.has(k.toLowerCase())) out.set(k, v);
  // The factory page is cross-origin isolated, so its frames must be too.
  out.set("Cross-Origin-Embedder-Policy", "require-corp");
  out.set("Cross-Origin-Resource-Policy", "same-origin");
  const nullBody = res.status === 204 || res.status === 304 || (res.status >= 300 && res.status < 400 && out.has("location"));
  return new Response(nullBody ? null : res.body, { status: res.status, headers: out });
}

/**
 * A root path the preview asked for goes to its dev server; anyone else's goes to `otherwise`
 * (the shell's hashed files, or the network).
 */
export async function rootOfPreview(event, url, otherwise) {
  const client = await self.clients.get(event.clientId);
  const from = client && new URL(client.url);
  const preview = from && from.origin === self.location.origin && under(from, PREFIX);
  if (preview) return viaPage(event.request, url, "preview-request");
  return otherwise(event);
}
