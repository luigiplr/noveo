// A Chat turn that a reload cuts short carries on after the reload, from where it was.
//
// While a turn runs, its steps are written down as they happen (each tool call with its input
// and result, and the reply text, throttled): a small journal beside the transcript. After a
// reload the conversation as it was before the turn gets those steps appended as fx history,
// and the agent is told to go on from there. Nothing is asked twice and no tool runs again by
// itself: a call that was still running when the page went is closed as unfinished, and the
// model decides whether to check or retry it (Linux restarted with the page, so a command it
// ran may have partly happened and its processes are gone).
//
// Hand-rolled because libfx 0.0.20 has no resume for this case: its browser agent keeps
// sessions in memory(), a mid-turn checkpoint() holds only finished turns, and the engine's
// journal (persistence + resume()) can't start from the plain checkpoints chats are saved as.
// The history entries below follow the shape libfx's own checkpoints have
// (scripts/resume-turn.test.mjs loads one in libfx, so an upgrade that changes it shows there).
//
// No imports beyond types: the test runs this file in Node.
import type { AgentUi, TurnPrompt } from "@/agent";
import type { ChatMode } from "@/plan";

/** One tool call of a turn, with the text the model wrote before it. */
type JournalStep = { text: string; id: string; name: string; args: string; ok?: boolean; output?: string };
/** One fx turn: the user's prompt (the first one's is kept apart, see TurnStore.savePrompt), or a follow-up's. */
export type JournalTurn = { prompt?: string; steps: JournalStep[]; text: string; done: boolean; startedAt: number; steering?: string[] };
/** `plan` / `ask`: a Plan or Ask turn (src/plan.ts), so it carries on read-only after a reload too. */
export type TurnJournal = { v: 1; attempts: number; turns: JournalTurn[]; plan?: boolean; ask?: boolean };

/** The mode a turn carried on from this journal runs in. */
export const turnModeOf = (j: TurnJournal | null | undefined): ChatMode => (j?.plan ? "plan" : j?.ask ? "ask" : "build");
/** Whether a turn carried on from this journal is a plan turn. */
export const isPlanTurn = (j: TurnJournal | null | undefined) => turnModeOf(j) === "plan";

/** Where a turn's journal goes (IndexedDB, beside the project's transcript). */
export type TurnStore = {
  save(journal: TurnJournal): Promise<unknown>;
  /** The turn's first prompt, written once (it can carry images). */
  savePrompt(prompt: TurnPrompt): Promise<unknown>;
  clear(): Promise<unknown>;
  /** Saves the transcript as it renders now, so a reload shows the partial reply too. */
  saveItems(): Promise<unknown> | void;
};

/** What a call still running when the page went gets as its result. */
export const INTERRUPTED =
  "Not finished: the page reloaded while this ran, and the in-tab Linux restarted with it. It may have partly run. Check its effects before running it again.";

/** The agent's next prompt after a reload cut its turn short. */
export const CONTINUE_NOTE =
  "The page reloaded during your last turn, so it stopped partway; the steps above are what you had done. Linux restarted with the page: files on disk are kept, but running commands and processes stopped. Continue the task from where you left off.";

const TEXT_SAVE_MS = 2000;
const STEP_SAVE_MS = 150;
/** A long input or result keeps this much in the journal (the model saw all of it before). */
const KEEP = 40_000;

const cut = (s: string) => (s.length > KEEP ? `${s.slice(0, KEEP)}\n… (cut after the reload)` : s);
const argsOf = (input: unknown) => {
  try { return JSON.stringify(input ?? {}, (_k, v) => (typeof v === "string" ? cut(v) : v)); } catch { return "{}"; }
};
const promptText = (p: TurnPrompt): string =>
  typeof p === "string" ? p : (p as ReadonlyArray<{ type: string; text?: string }>).flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("\n\n");
const promptImages = (p: TurnPrompt) =>
  typeof p === "string" ? [] : (p as ReadonlyArray<{ type: string }>).filter((b) => b.type === "image");

/** Whether a journal holds anything the agent did. */
const progressed = (j: TurnJournal | null | undefined) => !!j && j.turns.some((t) => t.steps.length || t.text.trim());

/** Closes a turn: a call with no result was cut off by the reload. */
function close(t: JournalTurn) {
  t.done = true;
  for (const s of t.steps) if (s.ok === undefined) { s.ok = false; s.output = INTERRUPTED; }
}

