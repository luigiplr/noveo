// The room's agent turns, one at a time: a lock (the turn running now) and a queue of asks.
// Pure, over plain values, so scripts/collab.test.mjs can drive it; src/collab/session.ts keeps
// the state in the shared Y.Doc and applies these in transactions.
//
// Each ask says whose AI it runs on. "own": the asker's tab runs it with the asker's model.
// "shared": the owner's tab runs it with the owner's model, while the owner shares it. Only the
// first ask that can run now starts (one waiting on the owner's AI is passed over until it's
// back), and only in the tab whose AI it needs: there is one such tab per ask, so two tabs never
// both start one.

/** A person in the room: their presence id (the Yjs awareness client id), name and colour. */
export type Person = { id: number; name: string; color: string };

export type AskImage = { data: string; mimeType: string; url: string; name?: string };
export type AskFile = { name: string; text: string };

export type Ask = {
  id: string;
  by: Person;
  text: string;
  images?: AskImage[];
  files?: AskFile[];
  /** Asked in Plan or Ask mode: the turn plans or answers, and changes nothing. */
  plan?: boolean;
  ask?: boolean;
  ai: "own" | "shared";
  at: number;
};

export type Turn = {
  ask: Ask;
  /** Whose tab, and so whose AI, runs it. */
  runner: Person;
  startedAt: number;
};

export type TurnState = { running: Turn | null; queue: Ask[] };

export type Room = {
  /** The owner's presence id: who started sharing. */
  owner: number;
  /** Whether the owner shares their AI now. */
  sharing: boolean;
  /** Presence ids of everyone here now. */
  present: ReadonlySet<number>;
};

export const EMPTY: TurnState = { running: null, queue: [] };

/**
 * Who runs an ask: a presence id, "wait" (it needs the owner's AI and that isn't on offer now),
 * or "drop" (its asker left, and it was to run on their AI).
 */
export function whoRuns(ask: Ask, room: Room): number | "wait" | "drop" {
  if (ask.ai === "own") return room.present.has(ask.by.id) ? ask.by.id : "drop";
  return room.sharing && room.present.has(room.owner) ? room.owner : "wait";
}

export const enqueue = (s: TurnState, ask: Ask): TurnState => ({ ...s, queue: [...s.queue, ask] });

/** Takes an ask back out of the queue (its asker removed it). */
export const unqueue = (s: TurnState, id: string): TurnState => ({ ...s, queue: s.queue.filter((a) => a.id !== id) });

/** The first ask that can run now (not waiting on the owner's AI), or null. */
const firstRunnable = (s: TurnState, room: Room) => s.queue.find((a) => whoRuns(a, room) !== "wait") ?? null;

/** The ask `me` should start now, or null: nothing runs, and the next runnable ask is theirs to run. */
export function nextFor(s: TurnState, me: number, room: Room): Ask | null {
  if (s.running) return null;
  const next = firstRunnable(s, room);
  return next && whoRuns(next, room) === me ? next : null;
}

/** That ask starts in `runner`'s tab. Refused (null) if something runs or it isn't the next one to. */
export function start(s: TurnState, askId: string, runner: Person, room: Room, now: number): TurnState | null {
  const next = s.running ? null : firstRunnable(s, room);
  if (!next || next.id !== askId || whoRuns(next, room) !== runner.id) return null;
  return { running: { ask: next, runner, startedAt: now }, queue: s.queue.filter((a) => a !== next) };
}

/** The running turn ended (done, failed or stopped). Only its runner's call counts. */
export function finish(s: TurnState, askId: string): TurnState {
  return s.running?.ask.id === askId ? { ...s, running: null } : s;
}

/**
 * After people left: a turn whose runner is gone is released (returned as `stopped`, so the
 * chat can say so), and own-AI asks of people who left are dropped.
 */
export function reap(s: TurnState, room: Room): { state: TurnState; stopped: Turn | null; dropped: Ask[] } {
  const stopped = s.running && !room.present.has(s.running.runner.id) ? s.running : null;
  const dropped = s.queue.filter((a) => whoRuns(a, room) === "drop");
  if (!stopped && !dropped.length) return { state: s, stopped: null, dropped };
  return { state: { running: stopped ? null : s.running, queue: s.queue.filter((a) => !dropped.includes(a)) }, stopped, dropped };
}

/** The asks waiting on the owner's AI, which isn't on offer now: the chat says so. */
export const waiting = (s: TurnState, room: Room) => s.queue.filter((a) => whoRuns(a, room) === "wait");
