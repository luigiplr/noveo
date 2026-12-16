// Noveo's Worker (wrangler.jsonc `main`, built by `vite build` with @cloudflare/vite-plugin).
//
// It runs only for requests no static asset answers: Workers Static Assets serves every
// file in the build (the page, /_next/static, the Service Worker, /unk/disk.json) without
// invoking it, for free, with the headers in `_headers` (scripts/stage-assets.mjs). The large
// files (the disk's pieces, the packed harnesses, the big Wasm) are on the asset host, an R2
// bucket behind the edge cache that no Worker runs for (src/assetHost.ts). What is left for it:
//   /unk/<data|distro|snapshot>  stitched from the disk's pieces (worker/disk.ts), for a page
//                                the Service Worker does not control yet
//   /unk/<version>/…, /harness/<id>-<version>/…  redirected to the asset host, for a page (or an
//                                older Service Worker) that asks this origin for a piece
//   /turn                        short-lived TURN credentials for a shared session (worker/turn.ts)
//   /mcp/skills                  the built-in guides over MCP, public and read-only (worker/mcpSkills.ts)
//   /api/auth/*                  Noveo accounts, for Pro's hosting and credits (worker/auth)
//   /api/sites/*                 publishing to name.noveo.site (worker/sites)
//   /api/ai/v1/*, /api/credits   models paid with Noveo credits, and the balance (worker/credits)
//   /app/<id>                    the app's page (/app), which opens that project (src/projectUrl.ts)
//   gh.noveo.dev/<owner>/<repo>  to /app's GitHub import deep link (worker/githubOpen.ts)
//   /_next/static/…, /assets/…   a newer deploy's file, from the asset host (worker/siteFiles.ts)
//   anything else                vinext (a 404, or the page if it was not prerendered)
// Its responses carry the same security headers as the assets (`_headers` does not apply to them).
import handler from "vinext/server/app-router-entry";
import { serveDisk } from "./disk";
import { ASSET_ORIGIN, assetUrl, onAssetHost } from "../src/assetHost";
import { errorHtml, wantsHtml } from "./errorPage";
import { noindexPath, ROBOTS_TAG, SECURITY_HEADERS } from "./headers";
import { serveTurn, type TurnEnv } from "./turn";
import { serveHuman } from "./human";
import { serveAuth, type AccountsEnv } from "./auth";
import { serveSites } from "./sites/api";
import { serveAi, type CreditsEnv } from "./credits/proxy";
import { serveCredits } from "./credits/api";
import { dropIdleAnonymous, dropStaleRateLimits } from "./auth/cleanup";
import { cleanUpSites } from "./sites/sweep";
import { createSkillsMcp } from "./mcpSkills";
import { allBuiltinSkills } from "../src/skillFiles";
import { githubAppUrl } from "./githubOpen";
import { serveSiteFile } from "./siteFiles";

const skillsMcp = createSkillsMcp(allBuiltinSkills);
/** wrangler.jsonc triggers.crons: hosting's cleanup. */
const SITES_CRON = "47 * * * *";

/** A bake's pieces, from the asset host (through its edge cache) for worker/disk.ts. */
const assetPieces = { fetch: (r: Request | string) => fetch(assetUrl(new URL(typeof r === "string" ? r : r.url).pathname, ASSET_ORIGIN)) };

