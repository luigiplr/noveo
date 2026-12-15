// The extension sandbox's Worker (worker/sandbox/wrangler.jsonc, on workers.dev): it serves
// public/ext-sandbox.html, the ext-apps sandbox proxy, from an origin of its own so nothing an
// extension runs shares an origin or a site with noveo.dev (src/plugins/host.ts frames it; its
// origin goes in worker/headers.ts EXT_SANDBOX_ORIGIN). Every other path is a 404.
import PAGE from "../../public/ext-sandbox.html";

const HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  // Only Noveo may frame it. The extension's inner srcdoc frame inherits this policy too, so
  // it allows inline script, blob: modules, compiling the package's own WebAssembly, and any
  // https connection; the page's own meta CSP narrows connect-src to the hosts the person granted.
  "Content-Security-Policy": "frame-ancestors https://noveo.dev; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; connect-src https:",
  // The repo's usual headers (worker/headers.ts), except: no X-Frame-Options (it must be
  // framed), and CORP cross-origin, as noveo.dev is cross-origin isolated (COEP require-corp)
  // and frames only what says it may be.
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};

export default {
  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    if (pathname !== "/ext-sandbox.html") return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
    return new Response(request.method === "HEAD" ? null : (PAGE as string), { headers: HEADERS });
  },
};
