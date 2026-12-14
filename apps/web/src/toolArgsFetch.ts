// A tool call that takes no arguments can stream none: Anthropic (through our Messages
// converter or a gateway) and some OpenAI-compatible servers send `arguments: ""` and nothing
// after. libfx reads "" as JSON cut short and refuses the call ("Tool arguments ended before
// the JSON was complete"). This fetch watches a Chat Completions stream and, for a call whose
// arguments stayed empty, adds `{}` just before the choice finishes. Everything else passes
// through byte for byte. A plain line splitter, not an SSE library: it only reads `data:` lines.

type Json = Record<string, unknown>;
/** The parts of a Chat Completions stream chunk this reads (parsed from the wire, so loosely typed). */
type Chunk = Json & {
  id?: string;
  choices?: Array<{ index?: number; finish_reason?: unknown; delta?: { tool_calls?: Array<{ index?: number; function?: { arguments?: unknown } }> } }>;
};

export const toolArgsFetch = (net: typeof fetch): typeof fetch => async (input, init) => {
  const res = await net(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.endsWith("/chat/completions") || !res.body || !/event-stream/i.test(res.headers.get("content-type") ?? "")) return res;
  return new Response(res.body.pipeThrough(fillEmptyArgs()), { status: res.status, statusText: res.statusText, headers: res.headers });
};

function fillEmptyArgs(): TransformStream<Uint8Array, Uint8Array> {
  const enc = new TextEncoder(), dec = new TextDecoder();
  // Per choice: each tool call's index and whether any argument text arrived for it.
  const calls = new Map<number, Map<number, boolean>>();
  let buffer = "", last: Json | null = null;

  /** `{}` for each of a choice's calls with no arguments yet, as one chunk (or nothing). */
  const fill = (choice: number, like: Json | null): string => {
    const open = calls.get(choice);
    if (!open) return "";
    const empty = [...open].filter(([, got]) => !got).map(([index]) => index);
    calls.delete(choice);
    if (!empty.length) return "";
    const tool_calls = empty.map((index) => ({ index, function: { arguments: "{}" } }));
    return `data: ${JSON.stringify({ ...like, object: "chat.completion.chunk", choices: [{ index: choice, delta: { tool_calls }, finish_reason: null }], usage: undefined })}\n\n`;
  };

  const line = (text: string): string => {
    const data = /^data:\s?(.*)$/.exec(text)?.[1];
    if (data === undefined) return text + "\n";
    if (data.trim() === "[DONE]") return [...calls.keys()].map((c) => fill(c, last)).join("") + text + "\n";
    // Most chunks are text deltas: only one that names a tool call or a finish is parsed.
    if (!data.includes('"tool_calls"') && !/"finish_reason":\s*"/.test(data)) return text + "\n";
    let chunk: Chunk;
    try { chunk = JSON.parse(data) as Chunk; } catch { return text + "\n"; }
    let before = "";
    for (const choice of chunk.choices ?? []) {
      const ci = choice.index ?? 0;
      for (const tc of choice.delta?.tool_calls ?? []) {
        const open = calls.get(ci) ?? new Map<number, boolean>();
        calls.set(ci, open);
        const got = typeof tc.function?.arguments === "string" && tc.function.arguments.trim() !== "";
        open.set(tc.index ?? 0, (open.get(tc.index ?? 0) ?? false) || got);
      }
      if (choice.finish_reason) before += fill(ci, chunk);
    }
    if (chunk.id) last = { id: chunk.id, created: chunk.created, model: chunk.model };
    return before + text + "\n";
  };

  return new TransformStream({
    transform(bytes, c) {
      buffer += dec.decode(bytes, { stream: true });
      let nl: number, out = "";
      while ((nl = buffer.indexOf("\n")) >= 0) {
        out += line(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
      if (out) c.enqueue(enc.encode(out));
    },
    flush(c) {
      buffer += dec.decode();
      let out = buffer ? line(buffer) : "";
      for (const choice of [...calls.keys()]) out += fill(choice, last);
      if (out) c.enqueue(enc.encode(out));
    },
  });
}