/**
 * Writes a turn's steps down as they happen. `from` is the journal of the turn being continued,
 * so a second reload keeps the first one's steps too. Call `turn(prompt)` as each fx turn starts
 * (the fix-it pass runs more than one), pass the AgentUi through `wrap`, and `end()` once the
 * conversation is saved. `mode` marks a new turn as a Plan or Ask turn; a continued one keeps `from`'s.
 */
export function recordTurns(store: TurnStore, from?: TurnJournal, onFirstStep?: () => void, mode: ChatMode = "build") {
  const journal: TurnJournal = from
    ? { ...from, turns: from.turns.map((t) => ({ ...t, steps: t.steps.map((s) => ({ ...s })) })) }
    : { v: 1, attempts: 0, turns: [], ...(mode === "build" ? {} : { [mode]: true }) };
  if (journal.turns.length) close(journal.turns.at(-1)!);
  let ended = false;
  // A new turn first drops whatever an earlier one left (it ended before it could clear it).
  let chain: Promise<unknown> = from ? Promise.resolve() : Promise.resolve().then(() => store.clear()).catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Infinity;
  const current = () => journal.turns.at(-1);

  const flush = () => {
    clearTimeout(timer);
    due = Infinity;
    if (ended) return;
    // One write at a time, in order; the journal is read when the write starts.
    chain = chain.then(async () => {
      if (ended) return;
      await Promise.all([store.save(journal), store.saveItems()]);
    }).catch(() => {});
  };
  const soon = (ms: number) => {
    const at = Date.now() + ms;
    if (at >= due) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(flush, ms);
  };
  // A reload: what is pending goes now (IndexedDB usually finishes it).
  const onHide = () => flush();
  if (typeof addEventListener === "function") addEventListener("pagehide", onHide);

  return {
    journal,
    /** An fx turn starts with this prompt; returns it, to pass on. */
    turn<P extends TurnPrompt>(prompt: P): P {
      const last = current();
      if (!last) {
        chain = chain.then(() => store.savePrompt(prompt)).catch(() => {});
        journal.turns.push({ steps: [], text: "", done: false, startedAt: Date.now() });
      } else {
        if (last) close(last);
        journal.turns.push({ prompt: cut(promptText(prompt)), steps: [], text: "", done: false, startedAt: Date.now() });
      }
      flush();
      return prompt;
    },
    /** A user's instruction joins this turn without starting another fx turn. */
    steer(prompt: TurnPrompt) {
      const t = current();
      if (!t) return;
      t.steering = [...(t.steering ?? []), cut(promptText(prompt))];
      flush();
    },
    wrap(ui: AgentUi): AgentUi {
      let first = onFirstStep;
      const step = () => { const f = first; first = undefined; f?.(); };
      return {
        ...ui,
        text(delta) {
          step();
          const t = current();
          if (t) { t.text += delta; soon(TEXT_SAVE_MS); }
          ui.text(delta);
        },
        toolStart(id, name, input) {
          step();
          const t = current();
          if (t) { t.steps.push({ text: t.text, id, name, args: argsOf(input) }); t.text = ""; soon(STEP_SAVE_MS); }
          ui.toolStart(id, name, input);
        },
        toolEnd(id, name, isError, content) {
          const s = current()?.steps.findLast((x) => x.id === id);
          if (s) { s.ok = !isError; s.output = cut(content ?? ""); soon(STEP_SAVE_MS); }
          ui.toolEnd(id, name, isError, content);
        },
      };
    },
    /** The turn is over and the conversation saved: the journal goes. */
    async end() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (typeof removeEventListener === "function") removeEventListener("pagehide", onHide);
      chain = chain.then(() => store.clear()).catch(() => {});
      await chain;
    },
  };
}

// --- after the reload: the conversation with the cut-off turn in it --------------------------

type Json = Record<string, unknown>;
/** A checkpoint's JSON: its history entries are read only for their schema version. */
type Checkpoint = Json & { history: Array<{ execution?: { schema_version?: unknown } } | null | undefined> };

/** A checkpoint's JSON and what follows it (the images it holds), or null for anything else. */
function openCheckpoint(cp: Uint8Array | undefined): { json: Checkpoint; tail: Uint8Array } | null {
  try {
    if (!cp || cp.length < 52 || String.fromCharCode(...cp.slice(0, 4)) !== "FXCP") return null;
    const n = new DataView(cp.buffer, cp.byteOffset, cp.byteLength).getUint32(44, true);
    const json = JSON.parse(new TextDecoder().decode(cp.slice(48, 48 + n)));
    return Array.isArray(json?.history) ? { json, tail: cp.slice(48 + n) } : null;
  } catch {
    return null;
  }
}

