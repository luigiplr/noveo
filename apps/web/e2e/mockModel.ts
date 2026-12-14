// A scripted OpenAI-compatible model for the e2e run, so no spec spends tokens. The dev server
// serves it at /e2e-model/v1 (vite.config.ts, dev only) and the fixture points every model call
// at it (e2e/fixtures.ts).
//
// A chat message carries its script, one tool call per line:
//
//   [e2e] call search_code {"pattern":"needle"}
//   [e2e] call update_todos {"todos":[...]}
//
// Each request answers the next call the script hasn't had a result for yet; once every call has
// one, it replies "e2e done" with the last result's text, so a spec can read the tool's answer in
// the chat. Any other request (a title, a status line, one without tools) gets "ok".
import type { Connect } from "vite";

type Message = { role: string; content?: unknown; tool_calls?: unknown[] };
type Call = { name: string; args: string };

const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p: { text?: unknown }) => (typeof p?.text === "string" ? p.text : "")).join("\n") : "";

/** The calls the latest scripted message asks for, and how many results have come back since. */
function plan(messages: Message[]): { calls: Call[]; done: number; last: string } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== "user" || !textOf(m.content).includes("[e2e]")) continue;
    const calls = [...textOf(m.content).matchAll(/^\[e2e\] call (\w+)\s*(\{.*\})?\s*$/gm)].map((x) => ({ name: x[1] ?? "", args: x[2] ?? "{}" }));
    const after = messages.slice(i + 1);
    const results = after.filter((x) => x.role === "tool");
    return { calls, done: results.length, last: results.length ? textOf(results.at(-1)!.content) : "" };
  }
  return null;
}

function reply(model: string, body: { content?: string; call?: Call & { id: string } }, stream: boolean): { type: string; body: string } {
  const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
  const message = body.call
    ? { role: "assistant", content: null, tool_calls: [{ id: body.call.id, type: "function", function: { name: body.call.name, arguments: body.call.args } }] }
    : { role: "assistant", content: body.content ?? "" };
  const finish = body.call ? "tool_calls" : "stop";
  if (!stream) {
    return { type: "application/json", body: JSON.stringify({ id: "e2e", object: "chat.completion", created: 0, model, choices: [{ index: 0, message, finish_reason: finish }], usage }) };
  }
  const chunk = (delta: object, finish_reason: string | null, extra: object = {}) =>
    `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`;
  const delta = body.call
    ? { role: "assistant", tool_calls: [{ index: 0, id: body.call.id, type: "function", function: { name: body.call.name, arguments: body.call.args } }] }
    : { role: "assistant", content: body.content ?? "" };
  return { type: "text/event-stream", body: chunk(delta, null) + chunk({}, finish, { usage }) + "data: [DONE]\n\n" };
}

/** The dev server's handler for /e2e-model/v1/*. */
export const e2eModel: Connect.NextHandleFunction = (req, res) => {
  if (req.method === "GET" && req.url?.startsWith("/models")) {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ object: "list", data: [{ id: "e2e-scripted", object: "model" }] }));
    return;
  }
  let raw = "";
  req.on("data", (c: Buffer) => { raw += c.toString(); });
  req.on("end", () => {
    let body: { model?: string; stream?: boolean; messages?: Message[]; tools?: unknown[] } = {};
    try { body = JSON.parse(raw); } catch {}
    // Only an agent's request offers tools; a title or a status line that quotes the script doesn't.
    const p = body.tools?.length ? plan(body.messages ?? []) : null;
    const next = p?.calls[p.done] ?? null;
    const out = reply(
      body.model ?? "e2e-scripted",
      next ? { call: { ...next, id: `call_e2e_${p!.done}` } } : { content: p ? `e2e done: ${p.last.slice(0, 4000)}` : "ok" },
      body.stream === true,
    );
    res.setHeader("content-type", out.type);
    res.setHeader("cache-control", "no-store");
    res.end(out.body);
  });
};
