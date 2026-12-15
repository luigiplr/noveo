// fx's history in the shapes the Chat and the fx terminal keep it. libfx 0.0.20's terminal
// (createFxTerminal) takes no tools, prompts or events from the page, but its saved session and
// the Chat agent's checkpoint carry fx's history in the same shape, so the conversation is
// fx's session (fxConversation.ts) and the Chat's agent starts from a checkpoint made of it.
//
// A checkpoint is "FXCP", u32 version (2), u32 payload length, SHA-256 of the payload, then
// the payload: u32 JSON length, the JSON, u32 0.

/** The session the Chat starts a conversation in (fx names its own). */
export const SHARED_ID = "v0idchat0001";

export type FxHistory = Array<{
  kind?: string;
  user?: { text?: string; images?: unknown[] };
  assistant?: string;
  execution?: {
    tool_steps?: Array<{
      assistant?: string;
      tool_calls?: Array<{ id: string; name: string; arguments_json?: string }>;
      tool_results?: Array<{ tool_call_id: string; tool_name?: string; status?: string; output?: string }>;
    }>;
    turn_summary?: { completed_at_ms?: number; turn_duration_ms?: number; token_progress?: { input_tokens?: number; output_tokens?: number } };
  };
}>;

type CheckpointJson = { history: FxHistory; usage?: unknown; meta?: { libfxVersion?: string; toolSchemaHash?: string; model?: string } };

export function readCheckpoint(cp: Uint8Array | undefined): CheckpointJson | null {
  try {
    if (!cp || cp.length < 52 || String.fromCharCode(...cp.slice(0, 4)) !== "FXCP") return null;
    const n = new DataView(cp.buffer, cp.byteOffset, cp.byteLength).getUint32(44, true);
    const json = JSON.parse(new TextDecoder().decode(cp.slice(48, 48 + n)));
    return Array.isArray(json?.history) ? json : null;
  } catch {
    return null;
  }
}

/**
 * A prompt's images live in the bytes after a checkpoint's JSON (`inline_blob` is their index).
 * A checkpoint written here has none of those bytes, and libfx refuses one whose history points
 * into them ("Invalid libfx journal"), which would start the agent on a blank conversation. The
 * images go, the turn's text (with its "[Image #n]" marker) stays. A tool's images are inline.
 */
const withoutBlobImages = (history: FxHistory): FxHistory => history.map((turn) => {
  const images = turn.user?.images;
  if (!images?.some((im) => typeof (im as { inline_blob?: unknown } | null)?.inline_blob === "number")) return turn;
  return { ...turn, user: { ...turn.user, images: images.filter((im) => typeof (im as { inline_blob?: unknown } | null)?.inline_blob !== "number") } };
});

export async function writeCheckpoint(json: CheckpointJson): Promise<Uint8Array> {
  const body = new TextEncoder().encode(JSON.stringify({ ...json, history: withoutBlobImages(json.history) }));
  const payload = new Uint8Array(8 + body.length);
  const pv = new DataView(payload.buffer);
  pv.setUint32(0, body.length, true);
  payload.set(body, 4);
  pv.setUint32(4 + body.length, 0, true);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", payload));
  const out = new Uint8Array(44 + payload.length);
  out.set([0x46, 0x58, 0x43, 0x50]);
  const ov = new DataView(out.buffer);
  ov.setUint32(4, 2, true);
  ov.setUint32(8, payload.length, true);
  out.set(hash, 12);
  out.set(payload, 44);
  return out;
}

/** A terminal session's history, if the commit holds a finished turn. */
export function finishedHistory(bytes: Uint8Array): FxHistory | null {
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes));
    const history: FxHistory = Array.isArray(json?.history) ? json.history : [];
    const last = history.at(-1);
    if (last && !last.execution?.turn_summary?.completed_at_ms) return null; // a turn still running
    return history;
  } catch {
    return null;
  }
}

/** The same turn on both sides: compared by what was asked and answered. */
export const sameTurn = (a: FxHistory[number] | undefined, b: FxHistory[number] | undefined) =>
  !!a && !!b && (a.user?.text ?? "") === (b.user?.text ?? "") && (a.assistant ?? "") === (b.assistant ?? "");
