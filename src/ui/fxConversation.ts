// A project's conversation is fx's own saved session: the one the fx terminal is on (the one it
// saved last). The Chat reads its history from that session and writes each of its turns back
// into it, keeping the rest of fx's record, so the terminal and the Chat's agent continue one
// record and there is no second copy to drift. The Chat keeps only how it draws the turns (its
// transcript, with images, plan cards and screenshots fx doesn't keep), and redraws it from
// fx's history whenever the two disagree (`inStep`).
import { kv } from "./kv";
import { SHARED_ID, writeCheckpoint, type FxHistory } from "./fxSync";
import { costOf, formatUsd } from "./prices";
import { modelLabel } from "./modelNames";
import type { ChatItem } from "./factory";

type Rec = { bytes: Uint8Array; revision: string; updatedAtMs: number };
const sessionKey = (project: string, id: string) => `fx.${project}.session.${id}`;
const listKey = (project: string) => `fx.${project}.sessions`;
const currentKey = (project: string) => `fx.${project}.current`;

/** The session the conversation lives in: the terminal's latest, or the one the Chat starts. */
export async function currentSessionId(project: string): Promise<string> {
  return (await kv.get<string>(currentKey(project))) ?? SHARED_ID;
}

/** fx saved this session: it is the conversation now (fxHost's session store). */
export const followSession = (project: string, id: string) => kv.set(currentKey(project), id);

/** fx removed a session: if it was the conversation, the next one starts fresh. */
export async function forgetSession(project: string, id: string) {
  if ((await kv.get<string>(currentKey(project))) === id) await kv.del(currentKey(project));
}

/** The session the terminal opens on, or null for a fresh one. */
export async function resumeId(project: string): Promise<string | null> {
  const id = await currentSessionId(project);
  return (await kv.get(sessionKey(project, id))) ? id : null;
}

export type Conversation = { id: string; history: FxHistory; model?: string };

const decode = (bytes: Uint8Array) => {
  try { return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, any>; } catch { return null; }
};

export async function readConversation(project: string): Promise<Conversation> {
  const id = await currentSessionId(project);
  const rec = await kv.get<Rec>(sessionKey(project, id));
  const json = rec ? decode(rec.bytes) : null;
  return { id, history: Array.isArray(json?.history) ? json.history : [], model: json?.preferences?.model };
}

/**
 * After a Chat turn: its history goes into the conversation's session. What fx keeps there
 * besides the history (its settings, permissions, where its context starts) stays as it was.
 */
export async function writeConversation(project: string, history: FxHistory, model: string) {
  if (!history.length) return resetConversation(project);
  const id = await currentSessionId(project);
  const prev = await kv.get<Rec>(sessionKey(project, id));
  const base = (prev && decode(prev.bytes)) || {};
  const now = Date.now();
  const start = Number(base.context_history_start ?? 0);
  const record = {
    origin_workspace_root: "/",
    workspace_root: "/",
    created_at_ms: now,
    conversation_language: "und-Latn",
    total_input_tokens: 0,
    total_output_tokens: 0,
    permission_state: { schema_version: 2, next_generation: 1, rules: [] },
    ...base,
    id,
    updated_at_ms: now,
    preferences: { effort: "auto", fast_mode: false, provider: "gateway", ...base.preferences, model },
    history,
    // fx's context starts after what it compacted; a shorter history than that starts at the top.
    context_history_start: start <= history.length ? start : 0,
  };
  await kv.set(sessionKey(project, id), {
    bytes: new TextEncoder().encode(JSON.stringify(record)),
    revision: String(Number(prev?.revision ?? 0) + 1),
    updatedAtMs: now,
  } satisfies Rec);
  const ids = (await kv.get<string[]>(listKey(project))) ?? [];
  if (!ids.includes(id)) await kv.set(listKey(project), [...ids, id]);
}

/**
 * A new chat: the conversation is the Chat's own session again, empty. A session fx made
 * stays in fx's list, where /resume can still open it.
 */
export async function resetConversation(project: string) {
  await kv.del(sessionKey(project, SHARED_ID));
  await kv.set(listKey(project), ((await kv.get<string[]>(listKey(project))) ?? []).filter((x) => x !== SHARED_ID));
  await kv.del(currentKey(project));
}

const NO_USAGE = { input_tokens: null, output_tokens: null, cache_read_tokens: null, cache_write_tokens: null, reasoning_tokens: null };
export type CheckpointMeta = { libfxVersion?: string; toolSchemaHash?: string; model?: string };

/** The Chat agent's checkpoint for a history (fx's sessions and checkpoints carry it the same way). */
export const checkpointOf = (history: FxHistory, meta: CheckpointMeta) => writeCheckpoint({ history, usage: NO_USAGE, meta });

