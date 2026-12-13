// The security headers every response carries: the static assets through `_headers`
// (scripts/stage-assets.mjs writes it from this), the Worker's own responses in worker/index.ts.
//
// - COOP same-origin + COEP require-corp: cross-origin isolation, so the page gets
//   SharedArrayBuffer (unkernel's threads, libfx). CORP same-origin keeps our files ours.
// - The CSP is enforced only where it cannot break anything (no plugins, no <base>, no
//   framing by other sites). The full policy is report-only: the page calls whatever model
//   provider the visitor picks (connect-src is open for that), and its violations show in
//   the console without blocking anything.
const CSP_ENFORCED = "object-src 'none'; base-uri 'self'; frame-ancestors 'self'";
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  // 'unsafe-eval': something in the page evaluates strings (seen live, 2026-12-13).
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src * data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "media-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy": CSP_ENFORCED,
  "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY,
};

/** Cache-Control by path, for `_headers` (later rules replace earlier ones' value). */
export const CACHE_RULES: [path: string, value: string][] = [
  // Content-hashed by the bundler, or under a bake's version: never changes.
  ["/_next/static/*", "public, max-age=31536000, immutable"],
  ["/assets/*", "public, max-age=31536000, immutable"],
  ["/unk/*", "public, max-age=31536000, immutable"],
  // Names the current bake: revalidate every time (a 304 when unchanged).
  ["/unk/disk.json", "no-cache"],
  // The Service Worker and its import: revalidate, so a deploy reaches open tabs promptly.
  ["/preview-sw.js", "no-cache"],
  ["/disk-sw.js", "no-cache"],
];
