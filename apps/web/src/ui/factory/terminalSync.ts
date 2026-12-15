// The fx terminal's turns in the Chat: a turn running there shows its steps as they come, and
// one that finished becomes part of the Chat's conversation (fx's session is the project's).
import { kv } from "../kv";
import { rest } from "@/pilot";
import { finishedHistory, readCheckpoint, sameTurn, type FxHistory } from "../fxSync";
import { checkpointOf, fxItems, runningActivity } from "../fxConversation";
import { chatAgent, chatKey, dropAgent, metaNow, saveDrawn } from "./conversation";
import { getState, nextId, set, type ChatItem } from "./store";

/** The Chat before an fx turn's steps were shown in it (terminalStep), or null when none show. */
let chatBeforeFx: ChatItem[] | null = null;
/** The running fx turn's items' ids, by slot, so it redraws in place as it grows. */
const fxIds = new Map<string, number>();
const fxId = (key: string) => { let id = fxIds.get(key); if (id === undefined) fxIds.set(key, (id = nextId())); return id; };
/** An fx session record, as far as the Chat reads it. */
type FxRecord = Record<string, unknown> & { preferences?: { model?: unknown } };
const fxModel = (json: FxRecord | null) => (json?.preferences?.model as string | undefined) || getState().settings.model.trim() || undefined;

/**
 * fx saved a step of a turn still running: the Chat shows the turn so far, with its status
 * line, as the fx tab shows a Chat turn (FxMirror), and holds its own sends until the turn
 * ends (cannotSend). Nothing is saved here; fromTerminal keeps the turn once it is done.
 */
export function terminalStep(project: string, bytes: Uint8Array) {
  if (project !== (getState().projectId ?? "default") || getState().busy) return;
  let json: FxRecord | null = null;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { return; }
  const history: FxHistory = Array.isArray(json?.history) ? json.history : [];
  const last = history.at(-1);
  if (!last || last.execution?.turn_summary?.completed_at_ms) return;
  const mine = readCheckpoint(chatAgent.savedCheckpoint)?.history ?? [];
  const prior = history.slice(0, -1);
  const continues = prior.length === mine.length && mine.every((t, i) => sameTurn(t, prior[i]));
  if (!chatBeforeFx) fxIds.clear();
  chatBeforeFx ??= getState().chat;
  const opts = { preset: getState().settings.preset, model: fxModel(json) };
  const base = continues ? chatBeforeFx : fxItems(prior, { ...opts, id: (k) => fxId(`p${k}`) });
  set({
    fxTurn: true,
    activity: runningActivity(last),
    turnStartedAt: getState().turnStartedAt ?? Date.now(),
    chat: [...base, ...fxItems([last], { ...opts, id: fxId, open: true })],
  });
}

/** fx restarted or exited without finishing its turn: the Chat goes back to what it had. */
export function terminalIdle() {
  if (!getState().fxTurn && !chatBeforeFx) return;
  if (!getState().busy) rest();
  const base = chatBeforeFx ?? getState().chat;
  chatBeforeFx = null;
  fxIds.clear();
  set({ fxTurn: false, chat: base, ...(getState().busy ? {} : { activity: "", turnStartedAt: null }) });
}

/**
 * A turn finished in the fx terminal: fx's session is the conversation, so the Chat's agent
 * continues from it and the transcript draws the turn (in place of its live steps).
 */
export async function fromTerminal(project: string, bytes: Uint8Array) {
  if (project !== (getState().projectId ?? "default") || getState().busy) return;
  const history = finishedHistory(bytes);
  if (!history?.length) return;
  rest();
  let json: FxRecord | null = null;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch {}
  const mine = readCheckpoint(chatAgent.savedCheckpoint)?.history ?? [];
  // The Chat as it was before the turn's steps showed (terminalStep), to add the turn to.
  const base = chatBeforeFx ?? getState().chat;
  const live = chatBeforeFx !== null;
  chatBeforeFx = null;
  if (getState().fxTurn) set({ fxTurn: false, activity: "", turnStartedAt: null });
  if (history.length === mine.length && sameTurn(history.at(-1), mine.at(-1))) { fxIds.clear(); if (live) set({ chat: base }); return; } // in step already
  // The terminal went on from this conversation, or started another one (/resume).
  const continues = mine.length < history.length && mine.every((t, i) => sameTurn(t, history[i]));
  chatAgent.savedCheckpoint = await checkpointOf(history, metaNow());
  chatAgent.beforeCheckpoint = await checkpointOf(history.slice(0, -1), metaNow());
  dropAgent();
  const added = continues ? history.slice(mine.length) : history;
  // One new turn keeps the ids its live steps had, so it doesn't redraw.
  const id = added.length === 1 && live ? fxId : () => nextId();
  const items = fxItems(added, { id, preset: getState().settings.preset, model: fxModel(json) });
  fxIds.clear();
  set({ chat: continues ? [...base, ...items] : items });
  await Promise.all([saveDrawn(history), kv.set(chatKey("items"), getState().chat)]).catch(() => {});
}

/** Another project's Chat was read back: an fx turn shown from the one before is not its. */
export function forgetTerminalTurn() {
  chatBeforeFx = null;
  fxIds.clear();
}
