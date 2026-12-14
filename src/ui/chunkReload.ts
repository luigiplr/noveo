// A page that broke because one of its script chunks didn't load: a deploy's new files can take
// a few minutes to reach every edge (scripts/deploy.mjs waits for them, but only from one place),
// and a tab opened before a deploy asks for chunks that may be gone. Reloading fixes both, so the
// error pages reload once instead of showing the error; at most once a minute, so a chunk that
// stays missing still ends on the error page.

/** The browsers' words for a module script that didn't load. */
export const MISSING_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

const KEY = "noveo.chunkReload";

/** Reloads the page if `e` is a chunk that didn't load and it hasn't just been tried; says whether it did. */
export function reloadForMissingChunk(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String((e as { message?: unknown } | null)?.message ?? e ?? "");
  if (!MISSING_CHUNK.test(text)) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false; // no storage, no way to stop a loop: show the error page
  }
  location.reload();
  return true;
}
