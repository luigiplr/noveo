// The security headers every response carries: the static assets through `_headers`
// (scripts/stage-assets.mjs writes it from this), the Worker's own responses in worker/index.ts.
//
// - COOP same-origin + COEP require-corp: cross-origin isolation, so the page gets
//   SharedArrayBuffer (unkernel's threads, libfx). CORP same-origin keeps our files ours.
//   The asset host (src/assetHost.ts) is another origin: it sends CORS and CORP cross-origin
//   on every answer (infra/assets.tf), so the isolated page and its Service Worker can read it.
// - The CSP is enforced. It ran report-only first and a live boot (Linux, next dev, the
//   preview) reported nothing (2026-12-13). connect-src is open because the page calls
//   whatever model provider the visitor picks. 'unsafe-eval' is for libfx and esbuild-wasm;
//   'wasm-unsafe-eval' for unkernel's Wasm and its JIT. The preview's own pages come from
//   the Service Worker, which sets their headers itself, so this policy doesn't reach them.
/**
 * The extension sandbox's origin (worker/sandbox, on workers.dev): the app frames
 * /ext-sandbox.html from it (src/plugins/host.ts), so it's in frame-src. Empty until it's
 * deployed; while empty, extensions don't start in production.
 */
export const EXT_SANDBOX_ORIGIN = "https://noveo-ext-sandbox.client-factory-poc.workers.dev";

const CSP = [
  "default-src 'self'",
  // static.cloudflareinsights.com: Cloudflare Web Analytics' beacon (infra/analytics.tf). It
  // sends to /cdn-cgi/rum on this origin, which connect-src allows. challenges.cloudflare.com:
  // Turnstile's script and frame, loaded only when Publish shows the check
  // (src/components/factory/deploy/HumanCheck.tsx).
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://static.cloudflareinsights.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src * data: blob:",
  "worker-src 'self' blob:",
  // wp.noveo.dev: the WordPress host (apps/wp-host), for WordPress projects.
  `frame-src 'self' blob: https://wp.noveo.dev https://challenges.cloudflare.com${EXT_SANDBOX_ORIGIN ? ` ${EXT_SANDBOX_ORIGIN}` : ""}`,
  "media-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  // github.com: the GitHub App manifest is a form POST from the sign-in popup (src/githubApp.ts),
  // which is about:blank and so inherits this policy.
  "form-action 'self' https://github.com",
  "frame-ancestors 'self'",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy": CSP,
};

/** Cache-Control by path, for `_headers` (later rules replace earlier ones' value). */
export const CACHE_RULES: [path: string, value: string][] = [
  // Content-hashed by the bundler, or under a bake's version: never changes.
  ["/_next/static/*", "public, max-age=31536000, immutable"],
  ["/assets/*", "public, max-age=31536000, immutable"],
  // Name the current bake and the packed CLI harnesses, whose bytes are on the asset host
  // (src/assetHost.ts): revalidate every time (a 304 when unchanged).
  ["/unk/disk.json", "no-cache"],
  ["/harness/index.json", "no-cache"],
  // The Service Worker, one bundled script (vite-sw.ts): revalidate, so a deploy reaches open tabs promptly.
  ["/preview-sw.js", "no-cache"],
  // The hashed files this deploy serves (scripts/keep-assets.mjs): the next deploy reads it.
  ["/deploy-assets.json", "no-cache"],
  // The extension's installer, builds and latest version (version.json): revalidate, so an update reaches people at once.
  ["/extension/*", "no-cache"],
];
