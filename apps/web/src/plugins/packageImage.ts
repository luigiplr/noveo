// A package's picture as an address, for the hub's pages and the app's template picker alike.
import type { IndexEntry } from "./hubIndex";
import { parseSource } from "./source";

/**
 * The manifest names a file inside the package, so it's read from jsDelivr at the exact version
 * or commit the source pins, never a moving tag.
 */
export function imageUrl(e: Pick<IndexEntry, "image" | "source">): string | undefined {
  if (!e.image) return undefined;
  if (e.image.startsWith("https://")) return e.image;
  const s = parseSource(e.source);
  const path = e.image.replace(/^\.?\//, "");
  if (!s) return undefined;
  if (s.kind === "npm") return s.version ? `https://cdn.jsdelivr.net/npm/${s.name}@${s.version}/${path}` : undefined;
  return s.ref ? `https://cdn.jsdelivr.net/gh/${s.owner}/${s.repo}@${s.ref}${s.subdir ? `/${s.subdir}` : ""}/${path}` : undefined;
}
