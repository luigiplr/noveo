// The Worker on *.noveo.site: every published Noveo site (worker/sites/api.ts writes them).
// It reads the site's pointer from KV, then either serves static files from R2 by their
// content hash, or hands the request to the site's own Worker in our Workers for Platforms
// namespace, with CPU and subrequest limits so one site can't run up the bill.
//
// Deployed on its own: wrangler deploy -c apps/sites/wrangler.jsonc (infra/hosting.tf routes it).
import type { Dispatcher, KV, R2 } from "@noveo/sites-registry/bindings";
import { blobKey, type SitePointer, type StaticManifest } from "@noveo/sites-registry/registry";
import { withBadge } from "./badge";

type Env = { SITES_KV: KV; SITES_BUCKET: R2; DISPATCHER?: Dispatcher; SITES_DOMAIN: string };

// A version's manifest never changes: kept per isolate (a small LRU by insertion order).
const manifests = new Map<string, StaticManifest>();
async function manifestOf(env: Env, key: string): Promise<StaticManifest | null> {
  const hit = manifests.get(key);
  if (hit) return hit;
  const obj = await env.SITES_BUCKET.get(key);
  if (!obj) return null;
  const m = await obj.json<StaticManifest>();
  manifests.set(key, m);
  if (manifests.size > 200) manifests.delete(manifests.keys().next().value!);
  return m;
}

const page = (status: number, title: string, line: string) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
      `<style>:root{color-scheme:light dark;font:15px/1.5 system-ui,sans-serif}body{margin:0;min-height:100vh;display:grid;place-items:center;text-align:center;padding:24px}p{opacity:.7}a{color:inherit}</style>` +
      `<main><h1 style="font-size:20px;font-weight:600">${title}</h1><p>${line}</p><p><a href="https://noveo.dev">Made with Noveo</a></p></main></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );

/** Static paths the way Workers Static Assets resolves them: exact, .html, then /index.html. */
function resolve(files: StaticManifest["files"], pathname: string) {
  let p: string;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.endsWith("/")) return files[`${p}index.html`] ? `${p}index.html` : null;
  if (files[p]) return p;
  if (files[`${p}.html`]) return `${p}.html`;
  if (files[`${p}/index.html`]) return `${p}/index.html`;
  return null;
}

function cacheControl(path: string) {
  if (path.startsWith("/_next/static/")) return "public, max-age=31536000, immutable";
  if (path.endsWith(".html")) return "public, max-age=0, must-revalidate";
  return "public, max-age=3600";
}

async function serveStatic(request: Request, env: Env, site: Extract<SitePointer, { kind: "static" }>) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  const manifest = await manifestOf(env, site.manifest);
  if (!manifest) return page(404, "Not found", "This site has no files yet.");
  const url = new URL(request.url);
  let path = resolve(manifest.files, url.pathname);
  let status = 200;
  if (!path) {
    if (!manifest.files["/404.html"]) return page(404, "Not found", "There's nothing at this address.");
    path = "/404.html";
    status = 404;
  }
  const file = manifest.files[path];
  // resolve() and the 404 check above only hand back paths the manifest has.
  if (!file) return page(404, "Not found", "There's nothing at this address.");
  const etag = `"${file.hash}"`;
  const headers = new Headers({ "content-type": file.type, "cache-control": cacheControl(path), etag, "x-content-type-options": "nosniff" });
  if (status === 200 && request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  const obj = await env.SITES_BUCKET.get(blobKey(file.hash));
  if (!obj) return page(503, "Try again soon", "This site's files are still arriving.");
  headers.set("content-length", String(obj.size));
  return new Response(request.method === "HEAD" ? null : obj.body, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const suffix = `.${env.SITES_DOMAIN}`;
    if (url.hostname === env.SITES_DOMAIN || url.hostname === `www${suffix}`) return Response.redirect("https://noveo.dev", 302);
    if (!url.hostname.endsWith(suffix)) return page(404, "Not found", "There's no Noveo site here.");
    const name = url.hostname.slice(0, -suffix.length);
    if (!name || name.includes(".")) return page(404, "Not found", "There's no Noveo site here.");
    const site = (await env.SITES_KV.get(`site:${name}`, { type: "json", cacheTtl: 30 })) as SitePointer | null;
    if (!site) return page(404, "Not found", "There's no Noveo site at this name yet.");
    // A free site's pages carry the "Made with Noveo" link (./badge.ts).
    const badged = (r: Response) => (site.badge ? withBadge(r, name, env.SITES_DOMAIN) : r);
    if (site.kind === "static") return badged(await serveStatic(request, env, site));
    if (!env.DISPATCHER) return page(503, "Unavailable", "This site can't run right now.");
    try {
      return badged(await env.DISPATCHER.get(site.script, {}, { limits: { cpuMs: 50, subRequests: 50 } }).fetch(request));
    } catch (e) {
      console.error("[sites] dispatch", name, e);
      return page(502, "This site hit an error", "Its owner can check it in Noveo.");
    }
  },
};
