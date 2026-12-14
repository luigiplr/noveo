// The model provider's own web search, for web_search: no extra service or key, billed to the
// provider the user already pays. One small request per search, from the tab (each API below
// allows browser requests, checked 2026-12-12):
// - Anthropic Messages + the web_search server tool: Tailscale Aperture (the dev proxy, or
//   the visitor's own Aperture) and api.anthropic.com with the user's key. A small model (Haiku) runs the search.
// - OpenAI and xAI: the Responses API's web_search tool, with the user's model.
// - OpenRouter: the web plugin on Chat Completions, with the user's model.
// - Google Gemini: generateContent with Google Search grounding, with the user's model.
// Other sources (AI Gateway, ChatGPT, signed-in providers, self-hosted servers) have none here.
import { loadSettings, type ModelSettings } from "@/ui/settings";

export type Hit = { title: string; url: string; snippet: string };
export type ProviderResult = { label: string; hits: Hit[] };

const TIMEOUT_MS = 45_000;

/** What the provider's search is called, or null when the current model source has none here. */
export function providerSearchLabel(s: ModelSettings = loadSettings()): string | null {
  if (s.preset === "aperture") return "Claude web search (Aperture)";
  if (!s.apiKey.trim()) return null;
  return ({ anthropic: "Claude web search", openai: "OpenAI web search", xai: "xAI web search", openrouter: "OpenRouter web search", google: "Google Search grounding" } as Record<string, string>)[s.preset] ?? null;
}

const ask = (q: string, n: number) =>
  `Search the web for: ${q}\n\nThen list the ${n} most useful results for that, one per line, exactly as:\n<url> | <title> | <one sentence on what it says about the query>\nNo other text.`;

export async function providerSearch(q: string, n: number): Promise<ProviderResult | null> {
  const s = loadSettings();
  const label = providerSearchLabel(s);
  if (!label) return null;
  const key = s.apiKey.trim();
  const model = s.model.trim();
  const base = s.baseUrl.replace(/\/+$/, "");
  let hits: Hit[];
  switch (s.preset) {
    case "aperture":
      hits = await anthropic(`${base}/messages`, { "x-api-key": "aperture" }, "anthropic/claude-haiku-5.5", q, n);
      break;
    case "anthropic":
      hits = await anthropic("https://api.anthropic.com/v1/messages", { "x-api-key": key, "anthropic-dangerous-direct-browser-access": "true" }, "claude-haiku-5-5", q, n);
      break;
    case "openai":
    case "xai":
      hits = await responses(`${base}/responses`, key, model, q, n);
      break;
    case "openrouter":
      hits = await openrouter(`${base}/chat/completions`, key, model, q, n);
      break;
    case "google":
      hits = await gemini(key, model, q, n);
      break;
    default:
      return null;
  }
  return { label, hits: hits.slice(0, n) };
}

// The parts of each provider's answer these read. Parsed JSON, so every field may be missing.
type AnthropicReply = { content?: Array<{ type?: string; text?: string; content?: unknown }> };
type ResponsesReply = { output_text?: string; output?: Array<{ content?: Array<{ type?: string; text?: string; annotations?: Array<{ url?: string; title?: string }> }> }> };
type OpenRouterMessage = { content?: unknown; annotations?: Array<{ type?: string; url_citation: { url: string; title?: string } }> };
type GeminiCandidate = { content?: { parts?: Array<{ text?: string }> }; groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } };

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

/** The model's `url | title | summary` lines, filled in from the search's own results. */
function lines(text: string, found: Array<{ url: string; title?: string }>): Hit[] {
  const out: Hit[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const [url, title, ...rest] = line.replace(/^[-*\d.\s]+/, "").split(" | ").map((x) => x.trim());
    if (!/^https?:\/\//.test(url ?? "") || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, title: title || found.find((f) => f.url === url)?.title || url, snippet: rest.join(" | ") });
  }
  for (const f of found) if (!seen.has(f.url)) { seen.add(f.url); out.push({ url: f.url, title: f.title || f.url, snippet: "" }); }
  return out;
}

async function anthropic(url: string, headers: Record<string, string>, model: string, q: string, n: number): Promise<Hit[]> {
  const j = await post(url, { "anthropic-version": "2023-06-01", ...headers }, {
    model, max_tokens: 1200,
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 1 }],
    messages: [{ role: "user", content: ask(q, n) }],
  }) as AnthropicReply;
  const found: Array<{ url: string; title?: string }> = [];
  let text = "";
  for (const c of j.content ?? []) {
    if (c.type === "web_search_tool_result" && Array.isArray(c.content)) for (const r of c.content) found.push({ url: r.url, title: r.title });
    if (c.type === "text") text += c.text;
  }
  return lines(text, found);
}

async function responses(url: string, key: string, model: string, q: string, n: number): Promise<Hit[]> {
  const j = await post(url, { authorization: `Bearer ${key}` }, { model, tools: [{ type: "web_search" }], input: ask(q, n) }) as ResponsesReply;
  const found: Array<{ url: string; title?: string }> = [];
  let text = j.output_text ?? "";
  for (const o of j.output ?? []) for (const c of o.content ?? []) {
    if (c.type === "output_text") { if (!j.output_text) text += c.text; for (const a of c.annotations ?? []) if (a.url) found.push({ url: a.url, title: a.title }); }
  }
  return lines(text, found);
}

async function openrouter(url: string, key: string, model: string, q: string, n: number): Promise<Hit[]> {
  const j = await post(url, { authorization: `Bearer ${key}` }, { model, plugins: [{ id: "web", max_results: n }], messages: [{ role: "user", content: ask(q, n) }] }) as { choices?: Array<{ message?: OpenRouterMessage }> };
  const m: OpenRouterMessage = j.choices?.[0]?.message ?? {};
  const found = (m.annotations ?? []).filter((a) => a.type === "url_citation").map((a) => ({ url: a.url_citation.url, title: a.url_citation.title }));
  return lines(typeof m.content === "string" ? m.content : "", found);
}

async function gemini(key: string, model: string, q: string, n: number): Promise<Hit[]> {
  const id = model.replace(/^models\//, "").replace(/^google\//, "");
  const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(id)}:generateContent`, { "x-goog-api-key": key }, {
    contents: [{ role: "user", parts: [{ text: ask(q, n) }] }],
    tools: [{ google_search: {} }],
  }) as { candidates?: GeminiCandidate[] };
  const cand: GeminiCandidate = j.candidates?.[0] ?? {};
  const text = (cand.content?.parts ?? []).map((p) => p.text ?? "").join("");
  // Grounding links are Google redirect URLs with the site's title; the model's lines carry the real URLs.
  const found = (cand.groundingMetadata?.groundingChunks ?? []).map((c) => ({ url: c.web?.uri, title: c.web?.title })).filter((f): f is { url: string; title: string | undefined } => !!f.url);
  return lines(text, found);
}
