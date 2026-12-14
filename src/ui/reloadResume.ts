// The browser half of carrying a turn on after a reload (src/ui/resumeTurn.ts): the journal in
// IndexedDB beside the project's transcript, and the wait until the turn can go on.
//
// Two tabs never both carry one on: a project is open in one tab at a time (its Web Lock in
// src/projects.ts), and the turn waits until this tab holds it. Each try is counted in the
// journal first, so a turn that keeps ending in a reload (one that crashes the tab) stops after
// two and keeps its retry button.
import type { TurnPrompt } from "@/agent";
import type { ChatMode } from "@/plan";
import { kv } from "./kv";
import { recordTurns, resumeFrom, type Resume, type TurnJournal } from "./resumeTurn";

const journalKey = (project: string) => `chat.${project}.turn`;
const promptKey = (project: string) => `chat.${project}.turnPrompt`;
const MAX_TRIES = 2;
/** How long a turn waits, once Linux is up, for a model to be ready (sign-ins load after boot). */
const BLOCKED_MS = 60_000;

/** Records a turn of `project` as it runs (recordTurns, kept in IndexedDB). */
export function turnRecorder(project: string, saveItems: () => Promise<unknown> | void, from?: TurnJournal, onFirstStep?: () => void, mode: ChatMode = "build") {
  return recordTurns({
    save: (j) => kv.set(journalKey(project), j),
    savePrompt: (p) => kv.set(promptKey(project), p),
    clear: () => Promise.all([kv.del(journalKey(project)), kv.del(promptKey(project))]),
    saveItems,
  }, from, onFirstStep, mode);
}

/** Drops a project's journal (a deleted project, a new chat). */
export const dropTurn = (project: string) => Promise.all([kv.del(journalKey(project)), kv.del(promptKey(project))]).catch(() => {});

/**
 * What `project` holds of a turn a reload cut short: "open" (its journal; a turn ends by
 * clearing it), "spent" when it has had its tries, or "none".
 */
export async function cutTurn(project: string): Promise<"open" | "spent" | "none"> {
  const j = await kv.get<TurnJournal>(journalKey(project)).catch(() => undefined);
  return !j ? "none" : j.attempts >= MAX_TRIES ? "spent" : "open";
}

type Asked = { text: string; images?: { data: string; mimeType: string }[]; files?: { name: string; text: string }[] };

/** The prompt a message went as (send in factory.ts builds it the same way). */
export function promptOfItem(m: Asked): TurnPrompt {
  const text = [m.text, ...(m.files ?? []).map((f) => `${f.name}:\n\`\`\`\n${f.text}\n\`\`\``)].filter(Boolean).join("\n\n");
  const images = m.images ?? [];
  return images.length
    ? [...(text ? [{ type: "text" as const, text }] : []), ...images.map((im) => ({ type: "image" as const, data: im.data, mimeType: im.mimeType }))]
    : text;
}

/** Counts this try and builds the conversation to go on from, or null when it has had its tries. */
export async function prepareResume(project: string, before: Uint8Array | undefined, asked: Asked, model: string): Promise<Resume | null> {
  const [j, first] = await Promise.all([
    kv.get<TurnJournal>(journalKey(project)).catch(() => undefined),
    kv.get<TurnPrompt>(promptKey(project)).catch(() => undefined),
  ]);
  const journal: TurnJournal = j ?? { v: 1, attempts: 0, turns: [] };
  if (journal.attempts >= MAX_TRIES) return null;
  journal.attempts++;
  await kv.set(journalKey(project), journal);
  return resumeFrom(before, journal, first ?? promptOfItem(asked), model);
}

export type GiveUp = "failed" | "blocked" | "stopped";

/**
 * Runs `run` once this tab holds `project` and `ready()` says Linux is up, and `blocked()` has
 * no reason to wait (a model still being set up). Gives up when `failed()`, when still blocked
 * a minute on, or on the returned cancel ("stopped").
 */
export function whenReady(o: {
  project: string;
  ready(): boolean;
  failed(): boolean;
  blocked(): string | null;
  subscribe(listener: () => void): () => void;
  run(): void;
  giveUp(why: GiveUp): void;
}): () => void {
  let done = false;
  let off = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held: () => string | null = () => null;
  // Out of the store's listener loop: both of these set state.
  const finish = (then: () => void) => {
    if (done) return;
    done = true;
    off();
    clearTimeout(timer);
    queueMicrotask(then);
  };
  const check = () => {
    if (done) return;
    if (o.failed()) return finish(() => o.giveUp("failed"));
    if (!o.ready() || held() !== o.project) return;
    if (o.blocked()) { timer ??= setTimeout(() => finish(() => o.giveUp("blocked")), BLOCKED_MS); return; }
    finish(o.run);
  };
  off = o.subscribe(check);
  void import("@/projects").then((m) => { held = m.heldId; check(); }).catch(() => finish(() => o.giveUp("failed")));
  return () => finish(() => o.giveUp("stopped"));
}
