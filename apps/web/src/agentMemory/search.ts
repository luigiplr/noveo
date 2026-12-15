// Orama (Apache-2.0) supplies typo-tolerant, stemmed full-text recall entirely in the page.
// The index is rebuilt from IndexedDB records after a change; no embedding model, remote vector
// service, WASM download or extra model call is needed for ordinary memory operations.
import type { Orama } from "@orama/orama";
import type { AgentMemory } from "./core.ts";

const SCHEMA = { id: "string", text: "string" } as const;
type DB = Orama<typeof SCHEMA>;
type Engine = { db: DB; orama: typeof import("@orama/orama") };

// One warm index covers the last project/filter searched. The IndexedDB revision is the index
// version. An old build can never replace a newer one's cache.
let cached: { key: string; revision: number; engine: Promise<Engine> } | undefined;

function index(key: string, revision: number, records: AgentMemory[]): Promise<Engine> {
  if (cached?.key === key && cached.revision === revision) return cached.engine;
  const engine = import("@orama/orama").then(async (orama) => {
    const db = orama.create({ schema: SCHEMA, components: { tokenizer: { stemming: true, language: "english" } } }) as DB;
    await orama.insertMultiple(db, records.map((m) => ({ id: m.id, text: m.text })), 100);
    return { db, orama };
  });
  cached = { key, revision, engine };
  engine.catch(() => { if (cached?.engine === engine) cached = undefined; });
  return engine;
}

// Common request words otherwise let Orama match a memory merely because both say "what" or
// "use". Meaningful words remain in order, including attached filenames and technical tokens.
const STOP_WORDS = new Set("a an and are as at be been but by can could did do does for from had has have how i in is it its me my of on or our should so that the their them then there these they this to use was we were what when where which who why will with would you your".split(" "));

function searchTerm(query: string): string {
  const words = query.toLowerCase().match(/[\p{L}\p{N}_@/.-]+/gu) ?? [];
  const meaningful = words.filter((w) => !STOP_WORDS.has(w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")));
  return (meaningful.length ? meaningful : words).join(" ").slice(0, 2000).trim();
}

/** Searches an already scoped snapshot; split from the IndexedDB read so recall is testable. */
export async function findInMemories(records: AgentMemory[], key: string, revision: number, query: string, limit = 8): Promise<AgentMemory[]> {
  limit = Math.max(1, Math.min(100, Math.round(limit) || 8));
  const term = searchTerm(query);
  if (!term) return records.slice(0, limit);
  if (!records.length) return [];
  const { db, orama } = await index(key, revision, records);
  const result = await orama.search(db, {
    term,
    properties: ["text"],
    // Half the meaningful words is a useful floor for a long request; one-word searches still
    // require that word. Orama's BM25 handles order and rarity within the matching records.
    threshold: 0.5,
    tolerance: 1,
    limit: Math.min(records.length, 100),
  });
  const byId = new Map(records.map((m) => [m.id, m]));
  return result.hits.map((hit, order) => ({ memory: byId.get(hit.document.id), score: hit.score, order }))
    .filter((hit): hit is { memory: AgentMemory; score: number; order: number } => !!hit.memory)
    .sort((a, b) => (b.score * (b.memory.scope === "project" ? 1.1 : 1)) - (a.score * (a.memory.scope === "project" ? 1.1 : 1)) || a.order - b.order)
    .slice(0, limit)
    .map((hit) => hit.memory);
}

