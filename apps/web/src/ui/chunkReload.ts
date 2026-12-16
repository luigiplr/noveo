// A page that broke because one of its script chunks didn't load. Right after a deploy the new
// version takes a minute or so to reach every edge (scripts/deploy.mjs and worker/siteFiles.ts
// cover most of that), and a tab opened before a deploy asks for chunks that may be gone. A reload
// fixes both, so the error pages reload instead of showing the error: at once, then after a few
// seconds, then longer, a few times within a few minutes. A chunk that stays missing past that
// still ends on the error page.

/** The browsers' words for a module script that didn't load. */
export const MISSING_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

const KEY = "noveo.chunkReload";
/** How long to wait before each reload of one run of failures. */
const DELAYS = [0, 3_000, 10_000, 30_000];
/** Failures this far apart are separate runs, each with its own reloads. */
const WINDOW = 3 * 60_000;

/** Whether `e` is a chunk that didn't load. */
export function isMissingChunk(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String((e as { message?: unknown } | null)?.message ?? e ?? "");
  return MISSING_CHUNK.test(text);
}

/**
 * Reloads the page soon if `e` is a chunk that didn't load and reloads are left for this run of
 * failures; says whether one is coming.
 */
export function reloadForMissingChunk(e: unknown): boolean {
  if (!isMissingChunk(e)) return false;
  let run: { first: number; n: number };
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { first?: unknown; n?: unknown } | null;
    run = typeof kept?.first === "number" && typeof kept.n === "number" && Date.now() - kept.first < WINDOW ? { first: kept.first, n: kept.n } : { first: Date.now(), n: 0 };
    const delay = DELAYS[run.n];
    if (delay === undefined) return false;
    sessionStorage.setItem(KEY, JSON.stringify({ first: run.first, n: run.n + 1 }));
    setTimeout(() => location.reload(), delay);
    return true;
  } catch {
    return false; // no storage, no way to stop a loop: show the error page
  }
}
