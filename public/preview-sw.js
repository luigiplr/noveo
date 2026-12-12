// The preview's Service Worker. Every request under /preview (the Next.js app's
// basePath) is answered by the Next.js dev server running inside the pod, in this
// same tab: the request goes to the factory page over a MessageChannel, the page
// queues it for the relay in the pod, and the relay's answer comes back the same way.
// Nothing leaves the machine.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const PREFIX = "/preview"; // next dev in the pod
const INSTANT = "/instant"; // the page's own in-tab build
const HOP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const under = (p) => url.pathname === p || url.pathname.startsWith(p + "/");
  if (under(PREFIX)) event.respondWith(viaPod(event.request, url, "preview-request"));
  else if (under(INSTANT)) event.respondWith(viaPod(event.request, url, "instant-request"));
});

async function factoryWindow() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // The factory page is the window that is not itself the preview.
  return all.find((c) => {
    const p = new URL(c.url).pathname;
    return !p.startsWith(PREFIX) && !p.startsWith(INSTANT);
  });
}

async function viaPod(request, url, type) {
  const host = await factoryWindow();
  if (!host) return text(503, "The factory page is not open.");
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const headers = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise((resolve) => {
    port1.onmessage = (e) => resolve(e.data);
    setTimeout(() => resolve({ status: 504, headers: { "content-type": "text/plain" }, body: "The pod did not answer in 120 s." }), 120_000);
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

function text(status, body) {
  return new Response(body, { status, headers: { "content-type": "text/plain", "Cross-Origin-Embedder-Policy": "require-corp" } });
}
