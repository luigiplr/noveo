// Which stored files of static sites nothing needs any more: the decisions of ./sweep.ts, pure, so
// scripts/sites-unused.test.mjs loads this file as is.
//
// What's kept:
//   manifests  a site's newest KEEP_VERSIONS (the most Publish's history lists for Roll back,
//              src/deploy/sites.ts HISTORY_MAX), and any version some site serves now (a promote
//              points one site at another's version). A site that's gone (deleted, or expired)
//              keeps only versions another site serves.
//   blobs      every file a kept manifest names, and any file uploaded in the last BLOB_GRACE_MS:
//              files go up before the manifest that names them (src/deploy/noveo.ts).

/** Static versions kept per site for Roll back: Publish's history keeps 10 deploys (src/deploy/sites.ts HISTORY_MAX). */
export const KEEP_VERSIONS = 10;
/** A file uploaded this recently stays, named or not: a publish uploads its files first, then sends the manifest. */
export const BLOB_GRACE_MS = 24 * 60 * 60 * 1000;

/** `manifests/<name>/<version>.json` to its parts, or null for any other key. */
export function parseManifestKey(key: string): { name: string; version: string } | null {
  const [, name, version] = /^manifests\/([a-z0-9-]+)\/([0-9a-z]+-[0-9a-f]{8})\.json$/.exec(key) ?? [];
  return name && version ? { name, version } : null;
}

/** When a version was made: its id starts with Date.now() in base 36 (worker/sites/api.ts `version`). */
export const versionTime = (version: string) => parseInt(version.split("-")[0] ?? "", 36) || 0;

/**
 * One site's versions, split into kept and unused. `exists`: the site still has its D1 row.
 * `served`: versions that some site's pointer serves now (from any site's D1 "version").
 */
export function splitVersions(versions: string[], opts: { exists: boolean; served: ReadonlySet<string>; keep?: number }): { keep: string[]; drop: string[] } {
  const newest = opts.exists ? [...versions].sort((a, b) => versionTime(b) - versionTime(a) || (a < b ? 1 : -1)).slice(0, opts.keep ?? KEEP_VERSIONS) : [];
  const kept = new Set(newest);
  for (const v of versions) if (opts.served.has(v)) kept.add(v);
  return { keep: versions.filter((v) => kept.has(v)), drop: versions.filter((v) => !kept.has(v)) };
}

/** Blob keys to delete: no kept manifest names them, and they were uploaded before `cutoff` (the sweep's start less BLOB_GRACE_MS). */
export function unusedBlobs(blobs: { key: string; uploaded: number }[], named: ReadonlySet<string>, cutoff: number): string[] {
  return blobs.filter((b) => b.uploaded < cutoff && !named.has(b.key.slice("blobs/".length))).map((b) => b.key);
}
