// A saved conversation libfx refuses ("Invalid libfx journal": history its core can't fold,
// such as a turn cut off before its end was written) would fail every turn after it. The chat
// carries on instead: first from the conversation's finished turns, then from none.
import { checkpointOf, type CheckpointMeta } from "./fxConversation";
import { readCheckpoint } from "./fxSync";

/** Whether a turn's error is libfx refusing the conversation it started from. */
export const isJournalError = (error: unknown) => /libfx journal|FX_JOURNAL_INVALID/i.test(typeof error === "string" ? error : JSON.stringify(error ?? ""));

/** Checkpoints to try in turn after `cp` was refused: its finished turns only, then a fresh start. */
export async function fallbacks(cp: Uint8Array | undefined, meta: CheckpointMeta): Promise<(Uint8Array | undefined)[]> {
  const history = readCheckpoint(cp)?.history ?? [];
  const finished = history.filter((t) => !!t.execution?.turn_summary?.completed_at_ms);
  const out: (Uint8Array | undefined)[] = [];
  if (finished.length && finished.length < history.length) out.push(await checkpointOf(finished, meta));
  out.push(undefined);
  return out;
}
