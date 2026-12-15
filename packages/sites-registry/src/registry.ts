// What both Workers agree on: the KV pointer for a site, the static manifest, the name rules.
// The noveo.dev Worker writes them (./api.ts); the dispatch Worker on *.noveo.site reads them
// (apps/sites/worker.ts).

/**
 * KV `site:<name>`: what name.noveo.site serves now. `badge`: a free site, whose pages get a small
 * "Made with Noveo" link (apps/sites/worker.ts). It's set at publish time, so a site keeps the
 * plan it was published under until it's published again.
 */
export type SitePointer =
  | { kind: "static"; version: string; manifest: string; badge?: boolean }
  | { kind: "worker"; version: string; script: string; badge?: boolean };

/** A static version (R2 `manifests/<name>/<version>.json`): each path's content hash. Files live once, at `blobs/<hash>`. */
export type StaticManifest = { files: Record<string, { hash: string; size: number; type: string }> };

export const siteKey = (name: string) => `site:${name}`;
export const blobKey = (hash: string) => `blobs/${hash}`;
export const manifestKey = (name: string, version: string) => `manifests/${name}/${version}.json`;
/** A site's Worker in the dispatch namespace. */
export const scriptName = (name: string) => `site-${name}`;

const RESERVED = new Set([
  "www", "api", "app", "admin", "root", "mail", "email", "smtp", "ftp", "ns1", "ns2", "status", "docs", "help", "support",
  "blog", "dashboard", "account", "accounts", "billing", "login", "signin", "signup", "auth", "oauth", "static", "cdn",
  "assets", "noveo", "void", "v0id", "security", "abuse", "test", "staging", "dev", "preview",
]);

/** A site name: 3 to 40 of a-z, 0-9 and inner hyphens, and not one of ours. Null when it's fine. */
export function nameProblem(name: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(name)) return "Use 3 to 40 lowercase letters, digits or hyphens.";
  if (name.includes("--")) return "Use single hyphens.";
  if (RESERVED.has(name)) return "That name is taken.";
  return null;
}

export const HEX64 = /^[0-9a-f]{64}$/;
