// Noveo's Worker (wrangler.jsonc `main`, built by `vite build` with @cloudflare/vite-plugin).
//
// It runs only for requests no static asset answers: Workers Static Assets serves every
// file in the build (the page, /_next/static, the Service Worker, the disk's pieces under
// /unk/<version>/) without invoking it, for free, with the headers in `_headers`
// (scripts/stage-assets.mjs). What is left for it:
//   /unk/<data|distro|snapshot>  stitched from the disk's pieces (worker/disk.ts), for a page
//                                the Service Worker does not control yet
//   anything else                vinext (a 404, or the page if it was not prerendered)
// Its responses carry the same security headers as the assets (`_headers` does not apply to them).
import handler from "vinext/server/app-router-entry";
import { serveDisk } from "./disk";
import { SECURITY_HEADERS } from "./headers";

type Env = {
  ASSETS: { fetch(request: Request | string): Promise<Response> };
  /** The one public host (wrangler.jsonc vars): every other custom domain redirects to it. */
  PRIMARY_HOST?: string;
};

/**
 * A request on another of our hostnames (vøid.dev, v0id.build...) goes to the primary one (noveo.dev). A zone
 * Redirect Rule does this before the Worker or the assets (infra/redirects.tf); this is the
 * fallback for a zone without one. workers.dev and local hosts stay.
 */
function toPrimary(url: URL, primary: string | undefined): Response | null {
  const host = url.hostname;
  if (!primary || host === primary || host.endsWith(".workers.dev") || host === "localhost" || host === "127.0.0.1" || host === "[::1]") return null;
  return Response.redirect(`https://${primary}${url.pathname}${url.search}`, 301);
}

function secured(res: Response): Response {
  const out = new Response(res.body, res); // a response from the ASSETS binding has immutable headers
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const moved = toPrimary(url, env.PRIMARY_HOST);
    if (moved) return moved;
    try {
      const disk = await serveDisk(request, env.ASSETS);
      if (disk) return secured(disk);
    } catch (e) {
      return secured(new Response(`disk images unavailable: ${(e as Error).message}`, { status: 503, headers: { "cache-control": "no-store" } }));
    }
    return secured(await handler.fetch(request, env, ctx));
  },
};
