// web_search, from the tab with no key: the hosted search other agent harnesses use (opencode
// ships the same two), then the model provider's own search, then open sources.
//
// In order, the first that answers wins (all allow browser requests, checked 2026-12-12):
// 1. A key the user added (Settings → Web search): Exa (raises its limit) or Tavily.
// 2. Exa's hosted MCP, mcp.exa.ai: whole-web search, no key at a free rate limit.
// 3. Parallel's hosted MCP, search.parallel.ai: whole-web search, no key.
// 4. The model provider's own web search (providerSearch.ts), billed to the user's provider.
// 5. Open sources, merged: the bundled docs, Stack Overflow, GitHub repositories, npm, Wikipedia.
// Results from the bundled docs are added under any of them.
import { netFetch } from "@/net";

type Hit = { title: string; url: string; snippet: string };
const TIMEOUT_MS = 25_000;
/** Excerpts from a search service, cut to keep a result list affordable. */
const MAX_TEXT = 9000;

// --- Settings (Settings → Web search) -------------------------------------------------------

export type SearchProvider = "builtin" | "exa" | "tavily";
export type SearchSettings = { provider: SearchProvider; apiKey: string };
export const SEARCH_PROVIDERS: Array<{ id: SearchProvider; label: string; keyUrl?: string; note: string }> = [
  { id: "builtin", label: "Built in", note: "No key. Exa and Parallel's free search, your model provider's own search, and the bundled docs, GitHub, npm, Stack Overflow and Wikipedia." },
  { id: "exa", label: "Exa key", keyUrl: "https://dashboard.exa.ai/api-keys", note: "The same Exa search with your own key, for more searches." },
  { id: "tavily", label: "Tavily key", keyUrl: "https://app.tavily.com/home", note: "Tavily's search with your key." },
];
const KEY = "factory.webSearch.v1";

