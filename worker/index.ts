// v0id's Worker (wrangler.jsonc `main`, built by `vite build` with @cloudflare/vite-plugin):
//   /wisp/      the Wisp relay for the page's no-CORS fetch (worker/wisp.ts)
//   /unk/*      the Linux disk images from R2 (worker/disk.ts)
//   everything else: vinext (the App Router page and its assets)
// Every response leaves cross-origin isolated (COOP/COEP): the page needs SharedArrayBuffer.
import handler from "vinext/server/app-router-entry";
import { serveDisk } from "./disk";
import { wispRelay } from "./wisp";

type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DISKS: R2Bucket;
  /** The one public host (wrangler.jsonc vars): every other custom domain redirects to it. */
  PRIMARY_HOST?: string;
};

/** A request on another of our hostnames (vøid.dev...) goes to the primary one; workers.dev and local hosts stay. */
function toPrimary(url: URL, primary: string | undefined): Response | null {
  const host = url.hostname;
  if (!primary || host === primary || host.endsWith(".workers.dev") || host === "localhost" || host === "127.0.0.1" || host === "[::1]") return null;
  return Response.redirect(`https://${primary}${url.pathname}${url.search}`, 301);
}

const ISOLATION: Record<string, string> = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

function isolated(res: Response, extra?: Record<string, string>): Response {
  const out = new Response(res.body, res); // a response from the ASSETS binding or R2 has immutable headers
  for (const [k, v] of Object.entries({ ...ISOLATION, ...extra })) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const moved = toPrimary(url, env.PRIMARY_HOST);
    if (moved) return moved;
    if (url.pathname === "/wisp/" || url.pathname.startsWith("/wisp/")) return wispRelay(request);
    try {
      const disk = await serveDisk(request, env.DISKS);
      if (disk) return isolated(disk);
    } catch (e) {
      return isolated(new Response(`disk images unavailable: ${(e as Error).message}`, { status: 503 }));
    }
    // The Service Worker must always be fresh (it routes the preview), and it controls the whole origin.
    if (url.pathname === "/preview-sw.js") {
      return isolated(await env.ASSETS.fetch(request), { "cache-control": "no-cache", "service-worker-allowed": "/" });
    }
    // Static files (the client build) straight from the assets: every request runs this
    // Worker first, so assets get COOP/COEP too (the Web Workers' scripts need COEP to be
    // isolated), and vinext only serves files it lists itself.
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname !== "/") {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) {
        const immutable = url.pathname.startsWith("/_next/static/") ? { "cache-control": "public, max-age=31536000, immutable" } : undefined;
        return isolated(asset, immutable);
      }
    }
    return isolated(await handler.fetch(request, env, ctx));
  },
};
