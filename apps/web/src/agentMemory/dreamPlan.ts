// The small, strict contract between a dreaming model and the memory store.
import type { MemoryMerge } from "./core.ts";

export const DREAM_INSTRUCTIONS = `You consolidate an agent's saved memories. Return only JSON in this shape: {"merges":[{"ids":["id1","id2"],"text":"one merged memory"}]}.
Merge only memories that repeat the same fact, or where a newer statement explicitly replaces an older one. A merge must use two or more exact IDs from the input and preserve every important detail from its sources. Keep each result self-contained and under 1000 characters. Never merge across different scopes. Do not invent facts, drop unique memories, or output deletions. If nothing overlaps, return {"merges":[]}.`;

/** Parses a fenced or bare model answer into merge proposals; application validates every ID. */
export function parseDream(answer: string): MemoryMerge[] {
  const trimmed = answer.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("The model didn't return a memory cleanup plan.");
  const value: unknown = JSON.parse(trimmed.slice(start, end + 1));
  if (!value || typeof value !== "object" || !Array.isArray((value as { merges?: unknown }).merges)) throw new Error("The cleanup plan has no merges list.");
  return (value as { merges: unknown[] }).merges.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const merge = raw as { ids?: unknown; text?: unknown };
    if (!Array.isArray(merge.ids) || typeof merge.text !== "string") return [];
    const ids = merge.ids.filter((id): id is string => typeof id === "string" && !!id.trim());
    return ids.length >= 2 ? [{ ids, text: merge.text }] : [];
  });
}
