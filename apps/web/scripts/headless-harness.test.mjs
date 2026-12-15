// The real headless CLI command lines and their JSONL-to-chat adapters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeAdapter, codexAdapter, headlessCommand, opencodeAdapter, piAdapter } from "../src/harness/headless/adapters.ts";

const events = (adapter, records) => records.flatMap((record) => adapter.event(record));

test("every headless command resumes the CLI's native session after the first turn", () => {
  assert.deepEqual(headlessCommand("claude", ["--model", "sonnet"], "fix", true), ["--model", "sonnet", "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--continue", "fix"]);
  assert.deepEqual(headlessCommand("codex", ["--model", "gpt"], "fix", true), ["--model", "gpt", "--json", "resume", "--last", "fix"]);
  assert.deepEqual(headlessCommand("opencode", [], "fix", true), ["--format", "json", "--auto", "--thinking", "--continue", "fix"]);
  assert.deepEqual(headlessCommand("pi", [], "fix", true), ["--mode", "json", "--continue", "fix"]);
  assert.ok(!headlessCommand("pi", [], "fix", false).includes("--continue"));
});

test("Claude stream-json becomes text, thinking, tool calls and results", () => {
  const got = events(claudeAdapter(), [
    { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Look" } } },
    { type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Fixed" } } },
    { type: "stream_event", event: { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "call_1", name: "Edit", input: {} } } },
    { type: "stream_event", event: { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"file":"a.ts"}' } } },
    { type: "stream_event", event: { type: "content_block_stop", index: 2 } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "call_1", content: "done" }] } },
    { type: "result", subtype: "success", is_error: false },
  ]);
  assert.deepEqual(got[0], { kind: "thinking", delta: "Look" });
  assert.deepEqual(got[1], { kind: "text", delta: "Fixed" });
  assert.equal(got.at(-2).state, "done");
  assert.deepEqual(got.at(-2).input, {});
  assert.deepEqual(got.at(-1), { kind: "done" });
  assert.ok(got.some((event) => event.kind === "tool" && event.input.file === "a.ts"));
});

test("Codex items become replies, reasoning and completed tools", () => {
  const got = events(codexAdapter(), [
    { type: "item.completed", item: { id: "r1", type: "reasoning", text: "Check" } },
    { type: "item.started", item: { id: "c1", type: "command_execution", command: "pnpm test" } },
    { type: "item.completed", item: { id: "c1", type: "command_execution", command: "pnpm test", aggregated_output: "ok", status: "completed" } },
    { type: "item.completed", item: { id: "a1", type: "agent_message", text: "All passing" } },
    { type: "turn.completed", usage: {} },
  ]);
  assert.deepEqual(got[0], { kind: "thinking", delta: "Check" });
  assert.deepEqual(got[1], { kind: "tool", callId: "c1", name: "Bash", input: { command: "pnpm test" }, state: "run" });
  assert.equal(got[2].detail, "ok");
  assert.deepEqual(got[3], { kind: "text", delta: "All passing" });
  assert.deepEqual(got.at(-1), { kind: "done" });
});

test("OpenCode cumulative text emits only deltas and tool state follows its status", () => {
  const adapter = opencodeAdapter();
  assert.deepEqual(events(adapter, [{ type: "text", part: { id: "t1", text: "Hel" } }]), [{ kind: "text", delta: "Hel" }]);
  assert.deepEqual(events(adapter, [{ type: "text", part: { id: "t1", text: "Hello" } }]), [{ kind: "text", delta: "lo" }]);
  const [tool] = events(adapter, [{ type: "tool_use", part: { id: "tool1", tool: "grep", state: { status: "completed", input: { pattern: "x" }, output: "one" } } }]);
  assert.equal(tool.state, "done");
  assert.equal(tool.detail, "one");
});

test("Pi JSON events preserve streaming deltas and tool lifecycle", () => {
  const got = events(piAdapter(), [
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "Hi" } },
    { type: "tool_execution_start", toolCallId: "call1", toolName: "bash", args: { command: "ls" } },
    { type: "tool_execution_end", toolCallId: "call1", toolName: "bash", result: { content: [{ type: "text", text: "a.ts" }] }, isError: false },
    { type: "agent_settled", aborted: false },
  ]);
  assert.deepEqual(got[0], { kind: "text", delta: "Hi" });
  assert.equal(got[1].state, "run");
  assert.equal(got[2].state, "done");
  assert.equal(got[2].detail, "a.ts");
  assert.deepEqual(got.at(-1), { kind: "done" });
});
