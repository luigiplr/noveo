// vinext reads this (the factory's own config, not the guest app's).
//
// output "export": the build prerenders the page to dist/client/index.html, so it is a
// static asset served without invoking the Worker (the factory renders on the client only).
// In production every header, COOP/COEP included, comes from `_headers`
// (scripts/stage-assets.mjs, worker/headers.ts); the dev server sets COOP/COEP itself
// (vite.config.ts). headers() below is for any other host that reads it.
const isolation = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];

export default {
  output: "export",
  async headers() {
    return [{ source: "/:path*", headers: isolation }];
  },
};
