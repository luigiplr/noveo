// The agent's explicit memory controls. Automatic recall lives in search.ts's memoryPrompt;
// these tools cover "remember this", finding older context, and a requested correction/deletion.
import type { HostTool } from "@/tools/types";
import { MAX_MEMORY_CHARS, type MemoryFilter, type MemoryScope } from "./core";
import { searchMemories } from "./recall";
import { forgetMemory, saveMemory } from "./store";

function format(memory: { id: string; text: string; scope: MemoryScope }): string {
  return `[${memory.id}] (${memory.scope === "global" ? "all projects" : "this project"}) ${memory.text}`;
}

export function agentMemoryTools(projectId: string): HostTool[] {
  return [
    {
      name: "save_memory",
      description: `Saves a durable fact or preference in this browser, available in later chats and other tabs. Use when the user says to remember something, or for a clearly stated lasting preference or decision. Project scope is the default; use global only for something useful across projects. Do not save passwords, keys, tokens, private credentials, transient task progress, code changes, or guesses. Keep each memory self-contained and under ${MAX_MEMORY_CHARS} characters. Duplicates are recognized automatically.`,
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "One self-contained fact or preference." },
          scope: { type: "string", enum: ["project", "global"], description: "project (default) or global for every project." },
        },
        required: ["text"],
      },
      async execute(input) {
        const raw = input as { text?: unknown; scope?: unknown };
        const scope: MemoryScope = raw.scope === "global" ? "global" : "project";
        const saved = await saveMemory({ text: String(raw.text ?? ""), scope, projectId });
        return `${saved.added ? "Saved" : "Already saved"}: ${format(saved.memory)}`;
      },
    },
    {
      name: "search_memory",
      description: "Searches saved memories in this browser with local full-text matching. Use to recall a preference, decision or fact not in the current conversation. An empty query lists recent memories. Results include IDs for corrections or forgetting; nothing is sent anywhere to perform the search.",
      idempotent: true,
      writes: false,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words to find, or empty for recent memories." },
          scope: { type: "string", enum: ["all", "project", "global"], description: "Which memories to search (default all)." },
          limit: { type: "number", minimum: 1, maximum: 20, description: "Maximum results (default 8)." },
        },
      },
      async execute(input) {
        const raw = input as { query?: unknown; scope?: unknown; limit?: unknown };
        const filter: MemoryFilter = raw.scope === "project" || raw.scope === "global" ? raw.scope : "all";
        const hits = await searchMemories(projectId, String(raw.query ?? ""), filter, typeof raw.limit === "number" ? Math.min(20, raw.limit) : 8);
        return hits.length ? hits.map(format).join("\n") : "No matching memories.";
      },
    },
    {
      name: "forget_memory",
      description: "Permanently deletes one saved memory by the ID returned by search_memory or recall. Use when the user asks to forget it, or immediately after saving its explicit replacement. Never delete memories merely to tidy them; automatic consolidation uses safe merges instead.",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "The memory's exact ID." } },
        required: ["id"],
      },
      async execute(input) {
        const memoryId = String((input as { id?: unknown }).id ?? "").trim();
        if (!memoryId) throw new Error("A memory ID is required.");
        return await forgetMemory(memoryId, projectId) ? `Forgot ${memoryId}.` : "That memory no longer exists.";
      },
    },
  ];
}
