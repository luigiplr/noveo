// What a turn cost, from models.dev's price catalogue (https://models.dev/api.json, CORS-open):
// fetched at most once a day and kept in this browser, with a pinned copy bundled for offline
// (prices.json, models.dev of 2026-12-12, the providers Noveo offers). Prices are USD per
// million tokens. An unknown model (a self-hosted server, a custom one) has no price.
type Price = { input: number; output: number; cache_read?: number; cache_write?: number };
type Catalogue = Record<string, Record<string, Price>>;

const KEY = "factory.prices.v1";
const DAY = 24 * 60 * 60 * 1000;
// The pinned copy loads with refreshPrices (at boot) rather than in the app's first chunk.
const loadBundled = () => import("./prices.json").then((m) => m.default as Catalogue);

let catalogue: Catalogue = {};
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { at: number; data: Catalogue } | null;
  if (saved?.data) catalogue = saved.data;
} catch {}

/** Refreshes the catalogue from models.dev once a day (only the providers Noveo offers are kept). */
export async function refreshPrices() {
  try {
    if (!Object.keys(catalogue).length) catalogue = await loadBundled();
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { at: number } | null;
    if (saved && Date.now() - saved.at < DAY) return;
    const providers = Object.keys(await loadBundled());
    const all = (await (await fetch("https://models.dev/api.json")).json()) as Record<string, { models?: Record<string, { cost?: Price }> }>;
    const data: Catalogue = {};
    for (const p of providers) {
      const models = all[p]?.models ?? {};
      data[p] = {};
      for (const [id, m] of Object.entries(models)) if (m.cost?.input !== undefined && m.cost.output !== undefined) data[p][id] = m.cost;
    }
    catalogue = data;
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data }));
  } catch {
    // Offline, or models.dev is down: the copy we have stays.
  }
}

/** The list price for a model id as Noveo names it ("anthropic/claude-haiku-5.5", "gpt-5.2"...). */
function priceOf(model: string, preset: string): Price | null {
  const id = model.trim().toLowerCase();
  const [vendor, name] = id.includes("/") ? [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)] : ["", id];
  const names = [name, name.replace(/\./g, "-")];
  const order = [preset === "openrouter" ? "openrouter" : "", preset === "gateway" ? "vercel" : "", vendor, ...Object.keys(catalogue)].filter(Boolean);
  for (const p of order) {
    const models = catalogue[p];
    if (!models) continue;
    for (const n of [id, ...names]) if (models[n]) return models[n];
  }
  return null;
}

export type Usage = { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number };
export type Cost = { usd: number; approx: boolean; detail: string };

const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** A turn's cost, or null when the model's price isn't known or the provider has none (self-hosted). */
export function costOf(usage: Usage | undefined, model: string, preset: string): Cost | null {
  if (!usage || ["litellm", "custom"].includes(preset)) return null;
  const price = priceOf(model, preset);
  if (!price) return null;
  const input = usage.inputTokens ?? 0, output = usage.outputTokens ?? 0;
  const read = usage.cacheReadTokens ?? 0, write = usage.cacheWriteTokens ?? 0;
  const usd = (input * price.input + output * price.output + read * (price.cache_read ?? price.input) + write * (price.cache_write ?? price.input)) / 1e6;
  const parts = [`${short(input)} in`, ...(read ? [`${short(read)} cached in`] : []), ...(write ? [`${short(write)} cache write`] : []), `${short(output)} out`];
  const rates = `$${price.input} / $${price.output} per 1M in / out${price.cache_read !== undefined ? `, $${price.cache_read} cached` : ""}`;
  // Aperture passes the request on: its bill is the provider's, so this is the list price.
  return { usd, approx: preset === "aperture", detail: `${parts.join(" / ")} · ${rates}` };
}

export const formatUsd = (c: Cost) => `${c.approx ? "≈" : ""}$${c.usd < 0.01 ? c.usd.toFixed(4) : c.usd.toFixed(2)}`;