export function loadSearchSettings(): SearchSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as SearchSettings | null;
    if (s && SEARCH_PROVIDERS.some((p) => p.id === s.provider)) return { provider: s.provider, apiKey: String(s.apiKey ?? "") };
  } catch {}
  return { provider: "builtin", apiKey: "" };
}
export function saveSearchSettings(s: SearchSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

// --- Search ---------------------------------------------------------------------------------

export async function webSearch(query: string, limit: number): Promise<string> {
  query = query.trim();
  if (!query) throw new Error("query is empty");
  limit = Math.max(1, Math.min(20, Math.round(limit) || 8));
  const s = loadSearchSettings();
  const key = s.apiKey.trim();
  const docs = docsBlock(query);
  const failed: string[] = [];
  const attempt = async (name: string, run: () => Promise<string | null>) => {
    try {
      const out = await run();
      if (out?.trim()) return out;
    } catch (err) {
      failed.push(`${name}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160));
    }
    return null;
  };

  let body =
    (s.provider === "tavily" && key ? await attempt("Tavily", async () => list("Tavily", await tavily(query, limit, key))) : null)
    ?? (await attempt("Exa", () => exaMcp(query, limit, s.provider === "exa" ? key : "")))
    ?? (await attempt("Parallel", () => parallelMcp(query, limit)))
    ?? (await attempt("provider", async () => {
      const { providerSearch } = await import("./providerSearch");
      const r = await providerSearch(query, limit);
      return r ? list(r.label, r.hits) : null;
    }))
    ?? (await attempt("open sources", () => openSources(query, limit)));
  if (!body) body = `No results for "${query}".`;
  const more = await docs;
  const notes = failed.length ? `\n\n(Unavailable this time: ${failed.join("; ")})` : "";
  return `${body}${more}${notes}`;
}

const list = (label: string, hits: Hit[]) =>
  hits.length ? `Results from ${label}:\n\n` + hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}${h.snippet ? `\n   ${h.snippet}` : ""}`).join("\n\n") : "";

async function docsBlock(query: string): Promise<string> {
  try {
    const { docsHits } = await import("./docsSearch");
    const hits = await docsHits(query, 3);
    return hits.length ? `\n\nAlso in the bundled docs (search_docs for more):\n` + hits.map((h) => `- [${h.library}] ${h.title}\n  ${h.url}`).join("\n") : "";
  } catch {
    return "";
  }
}

async function http(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await netFetch(url, { ...init, credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}${res.status === 429 ? " (rate limit)" : ""}`);
  return res;
}

/** One tools/call on a hosted MCP server over Streamable HTTP (no session: both accept that). */
async function mcpCall(url: string, tool: string, args: unknown, headers: Record<string, string> = {}): Promise<string> {
  const res = await http(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  const raw = await res.text();
  // A JSON answer, or a server-sent event stream whose data lines carry it.
  const json = raw.trimStart().startsWith("{") ? raw : raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop() ?? "";
  const msg = JSON.parse(json);
  if (msg.error) throw new Error(msg.error.message ?? "error");
  const text = (msg.result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
  if (msg.result?.isError) throw new Error(text.slice(0, 120) || "error");
  return text;
}

const cut = (t: string) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n…(cut; web_fetch a URL above for the whole page)` : t);

// https://docs.exa.ai/reference/exa-mcp: "No API key is needed to try search and fetch, at a free rate limit."
async function exaMcp(q: string, n: number, key: string): Promise<string | null> {
  const text = await mcpCall("https://mcp.exa.ai/mcp", "web_search_exa", { query: q, numResults: n }, key ? { "x-api-key": key } : {});
  return text.trim() ? `Results from Exa:\n\n${cut(text)}` : null;
}

// https://search.parallel.ai/mcp: Parallel's free search MCP (opencode uses it with no key).
async function parallelMcp(q: string, n: number): Promise<string | null> {
  const text = await mcpCall("https://search.parallel.ai/mcp", "web_search", { objective: q, search_queries: [q] });
  const j = JSON.parse(text);
  const hits: Hit[] = (j.results ?? []).slice(0, n).map((r: any) => ({ title: r.title ?? r.url, url: r.url, snippet: (r.excerpts ?? []).join(" … ").replace(/\s+/g, " ").slice(0, 700) }));
  return hits.length ? cut(list("Parallel", hits)) : null;
}

// https://docs.tavily.com/documentation/api-reference/endpoint/search
async function tavily(q: string, n: number, key: string): Promise<Hit[]> {
  const j = await (await http("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query: q, max_results: n }),
  })).json();
  return (j.results ?? []).map((r: any) => ({ title: r.title ?? r.url, url: r.url, snippet: strip(r.content ?? "").slice(0, 400) }));
}

// --- Open sources, merged -------------------------------------------------------------------

const strip = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&hellip;/g, "…").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

async function openSources(q: string, n: number): Promise<string | null> {
  const enc = encodeURIComponent(q);
  const gh = await import("@/github").then((m) => m.loadGithub()).catch(() => null);
  const sources: Array<[string, () => Promise<Hit[]>]> = [
    // https://api.stackexchange.com/docs/excerpt-search (no key, a daily quota per network)
    ["Stack Overflow", async () => (await (await http(`https://api.stackexchange.com/2.3/search/excerpts?order=desc&sort=relevance&site=stackoverflow&pagesize=4&q=${enc}`)).json()).items?.map((r: any) => ({
      title: strip(r.title ?? ""), url: r.item_type === "answer" ? `https://stackoverflow.com/a/${r.answer_id}` : `https://stackoverflow.com/q/${r.question_id}`, snippet: strip(r.excerpt ?? "").slice(0, 240),
    })) ?? []],
    ["GitHub", async () => (await (await http(`https://api.github.com/search/repositories?per_page=3&q=${enc}`, gh?.token ? { headers: { authorization: `Bearer ${gh.token}` } } : {})).json()).items?.map((r: any) => ({
      title: `${r.full_name} (★ ${r.stargazers_count})`, url: r.html_url, snippet: r.description ?? "",
    })) ?? []],
    ["npm", async () => (await (await http(`https://registry.npmjs.org/-/v1/search?size=3&text=${enc}`)).json()).objects?.map((o: any) => ({
      title: `${o.package.name}@${o.package.version}`, url: o.package.links?.npm ?? `https://www.npmjs.com/package/${o.package.name}`, snippet: o.package.description ?? "",
    })) ?? []],
    ["Wikipedia", async () => (await (await http(`https://en.wikipedia.org/w/rest.php/v1/search/page?limit=2&q=${enc}`)).json()).pages?.map((p: any) => ({
      title: p.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.key)}`, snippet: strip(p.excerpt ?? p.description ?? ""),
    })) ?? []],
  ];
  const got = await Promise.all(sources.map(async ([name, run]) => [name, await run().catch(() => [] as Hit[])] as const));
  const blocks = got.filter(([, hits]) => hits.length).map(([name, hits]) => list(name, hits.slice(0, n)));
  return blocks.length ? `Exa and Parallel were unavailable, so these come from open sources (not a whole-web search).\n\n${blocks.join("\n\n")}` : null;
}
