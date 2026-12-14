// web_search, from the tab with no key: the hosted search other agent harnesses use (opencode
// ships the same two), then the model provider's own search, then open sources.
//
// In order, the first that answers wins (all allow browser requests, checked 2026-12-12):
// 1. The service the user chose (Settings → Web search), signed in or with a pasted key: Exa
//    (raises its limit) or Tavily. Signed in, Tavily is reached through its MCP server, which
//    blocks browser requests, so that one needs the extension or Relay (searchSignIn.ts).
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
  { id: "exa", label: "Exa", keyUrl: "https://dashboard.exa.ai/api-keys", note: "The same Exa search on your own account, for more searches." },
  { id: "tavily", label: "Tavily", keyUrl: "https://app.tavily.com/home", note: "Tavily's search on your own account." },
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

type Recency = "day" | "week" | "month" | "year";
type SearchFilters = { domains?: string[]; recency?: Recency };
type Options = SearchFilters & { limit: number; content?: (url: string) => Promise<{ id: string; title: string; text: string }> };

const host = (d: string) => d.trim().toLowerCase().replace(/^-/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
const onSite = (url: string, d: string) => { try { const h = new URL(url).hostname.replace(/^www\./, ""); return h === d || h.endsWith(`.${d}`); } catch { return false; } };

/** The filters written into the query, for services with no filter of their own (search operators most engines read). */
function withOperators(q: string, f: SearchFilters): string {
  const inc = (f.domains ?? []).filter((d) => !d.trim().startsWith("-")).map(host).filter(Boolean);
  const exc = (f.domains ?? []).filter((d) => d.trim().startsWith("-")).map(host).filter(Boolean);
  const parts = [q];
  if (inc.length) parts.push(inc.map((d) => `site:${d}`).join(" OR "));
  if (exc.length) parts.push(exc.map((d) => `-site:${d}`).join(" "));
  if (f.recency) parts.push(`(published in the past ${f.recency})`);
  return parts.join(" ");
}

/** Results outside the asked sites dropped, where a result list has its URLs. */
function filterHits(hits: Hit[], f: SearchFilters): Hit[] {
  const inc = (f.domains ?? []).filter((d) => !d.trim().startsWith("-")).map(host).filter(Boolean);
  const exc = (f.domains ?? []).filter((d) => d.trim().startsWith("-")).map(host).filter(Boolean);
  return hits.filter((h) => (!inc.length || inc.some((d) => onSite(h.url, d))) && !exc.some((d) => onSite(h.url, d)));
}

/**
 * Several searches, three at a time, each as webSearch. With `content`, the top three results of
 * each are also read as pages (three at a time) and kept: their ids and openings follow.
 */
export async function webSearches(queries: string[], o: Options): Promise<string> {
  const qs = [...new Set(queries.map((q) => q.trim()).filter(Boolean))].slice(0, 6);
  const out = await pool(qs, 3, (q) => webSearch(q, o.limit, o).catch((err) => `No results: ${err instanceof Error ? err.message : String(err)}`));
  const blocks = qs.length === 1 ? out : out.map((r, i) => `## ${qs[i]}\n\n${r}`);
  if (o.content) {
    const read = o.content;
    // Each query's top three result URLs, from its results (not the bundled-docs footer).
    const urls = out.flatMap((r) => [...new Set([...r.split("\n\nAlso in the bundled docs")[0]!.matchAll(/https?:\/\/[^\s)>\]"'|]+/g)].map((m) => m[0].replace(/[.,;:]+$/, "")))].slice(0, 3));
    const unique = [...new Set(urls)];
    const pages = await pool(unique, 3, async (u) => {
      try {
        const p = await read(u);
        return `### ${p.title} (${p.id}, ${p.text.length} characters)\n${u}\n\n${p.text.slice(0, 1500)}${p.text.length > 1500 ? `\n…(get_web_content id ${p.id} for the rest)` : ""}`;
      } catch (err) {
        return `### ${u}\nNot read: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300);
      }
    });
    if (pages.length) blocks.push(`## Pages read and kept\n\n${pages.join("\n\n")}`);
  }
  return blocks.join("\n\n");
}

async function pool<T, R>(items: T[], n: number, run: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await run(items[i]!);
  }));
  return out;
}

async function webSearch(query: string, limit: number, f: SearchFilters = {}): Promise<string> {
  query = query.trim();
  if (!query) throw new Error("query is empty");
  limit = Math.max(1, Math.min(20, Math.round(limit) || 8));
  const filtered = !!(f.domains?.length || f.recency);
  const q = withOperators(query, f);
  const s = loadSearchSettings();
  const key = s.apiKey.trim();
  const failed: string[] = [];
  // A sign-in comes before a pasted key. One that has lapsed is noted and the key, if any, used.
  const signedIn = s.provider === "builtin" ? null : await import("./searchSignIn").then((m) => m.searchToken(s.provider as "exa" | "tavily")).catch((err: unknown) => {
    failed.push(`${s.provider === "exa" ? "Exa" : "Tavily"}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160));
    return null;
  });
  const docs = docsBlock(query);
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
    (s.provider === "tavily" && (signedIn || key) ? await attempt("Tavily", () => tavily(query, limit, signedIn ? { token: signedIn } : { key }, f)) : null)
    ?? (await attempt("Exa", () => exaMcp(q, limit, s.provider !== "exa" ? {} : signedIn ? { authorization: `Bearer ${signedIn}` } : key ? { "x-api-key": key } : {})))
    ?? (await attempt("Parallel", () => parallelMcp(q, limit, f)))
    ?? (await attempt("provider", async () => {
      const { providerSearch } = await import("./providerSearch");
      const r = await providerSearch(q, limit);
      return r ? list(r.label, filterHits(r.hits, f)) : null;
    }))
    ?? (await attempt("open sources", () => openSources(query, limit, f)));
  if (!body) body = `No results for "${query}".`;
  if (filtered) body = `Filters: ${[f.domains?.length ? `sites ${f.domains.join(", ")}` : "", f.recency ? `the past ${f.recency}` : ""].filter(Boolean).join("; ")} (as search operators where the service has no filter of its own, so check dates).\n\n${body}`;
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
  const text = (msg.result?.content ?? []).filter((c: { type?: string; text?: string }) => c.type === "text").map((c: { text?: string }) => c.text).join("\n");
  if (msg.result?.isError) throw new Error(text.slice(0, 120) || "error");
  return text;
}

const cut = (t: string) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n…(cut; web_fetch a URL above for the whole page)` : t);

// https://docs.exa.ai/reference/exa-mcp: "No API key is needed to try search and fetch, at a free rate limit."
async function exaMcp(q: string, n: number, auth: Record<string, string>): Promise<string | null> {
  const text = await mcpCall("https://mcp.exa.ai/mcp", "web_search_exa", { query: q, numResults: n }, auth);
  return text.trim() ? `Results from Exa:\n\n${cut(text)}` : null;
}

// https://search.parallel.ai/mcp: Parallel's free search MCP (opencode uses it with no key).
async function parallelMcp(q: string, n: number, f: SearchFilters = {}): Promise<string | null> {
  const text = await mcpCall("https://search.parallel.ai/mcp", "web_search", { objective: q, search_queries: [q] });
  const j = JSON.parse(text);
  const hits: Hit[] = filterHits((j.results ?? []).map((r: { title?: string; url: string; excerpts?: string[] }) => ({ title: r.title ?? r.url, url: r.url, snippet: (r.excerpts ?? []).join(" … ").replace(/\s+/g, " ").slice(0, 700) })), f).slice(0, n);
  return hits.length ? cut(list("Parallel", hits)) : null;
}

// https://docs.tavily.com/documentation/api-reference/endpoint/search. A pasted key calls the API;
// a sign-in's token works only on Tavily's MCP server, whose tavily_search takes the same fields.
async function tavily(q: string, n: number, auth: { key: string } | { token: string }, f: SearchFilters = {}): Promise<string | null> {
  const inc = (f.domains ?? []).filter((d) => !d.trim().startsWith("-")).map(host).filter(Boolean);
  const exc = (f.domains ?? []).filter((d) => d.trim().startsWith("-")).map(host).filter(Boolean);
  const args = { query: q, max_results: n, ...(inc.length ? { include_domains: inc } : {}), ...(exc.length ? { exclude_domains: exc } : {}), ...(f.recency ? { time_range: f.recency } : {}) };
  let j: { results?: Array<{ title?: string; url: string; content?: string }> };
  if ("token" in auth) {
    const text = await mcpCall("https://mcp.tavily.com/mcp", "tavily_search", args, { authorization: `Bearer ${auth.token}` });
    try { j = JSON.parse(text); } catch { return text.trim() ? `Results from Tavily:\n\n${cut(text)}` : null; }
  } else {
    j = await (await http("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${auth.key}` },
      body: JSON.stringify(args),
    })).json();
  }
  return list("Tavily", filterHits((j.results ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: strip(r.content ?? "").slice(0, 400) })), f));
}

// --- Open sources, merged -------------------------------------------------------------------

const strip = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&hellip;/g, "…").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

async function openSources(q: string, n: number, f: SearchFilters = {}): Promise<string | null> {
  const enc = encodeURIComponent(q);
  const gh = await import("@/github").then((m) => m.loadGithub()).catch(() => null);
  const sources: Array<[string, () => Promise<Hit[]>]> = [
    // https://api.stackexchange.com/docs/excerpt-search (no key, a daily quota per network)
    ["Stack Overflow", async () => (await (await http(`https://api.stackexchange.com/2.3/search/excerpts?order=desc&sort=relevance&site=stackoverflow&pagesize=4&q=${enc}`)).json()).items?.map((r: { title?: string; item_type?: string; answer_id: number; question_id: number; excerpt?: string }) => ({
      title: strip(r.title ?? ""), url: r.item_type === "answer" ? `https://stackoverflow.com/a/${r.answer_id}` : `https://stackoverflow.com/q/${r.question_id}`, snippet: strip(r.excerpt ?? "").slice(0, 240),
    })) ?? []],
    ["GitHub", async () => (await (await http(`https://api.github.com/search/repositories?per_page=3&q=${enc}`, gh?.token ? { headers: { authorization: `Bearer ${gh.token}` } } : {})).json()).items?.map((r: { full_name: string; stargazers_count: number; html_url: string; description: string | null }) => ({
      title: `${r.full_name} (★ ${r.stargazers_count})`, url: r.html_url, snippet: r.description ?? "",
    })) ?? []],
    ["npm", async () => (await (await http(`https://registry.npmjs.org/-/v1/search?size=3&text=${enc}`)).json()).objects?.map((o: { package: { name: string; version: string; description?: string; links?: { npm?: string } } }) => ({
      title: `${o.package.name}@${o.package.version}`, url: o.package.links?.npm ?? `https://www.npmjs.com/package/${o.package.name}`, snippet: o.package.description ?? "",
    })) ?? []],
    ["Wikipedia", async () => (await (await http(`https://en.wikipedia.org/w/rest.php/v1/search/page?limit=2&q=${enc}`)).json()).pages?.map((p: { title: string; key: string; excerpt?: string; description?: string }) => ({
      title: p.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.key)}`, snippet: strip(p.excerpt ?? p.description ?? ""),
    })) ?? []],
  ];
  const got = await Promise.all(sources.map(async ([name, run]) => [name, await run().catch(() => [] as Hit[])] as const));
  const blocks = got.map(([name, hits]) => [name, filterHits(hits, f)] as const).filter(([, hits]) => hits.length).map(([name, hits]) => list(name, hits.slice(0, n)));
  return blocks.length ? `Exa and Parallel were unavailable, so these come from open sources (not a whole-web search).\n\n${blocks.join("\n\n")}` : null;
}
