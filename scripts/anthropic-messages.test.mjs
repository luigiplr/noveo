// The Pi-sub-style Anthropic Messages boundary used by Chat and the fx terminal.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anthropicMessagesFetch, toAnthropicRequest, toOpenAIStream, xxHash64,
} from "../src/ui/oauth/anthropicMessages.ts";

const decoder = new TextDecoder();
const jsonBody = (bytes) => JSON.parse(decoder.decode(bytes));

async function chunksOf(stream) {
  const text = await new Response(stream).text();
  return text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter((data) => data && data !== "[DONE]").map(JSON.parse);
}

test("OAuth requests follow pi-sub's Messages layout and billing attestation", async () => {
  const { bytes, streaming } = await toAnthropicRequest({
    model: "claude-sonnet-5-5",
    messages: [
      { role: "system", content: "You build apps with tools." },
      { role: "user", content: "Make a timer" },
      { role: "assistant", content: null, tool_calls: [{ id: "call:one", type: "function", function: { name: "write_file", arguments: "{\"path\":\"APP.md\"}" } }] },
      { role: "tool", tool_call_id: "call:one", content: "done" },
    ],
    tools: [{ type: "function", function: { name: "write_file", description: "Write", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } }],
    max_tokens: 100_000,
    stream: true,
  }, true);
  const body = jsonBody(bytes);
  assert.equal(streaming, true);
  assert.equal(body.max_tokens, 64_000);
  assert.equal(body.messages[0].role, "user");
  assert.match(body.messages[0].content, /^<system-reminder>\nYou build apps with tools\./);
  assert.deepEqual(body.messages[1].content, [{ type: "text", text: "Understood." }]);
  assert.equal(body.messages[2].content, "Make a timer");
  assert.equal(body.messages[3].content[0].type, "tool_use");
  assert.equal(body.messages[3].content[0].name, "_write_file");
  assert.equal(body.messages[3].content[0].id, "call_one");
  assert.equal(body.messages[4].content[0].type, "tool_result");
  assert.equal(body.messages[4].content[0].tool_use_id, "call_one");
  assert.equal(body.tools[0].name, "_write_file");
  assert.equal(body.tools[0].input_schema.required[0], "path");
  assert.equal(body.system.length, 2);
  assert.match(body.system[0].text, /^x-anthropic-billing-header: cc_version=2\.1\.322\.[0-9a-f]{3}; cc_entrypoint=claude-desktop; cch=[0-9a-f]{5};$/);
  assert.doesNotMatch(body.system[0].text, /cch=00000/);
  assert.match(body.system[1].text, /Claude Agent SDK/);
  assert.match(body.metadata.user_id, /^user_[0-9a-f]{64}_account_.+_session_/);
});

test("API-key requests keep their system prompt, tool names and larger output ceiling", async () => {
  const { bytes } = await toAnthropicRequest({
    model: "claude-sonnet-5-5",
    messages: [{ role: "system", content: "Be useful" }, { role: "user", content: "Hi" }],
    tools: [{ type: "function", function: { name: "_private", parameters: { type: "object" } } }],
    max_tokens: 100_000,
  }, false);
  const body = jsonBody(bytes);
  assert.equal(body.system[0].text, "Be useful");
  assert.equal(body.messages[0].role, "user");
  assert.equal(body.tools[0].name, "_private");
  assert.equal(body.max_tokens, 100_000);
  assert.equal(body.metadata, undefined);
  assert.equal(body.stream, false);
});

test("Anthropic text, thinking, tools, finish and usage become OpenAI chunks", async () => {
  const sse = [
    'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","model":"claude-sonnet-5-5","usage":{"input_tokens":10,"cache_read_input_tokens":4,"cache_creation_input_tokens":2,"output_tokens":0}}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Plan"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":"Hi"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"_write_file"}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":"}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"\\"APP.md\\"}"}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":7}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ].join("");
  const chunks = await chunksOf(toOpenAIStream(new Response(sse).body, "claude-sonnet-5-5", true));
  assert.equal(chunks[0].choices[0].delta.role, "assistant");
  assert.ok(chunks.some((c) => c.choices[0]?.delta.reasoning_content === "Plan"));
  assert.ok(chunks.some((c) => c.choices[0]?.delta.content === "Hi"));
  const starts = chunks.flatMap((c) => c.choices[0]?.delta.tool_calls ?? []).filter((c) => c.function?.name);
  assert.equal(starts[0].function.name, "write_file");
  const args = chunks.flatMap((c) => c.choices[0]?.delta.tool_calls ?? []).map((c) => c.function?.arguments ?? "").join("");
  assert.equal(args, '{"path":"APP.md"}');
  assert.ok(chunks.some((c) => c.choices[0]?.finish_reason === "tool_calls"));
  const usage = chunks.find((c) => c.usage)?.usage;
  assert.equal(usage.prompt_tokens, 16);
  assert.equal(usage.completion_tokens, 7);
  assert.equal(usage.total_tokens, 23);
  assert.equal(usage.prompt_tokens_details.cached_tokens, 4);
});

test("API-key tool names are not stripped on the way back", async () => {
  const sse = 'data: {"type":"message_start","message":{"id":"m","model":"m","usage":{}}}\n\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t","name":"_private"}}\n\ndata: {"type":"message_stop"}\n\n';
  const chunks = await chunksOf(toOpenAIStream(new Response(sse).body, "m", false));
  assert.equal(chunks[1].choices[0].delta.tool_calls[0].function.name, "_private");
});

test("the fetch adapter calls /v1/messages and uses x-api-key for API keys", async () => {
  let seen;
  const net = async (input, init) => {
    seen = { url: String(input), headers: new Headers(init.headers), body: JSON.parse(decoder.decode(init.body)) };
    return new Response('data: {"type":"message_start","message":{"id":"m","model":"claude-sonnet-5-5","usage":{}}}\n\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{}}\n\ndata: {"type":"message_stop"}\n\n', { headers: { "content-type": "text/event-stream" } });
  };
  const send = anthropicMessagesFetch(net, { subscription: false });
  const response = await send("https://api.anthropic.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: "Bearer sk-ant-api03-test", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "Hi" }], stream: true }),
  });
  assert.equal(seen.url, "https://api.anthropic.com/v1/messages");
  assert.equal(seen.headers.get("x-api-key"), "sk-ant-api03-test");
  assert.equal(seen.headers.get("authorization"), null);
  assert.equal(seen.headers.get("anthropic-version"), "2023-06-01");
  assert.equal(seen.body.stream, true);
  const chunks = await chunksOf(response.body);
  assert.ok(chunks.some((c) => c.choices[0]?.delta.content === "OK"));
});

test("XXH64 matches the canonical empty-input vector", () => {
  assert.equal(xxHash64(new TextEncoder().encode(""), 0n).toString(16), "ef46db3751d8e999");
});
