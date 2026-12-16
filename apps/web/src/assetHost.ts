// Where Noveo's large files live in production: a public R2 bucket on its own domain, behind
// Cloudflare's edge cache (infra/assets.tf). Workers Static Assets refuses any file over 25 MiB
// and makes every deploy copy the disk, so the big, immutable things go here instead:
//   unk/<version>/…            a bake's pieces (scripts/split-disk.mjs)
//   harness/<id>-<version>/…   a packed CLI's parts (scripts/pack-harness.mjs)
//   assets/<name>-<hash>.<ext> Wasm too big for the static assets (vite-large-asset.ts)
//   site/<path>                a deploy's new hashed files, for edges still on the version before
//                              it (worker/siteFiles.ts)
// Every key is immutable: a version or a content hash names it. scripts/upload-assets.mjs puts
// them there before each deploy, so a page never names one that isn't uploaded yet.
//
// The disk's pieces and the harnesses' parts keep their same-origin paths (/unk/<version>/…,
// /harness/<id>-<version>/…): the page and the guest ask for those, the Service Worker keeps
// them in Cache Storage under those URLs (sw/disk-sw.js, sw/harness-sw.js) and fetches them
// from here, and the Worker sends anything else that asks for one here (worker/index.ts). The
// lists that name the current ones (/unk/disk.json, /harness/index.json) stay with the deploy.
// Dev (`vite dev`) serves everything from its own origin, as before: the Service Worker's
// build gets this origin only in a build (vite-sw.ts).

/** The asset host's origin. A fork changes it here and in infra/assets.tf (`assets_host`). */
export const ASSET_ORIGIN = "https://assets.noveo.dev";
/** The R2 bucket behind it (infra/assets.tf). */
export const ASSET_BUCKET = "noveo-assets";

const ON_HOST = /^\/(?:unk|harness)\/[^/]+\/./;

/** Whether a same-origin path's bytes live on the asset host: a bake's piece or a packed CLI's part, not the lists. */
export function onAssetHost(pathname: string): boolean {
  return ON_HOST.test(pathname);
}

/**
 * Where to fetch a same-origin path (or URL) from: the asset host when `origin` is set and the
 * path is one of its, else the path as it is. `origin` is "" in dev.
 */
export function assetUrl(path: string, origin: string): string {
  if (!origin) return path;
  const url = new URL(path, "https://site.invalid");
  if (!onAssetHost(url.pathname)) return path;
  return origin + url.pathname + url.search;
}

/** The same-origin path an asset host URL stands for (Background Fetch hands back the URL it fetched); other URLs as they are. */
export function sitePath(url: string, origin: string): string {
  if (!origin || !url.startsWith(origin + "/")) return url;
  return url.slice(origin.length);
}
