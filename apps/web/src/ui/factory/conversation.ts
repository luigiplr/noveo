// The Chat's agent and its conversation: the agent the next turn runs on, the checkpoints a
// turn starts from, where the transcript is kept, and how a turn reaches fx's session (the
// project's conversation, fxSync.ts). The modules that run, load and redo turns share these.
import type { AgentPair } from "@/agent";
import { kv } from "../kv";
import { readCheckpoint, type FxHistory } from "../fxSync";
import { drawnOf, writeConversation, type CheckpointMeta, type Drawn } from "../fxConversation";
import { getState, set, type ChatItem } from "./store";

/** One owner for the Chat agent's state, so every module sees the same values. */
export const chatAgent: {
  /** The agent the next turn runs on; undefined makes the next turn start one. */
  pair: AgentPair | undefined;
  /** The Chat conversation after its last turn: a new agent (a reload, another model source) continues it. */
  savedCheckpoint: Uint8Array | undefined;
  /** The conversation before its last turn: retry and edit-and-resend start the last turn again from here. */
  beforeCheckpoint: Uint8Array | undefined;
  /** The Chat agent's checkpoint meta, kept for the checkpoints made from fx's history. */
  cpMeta: CheckpointMeta | undefined;
} = { pair: undefined, savedCheckpoint: undefined, beforeCheckpoint: undefined, cpMeta: undefined };

/**
 * Where the open project's Chat transcript is kept ("checkpoint" and "before" only in older versions).
 * "agent" is the agent's own checkpoint after its last turn: unlike one rebuilt from fx's history,
 * it holds the conversation's images, so a reload continues with them while the two agree.
 */
export const chatKey = (what: "items" | "drawn" | "checkpoint" | "before" | "agent") => `chat.${getState().projectId ?? "default"}.${what}`;

export const push = (item: ChatItem) => set((s) => ({ chat: [...s.chat, item] }));
export const patchItem = (id: number, patch: Partial<ChatItem>) =>
  set((s) => ({ chat: s.chat.map((c) => (c.id === id ? ({ ...c, ...patch } as ChatItem) : c)) }));

/** Lets go of the current agent (its MCP connection too); the next turn makes a new one. */
export function dropAgent() {
  const pair = chatAgent.pair;
  chatAgent.pair = undefined;
  void Promise.resolve(pair?.close?.()).catch(() => {});
}

/** What the Chat's transcript shows of fx's conversation, and where its last turn started (retry). */
export type ChatDrawn = Drawn & { before?: number; meta?: CheckpointMeta };
export const metaNow = (): CheckpointMeta => chatAgent.cpMeta ?? { libfxVersion: "2", toolSchemaHash: "", model: getState().settings.model };

export const saveDrawn = (history: FxHistory) =>
  kv.set(chatKey("drawn"), { ...drawnOf(history), before: readCheckpoint(chatAgent.beforeCheckpoint)?.history.length ?? 0, meta: chatAgent.cpMeta } satisfies ChatDrawn);

/** A Chat turn (or a new chat) goes into fx's session, the project's conversation; the terminal reopens on it. */
export async function toTerminal() {
  try {
    const cp = readCheckpoint(chatAgent.savedCheckpoint);
    chatAgent.cpMeta = cp?.meta ?? chatAgent.cpMeta;
    const history = cp?.history ?? [];
    await writeConversation(getState().projectId ?? "default", history, getState().settings.model);
    await saveDrawn(history);
    await (cp ? kv.set(chatKey("agent"), chatAgent.savedCheckpoint) : kv.del(chatKey("agent")));
  } catch (e) {
    console.warn("[factory] could not keep the conversation in fx's session", e);
  }
  set((s) => ({ fxRev: s.fxRev + 1 }));
}
