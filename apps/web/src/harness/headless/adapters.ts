// The real CLIs' headless JSONL protocols, normalized for Noveo's chat. Each adapter is
// stateful only where a protocol sends cumulative text or streams tool arguments itself.
import type { CliId } from "../catalog";

export type HeadlessEvent =
  | { kind: "text"; delta: string }
  | { kind: "thinking"; delta: string }
  | { kind: "tool"; callId: string; name: string; input: Record<string, unknown>; state: "run" | "done" | "error"; detail?: string }
  | { kind: "done"; error?: string };

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (value && typeof value === "object" ? value as Json : {});
const text = (value: unknown): string => typeof value === "string" ? value : "";
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const jsonText = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (value === undefined) return "";
  try { return JSON.stringify(value); } catch { return String(value); }
};
const contentText = (value: unknown): string => list(value).map((part) => {
  const p = object(part);
  return p.type === "text" ? text(p.text) : "";
}).join("\n") || text(value) || jsonText(value);

/** The flags for one real headless turn, with the CLI's own conversation resumed after turn one. */
export function headlessCommand(id: CliId, base: string[], prompt: string, resume: boolean): string[] {
  switch (id) {
    case "claude":
      return [...base, "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...(resume ? ["--continue"] : []), prompt];
    case "codex":
      return [...base, "--json", ...(resume ? ["resume", "--last"] : []), prompt];
    case "opencode":
      return [...base, "--format", "json", "--auto", "--thinking", ...(resume ? ["--continue"] : []), prompt];
    case "pi":
      return [...base, "--mode", "json", ...(resume ? ["--continue"] : []), prompt];
  }
}

export interface HeadlessAdapter {
  event(record: Json): HeadlessEvent[];
}

/** Claude Code's stream-json, including Anthropic's partial content-block events. */
export function claudeAdapter(): HeadlessAdapter {
  const tools = new Map<number, { id: string; name: string; input: string }>();
  const byId = new Map<string, { id: string; name: string; input: string }>();
  const tool = (id: string, name: string, input: unknown, state: "run" | "done" | "error" = "run", detail?: string): HeadlessEvent => ({
    kind: "tool", callId: id, name, input: object(input), state, ...(detail ? { detail } : {}),
  });
  return {
    event(record) {
      const type = text(record.type);
      if (type === "stream_event") {
        const event = object(record.event);
        const index = typeof event.index === "number" ? event.index : -1;
        if (event.type === "content_block_start") {
          const block = object(event.content_block);
          if (block.type !== "tool_use") return [];
          const current = { id: text(block.id), name: text(block.name), input: "" };
          tools.set(index, current);
          byId.set(current.id, current);
          return [tool(current.id, current.name, block.input)];
        }
        if (event.type === "content_block_delta") {
          const delta = object(event.delta);
          if (delta.type === "text_delta") return [{ kind: "text", delta: text(delta.text) }];
          if (delta.type === "thinking_delta") return [{ kind: "thinking", delta: text(delta.thinking) }];
          if (delta.type === "input_json_delta") {
            const current = tools.get(index);
            if (current) current.input += text(delta.partial_json);
          }
          return [];
        }
        if (event.type === "content_block_stop") {
          const current = tools.get(index);
          tools.delete(index);
          if (!current) return [];
          let input: unknown = {};
          try { input = JSON.parse(current.input || "{}"); } catch { input = { input: current.input }; }
          return [tool(current.id, current.name, input)];
        }
        return [];
      }
      if (type === "assistant") {
        // Full tool blocks also arrive without partial-message events on older Claude versions.
        return list(object(record.message).content).flatMap((part) => {
          const block = object(part);
          if (block.type !== "tool_use") return [];
          const id = text(block.id);
          if (byId.has(id)) return [];
          byId.set(id, { id, name: text(block.name), input: "" });
          return [tool(id, text(block.name), block.input)];
        });
      }
      if (type === "user") {
        return list(object(record.message).content).flatMap((part) => {
          const block = object(part);
          if (block.type !== "tool_result") return [];
          const detail = contentText(block.content);
          return [tool(text(block.tool_use_id), byId.get(text(block.tool_use_id))?.name ?? "Tool", {}, block.is_error === true ? "error" : "done", detail)];
        });
      }
      if (type === "result") {
        const failed = record.is_error === true || text(record.subtype).startsWith("error");
        const message = text(record.result) || list(record.errors).join("\n");
        return [{ kind: "done", ...(failed ? { error: message || "Claude Code failed." } : {}) }];
      }
      return [];
    },
  };
}

/** Codex exec's item lifecycle events. */
export function codexAdapter(): HeadlessAdapter {
  const names = new Map<string, string>();
  const toolEvent = (item: Json, state: "run" | "done" | "error"): HeadlessEvent => {
    const id = text(item.id);
    const kind = text(item.type);
    const name = kind === "command_execution" ? "Bash" : kind === "mcp_tool_call" ? text(item.tool) || text(item.name) || "MCP" : kind === "file_change" ? "Edit" : kind === "web_search" ? "WebSearch" : kind;
    names.set(id, name);
    const input = kind === "command_execution" ? { command: text(item.command) } : kind === "mcp_tool_call" ? object(item.arguments) : item;
    const detail = text(item.aggregated_output) || text(item.output) || text(item.error) || (kind === "file_change" ? jsonText(item.changes) : "");
    return { kind: "tool", callId: id, name, input, state, ...(detail ? { detail } : {}) };
  };
  return {
    event(record) {
      const type = text(record.type);
      const item = object(record.item);
      if (type === "item.started" && ["command_execution", "mcp_tool_call"].includes(text(item.type))) return [toolEvent(item, "run")];
      if (type === "item.completed") {
        const kind = text(item.type);
        if (kind === "agent_message") return [{ kind: "text", delta: text(item.text) }];
        if (kind === "reasoning") return [{ kind: "thinking", delta: text(item.text) }];
        if (["command_execution", "mcp_tool_call", "file_change", "web_search", "todo_list", "apply_patch"].includes(kind)) {
          return [toolEvent(item, text(item.status) === "failed" || text(item.status) === "declined" ? "error" : "done")];
        }
        return [];
      }
      if (type === "turn.failed" || type === "error") return [{ kind: "done", error: text(object(record.error).message) || text(record.message) || "Codex failed." }];
      if (type === "turn.completed") return [{ kind: "done" }];
      return [];
    },
  };
}

/** OpenCode run --format json. Text parts are cumulative; emit only their new suffix. */
export function opencodeAdapter(): HeadlessAdapter {
  const previous = new Map<string, string>();
  const delta = (part: Json, kind: "text" | "thinking"): HeadlessEvent[] => {
    const id = text(part.id);
    const next = text(part.text);
    const before = previous.get(id) ?? "";
    previous.set(id, next);
    if (!next || next === before) return [];
    return [{ kind, delta: next.startsWith(before) ? next.slice(before.length) : next }];
  };
  return {
    event(record) {
      const type = text(record.type);
      const part = object(record.part);
      if (type === "text" || type === "reasoning") return delta(part, type === "text" ? "text" : "thinking");
      if (type === "tool_use") {
        const state = object(part.state);
        const status = text(state.status);
        return [{
          kind: "tool", callId: text(part.id), name: text(part.tool) || "Tool", input: object(state.input),
          state: status === "completed" ? "done" : status === "error" || status === "failed" ? "error" : "run",
          ...(text(state.output) || text(state.error) ? { detail: text(state.output) || text(state.error) } : {}),
        }];
      }
      if (type === "error") return [{ kind: "done", error: text(part.text) || text(record.error) || "OpenCode failed." }];
      return [];
    },
  };
}

/** Pi --mode json (the same event stream as its RPC mode). */
export function piAdapter(): HeadlessAdapter {
  const names = new Map<string, string>();
  return {
    event(record) {
      const type = text(record.type);
      if (type === "message_update") {
        const event = object(record.assistantMessageEvent);
        if (event.type === "text_delta") return [{ kind: "text", delta: text(event.delta) }];
        if (event.type === "thinking_delta") return [{ kind: "thinking", delta: text(event.delta) }];
        if (event.type === "toolcall_start") {
          const id = text(event.id);
          const name = text(event.toolName);
          names.set(id, name);
          return [{ kind: "tool", callId: id, name, input: {}, state: "run" }];
        }
        if (event.type === "toolcall_end") {
          const call = object(event.toolCall);
          const id = text(call.id);
          return [{ kind: "tool", callId: id, name: names.get(id) ?? text(call.name), input: object(call.arguments), state: "run" }];
        }
        if (event.type === "error") return [{ kind: "done", error: text(object(event.error).errorMessage) || "Pi failed." }];
        return [];
      }
      if (type === "tool_execution_start") {
        const id = text(record.toolCallId);
        const name = text(record.toolName);
        names.set(id, name);
        return [{ kind: "tool", callId: id, name, input: object(record.args), state: "run" }];
      }
      if (type === "tool_execution_update" || type === "tool_execution_end") {
        const result = type === "tool_execution_update" ? object(record.partialResult) : object(record.result);
        return [{
          kind: "tool", callId: text(record.toolCallId), name: names.get(text(record.toolCallId)) ?? text(record.toolName), input: object(record.args),
          state: type === "tool_execution_end" ? (record.isError === true ? "error" : "done") : "run",
          ...(contentText(result.content) ? { detail: contentText(result.content) } : {}),
        }];
      }
      if (type === "worker_error") return [{ kind: "done", error: text(record.errorMessage) || "Pi worker failed." }];
      if (type === "message_end" && object(record.message).stopReason === "error") return [{ kind: "done", error: text(object(record.message).errorMessage) || "Pi failed." }];
      if (type === "agent_settled") return [{ kind: "done", ...(record.aborted === true ? { error: "Stopped." } : {}) }];
      return [];
    },
  };
}

export const adapterFor = (id: CliId): HeadlessAdapter => {
  switch (id) {
    case "claude": return claudeAdapter();
    case "codex": return codexAdapter();
    case "opencode": return opencodeAdapter();
    case "pi": return piAdapter();
  }
};
