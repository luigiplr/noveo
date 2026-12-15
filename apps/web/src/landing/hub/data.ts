// The public package pages' data: the hub index (src/plugins/hubIndex.ts), read on the server
// (at build for the prerendered pages, then in the Worker with the page's revalidate). An
// index that can't be read reads as empty, so a page still renders.
import { HUB, loadIndex, type IndexEntry } from "@/plugins/hubIndex";
import { parseSource } from "@/plugins/source";

let cached: { at: number; entries: IndexEntry[] } | null = null;
const FRESH_MS = 5 * 60_000;

export async function hubEntries(): Promise<IndexEntry[]> {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.entries;
  try {
    // A hub that is down or not set up yet must not stall a build or a render.
    const { entries } = await loadIndex({ base: HUB, signal: AbortSignal.timeout(8000) });
    cached = { at: Date.now(), entries };
    return entries;
  } catch (e) {
    console.warn("[hub] the index didn't load:", (e as Error).message);
    return cached?.entries ?? [];
  }
}

/** /packages/npm/@acme/kit → npm:@acme/kit; /packages/git/github.com/o/r/sub → git:github.com/o/r/sub. */
export function idFromSegments(segments: string[]): string | null {
  const [kind, ...rest] = segments.map((s) => decodeURIComponent(s));
  if (!rest.length) return null;
  const id = kind === "npm" ? `npm:${rest.join("/")}` : kind === "git" ? `git:${rest.join("/")}` : null;
  return id && parseSource(id) ? id : null;
}

export const segmentsOf = (id: string) => id.replace(/^npm:/, "npm/").replace(/^git:/, "git/").split("/");

export async function entryById(id: string) {
  return (await hubEntries()).find((e) => e.id === id) ?? null;
}

export async function templateBySlug(slug: string) {
  for (const e of await hubEntries()) {
    const t = e.templates.find((x) => x.slug === slug);
    if (t) return { entry: e, template: t };
  }
  return null;
}

/** Where to report a listing: a GitHub issue with the package filled in. */
export const reportUrl = (e: Pick<IndexEntry, "id" | "source">) =>
  `https://github.com/luigiplr/noveo/issues/new?template=package-report.yml&title=${encodeURIComponent(`Report: ${e.id}`)}&package=${encodeURIComponent(e.source)}`;
