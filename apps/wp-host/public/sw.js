// The host's Service Worker: a request for /site/<project>/… is a page of that project's
// WordPress. It goes to the host page that runs it (https://wp.noveo.dev/?project=<project>),
// which answers it with PHP, and comes back here as the response. Plain JS, no build step.
// Everything else (the host's own files) is left to the network.

const SITE = "/site/";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // A site's images from elsewhere (Gravatar's avatars, a post's pictures): the page is
  // cross-origin isolated, so an image without a CORP header is refused. Asked for with CORS,
  // one from a server that allows it (Gravatar does) comes through, with the header added; any
  // other stays as it was.
  if (url.origin !== self.location.origin) {
    if (event.request.destination === "image" && event.request.mode === "no-cors" && /^https?:$/.test(url.protocol)) {
      event.respondWith(fetch(url.href, { mode: "cors", credentials: "omit" }).then(readable).catch(() => fetch(event.request)));
    }
    return;
  }
  if (!url.pathname.startsWith(SITE)) return;
  const project = url.pathname.slice(SITE.length).split("/")[0];
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(project)) return;
  event.respondWith(answer(event, project).catch((e) => plain(500, `WordPress couldn't answer this page: ${String(e && e.message || e).replace(/[<&]/g, "")}`)));
});

/** A response this origin may read, as one its isolated pages may show. */
function readable(r) {
  const headers = new Headers(r.headers);
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

// The block editor's canvas (src/mu-plugin.ts): the HTML of the blob: address after the #, in a
// page this Service Worker answers for. Only this origin's own blobs.
const FRAME = `<!doctype html><script>(function () {
  var url = location.hash.slice(1), x = new XMLHttpRequest();
  document.currentScript.remove();
  if (url.indexOf("blob:" + location.origin + "/") !== 0) return;
  x.open("GET", url, false);
  x.send();
  document.write(x.responseText);
})()</script>`;

async function answer(event, project) {
  if (new URL(event.request.url).pathname === `${SITE}${project}/noveo-frame`) {
    return new Response(FRAME, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": ANCESTORS, ...COMMON } });
  }
  // WordPress calling its own site: PHP is busy making this very call, so it can't be answered.
  // Refused now, or both would wait until WordPress gives up.
  const from = event.clientId ? await self.clients.get(event.clientId) : undefined;
  if (from && from.type === "worker" && /php-worker/.test(from.url)) return plain(503, "WordPress can't call its own site here.");
  return forward(project, event.request);
}

async function hostOf(project) {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return all.find((c) => {
    const u = new URL(c.url);
    return u.pathname === "/" && u.searchParams.get("project") === project;
  });
}

const ANCESTORS = "frame-ancestors 'self' https://noveo.dev https://www.noveo.dev http://localhost:5173 http://127.0.0.1:5173 https://noveo.localhost";

const COMMON = {
  // The host is embedded by Noveo, which is cross-origin isolated: its pages must be too.
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function plain(status, text) {
  return new Response(`<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;padding:24px;color:#52525b">${text}</body>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...COMMON },
  });
}

async function forward(project, request) {
  let host = await hostOf(project);
  // The host page may still be loading (a reload of the frame right after the page's own).
  for (let i = 0; !host && i < 20; i++) {
    await new Promise((r) => setTimeout(r, 250));
    host = await hostOf(project);
  }
  if (!host) return plain(503, "This site runs inside Noveo. Open its project there.");
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : new Uint8Array(await request.arrayBuffer());
  const headers = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const channel = new MessageChannel();
  const reply = new Promise((resolve) => { channel.port1.onmessage = (e) => resolve(e.data); });
  host.postMessage({ type: "request", url: request.url, method: request.method, headers, body }, body ? [channel.port2, body.buffer] : [channel.port2]);
  const r = await Promise.race([reply, new Promise((resolve) => setTimeout(() => resolve(null), 120_000))]);
  if (!r) return plain(504, "WordPress took too long to answer.");
  if (r.error) return plain(500, `WordPress couldn't answer this page: ${String(r.error).replace(/[<&]/g, "")}`);
  const out = new Headers(COMMON);
  for (const [k, values] of Object.entries(r.headers)) {
    const key = k.toLowerCase();
    if (key === "set-cookie" || key === "content-length" || key === "content-encoding" || key in lower(COMMON)) continue;
    // WordPress's admin sends these to stop other sites framing it. Here the frame is the host's
    // own (and the host page says who may frame it), but frame-ancestors checks every ancestor,
    // Noveo included: drop them.
    if (key === "x-frame-options") continue;
    // The block editor asks for isolation of its own, which cuts its page off from the host's (the
    // address and what Noveo's agent reads come from there). Without it, PHP resizes uploads, not the tab.
    if (key === "document-isolation-policy") continue;
    for (let v of values) {
      if (key === "content-security-policy") v = v.split(";").filter((d) => !/^\s*frame-ancestors\b/i.test(d)).join(";").trim();
      if (!v) continue;
      try { out.append(k, v); } catch { /* a header the browser refuses */ }
    }
  }
  // Only the host page (and Noveo above it) may frame the site.
  out.append("Content-Security-Policy", ANCESTORS);
  const status = r.status || 200;
  const nullBody = request.method === "HEAD" || status === 204 || status === 304 || (status >= 300 && status < 400);
  return new Response(nullBody ? null : r.body, { status, headers: out });
}

function lower(o) {
  const x = {};
  for (const k of Object.keys(o)) x[k.toLowerCase()] = true;
  return x;
}
