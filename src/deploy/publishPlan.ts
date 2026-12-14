// What the top bar's Publish button does on a click, and how it words the time since.
// Import-free (types only), so it loads with the button and runs under `node --test`.
import type { DeployRecord, ProjectDeployPrefs, ProviderId } from "./types";

/**
 * The built-in hosts that serve the app at a link. The .zip download is a deploy target, not a
 * host. The app passes the registry's hosts (./targets hostIds), extensions' included.
 */
export const HOSTS: readonly ProviderId[] = ["noveo", "vercel", "cloudflare", "railway"];

export type PublishPlan =
  /** Nothing published yet, or its host needs setting up again: open the host picker. */
  | { kind: "pick" }
  /** Published before: the card, and an update to the same place. */
  | { kind: "update"; provider: ProviderId; name: string; last: DeployRecord };

/**
 * `connected`: whether a token for the provider is saved. `reachable`: whether the browser can
 * call it (false only for a CORS-blocked host with no extension or Relay).
 */
export function publishPlan(prefs: ProjectDeployPrefs | null, connected: (p: ProviderId) => boolean, reachable: (p: ProviderId) => boolean = () => true, hosts: readonly ProviderId[] = HOSTS): PublishPlan {
  const p = prefs?.target;
  if (!prefs || !p || !hosts.includes(p)) return { kind: "pick" };
  const last = prefs.last[p];
  if (!last || !connected(p) || !reachable(p)) return { kind: "pick" };
  return { kind: "update", provider: p, name: prefs.names[p] ?? last.url.replace(/^https:\/\//, "").split(".")[0], last };
}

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
