// "Dreaming" is a bounded consolidation pass, not an autonomous loop. After a turn with enough
// new memories (or when Tidy now is clicked), the visitor's selected model proposes merges only.
// core.ts validates them before one IndexedDB write; unique memories can never be deleted here.
import { visibleMemories, shouldDream, type AgentMemory, type MemoryFilter } from "./core";
import { DREAM_INSTRUCTIONS, parseDream } from "./dreamPlan";
import { finishDream, memoryState } from "./store";

const LOCK = "noveo-agent-memory-dream";
const MAX_MEMORIES = 60;

export type DreamAsk = (instructions: string, prompt: string) => Promise<string>;
export type DreamResult = { status: "done" | "empty" | "skipped"; merged: number };

function candidates(memories: AgentMemory[], pending: string[], automatic: boolean): AgentMemory[] {
  const waiting = new Set(pending);
  return [...memories].sort((a, b) => automatic ? Number(waiting.has(b.id)) - Number(waiting.has(a.id)) || b.updatedAt - a.updatedAt : b.updatedAt - a.updatedAt).slice(0, MAX_MEMORIES);
}

/**
 * Runs at most one cleanup in this browser. `automatic` also rechecks the saved threshold and
 * toggle inside the lock, so a turn in every open tab can't cause duplicate model calls.
 */
export async function dreamMemories(projectId: string, ask: DreamAsk, automatic = false, filter: MemoryFilter = "all"): Promise<DreamResult> {
  const run = async (): Promise<DreamResult> => {
    const before = await memoryState();
    const visible = visibleMemories(before, projectId, filter);
    if (visible.length < 2 || (automatic && !shouldDream(before, projectId, filter))) return { status: "empty", merged: 0 };
    const records = candidates(visible, before.pending, automatic);
    const prompt = JSON.stringify({ memories: records.map((m) => ({ id: m.id, scope: m.scope, text: m.text })) });
    const answer = await ask(DREAM_INSTRUCTIONS, prompt);
    const merges = parseDream(answer);
    if (automatic) {
      const now = await memoryState();
      if (!now.enabled || !now.autoDream) return { status: "skipped", merged: 0 };
    }
    const merged = await finishDream(projectId, records.map((m) => m.id), merges);
    return { status: "done", merged };
  };
  if (typeof navigator === "undefined" || !navigator.locks) return run();
  return navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => lock ? run() : { status: "skipped" as const, merged: 0 });
}
