// Agent memory lives in the same origin-wide IndexedDB as the app's other settings. Every tab
// reads it; writes are serialized with a Web Lock, then announced over BroadcastChannel. Orama
// indexes are disposable views of these records (search.ts), never a second source of truth.
import { useSyncExternalStore } from "react";
import { kv } from "@/ui/kv";
import {
  EMPTY_MEMORY_STATE, addMemory, applyDream, canAccess, clearMemories, deleteMemory,
  readMemoryState, updateMemory,
  type AgentMemory, type MemoryFilter, type MemoryMerge, type MemoryScope, type MemoryState,
} from "./core";

const KEY = "agent.memory.v1";
const LOCK = "noveo-agent-memory-write";
const CHANNEL = "noveo-agent-memory";

type Snapshot = { state: MemoryState; ready: boolean };
let snapshot: Snapshot = { state: EMPTY_MEMORY_STATE, ready: false };
let loading: Promise<MemoryState> | undefined;
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;

function adopt(state: MemoryState) {
  if (snapshot.ready && state.revision <= snapshot.state.revision) return;
  snapshot = { state, ready: true };
  for (const listener of listeners) listener();
}

async function read(): Promise<MemoryState> {
  return readMemoryState(await kv.get<unknown>(KEY));
}

/** Reloads from IndexedDB. Called before recall as well as on another tab's announcement. */
export async function refreshMemories(): Promise<MemoryState> {
  const state = await read();
  adopt(state);
  return state;
}

function loadMemories(): Promise<MemoryState> {
  return (loading ??= refreshMemories().catch((e) => { loading = undefined; throw e; }));
}

channel?.addEventListener("message", (event) => {
  const revision = (event.data as { revision?: unknown } | null)?.revision;
  if (typeof revision === "number" && snapshot.ready && revision <= snapshot.state.revision) return;
  void refreshMemories().catch((e) => console.warn("[memory] could not refresh another tab's change", e));
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void loadMemories().catch((e) => console.warn("[memory] could not load", e));
  return () => listeners.delete(listener);
}

/** The live memory state for Settings. Its snapshot changes only when loaded data changes. */
export function useMemories(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

async function mutate<T>(change: (state: MemoryState) => { state: MemoryState; result: T }): Promise<T> {
  await loadMemories().catch(() => {}); // a first read failure doesn't turn into a write over saved data; read() below still guards it
  const run = async () => {
    // Always reread inside the lock: another tab may have written while this call waited.
    const before = await read();
    const changed = change(before);
    const state = { ...changed.state, revision: before.revision + 1 };
    await kv.set(KEY, state);
    adopt(state);
    channel?.postMessage({ revision: state.revision });
    return changed.result;
  };
  return typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request(LOCK, run) : run();
}

function id(): string {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveMemory(input: { text: string; scope: MemoryScope; projectId: string }): Promise<{ memory: AgentMemory; added: boolean }> {
  return mutate((state) => {
    const added = addMemory(state, input, id(), Date.now());
    return { state: added.state, result: { memory: added.memory, added: added.added } };
  });
}

export async function editMemory(memoryId: string, text: string, projectId: string): Promise<void> {
  await mutate((state) => ({ state: updateMemory(state, memoryId, text, projectId, Date.now()), result: undefined }));
}

export async function forgetMemory(memoryId: string, projectId: string): Promise<boolean> {
  return mutate((state) => {
    const exists = !!state.memories.find((m) => m.id === memoryId && canAccess(m, projectId));
    return { state: deleteMemory(state, memoryId, projectId), result: exists };
  });
}

export async function clearAgentMemories(projectId: string, filter: MemoryFilter = "all"): Promise<void> {
  await mutate((state) => ({ state: clearMemories(state, projectId, filter), result: undefined }));
}

export async function setMemorySetting(patch: Partial<Pick<MemoryState, "enabled" | "autoDream">>): Promise<void> {
  await mutate((state) => ({ state: { ...state, ...patch }, result: undefined }));
}

/** Included in the agent's configuration signature; a toggle takes effect on the next turn. */
export async function memoryAgentKey(): Promise<string> {
  const state = await refreshMemories();
  return JSON.stringify({ enabled: state.enabled });
}

/** Applies a model's validated merge proposals after dreaming (core.ts checks them again). */
export async function finishDream(projectId: string, examined: string[], merges: MemoryMerge[]): Promise<number> {
  return mutate((state) => {
    const applied = applyDream(state, projectId, examined, merges, Date.now());
    return { state: applied.state, result: applied.merged };
  });
}

/** The current persisted state for agent setup and dreaming. */
export async function memoryState(): Promise<MemoryState> {
  return refreshMemories();
}
