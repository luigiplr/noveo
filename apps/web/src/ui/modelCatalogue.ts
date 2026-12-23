// models.dev's catalogue as Noveo keeps it (src/ui/catalogue.ts fetches it once a day): what each
// model costs, when it came out and whether it can build an app. It decides which models count as
// the latest, so a new release shows up on its own, with no version written in the code.
// Pure, so scripts/model-catalogue.test.mjs runs it.

/** The providers Noveo offers, by models.dev's ids: the labs before the gateways that resell them. */
const PROVIDERS = ["anthropic", "openai", "google", "xai", "moonshotai", "deepseek", "mistral", "groq", "openrouter", "vercel"];

export type Price = { input: number; output: number; cache_read?: number; cache_write?: number };
type ModelEntry = Partial<Price> & {
  /** Its release day, YYYY-MM-DD. */
  released?: string;
  family?: string;
  /** Not for building apps: no tools, answers in more than text, or retired. */
  skip?: true;
};
export type Catalogue = Record<string, Record<string, ModelEntry>>;

type Listed = { cost?: Price; release_date?: string; family?: string; status?: string; tool_call?: boolean; modalities?: { output?: string[] } };

/** models.dev's answer cut down to these providers and what Noveo reads. */
export function trimCatalogue(all: Record<string, { models?: Record<string, Listed> } | undefined>, providers = PROVIDERS): Catalogue {
  const out: Catalogue = {};
  for (const p of providers) {
    const kept: Record<string, ModelEntry> = (out[p] = {});
    for (const [id, m] of Object.entries(all[p]?.models ?? {})) {
      const { input, output, cache_read, cache_write } = m.cost ?? {};
      const skip = m.tool_call === false || m.status === "deprecated" || m.modalities?.output?.some((o) => o !== "text");
      kept[id] = {
        ...(input !== undefined && output !== undefined && { input, output, ...(cache_read !== undefined && { cache_read }), ...(cache_write !== undefined && { cache_write }) }),
        ...(m.release_date && { released: m.release_date }),
        ...(m.family && { family: m.family }),
        ...(skip && { skip: true as const }),
      };
    }
  }
  return out;
}

/** One name for a model however a provider spells it: "anthropic/claude-sonnet-5.6" and "claude-sonnet-5-6". */
const nameOf = (id: string) => id.toLowerCase().split("/").pop()!.replace(/:.*$/, "").replace(/\./g, "-");

const indexes = new WeakMap<Catalogue, Map<string, ModelEntry>>();
/** Every model by its name. The labs come before the gateways in the catalogue, so a lab's own entry wins. */
function byName(cat: Catalogue): Map<string, ModelEntry> {
  let index = indexes.get(cat);
  if (!index) {
    index = new Map();
    for (const models of Object.values(cat)) for (const [id, m] of Object.entries(models)) if (!index.has(nameOf(id))) index.set(nameOf(id), m);
    indexes.set(cat, index);
  }
  return index;
}

/** Whether a name is another's with a word added: gpt-6.3-fast of gpt-6.3, but not gpt-6.3 of gpt-6. */
const extendsName = (name: string, base: string) => name.startsWith(base) && /^-[a-z]/i.test(name.slice(base.length));

/** By the numbers in the name (gpt-6.3 before gpt-5), a plain name before its variants (gpt-6.3-fast). */
function byNumbers(a: string, b: string): number {
  if (extendsName(a, b)) return 1;
  if (extendsName(b, a)) return -1;
  return b.localeCompare(a, undefined, { numeric: true });
}

/** Newest first by release day; models the catalogue doesn't know go last, by the numbers in their names. */
export function newestFirst(ids: string[], cat: Catalogue): string[] {
  const index = byName(cat);
  const day = (id: string) => index.get(nameOf(id))?.released ?? "";
  return [...ids].sort((a, b) => day(b).localeCompare(day(a)) || byNumbers(a, b));
}

/** One lab's newest models for building apps: one per family, and no variants (-fast, -healthcare) of a listed model. */
export function newestPicks(ids: string[], cat: Catalogue, count: number): string[] {
  const index = byName(cat);
  const familyOf = (id: string) => index.get(nameOf(id))?.family ?? nameOf(id);
  const isVariant = (id: string) => /-(ultra)?fast$/.test(nameOf(id)) || ids.some((x) => extendsName(nameOf(id), nameOf(x)) && familyOf(x) === familyOf(id));
  const families = new Set<string>();
  const out: string[] = [];
  for (const id of newestFirst(ids, cat)) {
    if (out.length === count) break;
    if (index.get(nameOf(id))?.skip || families.has(familyOf(id)) || isVariant(id)) continue;
    families.add(familyOf(id));
    out.push(id);
  }
  return out;
}

/** A name without its version: claude-sonnet-5-6 → claude-sonnet, kimi-k3.1-pro → kimi-pro, gpt-oss-120b as it is. */
const line = (id: string) => nameOf(id).split("-").filter((part) => !/^[a-z]?\d+$/.test(part)).join("-");

/** The newest version of the same model a provider has ("claude-sonnet-5-5" → "claude-sonnet-5-6"), else the id itself. */
export function newerVersion(id: string, cat: Catalogue, provider: string): string {
  const models = cat[provider] ?? {};
  const released = models[id]?.released;
  if (!released) return id;
  const newer = Object.keys(models).filter((x) => line(x) === line(id) && !models[x]!.skip && (models[x]!.released ?? "") > released);
  return newestFirst(newer, cat)[0] ?? id;
}
