// The installed packages that are on, each with the parts the person left on and those parts'
// verified files (./store.ts keeps them from install). Skills, templates, prompts and themes all
// read packages through this, so a package that is off, or doesn't run on this Noveo, gives
// nothing.
import { isCompatible } from "./manifest";
import type { Parts } from "./parts";
import type { ExtensionStore, InstalledPackage } from "./store";

export type ActivePackage = { pkg: InstalledPackage; label: string; parts: Parts; files: Record<string, Uint8Array> };

export async function activePackages(store?: ExtensionStore): Promise<ActivePackage[]> {
  const s = store ?? (await (await import("./store")).extensionStore());
  const list = (await s.list()).filter((e) => e.enabled && isCompatible(e.manifest));
  return Promise.all(list.map(async (pkg) => ({
    pkg,
    label: pkg.manifest.noveo.displayName ?? pkg.name,
    parts: s.activeParts(pkg),
    files: await s.files(pkg.id),
  })));
}
