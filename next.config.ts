// vinext reads this (the factory's own config, not the guest app's). The page must be
// cross-origin isolated (SharedArrayBuffer for Linux in the tab): every response carries
// COOP and COEP. The Worker (worker/index.ts) adds them too, for what bypasses this.
const isolation = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];

export default {
  async headers() {
    return [{ source: "/:path*", headers: isolation }];
  },
};
