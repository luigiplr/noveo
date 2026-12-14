// Model ids as people read them: Claude ids as "Opus 4.5", and a provider's list cut down to the
// newest of each family for the composer's model menu. Pure, so scripts/model-names.test.mjs runs it.

/** A Claude id's family and version: claude-opus-4-5-20251101 → opus 4.5 (dated), claude-fable-5 → fable 5. */
function claudeOf(id: string) {
  const m = (id.split("/").pop() ?? id).match(/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:[.-](\d{1,2}))?(?!\d)(-\d{8})?/i);
  if (!m) return null;
  const family = m[1]!.toLowerCase() as Family; // the pattern's families, any case
  return { family, major: Number(m[2]), minor: Number(m[3] ?? 0), dated: !!m[4], name: `${family[0]!.toUpperCase()}${family.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}` };
}

/** A short name for the model id, for the top bar. */
export function modelLabel(id: string) {
  const claude = claudeOf(id);
  if (claude) return claude.name;
  return id.split("/").pop() || "no model";
}

/** Each Claude family, most capable first, with a word on what it is for. */
type Family = "fable" | "opus" | "sonnet" | "haiku";
const FAMILIES: Record<Family, { rank: number; hint: string }> = {
  fable: { rank: 0, hint: "Most capable" },
  opus: { rank: 1, hint: "Powerful" },
  sonnet: { rank: 2, hint: "Balanced" },
  haiku: { rank: 3, hint: "Fastest" },
};

/**
 * A provider's models for a short menu: the newest of each Claude family (an alias over its dated
 * snapshot), most capable first, with a hint; the rest as "older". Other models stay as listed.
 */
export function latestModels(ids: string[]): { latest: { id: string; hint?: string }[]; older: string[] } {
  const best = new Map<Family, { id: string; v: number; dated: boolean }>();
  const others: string[] = [];
  for (const id of ids) {
    const c = claudeOf(id);
    if (!c) { others.push(id); continue; }
    const v = c.major * 100 + c.minor;
    const cur = best.get(c.family);
    if (!cur || v > cur.v || (v === cur.v && cur.dated && !c.dated)) best.set(c.family, { id, v, dated: c.dated });
  }
  const latest = [...best.entries()]
    .sort(([a], [b]) => FAMILIES[a].rank - FAMILIES[b].rank)
    .map(([family, b]) => ({ id: b.id, hint: FAMILIES[family].hint }));
  const chosen = new Set(latest.map((m) => m.id));
  const older = ids
    .filter((id) => claudeOf(id) && !chosen.has(id))
    .sort((a, b) => { const x = claudeOf(a)!, y = claudeOf(b)!; return FAMILIES[x.family].rank - FAMILIES[y.family].rank || y.major * 100 + y.minor - (x.major * 100 + x.minor); });
  return { latest: [...latest, ...others.map((id) => ({ id }))], older };
}
