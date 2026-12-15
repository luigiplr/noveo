// Agent memory's scoped data rules, Orama recall and conservative dreaming.
// node --test scripts/agent-memory.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_MEMORY_STATE, addMemory, applyDream, clearMemories, deleteMemory, shouldDream,
  updateMemory, visibleMemories,
} from "../src/agentMemory/core.ts";
import { parseDream } from "../src/agentMemory/dreamPlan.ts";
import { findInMemories } from "../src/agentMemory/search.ts";

const memory = (id, text, scope = "project", projectId = scope === "global" ? "" : "p1", updatedAt = 1) => ({ id, text, scope, projectId, createdAt: 1, updatedAt });
const stateWith = (memories, pending = memories.map((m) => m.id)) => ({ ...EMPTY_MEMORY_STATE, memories, pending });

test("memories deduplicate only within their own scope and project", () => {
  const first = addMemory(EMPTY_MEMORY_STATE, { text: "  Use   pnpm. ", scope: "project", projectId: "p1" }, "a", 10);
  assert.equal(first.memory.text, "Use pnpm.");
  assert.equal(first.added, true);
  const same = addMemory(first.state, { text: "use pnpm.", scope: "project", projectId: "p1" }, "b", 11);
  assert.equal(same.added, false);
  assert.equal(same.memory.id, "a");
  const otherProject = addMemory(first.state, { text: "Use pnpm.", scope: "project", projectId: "p2" }, "b", 11);
  const global = addMemory(first.state, { text: "Use pnpm.", scope: "global", projectId: "p1" }, "c", 11);
  assert.equal(otherProject.added, true);
  assert.equal(global.memory.projectId, "");
  assert.throws(() => addMemory(first.state, { text: " ", scope: "project", projectId: "p1" }, "d", 11), /something/i);
});

test("visibility, editing, deletion and clearing never expose another project's records", () => {
  const records = [memory("a", "Global", "global"), memory("b", "Mine"), memory("c", "Other", "project", "p2")];
  let state = stateWith(records);
  assert.deepEqual(visibleMemories(state, "p1").map((m) => m.id), ["a", "b"]);
  state = updateMemory(state, "b", "Updated", "p1", 20);
  assert.equal(state.memories.find((m) => m.id === "b").text, "Updated");
  assert.throws(() => updateMemory(state, "c", "No", "p1", 20), /no longer exists/);
  assert.throws(() => deleteMemory(state, "c", "p1"), /another project/);
  assert.equal(state.memories.length, 3, "an inaccessible delete cannot cause data loss");
  state = clearMemories(state, "p1");
  assert.deepEqual(state.memories.map((m) => m.id), ["c"]);
});

test("clearing one scope leaves global, project and other-project records alone", () => {
  const state = stateWith([memory("a", "Global", "global"), memory("b", "Mine"), memory("c", "Other", "project", "p2")]);
  assert.deepEqual(clearMemories(state, "p1", "global").memories.map((m) => m.id), ["b", "c"]);
  assert.deepEqual(clearMemories(state, "p1", "project").memories.map((m) => m.id), ["a", "c"]);
});

test("dreaming merges complete groups but cannot delete unique or cross-scope memories", () => {
  const records = [
    memory("a", "Use pnpm for packages"), memory("b", "Always use pnpm"),
    memory("c", "Use pnpm", "global"), memory("d", "I like dark mode"), memory("e", "New during the model call"),
  ];
  const state = stateWith(records, ["a", "b", "c", "e"]);
  const result = applyDream(state, "p1", ["a", "b", "c"], [
    { ids: ["a", "b"], text: "Always use pnpm for packages." },
    { ids: ["b", "d"], text: "A source used twice is ignored" },
    { ids: ["c", "d"], text: "Scopes cannot be combined" },
  ], 50);
  assert.equal(result.merged, 1);
  assert.deepEqual(result.state.memories.map((m) => m.id), ["a", "c", "d", "e"]);
  assert.equal(result.state.memories[0].text, "Always use pnpm for packages.");
  assert.deepEqual(result.state.pending, ["e"], "only records examined by this pass leave the queue");
  assert.equal(result.state.lastDreamAt, 50);
});

test("automatic dreaming waits for three new memories and respects both switches", () => {
  const four = [memory("a", "a"), memory("b", "b"), memory("c", "c"), memory("d", "d")];
  assert.equal(shouldDream(stateWith(four, ["a", "b"]), "p1"), false);
  assert.equal(shouldDream(stateWith(four, ["a", "b", "c"]), "p1"), true);
  assert.equal(shouldDream({ ...stateWith(four, ["a", "b", "c"]), enabled: false }, "p1"), false);
  assert.equal(shouldDream({ ...stateWith(four, ["a", "b", "c"]), autoDream: false }, "p1"), false);
  assert.equal(shouldDream(stateWith(four, ["a", "b", "c"]), "p1", "global"), false, "project memories don't trigger a global-only pass");
});

test("dream answers accept bare or fenced JSON and reject malformed plans", () => {
  assert.deepEqual(parseDream('{"merges":[{"ids":["a","b"],"text":"combined"}]}'), [{ ids: ["a", "b"], text: "combined" }]);
  assert.deepEqual(parseDream('```json\n{"merges":[]}\n```'), []);
  assert.deepEqual(parseDream('{"merges":[{"ids":["a"],"text":"not a merge"},{"ids":"bad"}]}'), []);
  assert.throws(() => parseDream("ok"), /cleanup plan/);
  assert.throws(() => parseDream('{"delete":["a"]}'), /merges list/);
});

test("Orama recalls meaningful words and tolerates a typo without matching an unrelated request", async () => {
  const records = [memory("a", "I prefer dark mode for every app"), memory("b", "Use pnpm as the package manager, never npm"), memory("c", "My favorite color is blue")];
  assert.deepEqual((await findInMemories(records, "test", 1, "dark mode")).map((m) => m.id), ["a"]);
  assert.deepEqual((await findInMemories(records, "test", 1, "which package manager should we use")).map((m) => m.id), ["b"]);
  assert.deepEqual((await findInMemories(records, "test", 1, "pnpn")).map((m) => m.id), ["b"]);
  assert.deepEqual(await findInMemories(records, "test", 1, "completely unrelated"), []);
  assert.deepEqual((await findInMemories(records, "test", 1, "")).map((m) => m.id), ["a", "b", "c"]);
});
