// This browser's storage for the site: what can go when it runs out. The projects are never
// touched here: their saved files (OPFS v0id-projects, src/projects.ts), their list and chats
// (IndexedDB), and Linux's disk overlays (IndexedDB). What can go is what
// comes back by itself: the tab's memory snapshot (OPFS; the next visit boots cold and takes
// a new one), Linux images kept for other bakes, and caches this build no longer uses
// (Cache Storage; fetched again when needed).

/** The caches the current Service Worker uses (sw/disk-sw.js, sw/images-sw.js, sw/shell-sw.js, sw/harness-sw.js). Downloaded CLIs (harness-v1) stay: freeing space never costs a reinstall download. */
const CURRENT_CACHES = new Set(["linux-disk-v2", "linux-images-v1", "large-files-v1", "app-shell-v1", "share-inbox-v1", "harness-v1"]);
/** Big Wasm kept by URL (sw/images-sw.js): fetched again the next time it's needed. */
const REFETCHED = new Set(["linux-images-v1", "large-files-v1"]);

const isQuota = (e: unknown) => e instanceof DOMException && (e.name === "QuotaExceededError" || /quota/i.test(e.message));
export { isQuota as isQuotaError };

let freeing: Promise<number> | null = null;
/**
 * Frees what can be fetched or made again; resolves with the bytes freed (an estimate).
 * `log` gets one line. Runs once at a time.
 */
export function freeSpace(log: (line: string) => void = () => {}): Promise<number> {
  return (freeing ??= (async () => {
    const before = (await navigator.storage?.estimate?.().catch(() => null))?.usage ?? 0;
    // Snapshots: every one (the keeper takes a fresh one once there is room).
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry("v0id-snapshots", { recursive: true });
    } catch {}
    // Caches of older builds, and the big Wasm kept by URL (fetched again when it's next needed).
    try {
      for (const name of await caches.keys()) if (!CURRENT_CACHES.has(name) || REFETCHED.has(name)) await caches.delete(name);
    } catch {}
    // Other bakes' disk pieces: the Service Worker keeps only the current one's.
    try {
      const m = await fetch("/unk/disk.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null);
      if (m?.data) navigator.serviceWorker?.controller?.postMessage({ type: "disk-version", data: m.data });
    } catch {}
    const after = (await navigator.storage?.estimate?.().catch(() => null))?.usage ?? before;
    const freed = Math.max(0, before - after);
    log(`storage: made room (${(freed / 2 ** 20).toFixed(0)} MiB freed)`);
    return freed;
  })().finally(() => { freeing = null; }));
}

/**
 * Once per boot: asks the browser to keep this site's storage (so it isn't evicted under
 * pressure, which would lose the projects), and makes room early when over 85% is used.
 */
export async function checkSpace(log: (line: string) => void = () => {}) {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (!est?.quota || !est.usage) return;
  const used = est.usage / est.quota;
  if (used > 0.85) {
    log(`storage: ${(used * 100).toFixed(0)}% of ${(est.quota / 2 ** 30).toFixed(1)} GiB used`);
    await freeSpace(log);
  }
}
