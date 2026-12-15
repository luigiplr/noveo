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
import { isCli } from "@/harness/catalog";
import { harnessFor, harnessState, loadHarness } from "@/harness/state";

let loadedFor: string | null = null;
export async function loadChat() {
  const project = getState().projectId;
  const p = project ?? "default";
  await loadHarness();
  const harness = harnessFor(harnessState(), project);
  if (isCli(harness)) {
    await import("@/harness/headless/chat").then((m) => m.loadHeadlessChat(harness, project));
    loadedFor = project;
    return;
  }
  void import("@/harness/headless/chat").then((m) => m.stopOtherHeadless());
  const [items, conv, drawn, legacyCp, legacyBefore, cut, agentCp] = await Promise.all([
    kv.get<ChatItem[]>(chatKey("items")),
    readConversation(p),
    kv.get<ChatDrawn>(chatKey("drawn")).catch(() => undefined),
    kv.get<Uint8Array>(chatKey("checkpoint")).catch(() => undefined),
    kv.get<Uint8Array | null>(chatKey("before")).catch(() => undefined),
    cutTurn(p),
    kv.get<Uint8Array>(chatKey("agent")).catch(() => undefined),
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
  // With no turn finished yet there is nothing drawn to compare (it is saved as a turn ends):
  // an empty conversation is in step with a transcript that only holds a turn in progress.
  const redrawn = !inStep(shown, drawnOf(history)) && (history.length > 0 || (!!shown && shown.turns > 0));
  if (redrawn) {
    // A turn a reload cut short isn't in fx's history yet: its part of the transcript (from its
    // message on) stays, after the redrawn turns, so it can carry on.
    const from = cut !== "none" ? list.findLastIndex((c) => c.kind === "user") : -1;
    const cutTail = from >= 0 && !fxHasAsk(history, list[from]!) ? list.slice(from) : [];
    list = [...fxItems(history, { id: () => nextId(), preset: getState().settings.preset, model: conv.model }), ...cutTail];
    if (!cutTail.length) void dropTurn(p);
  }
  seenIds(list.map((c) => c.id));
  // The agent's own checkpoint while it is still fx's conversation (it keeps the images);
  // otherwise one made from fx's history.
  const own = readCheckpoint(agentCp ?? undefined);
  chatAgent.savedCheckpoint = !history.length ? undefined
    : own && inStep(drawnOf(own.history), drawnOf(history)) ? agentCp! : await checkpointOf(history, metaNow());
  // An fx turn shown from the project before is not this one's (terminalStep).
  forgetTerminalTurn();
  if (getState().fxTurn) set({ fxTurn: false });
  // A turn a reload cut short: it carries on once Linux is up (resumeAfterReload), unless it
  // has had its tries. Nothing of it still runs.
  const asked = list.findLast((c) => c.kind === "user");
  const carried = redrawn && cut !== "none" && !!asked && list.at(-1)!.kind !== "meta" && !fxHasAsk(history, asked);
  const stopped = (!redrawn || carried) && !!asked && (list.at(-1)!.kind !== "meta" || cut !== "none");
  // Retry starts the last Chat turn again from where it began; a cut turn, from all of it.
  chatAgent.beforeCheckpoint = stopped ? chatAgent.savedCheckpoint : history.length ? await checkpointOf(history.slice(0, Math.min(before ?? history.length - 1, history.length)), metaNow()) : undefined;
  // Only fx carries a cut turn on: with a CLI picked it would run beside it, so it ends here.
  const resume = stopped && cut !== "spent" && !(await loadHarness().then(() => isCli(harnessFor(harnessState(), p)), () => false));
  if (stopped) {
    list = list.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" as const } : c));
    if (!resume) {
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
  if (resume) resumeAfterReload(p, asked);
}

/** Whether fx's history already ends with this message's turn (it finished before the reload). */
function fxHasAsk(history: Awaited<ReturnType<typeof readConversation>>["history"], asked: ChatItem) {
  return asked.kind === "user" && !!asked.text.trim() && (history.at(-1)?.user?.text ?? "").includes(asked.text.trim());
}

/** The project whose Chat was read back last. */
export const chatLoadedFor = () => loadedFor;

/** The room's transcript becomes this tab's (kept with the project only when it is ours). */
export function adoptChat(items: ChatItem[], keep: boolean) {
  seenIds(items.map((c) => c.id));
  set({ chat: items });
  if (keep) void kv.set(chatKey("items"), items).catch(() => {});
}
