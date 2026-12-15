// A conversation with an image in it, rebuilt from fx's history after a reload (fxSync.ts),
// still loads in libfx: the agent continues it instead of starting from nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFxAgent, memory } from "libfx";
import { readCheckpoint, writeCheckpoint } from "../src/ui/fxSync.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const reply = (text) => new Response(chunk({ role: "assistant", content: text }) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
const model = { contextWindow: 200000, maxOutputTokens: 1000, supportsToolUse: true, supportsVision: true };
const agentOn = (sent, checkpoint) => createFxAgent({
  name: `c${Math.random().toString(36).slice(2, 8)}`, durability: memory(), ...(checkpoint ? { checkpoint } : {}), model: "m", tools: [],
  provider: { name: "stub", baseUrl: "https://stub.example/v1", modelDefaults: model, models: { m: model } },
  credentials: () => ({ apiKey: "k" }),
  fetch: async (input, init) => { sent.push(await new Request(input, init).json()); return reply("ok"); },
});
const run = async (session, prompt) => {
  const turn = session.prompt(prompt);
  for await (const _ of turn);
  return turn.result;
};

test("a checkpoint rebuilt from a history with a pasted image loads and keeps the conversation", async () => {
  const first = agentOn([]);
  const session = first.session();
  assert.equal((await run(session, [{ type: "text", text: "Birds of Victoria BC" }, { type: "image", data: PNG, mimeType: "image/png" }])).stopReason, "end_turn");
  const real = readCheckpoint(await session.checkpoint());
  await first.close();
  assert.equal(typeof real.history[0].user.images[0].inline_blob, "number", "the image lives in the checkpoint's bytes");

  const rebuilt = await writeCheckpoint({ history: real.history, usage: real.usage, meta: real.meta });
  const sent = [];
  const next = agentOn(sent, rebuilt);
  const r = await run(next.session(), "Which city?");
  await next.close();
  assert.equal(r.stopReason, "end_turn", JSON.stringify(r.error));
  const users = sent[0].messages.filter((m) => m.role === "user").map((m) => JSON.stringify(m.content));
  assert.equal(users.length, 2);
  assert.match(users[0], /Birds of Victoria BC/);
});
