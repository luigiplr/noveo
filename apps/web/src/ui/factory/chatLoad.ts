// Reading the open project's Chat back: its transcript and fx's session on boot or on opening
// a project (a turn a reload cut short carries on), and a shared session's transcript.
import { kv } from "../kv";
import { readCheckpoint } from "../fxSync";
import { checkpointOf, drawnOf, fxItems, inStep, readConversation, writeConversation } from "../fxConversation";
import { cutTurn, dropTurn } from "../reloadResume";
import { chatAgent, chatKey, metaNow, saveDrawn, type ChatDrawn } from "./conversation";
import { getState, nextId, seenIds, set, type ChatItem } from "./store";
import { forgetTerminalTurn } from "./terminalSync";
import { resumeAfterReload } from "./turn";

let loadedFor: string | null = null;
export async function loadChat() {
  const project = getState().projectId;
  const p = project ?? "default";
  const [items, conv, drawn, legacyCp, legacyBefore, cut] = await Promise.all([
    kv.get<ChatItem[]>(chatKey("items")),
    readConversation(p),
    kv.get<ChatDrawn>(chatKey("drawn")).catch(() => undefined),
    kv.get<Uint8Array>(chatKey("checkpoint")).catch(() => undefined),
    kv.get<Uint8Array | null>(chatKey("before")).catch(() => undefined),
    cutTurn(p),
  ]);
  let history = conv.history;
  let shown = drawn ?? null;
  let before = drawn?.before;
  chatAgent.cpMeta = drawn?.meta;
  // The Chat once kept a copy of the conversation of its own: it moves into fx's session, once.
  const legacy = readCheckpoint(legacyCp ?? undefined);
  if (legacy) {
    if (!history.length && legacy.history.length) {
      history = legacy.history;
      await writeConversation(p, history, legacy.meta?.model ?? getState().settings.model).catch(() => {});
    }
    shown ??= drawnOf(legacy.history);
    before ??= readCheckpoint(legacyBefore ?? undefined)?.history.length;
    chatAgent.cpMeta ??= legacy.meta;
    void Promise.all([kv.del(chatKey("checkpoint")), kv.del(chatKey("before"))]).catch(() => {});
  }
  // fx's session is the conversation: a transcript drawn from another one is drawn again from it.
  let list = items ?? [];
  const redrawn = !inStep(shown, drawnOf(history)) && (history.length > 0 || list.length > 0);
  if (redrawn) {
    list = fxItems(history, { id: () => nextId(), preset: getState().settings.preset, model: conv.model });
    void dropTurn(p);
  }
  seenIds(list.map((c) => c.id));
  chatAgent.savedCheckpoint = history.length ? await checkpointOf(history, metaNow()) : undefined;
  // An fx turn shown from the project before is not this one's (terminalStep).
  forgetTerminalTurn();
  if (getState().fxTurn) set({ fxTurn: false });
  // A turn a reload cut short: it carries on once Linux is up (resumeAfterReload), unless it
  // has had its tries. Nothing of it still runs.
  const asked = list.findLast((c) => c.kind === "user");
  const stopped = !redrawn && !!asked && (list.at(-1)!.kind !== "meta" || cut !== "none");
  // Retry starts the last Chat turn again from where it began; a cut turn, from all of it.
  chatAgent.beforeCheckpoint = stopped ? chatAgent.savedCheckpoint : history.length ? await checkpointOf(history.slice(0, Math.min(before ?? history.length - 1, history.length)), metaNow()) : undefined;
  if (stopped) {
    list = list.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" as const } : c));
    if (cut === "spent") {
      list.push({ kind: "meta", id: nextId(), text: "Stopped by a reload.", tone: "muted" });
      void dropTurn(p);
    }
  }
  if (stopped || redrawn) void kv.set(chatKey("items"), list).catch(() => {});
  if (redrawn || legacy) void saveDrawn(history).catch(() => {});
  chatAgent.pair = undefined;
  if (getState().projectId !== project) return; // another project opened meanwhile: its read wins
  loadedFor = project;
  set({ chat: list, chatReady: true });
  if (stopped && cut !== "spent") resumeAfterReload(p, asked);
}

/** The project whose Chat was read back last. */
export const chatLoadedFor = () => loadedFor;

/** The room's transcript becomes this tab's (kept with the project only when it is ours). */
export function adoptChat(items: ChatItem[], keep: boolean) {
  seenIds(items.map((c) => c.id));
  set({ chat: items });
  if (keep) void kv.set(chatKey("items"), items).catch(() => {});
}
