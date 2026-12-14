// A turn a reload cut short, written down and carried on in libfx.   node --test scripts/resume-turn.test.mjs
// The libfx part runs fx's WebAssembly core once against a stub model, to check that the
// history src/ui/resumeTurn.ts rebuilds is one libfx loads and sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFxAgent, memory } from "libfx";
import { CONTINUE_NOTE, INTERRUPTED, recordTurns, resumeFrom } from "../src/ui/resumeTurn.ts";

const ui = () => {
  const seen = [];
  return { seen, text: (d) => seen.push(["text", d]), toolStart: (id, n) => seen.push(["start", id, n]), toolEnd: (id) => seen.push(["end", id]), changed() {}, check: async () => "", navigate: async () => "" };
};
const fakeStore = () => {
  const s = { saves: [], prompt: null, cleared: 0, items: 0 };
  return Object.assign(s, {
    save: async (j) => { s.saves.push(structuredClone(j)); },
    savePrompt: async (p) => { s.prompt = p; },
    clear: async () => { s.cleared++; },
    saveItems: () => { s.items++; },
  });
};
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("a turn's steps are written down as they happen, and cleared at its end", async () => {
  const store = fakeStore();
  const rec = recordTurns(store);
  const inner = ui();
  const w = rec.wrap(inner);
  rec.turn("Build a todo app");
  w.text("Looking first. ");
  w.toolStart("c1", "read_file", { path: "app/page.tsx" });
  w.toolEnd("c1", "read_file", false, "export default …");
  w.text("Now writing. ");
  w.toolStart("c2", "run", { command: "rm -rf .next && npm i" });
  await tick(400);
  assert.equal(store.prompt, "Build a todo app");
  assert.equal(store.cleared, 1, "a new turn drops an old journal first");
  const j = store.saves.at(-1);
  assert.equal(j.turns.length, 1);
  assert.deepEqual(j.turns[0].steps.map((s) => [s.id, s.text, s.ok]), [["c1", "Looking first. ", true], ["c2", "Now writing. ", undefined]]);
  assert.equal(JSON.parse(j.turns[0].steps[1].args).command, "rm -rf .next && npm i");
  assert.ok(store.items > 0, "the transcript is saved alongside");
  assert.equal(inner.seen.length, 5, "the UI still gets every event");
  const saves = store.saves.length;
  await rec.end();
  assert.equal(store.cleared, 2);
  w.text("late");
  await tick(2200);
  assert.equal(store.saves.length, saves, "nothing is written after the end");
});

test("a turn cut off before it did anything runs again from its prompt", async () => {
  const before = new Uint8Array([1, 2, 3]);
  const r = await resumeFrom(before, { v: 1, attempts: 1, turns: [{ steps: [], text: "", done: false, startedAt: 0 }] }, "Do it", "m");
  assert.equal(r.checkpoint, before);
  assert.equal(r.prompt, "Do it");
});

// --- in libfx -----------------------------------------------------------------------------
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const reply = (text) => new Response(chunk({ role: "assistant", content: text }) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
const model = { contextWindow: 200000, maxOutputTokens: 1000, supportsToolUse: true, supportsVision: true };
const tools = ["read_file", "run"].map((name) => ({ name, description: name, idempotent: name === "read_file", inputSchema: { type: "object", properties: {} }, execute: () => "ok" }));
const agentOn = (bodies, checkpoint) => createFxAgent({
  name: `t${Math.random().toString(36).slice(2, 8)}`, durability: memory(), ...(checkpoint ? { checkpoint } : {}), model: "m", tools,
  provider: { name: "stub", baseUrl: "https://stub.example/v1", modelDefaults: model, models: { m: model } },
  credentials: () => ({ apiKey: "k" }),
  fetch: async (input, init) => { bodies.push(await new Request(input, init).json()); return reply("ok"); },
});

test("the rebuilt conversation loads in libfx and goes on from the cut", async () => {
  // An earlier turn with an image, so the checkpoint carries image bytes after its JSON.
  const bodies = [];
  const first = agentOn(bodies).session();
  const t0 = first.prompt([{ type: "text", text: "Earlier" }, { type: "image", data: PNG, mimeType: "image/png" }]);
  for await (const _ of t0);
  assert.equal((await t0.result).stopReason, "end_turn");
  const before = await first.checkpoint();

  const journal = {
    v: 1, attempts: 1, turns: [{
      steps: [
        { text: "Looking. ", id: "c1", name: "read_file", args: '{"path":"a"}', ok: true, output: "file a" },
        { text: "", id: "c2", name: "run", args: '{"command":"rm x"}' },
      ],
      text: "", done: false, startedAt: 1,
    }],
  };
  const r = await resumeFrom(before, journal, "Do the thing", "m");
  assert.equal(r.prompt, CONTINUE_NOTE);
  assert.equal(r.journal.turns[0].steps[1].output, INTERRUPTED);

  const sent = [];
  const s = agentOn(sent, r.checkpoint).session();
  const t = s.prompt(r.prompt);
  for await (const _ of t);
  const res = await t.result;
  assert.equal(res.stopReason, "end_turn", JSON.stringify(res.error));
  const msgs = sent[0].messages.filter((m) => m.role !== "system");
  const roles = msgs.map((m) => m.role).join(",");
  assert.equal(roles, "user,assistant,user,assistant,tool,assistant,tool,user");
  assert.ok(JSON.stringify(msgs[0]).includes("image_url"), "the earlier turn keeps its image");
  assert.equal(msgs[2].content, "Do the thing");
  assert.equal(msgs[3].tool_calls[0].function.name, "read_file");
  assert.equal(msgs[4].content, "file a");
  assert.equal(msgs[5].tool_calls[0].function.arguments, '{"command":"rm x"}');
  assert.match(msgs[6].content, /Not finished/);
  assert.equal(msgs[7].content, CONTINUE_NOTE);
});

test("a steered instruction survives a reload's rebuilt conversation", async () => {
  const store = fakeStore();
  const rec = recordTurns(store);
  const w = rec.wrap(ui());
  rec.turn("Build the page");
  w.toolStart("c1", "read_file", { path: "app/page.jsx" });
  w.toolEnd("c1", "read_file", false, "export default …");
  rec.steer("Use a quieter layout instead");
  await tick(400);
  const journal = { ...structuredClone(store.saves.at(-1)), attempts: 1 };
  await rec.end();

  const r = await resumeFrom(undefined, journal, "Build the page", "m");
  const sent = [];
  const session = agentOn(sent, r.checkpoint).session();
  const turn = session.prompt(r.prompt);
  for await (const _ of turn);
  assert.equal((await turn.result).stopReason, "end_turn");
  assert.ok(sent[0].messages.some((m) => m.role === "user" && m.content === "Use a quieter layout instead"));
});
