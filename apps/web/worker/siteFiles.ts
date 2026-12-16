// A hashed file of the site (/_next/static/…, /assets/…) that this version's static assets lack.
// Workers Static Assets serves every file a version has without running the Worker, so a request
// for one of these reaching it is either a typo or a newer version's file: a deploy takes a minute
// or so to reach every edge, and meanwhile a page from the new version can ask an edge still on
// this one for its new chunks. scripts/deploy.mjs puts those on the asset host under site/ before
// the new version gets traffic (scripts/upload-assets.mjs, mirrorSiteFiles), so this answers them
// from there, same-origin, instead of a 404 that would break the page.
const SITE_FILE = /^\/(?:_next\/static|assets)\/[\w\-.~%/]+$/;

/** The file from the asset host (`origin`, src/assetHost.ts), or null when it isn't a site file or isn't there either. */
export async function serveSiteFile(request: Request, url: URL, origin: string): Promise<Response | null> {
  if ((request.method !== "GET" && request.method !== "HEAD") || !SITE_FILE.test(url.pathname) || url.pathname.includes("..")) return null;
  const res = await fetch(`${origin}/site${url.pathname}`, { method: request.method }).catch(() => null);
  if (!res?.ok) return null;
  const headers = new Headers({
    "content-type": res.headers.get("content-type") ?? "application/octet-stream",
    // The name is a content hash; the Service Worker keeps it like any other (sw/shell-sw.js).
    "cache-control": "public, max-age=31536000, immutable",
  });
  const etag = res.headers.get("etag");
  if (etag) headers.set("etag", etag);
  return new Response(res.body, { status: 200, headers });
}
