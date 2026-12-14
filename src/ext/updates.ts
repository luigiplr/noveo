// Updates are explicit: the hub index says a newer pin exists, and the person asks for it.
// Fetching it goes through prepareInstall (pinned, checked against npm's integrity or the
// commit's tree), then the store moves the pin, or keeps the new one pending when it asks for
// more than was granted (./store update). Until that's approved the installed version runs.
import compare from "semver/functions/compare.js";
import valid from "semver/functions/valid.js";
import type { IndexEntry } from "./hubIndex";
import type { InstalledPackage } from "./store";

/** The newer listing for an installed package, if the index has one this Noveo runs. */
export function newerListing(e: InstalledPackage, index: IndexEntry[] | null): IndexEntry | null {
  const listed = index?.find((x) => x.id === e.id);
  if (!listed || !listed.compatible || listed.source === e.source || e.pending?.source === listed.source) return null;
  // A git source moves with its default branch: any other commit is newer.
  if (e.id.startsWith("git:")) return listed;
  return valid(listed.version) && valid(e.version) && compare(listed.version, e.version) > 0 ? listed : null;
}

/** Fetches the newest compatible pin and applies it; "needs-grant" when it asks for more. */
export async function runUpdate(id: string): Promise<"updated" | "needs-grant"> {
  const [{ prepareInstall }, { extensionStore }, { netFetch }] = await Promise.all([import("./install"), import("./store"), import("@/net")]);
  const prepared = await prepareInstall(id, { fetch: netFetch });
  if (!prepared.compatible) throw new Error(`The newest ${prepared.name} needs a newer Noveo.`);
  return (await extensionStore()).update(prepared);
}
