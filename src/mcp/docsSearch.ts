// search_docs: the Next.js App Router, React, shadcn/ui, Radix, Drizzle, Supabase and Tailwind CSS v4 docs, offline.
// docs-index.json (built by scripts/build-docs-index.mjs) is a static asset of this site; the
// first search downloads it (about 2 MB compressed) and indexes it with Orama in the tab.
import indexUrl from "./docs-index.json?url";

type Section = { source: string; title: string; heading: string; url: string; text: string; keywords: string };
type Index = { built: string; versions: Record<string, string>; licenses: Record<string, string>; docs: Section[] };

export const DOC_SOURCES = ["nextjs", "react", "shadcn", "radix", "drizzle", "supabase", "tailwind"] as const;
const LABEL: Record<string, string> = { nextjs: "Next.js", react: "React", shadcn: "shadcn/ui", radix: "Radix", drizzle: "Drizzle", supabase: "Supabase", tailwind: "Tailwind v4" };

let ready: Promise<{ db: any; search: typeof import("@orama/orama").search; index: Index }> | undefined;

function load() {
  return (ready ??= (async () => {
    const [{ create, insertMultiple, search }, res] = await Promise.all([import("@orama/orama"), fetch(indexUrl)]);
    if (!res.ok) throw new Error(`the docs index did not load (${res.status})`);
    const index = (await res.json()) as Index;
    const db = create({
      schema: { source: "enum", title: "string", heading: "string", text: "string", keywords: "string" } as const,
      components: { tokenizer: { stemming: true, language: "english" } },
    });
    // The library's name is a word to match too ("tailwind container queries").
    await insertMultiple(db, index.docs.map((d) => ({ ...d, keywords: `${LABEL[d.source]} ${d.keywords}` })) as any[], 1000);
    return { db, search, index };
  })().catch((err) => { ready = undefined; throw err; }));
}

/** The best-matching sections, for web_search's merged results. */
export async function docsHits(query: string, limit: number): Promise<Array<{ title: string; url: string; snippet: string; library: string }>> {
  const { hits } = await find(query, undefined, limit);
  return hits.map((d) => ({ title: `${d.title}${d.heading ? ` › ${d.heading}` : ""}`, url: d.url, snippet: d.text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim().slice(0, 220), library: LABEL[d.source] }));
}

async function find(query: string, source: string | undefined, limit: number) {
  const { db, search, index } = await load();
  const r: any = await search(db, {
    term: query,
    properties: ["title", "heading", "text", "keywords"],
    // A page's title repeats on all its sections, so the section's own heading counts most.
    boost: { title: 1.5, heading: 3, keywords: 2 },
    tolerance: 0, // typo tolerance turns "v4" into "h4"
    limit: 60,
    ...(source ? { where: { source: { eq: source } } } : {}),
  });
  // Orama matches words by prefix ("type" finds "Typeset"), so rank the candidates again by
  // how many of the query's words each has whole, in its heading and title above its text.
  const words = [...new Set(query.toLowerCase().split(/[^\w@/.-]+/).map((w) => w.replace(/^\W+|\W+$/g, "")).filter((w) => w.length > 1))];
  const has = (t: string, w: string) => new RegExp(`(^|[^\\w])${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([^\\w]|$)`, "i").test(t);
  const rank = (d: Section) => words.reduce((n, w) => n + (has(`${d.title} ${d.heading}`, w) ? 3 : has(`${d.text} ${d.keywords}`, w) ? 1 : 0), 0);
  const hits: Section[] = r.hits
    .map((h: any, i: number) => ({ d: h.document as Section, k: rank(h.document), i }))
    .sort((a: any, b: any) => b.k - a.k || a.i - b.i)
    .slice(0, limit)
    .map((x: any) => x.d as Section);
  return { hits, index };
}

export async function searchDocs(query: string, source?: string, limit = 5): Promise<string> {
  query = query.trim();
  if (!query) throw new Error("query is empty");
  if (source && !DOC_SOURCES.includes(source as any)) throw new Error(`source must be one of ${DOC_SOURCES.join(", ")}`);
  limit = Math.max(1, Math.min(10, Math.round(limit) || 5));
  const { hits, index } = await find(query, source, limit);
  if (!hits.length) return `No docs sections match "${query}"${source ? ` in ${LABEL[source]}` : ""}. Try other words, or web_search.`;
  const used = new Set<string>();
  const out = hits.map((d, i) => {
    used.add(d.source);
    const head = `${i + 1}. [${LABEL[d.source]}] ${d.title}${d.heading ? ` › ${d.heading}` : ""}\n   ${d.url}`;
    if (!d.text) return `${head}\n   (${d.source === "tailwind" ? "text not bundled" : "no text in this section"}: web_fetch the url to read it)`;
    const room = i < 2 ? 2500 : 500;
    const body = d.text.length > room ? `${d.text.slice(0, room)}\n…(web_fetch the url for the rest)` : d.text;
    return `${head}\n\n${body}`;
  });
  const notes = [...used].map((s) => `${LABEL[s]}: ${index.licenses[s]} (${index.versions[s]})`);
  return `${out.join("\n\n---\n\n")}\n\nSources, as of ${index.built}: ${notes.join("; ")}`;
}