// --- what the Chat's transcript was drawn from ---------------------------------------------

/** The history the transcript shows, in short: how many turns and the last one. */
export type Drawn = { turns: number; last: string };
export const drawnOf = (history: FxHistory): Drawn => {
  const t = history.at(-1);
  return { turns: history.length, last: t ? `${(t.user?.text ?? "").slice(0, 400)}\0${(t.assistant ?? "").slice(0, 400)}` : "" };
};
export const inStep = (a: Drawn | null | undefined, b: Drawn) => !!a && a.turns === b.turns && a.last === b.last;

// --- fx's turns as the Chat draws them -------------------------------------------------------

const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));

/** A tool call in a few words, from fx's saved arguments. */
function argOf(a: Record<string, unknown>): string {
  const v = a.path ?? a.file_path ?? a.command ?? a.cmd ?? a.pattern ?? a.query ?? a.url ?? "";
  return str(v).split("\n")[0].slice(0, 120);
}

const parse = (json: string | undefined): Record<string, unknown> => {
  try { const v = JSON.parse(json ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
};

/** What the Chat's status line says while fx runs a tool. */
export function fxActivity(name: string, json: string | undefined): string {
  const a = parse(json);
  const arg = argOf(a);
  if (/^(bash|exec|shell)/.test(name)) return `$ ${arg.slice(0, 40)}`;
  if (/^read/.test(name)) return `reading ${arg}`;
  if (/^(edit|patch|apply_patch)/.test(name)) return `editing ${arg}`;
  if (/^write/.test(name)) return `writing ${arg}`;
  if (/^(glob|grep|search|list)/.test(name)) return "looking through the files";
  return name.replace(/_/g, " ");
}

/** The tool running now in an unfinished turn, as fxActivity says it, or "thinking". */
export function runningActivity(turn: FxHistory[number] | undefined): string {
  for (const step of [...(turn?.execution?.tool_steps ?? [])].reverse()) {
    const open = step.tool_calls?.find((c) => !step.tool_results?.some((r) => r.tool_call_id === c.id));
    if (open) return fxActivity(open.name, open.arguments_json);
  }
  return "thinking";
}

/**
 * fx's history entries as Chat items. `open` draws the last turn as still running: its tools
 * without a result spin, and it has no closing line yet. `id` gets a key per item (turn and
 * slot), so a turn drawn again as it grows can keep its items' ids and nothing remounts.
 */
export function fxItems(history: FxHistory, opts: { id: (key: string) => number; preset: string; model?: string; open?: boolean }): ChatItem[] {
  const items: ChatItem[] = [];
  history.forEach((t, i) => {
    const open = !!opts.open && i === history.length - 1;
    items.push({ kind: "user", id: opts.id(`${i}:u`), text: t.user?.text ?? "" });
    (t.execution?.tool_steps ?? []).forEach((step, s) => {
      if (step.assistant?.trim()) items.push({ kind: "agent", id: opts.id(`${i}:a${s}`), text: step.assistant });
      for (const call of step.tool_calls ?? []) {
        const result = step.tool_results?.find((r) => r.tool_call_id === call.id);
        const input = parse(call.arguments_json);
        const kept = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === "string" && v.length > 6000 ? v.slice(0, 6000) + "\n…" : v]));
        items.push({
          kind: "tool", id: opts.id(`${i}:t${call.id}`), callId: call.id, name: call.name, arg: argOf(input),
          state: !result ? (open ? "run" : "error") : result.status && result.status !== "success" ? "error" : "done",
          detail: result?.output?.slice(0, 4000), input: kept,
        });
      }
    });
    if (t.assistant?.trim()) items.push({ kind: "agent", id: opts.id(`${i}:r`), text: t.assistant });
    if (open) return;
    const sum = t.execution?.turn_summary;
    const tokens = sum?.token_progress;
    const cost = opts.model && tokens ? costOf({ inputTokens: tokens.input_tokens, outputTokens: tokens.output_tokens }, opts.model, opts.preset) ?? undefined : undefined;
    const parts = [
      sum?.completed_at_ms ? `Done${sum.turn_duration_ms ? ` in ${(sum.turn_duration_ms / 1000).toFixed(1)} s` : ""}` : "Stopped",
      "in fx",
      opts.model ? modelLabel(opts.model) : "",
      cost ? formatUsd(cost) : "",
    ].filter(Boolean);
    items.push({ kind: "meta", id: opts.id(`${i}:m`), text: parts.join(" · "), tone: "muted", ...(cost ? { cost } : {}) });
  });
  return items;
}