type Env = TurnEnv & AccountsEnv & CreditsEnv & {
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

const page = (status: number, title: string, line: string) =>
  new Response(errorHtml(status, title, line), { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

function secured(res: Response): Response {
  const out = new Response(res.body, res); // a response from the ASSETS binding has immutable headers
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

/** The Worker's answer for a path search engines mustn't index (NOINDEX_PATHS) carries the robots tag. */
function unindexed(request: Request, res: Response): Response {
  if (!noindexPath(new URL(request.url).pathname)) return res;
  const out = new Response(res.body, res);
  out.headers.set("X-Robots-Tag", ROBOTS_TAG);
  return out;
}

export default {
  /**
   * The hourly crons (wrangler.jsonc triggers), each its own invocation with its own limits: at :47
   * hosting's cleanup (worker/sites/sweep.ts), at :17 anonymous accounts nobody uses any more go, and sign-in's request counters an hour old.
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === SITES_CRON) {
      ctx.waitUntil(cleanUpSites(env).catch((e) => console.error("[worker] sites cleanup", e)));
      return;
    }
    ctx.waitUntil(dropIdleAnonymous(env).then((n) => { if (n) console.info(`[worker] dropped ${n} idle anonymous accounts`); }, (e) => console.error("[worker] anonymous cleanup", e)));
    ctx.waitUntil(dropStaleRateLimits(env).catch((e) => console.error("[worker] rate limit cleanup", e)));
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return unindexed(request, await route(request, env, ctx));
  },
};

/** The answer to a request (fetch adds the robots tag, unindexed): redirects, the APIs, a project's address, the disk, then the pages. */
async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    const github = githubAppUrl(url, env.PRIMARY_HOST);
    if (github) return secured(Response.redirect(github.href, 302));
  }
  // The plugin pages were /packages before plugins had that name; links to them still work.
  if ((request.method === "GET" || request.method === "HEAD") && (url.pathname === "/packages" || url.pathname.startsWith("/packages/"))) {
    return secured(Response.redirect(`${url.origin}/plugins${url.pathname.slice(9)}${url.search}`, 301));
  }
  const moved = toPrimary(url, env.PRIMARY_HOST);
  if (moved) return moved;
  try {
    const auth = serveHuman(request, env) ?? (await serveAuth(request, env)) ?? (await serveSites(request, env)) ?? (await serveAi(request, env, ctx)) ?? (await serveCredits(request, env));
    if (auth) return secured(auth);
  } catch (e) {
    console.error("[worker] auth", e);
    return secured(new Response(JSON.stringify({ error: "Sign-in failed" }), { status: 500, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
  }
  try {
    const skills = await skillsMcp.serve(request);
    if (skills) return skillsMcp.cors(secured(skills), request);
  } catch (e) {
    console.error("[worker] mcp/skills", e);
    return skillsMcp.cors(secured(new Response(JSON.stringify({ error: "Skills failed" }), { status: 500, headers: { "content-type": "application/json", "cache-control": "no-store" } })), request);
  }
  try {
    const turn = await serveTurn(request, env);
    if (turn) return secured(turn);
  } catch (e) {
    console.error("[worker] turn", e);
    return secured(new Response(JSON.stringify({ error: "TURN failed" }), { status: 502, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
  }
  // A project's address: the static export has one page for the app, and it reads the id itself.
  if ((request.method === "GET" || request.method === "HEAD") && /^\/app\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) {
    const app = await env.ASSETS.fetch(new Request(new URL("/app", url), request));
    if (app.ok) return secured(app);
  }
  // A piece or a part, asked of this origin: Service Workers from before the asset host, and a
  // page no Service Worker controls (a hard reload). The asset host answers it with CORS.
  if ((request.method === "GET" || request.method === "HEAD") && onAssetHost(url.pathname)) {
    return secured(new Response(null, { status: 302, headers: { location: assetUrl(url.pathname + url.search, ASSET_ORIGIN), "cache-control": "public, max-age=86400" } }));
  }
  try {
    const disk = await serveDisk(request, env.ASSETS, assetPieces);
    if (disk) return secured(disk);
  } catch (e) {
    if (wantsHtml(request)) return secured(page(503, "Linux is unavailable", "Its files didn't load. Try again in a minute."));
    return secured(new Response(`disk images unavailable: ${(e as Error).message}`, { status: 503, headers: { "cache-control": "no-store" } }));
  }
  const file = await serveSiteFile(request, url, ASSET_ORIGIN);
  if (file) return secured(file);
  try {
    return secured(await handler.fetch(request, env, ctx));
  } catch (e) {
    // vinext renders app/error.tsx for a page that throws; this is for vinext itself failing.
    console.error("[worker] render failed", e);
    if (wantsHtml(request)) return secured(page(500, "Something went wrong", "Noveo hit an error. Your projects are still saved in this browser."));
    return secured(new Response("internal error", { status: 500, headers: { "cache-control": "no-store" } }));
  }
}
