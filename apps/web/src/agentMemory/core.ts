// The durable memory model. Kept free of browser APIs so persistence, consolidation and their
// edge cases can be tested directly; store.ts owns IndexedDB and cross-tab coordination.

export type MemoryScope = "global" | "project";
export type MemoryFilter = "all" | MemoryScope;

export type AgentMemory = {
  id: string;
  text: string;
  scope: MemoryScope;
  /** Empty for a global memory. */
  projectId: string;
  createdAt: number;
  updatedAt: number;
};

/** A merge proposed by dreaming. Sources always share a scope and project; core.ts enforces it. */
export type MemoryMerge = { ids: string[]; text: string };

export type MemoryState = {
  version: 1;
  revision: number;
  enabled: boolean;
  autoDream: boolean;
  memories: AgentMemory[];
  /** New or edited memories not yet offered to dreaming. */
  pending: string[];
  lastDreamAt?: number;
};

export const EMPTY_MEMORY_STATE: MemoryState = { version: 1, revision: 0, enabled: true, autoDream: true, memories: [], pending: [] };
export const MAX_MEMORY_CHARS = 1000;
const DREAM_MIN_NEW = 3;

function memoryText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function validMemory(value: unknown): value is AgentMemory {
  if (!value || typeof value !== "object") return false;
  const m = value as Partial<AgentMemory>;
  return typeof m.id === "string" && !!m.id && typeof m.text === "string" && !!m.text.trim() &&
    (m.scope === "global" || m.scope === "project") && typeof m.projectId === "string" &&
    (m.scope === "global" ? !m.projectId : !!m.projectId) &&
    typeof m.createdAt === "number" && typeof m.updatedAt === "number";
}

/** Accepts the current saved shape and drops malformed records rather than breaking every chat. */
export function readMemoryState(value: unknown): MemoryState {
  if (!value || typeof value !== "object") return { ...EMPTY_MEMORY_STATE, memories: [], pending: [] };
  const raw = value as Partial<MemoryState>;
  const memories = Array.isArray(raw.memories) ? raw.memories.filter(validMemory).map((m) => ({ ...m, text: m.text.slice(0, MAX_MEMORY_CHARS) })) : [];
  const ids = new Set(memories.map((m) => m.id));
  return {
    version: 1,
    revision: typeof raw.revision === "number" && Number.isFinite(raw.revision) ? Math.max(0, raw.revision) : 0,
    enabled: raw.enabled !== false,
    autoDream: raw.autoDream !== false,
    memories,
    pending: Array.isArray(raw.pending) ? [...new Set(raw.pending.filter((id): id is string => typeof id === "string" && ids.has(id)))] : [],
    ...(typeof raw.lastDreamAt === "number" ? { lastDreamAt: raw.lastDreamAt } : {}),
  };
}

export function visibleMemories(state: MemoryState, projectId: string, filter: MemoryFilter = "all"): AgentMemory[] {
  return state.memories.filter((m) => (filter === "all" || m.scope === filter) &&
    (m.scope === "global" ? true : m.projectId === projectId));
}

export function canAccess(memory: AgentMemory, projectId: string): boolean {
  return memory.scope === "global" || memory.projectId === projectId;
}

export function addMemory(state: MemoryState, input: { text: string; scope: MemoryScope; projectId: string }, id: string, now: number): { state: MemoryState; memory: AgentMemory; added: boolean } {
  const text = memoryText(input.text);
  if (!text) throw new Error("Write something to remember.");
  if (text.length > MAX_MEMORY_CHARS) throw new Error(`Keep a memory under ${MAX_MEMORY_CHARS} characters.`);
  const projectId = input.scope === "global" ? "" : input.projectId;
  if (input.scope === "project" && !projectId) throw new Error("Open a project first.");
  const duplicate = state.memories.find((m) => m.scope === input.scope && m.projectId === projectId && memoryText(m.text).toLocaleLowerCase() === text.toLocaleLowerCase());
  if (duplicate) return { state, memory: duplicate, added: false };
  const memory: AgentMemory = { id, text, scope: input.scope, projectId, createdAt: now, updatedAt: now };
  return { state: { ...state, memories: [memory, ...state.memories], pending: [...state.pending, id] }, memory, added: true };
}

