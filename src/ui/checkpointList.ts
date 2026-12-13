// The History panel's checkpoints, as data: what each one says about a turn that changed files,
// and how the list stays small. The files themselves are the project's git commits
// (src/gitHistory.ts); a checkpoint only adds what git does not keep: the prompt as a title
// and a thumbnail of the preview. No browser APIs here, so scripts/checkpoints.test.mjs runs it.

export type Checkpoint = {
  /** The commit that holds the files. */
  sha: string;
  /** The user's prompt, short. */
  title: string;
  /** When the turn ended (ms). */
  at: number;
  files: number;
  added: number;
  removed: number;
  /** A JPEG data URL about 320 px wide, when one could be taken. */
  thumb?: string;
};

/** At most this many checkpoints per project, and this many bytes of thumbnails. */
export const MAX_CHECKPOINTS = 200;
export const MAX_THUMB_BYTES = 4_000_000;

/** A prompt as a one-line title of at most `n` characters, cut at a word. */
export function titleOf(prompt: string, n = 60): string {
  const t = prompt.replace(/[`*_#>]/g, "").replace(/\s+/g, " ").trim();
  if (!t) return "Changes";
  return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";
}

/**
 * The list with `c` added (newest first; one entry per commit), pruned: the oldest go past
 * `max`, and past `thumbBytes` the oldest lose their thumbnail first.
 */
export function addCheckpoint(list: Checkpoint[], c: Checkpoint, max = MAX_CHECKPOINTS, thumbBytes = MAX_THUMB_BYTES): Checkpoint[] {
  const next = [c, ...list.filter((x) => x.sha !== c.sha)].sort((a, b) => b.at - a.at).slice(0, max);
  let bytes = 0;
  return next.map((x) => {
    if (!x.thumb) return x;
    bytes += x.thumb.length;
    if (bytes <= thumbBytes) return x;
    const { thumb: _, ...rest } = x;
    return rest;
  });
}

/** "just now", "5 min ago", "yesterday", "3 days ago". */
export function ago(at: number, now = Date.now()): string {
  const s = Math.round((at - now) / 1000);
  if (s > -45) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2629800], ["year", 31557600]];
  let unit: Intl.RelativeTimeFormatUnit = "minute", size = 60;
  for (const [u, n] of steps) if (-s >= n) [unit, size] = [u, n];
  return rtf.format(Math.round(s / size), unit);
}
