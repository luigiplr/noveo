// The preview's requests to other sites (sw/preview-sw.js routes them here). An app's
// `fetch("https://api.example.com/…")` is tried as the browser would; when the browser blocks
// it (no CORS grant: a TypeError), the factory page fetches it through the extension or the
// paired Relay (src/bridge.ts, src/net.ts relayedFetch), and the app gets the answer as if the
// site had allowed it. An origin that needed that is remembered (Cache Storage, so it outlasts
// this worker and the visit) and goes that way first next time. If that way fails (no Relay,
// no extension), the browser's own fetch runs, so the app sees what it would have without us.
// Images, fonts, stylesheets and scripts too: the preview's COEP blocks them from a site that
// doesn't send Cross-Origin-Resource-Policy, so they are fetched with CORS, or around it, and
// given that header (withoutCors below).
//
// Only frames showing the preview (/preview, /instant) are handled: the factory page's own
// requests never come here (src/net.ts handles its own fallbacks).

import { INSTANT, PREFIX, under } from "./bridge-sw.js";

const STORE = "noveo-cors-origins";
const KEY = "/origins.json";
/** Origins that needed the way around, loaded once from Cache Storage. */
let blocked = null;

async function blockedOrigins() {
  if (blocked) return blocked;
  try {
    const res = await (await caches.open(STORE)).match(KEY);
    blocked = new Set(res ? await res.json() : []);
  } catch {
    blocked = new Set();
  }
  return blocked;
}

async function remember(origin) {
  const set = await blockedOrigins();
  if (set.has(origin)) return;
  set.add(origin);
  try { await (await caches.open(STORE)).put(KEY, new Response(JSON.stringify([...set]), { headers: { "content-type": "application/json" } })); } catch {}
}

async function forget(origin) {
  const set = await blockedOrigins();
  if (!set.delete(origin)) return;
  try { await (await caches.open(STORE)).put(KEY, new Response(JSON.stringify([...set]), { headers: { "content-type": "application/json" } })); } catch {}
}

// The frames showing the preview, by client id: from their navigations, and from the open
// windows when this worker starts (a worker that stopped and started again forgets them).
const previewClients = new Set();
const isPreviewUrl = (href) => { const u = new URL(href); return u.origin === self.location.origin && (under(u, PREFIX) || under(u, INSTANT)); };

/** Notes a navigation's frame when it is the preview's. */
export function notePreviewNavigation(event) {
  if (event.request.mode === "navigate" && event.resultingClientId && isPreviewUrl(event.request.url)) previewClients.add(event.resultingClientId);
}

/** Finds the preview frames already open (on start, before any navigation). */
export async function findPreviewClients() {
  for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) if (isPreviewUrl(c.url)) previewClients.add(c.id);
}

// What a page loads without CORS that the preview's COEP (require-corp) blocks unless the site
// sends Cross-Origin-Resource-Policy: images, fonts, stylesheets, scripts. Media is left alone:
// a video's range requests would come whole through the page.
const LOADS = new Set(["image", "font", "style", "script"]);

/** Whether a request is the preview's to another site (sync: the Router's match). */
export function isPreviewCors(event, url) {
  if (!event?.clientId || url.origin === self.location.origin || !/^https?:$/.test(url.protocol) || !previewClients.has(event.clientId)) return false;
  const r = event.request;
  return r.mode === "cors" || (r.mode === "no-cors" && r.method === "GET" && LOADS.has(r.destination));
}

/** Asks the factory page to fetch `request` its way around CORS; null when it couldn't. */
async function viaFactory(request, factoryWindow) {
  const host = await factoryWindow();
  if (!host) return null;
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const headers = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  const { port1, port2 } = new MessageChannel();
  let timer;
  const answer = new Promise((resolve) => {
    port1.onmessage = (e) => resolve(e.data);
    timer = setTimeout(() => resolve(null), 120_000);
  });
  host.postMessage({ type: "preview-cors-request", method: request.method, url: request.url, headers, body }, [port2]);
  const res = await answer;
  clearTimeout(timer);
  port1.close();
  if (!res || res.status === 0) return null;
  const out = new Headers(res.headers || {});
  out.set("Cross-Origin-Resource-Policy", "cross-origin");
  const nullBody = res.status === 204 || res.status === 304 || request.method === "HEAD";
  return new Response(nullBody ? null : res.body, { status: res.status, statusText: res.statusText || "", headers: out });
}

/** A cross-origin request with CORS (an app's fetch): the browser's way, or around it. */
async function withCors(request, factoryWindow) {
  const origin = new URL(request.url).origin;
  const copy = request.clone();
  if ((await blockedOrigins()).has(origin)) {
    const around = await viaFactory(copy, factoryWindow).catch(() => null);
    if (around) return around;
    // No way around now: the browser's own answer (and if the site allows us now, it stops being special).
    const direct = await fetch(request);
    void forget(origin);
    return direct;
  }
  try {
    return await fetch(request);
  } catch (error) {
    if (request.signal?.aborted) throw error;
    const around = await viaFactory(copy, factoryWindow).catch(() => null);
    if (!around) throw error;
    void remember(origin);
    return around;
  }
}

/**
 * An image, font, stylesheet or script from another site: asked for with CORS and no Referer
 * (most CDNs allow it, and then it may load under COEP), else through the page, which also gets
 * past hotlink refusals. Neither: the browser's own request, as without us.
 */
async function withoutCors(request, factoryWindow) {
  const origin = new URL(request.url).origin;
  const known = (await blockedOrigins()).has(origin);
  if (!known) {
    try {
      const res = await fetch(request.url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", signal: request.signal });
      if (res.status !== 401 && res.status !== 403) {
        const headers = new Headers(res.headers);
        headers.set("Cross-Origin-Resource-Policy", "cross-origin");
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }
    } catch (error) {
      if (request.signal?.aborted) throw error;
    }
  }
  const around = await viaFactory(request, factoryWindow).catch(() => null);
  if (around) {
    if (!known) void remember(origin);
    return around;
  }
  return fetch(request);
}

/** The preview's request to another site (isPreviewCors). */
export function corsFetch(event, factoryWindow) {
  return event.request.mode === "cors" ? withCors(event.request, factoryWindow) : withoutCors(event.request, factoryWindow);
}
