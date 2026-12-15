// Browser persistence adapter for the pure Orama recall engine (search.ts).
import { visibleMemories, type AgentMemory, type MemoryFilter } from "./core";
import { refreshMemories } from "./store";
import { findInMemories } from "./search";

export async function searchMemories(projectId: string, query = "", filter: MemoryFilter = "all", limit = 8): Promise<AgentMemory[]> {
  const state = await refreshMemories();
  const records = visibleMemories(state, projectId, filter).sort((a, b) => b.updatedAt - a.updatedAt);
  return findInMemories(records, `${projectId}\0${filter}`, state.revision, query, Math.min(100, limit));
}

/** Relevant context for one user message. Nothing is prepended when recall finds no match. */
export async function memoryPrompt(projectId: string, query: string): Promise<string> {
  const state = await refreshMemories();
  if (!state.enabled) return "";
  const hits = await searchMemories(projectId, query, "all", 5);
  if (!hits.length) return "";
  return [
    "Relevant memories saved in this browser. Use them when they apply; don't recite them back:",
    ...hits.map((m) => `- [${m.id}] (${m.scope === "global" ? "all projects" : "this project"}) ${m.text}`),
  ].join("\n");
}
