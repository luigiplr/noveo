// How the Publish button words a site's state: whether its files changed since its last deploy,
// and the time since. Import-free (types only), so it loads with the button and runs under
// `node --test`. What a click does is ./sites.ts publishPlan.
import type { DeployRecord } from "./types";

/**
 * Whether the files differ from the last publish. `now` is the current deploy key, undefined
 * when it can't be told (Linux not up): then a change is only assumed when an edit was seen.
 */
export function changedSince(last: DeployRecord | undefined, now: string | undefined, editedSince: boolean): boolean {
  if (!last) return false;
  if (now && last.hash) return now !== last.hash;
  return editedSince;
}

/** "just now", "2 min ago", "3 h ago", "4 d ago". */
export function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
