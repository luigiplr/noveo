// search_docs: framework and library docs, searched in the tab. Each source is a gzipped file on
// docs.noveo.dev (scripts/build-docs-index.mjs, infra/docs.tf), named by its content's hash and
// cached at the edge for a year; the app bundles only docs-manifest.json, which names them. A
// search loads the sources the open project's kind uses (src/targets.ts `docs`), or the one it
// names, unzips them with DecompressionStream and indexes them with Orama. Nothing about the
// query leaves the tab: the only requests are for those static files.
import manifest from "./docs-manifest.json";
import { DEFAULT_DOCS, targetOf } from "@/targets";

type Section = { source: string; title: string; heading: string; url: string; text: string; keywords: string };
type SourceFile = { source: string; version: string; license: string; docs: Section[] };
type SourceMeta = { label: string; file: string; version: string; license: string; sections: number; bytes: number };

const SOURCES = manifest.sources as Record<string, SourceMeta>;
const DOC_SOURCES = Object.keys(SOURCES);
const label = (id: string) => SOURCES[id]?.label ?? id;

const SCHEMA = { source: "enum", title: "string", heading: "string", text: "string", keywords: "string" } as const;
type DB = import("@orama/orama").Orama<typeof SCHEMA>;
type Orama = typeof import("@orama/orama");

let engine: Promise<{ db: DB; orama: Orama }> | undefined;
const loaded = new Map<string, Promise<void>>();

/** The sources a search without one looks in: the open project's kind's (factory.ts sets it). */
let preferred: readonly string[] = DEFAULT_DOCS;
export function setDocsKind(kind: string | undefined) { preferred = targetOf(kind).docs; }

function db() {
  return (engine ??= import("@orama/orama").then((orama) => ({
    orama,
    db: orama.create({ schema: SCHEMA, components: { tokenizer: { stemming: true, language: "english" } } }) as DB,
  })));
}

/** Fetches, unzips and indexes one source, once. */
function load(id: string): Promise<void> {
  let p = loaded.get(id);
  if (!p) {
    p = (async () => {
      const meta = SOURCES[id];
      if (!meta) throw new Error(`there are no ${id} docs`);
      const [{ db: d, orama }, res] = await Promise.all([db(), fetch(manifest.base + meta.file)]);
      if (!res.ok || !res.body) throw new Error(`the ${meta.label} docs did not load (${res.status})`);
      const file = (await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json()) as SourceFile;
      // The library's name is a word to match too ("tailwind container queries").
      await orama.insertMultiple(d, file.docs.map((s) => ({ ...s, keywords: `${meta.label} ${s.keywords}` })), 1000);
    })();
    p.catch(() => loaded.delete(id)); // a failed load is tried again next time
    loaded.set(id, p);
  }
  return p;
}

/** The best-matching sections, for web_search's merged results. */
export async function docsHits(query: string, limit: number): Promise<Array<{ title: string; url: string; snippet: string; library: string }>> {
  if (!preferred.length) return [];
  const hits = await find(query, undefined, limit);
  return hits.map((d) => ({ title: `${d.title}${d.heading ? ` › ${d.heading}` : ""}`, url: d.url, snippet: d.text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim().slice(0, 220), library: label(d.source) }));
}

async function find(query: string, source: string | undefined, limit: number): Promise<Section[]> {
  const ids = source ? [source] : [...preferred];
  await Promise.all(ids.map(load));
  const { db: d, orama } = await db();
  const r = await orama.search<DB, Section>(d, {
    term: query,
    properties: ["title", "heading", "text", "keywords"],
    // A page's title repeats on all its sections, so the section's own heading counts most.
    boost: { title: 1.5, heading: 3, keywords: 2 },
    tolerance: 0, // typo tolerance turns "v4" into "h4"
    limit: 60,
    where: { source: { in: ids } },
  });
  // Orama matches words by prefix ("type" finds "Typeset"), so rank the candidates again by
  // how many of the query's words each has whole, in its heading and title above its text.
  const words = [...new Set(query.toLowerCase().split(/[^\w@/.-]+/).map((w) => w.replace(/^\W+|\W+$/g, "")).filter((w) => w.length > 1))];
  const has = (t: string, w: string) => new RegExp(`(^|[^\\w])${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([^\\w]|$)`, "i").test(t);
  const rank = (d: Section) => words.reduce((n, w) => n + (has(`${d.title} ${d.heading}`, w) ? 3 : has(`${d.text} ${d.keywords}`, w) ? 1 : 0), 0);
  return r.hits
    .map((h, i) => ({ d: h.document, k: rank(h.document), i }))
    .sort((a, b) => b.k - a.k || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.d);
}

export async function searchDocs(query: string, source?: string, limit = 5): Promise<string> {
  query = query.trim();
  if (!query) throw new Error("query is empty");
  if (source && !DOC_SOURCES.includes(source)) throw new Error(`source must be one of ${DOC_SOURCES.join(", ")}`);
  if (!source && !preferred.length) return `No docs are indexed for this kind of project. Name a source (${DOC_SOURCES.join(", ")}), read the project's guide, or web_search.`;
  limit = Math.max(1, Math.min(10, Math.round(limit) || 5));
  const hits = await find(query, source, limit);
  if (!hits.length) return `No docs sections match "${query}"${source ? ` in ${label(source)}` : ""}. Try other words, another source, or web_search.`;
  const used = new Set<string>();
  const out = hits.map((d, i) => {
    used.add(d.source);
    const head = `${i + 1}. [${label(d.source)}] ${d.title}${d.heading ? ` › ${d.heading}` : ""}\n   ${d.url}`;
    if (!d.text) return `${head}\n   (${d.source === "tailwind" ? "text not bundled" : "no text in this section"}: web_fetch the url to read it)`;
    const room = i < 2 ? 2500 : 500;
    const body = d.text.length > room ? `${d.text.slice(0, room)}\n…(web_fetch the url for the rest)` : d.text;
    return `${head}\n\n${body}`;
  });
  const notes = [...used].map((s) => `${label(s)}: ${SOURCES[s]!.license} (${SOURCES[s]!.version})`);
  return `${out.join("\n\n---\n\n")}\n\nSources, as of ${manifest.built}: ${notes.join("; ")}`;
}