export function updateMemory(state: MemoryState, id: string, value: string, projectId: string, now: number): MemoryState {
  const text = memoryText(value);
  if (!text) throw new Error("A memory can't be empty.");
  if (text.length > MAX_MEMORY_CHARS) throw new Error(`Keep a memory under ${MAX_MEMORY_CHARS} characters.`);
  const found = state.memories.find((m) => m.id === id);
  if (!found || !canAccess(found, projectId)) throw new Error("That memory no longer exists.");
  return {
    ...state,
    memories: state.memories.map((m) => m.id === id ? { ...m, text, updatedAt: now } : m),
    pending: state.pending.includes(id) ? state.pending : [...state.pending, id],
  };
}

export function deleteMemory(state: MemoryState, id: string, projectId: string): MemoryState {
  const found = state.memories.find((m) => m.id === id);
  if (found && !canAccess(found, projectId)) throw new Error("That memory belongs to another project.");
  return { ...state, memories: state.memories.filter((m) => m.id !== id), pending: state.pending.filter((p) => p !== id) };
}

export function clearMemories(state: MemoryState, projectId: string, filter: MemoryFilter = "all"): MemoryState {
  const gone = new Set(visibleMemories(state, projectId, filter).map((m) => m.id));
  return { ...state, memories: state.memories.filter((m) => !gone.has(m.id)), pending: state.pending.filter((id) => !gone.has(id)) };
}

/**
 * Applies only complete, valid merges. A memory removed in another tab while the model was
 * thinking skips just that merge. Nothing here can delete a memory on its own: at least two
 * sources remain represented by the merged record. Unique memories are never dropped.
 */
export function applyDream(state: MemoryState, projectId: string, examined: string[], merges: MemoryMerge[], now: number): { state: MemoryState; merged: number } {
  const byId = new Map(state.memories.map((m) => [m.id, m]));
  const used = new Set<string>();
  const valid: Array<{ ids: string[]; text: string; sources: AgentMemory[] }> = [];
  for (const merge of merges) {
    const ids = [...new Set(merge.ids)];
    const text = memoryText(merge.text);
    const sources = ids.map((id) => byId.get(id));
    if (ids.length < 2 || ids.length > 8 || !text || text.length > MAX_MEMORY_CHARS || ids.some((id) => used.has(id))) continue;
    if (sources.some((m) => !m || !canAccess(m, projectId))) continue;
    const present = sources as AgentMemory[];
    const first = present[0]!;
    if (present.some((m) => m.scope !== first.scope || m.projectId !== first.projectId)) continue;
    ids.forEach((id) => used.add(id));
    valid.push({ ids, text, sources: present });
  }
  if (!valid.length) return { state: finishDream(state, examined, now), merged: 0 };
  const replacements = new Map<string, AgentMemory>();
  const removed = new Set<string>();
  for (const merge of valid) {
    const keep = merge.sources[0]!;
    removed.add(keep.id);
    replacements.set(keep.id, {
      ...keep,
      text: merge.text,
      createdAt: Math.min(...merge.sources.map((m) => m.createdAt)),
      updatedAt: now,
    });
    merge.ids.slice(1).forEach((id) => removed.add(id));
  }
  const memories = state.memories.filter((m) => !removed.has(m.id) || replacements.has(m.id)).map((m) => replacements.get(m.id) ?? m);
  return { state: finishDream({ ...state, memories }, examined, now), merged: valid.length };
}

function finishDream(state: MemoryState, examined: string[], now: number): MemoryState {
  const done = new Set(examined);
  return { ...state, pending: state.pending.filter((id) => !done.has(id)), lastDreamAt: now };
}

export function shouldDream(state: MemoryState, projectId: string, filter: MemoryFilter = "all"): boolean {
  if (!state.enabled || !state.autoDream || visibleMemories(state, projectId, filter).length < 4) return false;
  const pending = new Set(state.pending);
  return visibleMemories(state, projectId, filter).filter((m) => pending.has(m.id)).length >= DREAM_MIN_NEW;
}
