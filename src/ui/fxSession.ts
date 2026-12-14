// The session record fx-term resumes (`--resume <id>`), as the Chat writes it after a turn.
// fx-term only takes a record whose keys come in its own order: in any other order --resume
// quietly starts a fresh session and the ƒx pane shows none of the Chat's history. So the
// record is built in that order, keeping what fx stored before (`base`); keys fx adds that
// aren't listed here go last. scripts/fx-session.test.mjs pins the order.
// No imports beyond types: the test runs this file in Node.

/** fx's own key order for a session record. */
export const SESSION_KEYS = [
  "id", "origin_workspace_root", "workspace_root", "created_at_ms", "updated_at_ms", "conversation_language",
  "preferences", "history", "total_input_tokens", "total_output_tokens", "context_history_start", "permission_state",
] as const;

export function sessionRecord(base: Record<string, unknown>, id: string, history: unknown[], model: string, now: number): Record<string, unknown> {
  const start = Number(base.context_history_start ?? 0);
  const record: Record<string, unknown> = {
    id,
    origin_workspace_root: base.origin_workspace_root ?? "/",
    workspace_root: base.workspace_root ?? "/",
    created_at_ms: base.created_at_ms ?? now,
    updated_at_ms: now,
    conversation_language: base.conversation_language ?? "und-Latn",
    // model leads, as in fx's own record, and is always the Chat's.
    preferences: Object.assign({ model, effort: "auto", fast_mode: false, provider: "gateway" }, base.preferences, { model }),
    history,
    total_input_tokens: base.total_input_tokens ?? 0,
    total_output_tokens: base.total_output_tokens ?? 0,
    // fx's context starts after what it compacted; a shorter history than that starts at the top.
    context_history_start: start <= history.length ? start : 0,
    permission_state: base.permission_state ?? { schema_version: 2, next_generation: 1, rules: [] },
  };
  for (const [k, v] of Object.entries(base)) if (!(k in record)) record[k] = v;
  return record;
}