/** "FXCP", u32 version 2, u32 payload length, SHA-256 of the payload, then the payload: u32 JSON length, the JSON, the rest. */
async function sealCheckpoint(json: Json, tail: Uint8Array): Promise<Uint8Array> {
  const body = new TextEncoder().encode(JSON.stringify(json));
  const payload = new Uint8Array(4 + body.length + tail.length);
  new DataView(payload.buffer).setUint32(0, body.length, true);
  payload.set(body, 4);
  payload.set(tail, 4 + body.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", payload));
  const out = new Uint8Array(44 + payload.length);
  out.set([0x46, 0x58, 0x43, 0x50]);
  const v = new DataView(out.buffer);
  v.setUint32(4, 2, true);
  v.setUint32(8, payload.length, true);
  out.set(hash, 12);
  out.set(payload, 44);
  return out;
}

function historyTurn(user: string, t: JournalTurn, schema: number): Json {
  const now = Date.now();
  return {
    kind: "assistant",
    user: { text: user, images: [] },
    assistant: t.text,
    provider_replay: null,
    execution: {
      schema_version: schema,
      tool_steps: t.steps.map((s) => {
        const output = s.output ?? INTERRUPTED;
        const bytes = new TextEncoder().encode(output).length;
        return {
          assistant: s.text,
          provider_replay: null,
          tool_calls: [{ id: s.id, name: s.name, arguments_json: s.args, provider_result: null }],
          tool_results: [{
            tool_call_id: s.id, tool_name: s.name, status: s.ok ? "success" : "failure", output,
            output_handle: null, preview: null, output_bytes: bytes, stored_output_bytes: bytes, truncated: false,
            provider_native: false, review_feedback: false, created_at_ms: now, permission_feedback: [],
            committed_file_presentation: null, command_output_replay: null, command_process_presentation: null, terminal_action_presentation: null,
          }],
        };
      }),
      files: [],
      steering: [],
      turn_summary: {
        started_at_ms: t.startedAt, completed_at_ms: now, thinking_duration_ms: 0, turn_duration_ms: Math.max(0, now - t.startedAt),
        token_progress: { input_tokens: 0, output_tokens: 0, input_exact: false, output_exact: false },
      },
    },
  };
}

export type Resume = { checkpoint: Uint8Array | undefined; prompt: TurnPrompt; journal: TurnJournal };

/**
 * The conversation to continue from and the prompt that continues it. `before` is the
 * conversation as it was before the turn, `first` the turn's prompt. A turn cut off before it
 * did anything simply runs again from its prompt.
 */
export async function resumeFrom(before: Uint8Array | undefined, journal: TurnJournal | null, first: TurnPrompt, model: string): Promise<Resume> {
  const j: TurnJournal = journal ?? { v: 1, attempts: 0, turns: [] };
  if (!progressed(j)) return { checkpoint: before, prompt: first, journal: { ...j, turns: [] } };
  const open = openCheckpoint(before);
  const json: Checkpoint = open?.json ?? { history: [], usage: { input_tokens: null, output_tokens: null, cache_read_tokens: null, cache_write_tokens: null, reasoning_tokens: null }, meta: { libfxVersion: "2", toolSchemaHash: "", model } };
  const schema = Number(json.history.findLast((h) => h?.execution?.schema_version)?.execution?.schema_version ?? 10);
  const turns = j.turns.map((t) => ({ ...t, steps: t.steps.map((s) => ({ ...s })) }));
  for (const t of turns) close(t);
  // A rebuilt turn's execution schema has no portable steering entry. Keep each steered
  // instruction as an empty follow-up history turn after the work it redirected.
  const history = [...json.history, ...turns.flatMap((t, i) => [
    historyTurn(i === 0 ? promptText(first) : (t.prompt ?? ""), t, schema),
    ...(t.steering ?? []).map((text) => historyTurn(text, { steps: [], text: "", done: true, startedAt: t.startedAt }, schema)),
  ])];
  const checkpoint = await sealCheckpoint({ ...json, history }, open?.tail ?? new Uint8Array(4));
  // The images of the first message aren't in the rebuilt history: they come along again.
  const images = promptImages(first);
  const prompt: TurnPrompt = images.length
    ? ([{ type: "text", text: `${CONTINUE_NOTE} The images from the first message are attached again.` }, ...images] as TurnPrompt)
    : CONTINUE_NOTE;
  return { checkpoint, prompt, journal: { ...j, turns } };
}
