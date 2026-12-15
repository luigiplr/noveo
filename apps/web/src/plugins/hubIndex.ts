// The package hub's index: what the scheduled indexer (worker/hub/indexer.ts) writes to R2
// every 30 minutes from npm (keyword noveo-package) and GitHub (topic noveo-package), and what
// the tab and the public /packages pages read. Listings are made by their authors and not
// reviewed by Noveo; the curated featured.json marks the reviewed ones.
//
// Searching, filtering, sorting and paging run here over the whole index (a few thousand
// entries at most), so the tab never asks npm's search itself. No browser-only APIs.
import { LEGACY_KINDS, PART_KINDS, withPartKinds, type PartKind } from "./manifest";

/** Where the index is served from (an R2 bucket on its own host; infra/hub.tf). */
export const HUB = "https://hub.noveo.dev";

export type IndexEntry = {
  /** The package's id: its source without the pin (npm:noveo-fly, git:github.com/o/r/sub). */
  id: string;
  /** The pinned source the indexer checked (npm:noveo-fly@1.2.0, git:github.com/o/r@<sha>/sub). */
  source: string;
  name: string;
  displayName?: string;
  description: string;
  author?: string;
  version: string;
  license?: string;
  keywords: string[];
  categories: string[];
  /** Parts per kind, and the kinds it has. */
  parts: Record<PartKind, number>;
  types: PartKind[];
  /** Template folders, for the /templates landing pages. */
  templates: Array<{ slug: string; path: string; name: string; description: string }>;
  permissions: string[];
  net: string[];
  /** GitHub stars, for a git source (from the search result). */
  stars?: number;
  /** npm downloads over the last month (0 for a git source). */
  downloads: number;
  /** When this version or commit was published (ISO). */
  published: string;
  image?: string;
  video?: string;
  homepage?: string;
  repository?: string;
  /** In featured.json: someone at Noveo read this version. */
  reviewed: boolean;
  compatible: boolean;
};

export type IndexMeta = { generated: string; total: number; pages: number; pageSize: number };
export type IndexPage = { page: number; entries: IndexEntry[] };

export const SORTS = ["downloads", "recent", "az"] as const;
type Sort = (typeof SORTS)[number];
export type Query = { q?: string; type?: PartKind; sort?: Sort; page?: number; perPage?: number };

/** Search (name, description, author, keywords), filter by part type, sort and page. */
export function queryIndex(all: IndexEntry[], query: Query = {}) {
  const q = query.q?.trim().toLowerCase() ?? "";
  const words = q ? q.split(/\s+/).slice(0, 8) : [];
  let out = all.filter((e) => {
    if (query.type && !e.types.includes(query.type)) return false;
    if (!words.length) return true;
    const hay = `${e.name} ${e.displayName ?? ""} ${e.description} ${e.author ?? ""} ${e.keywords.join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const sort = query.sort ?? "downloads";
  out = [...out].sort((a, b) =>
    sort === "az" ? (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name) :
    sort === "recent" ? b.published.localeCompare(a.published) :
    b.downloads - a.downloads || b.published.localeCompare(a.published));
  const perPage = Math.min(Math.max(query.perPage ?? 24, 1), 100);
  const pages = Math.max(1, Math.ceil(out.length / perPage));
  const page = Math.min(Math.max(Math.floor(query.page ?? 1), 1), pages);
  return { entries: out.slice((page - 1) * perPage, page * perPage), total: out.length, page, pages };
}

/** The newest few, for the "Recently published" strip. */
export const recentlyPublished = (all: IndexEntry[], n = 8) => [...all].sort((a, b) => b.published.localeCompare(a.published)).slice(0, n);

/** A query from a page's URL (?q=&type=&sort=&page=), anything unknown dropped. */
export function queryFrom(params: URLSearchParams | Record<string, string | string[] | undefined>): Query {
  const get = (k: string) => {
    const v = params instanceof URLSearchParams ? params.get(k) : params[k];
    return (Array.isArray(v) ? v[0] : v) ?? undefined;
  };
  const type = get("type");
  const sort = get("sort");
  const page = Number(get("page"));
  return {
    q: get("q")?.slice(0, 100) || undefined,
    type: PART_KINDS.find((t) => t === type) ?? (type ? LEGACY_KINDS[type] : undefined),
    sort: SORTS.find((s) => s === sort),
    page: Number.isFinite(page) && page >= 1 ? page : undefined,
  };
}

/** The whole index: its meta, then every page. */
export async function loadIndex(opts: { fetch?: typeof fetch; signal?: AbortSignal; base?: string } = {}): Promise<{ meta: IndexMeta; entries: IndexEntry[] }> {
  const f = opts.fetch ?? fetch;
  const base = opts.base ?? HUB;
  const get = async <T,>(path: string): Promise<T> => {
    const res = await f(`${base}/${path}`, { signal: opts.signal });
    if (!res.ok) throw new Error(`The plugin index answered ${res.status}.`);
    return (await res.json()) as T;
  };
  const meta = await get<IndexMeta>("index/meta.json");
  const pages = await Promise.all(Array.from({ length: Math.min(meta.pages, 200) }, (_, i) => get<IndexPage>(`index/page-${i + 1}.json`)));
  return { meta, entries: pages.flatMap((p) => p.entries).map(withTodaysKinds) };
}

/** An entry an older indexer wrote (extensions, prompts, themes), with today's part kinds. */
export function withTodaysKinds(e: IndexEntry): IndexEntry {
  const parts = withPartKinds(e.parts as Record<string, number>);
  return {
    ...e,
    parts: Object.fromEntries(PART_KINDS.map((k) => [k, parts[k] ?? 0])) as Record<PartKind, number>,
    types: [...new Set((e.types as string[]).map((t) => LEGACY_KINDS[t] ?? (t as PartKind)))],
  };
}

/** The index split into pages of `pageSize`, as the indexer writes them. */
export function paginate(entries: IndexEntry[], pageSize = 200, now = new Date()): { meta: IndexMeta; pages: IndexPage[] } {
  const pages: IndexPage[] = [];
  for (let i = 0; i < entries.length || i === 0; i += pageSize) pages.push({ page: pages.length + 1, entries: entries.slice(i, i + pageSize) });
  return { meta: { generated: now.toISOString(), total: entries.length, pages: pages.length, pageSize }, pages };
}
