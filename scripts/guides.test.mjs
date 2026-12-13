// The project's AGENTS.md: about the project only, and older harness-flavoured ones replaced
// without touching one the user wrote.   node --test scripts/guides.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROJECT_AGENTS_MD, migrateGuide } from "../src/projectGuide.ts";

const APP = "/home/user/app/AGENTS.md", STARTER = "/home/user/.factory/starter/AGENTS.md";
const OLD = "# This environment\n\nYou are editing a Next.js 16 app in /home/user/app.\n";
const fake = (files) => {
  const writes = [];
  return { files, writes, read: async (p) => files.get(p) ?? null, write: async (p, t) => { writes.push(p); files.set(p, t); } };
};

test("the project guide says nothing about the harness", () => {
  for (const word of ["browser tab", "panel", "restart-next", "/tmp/next.log", "factory", "unkernel", "~/.factory"]) assert.ok(!PROJECT_AGENTS_MD.includes(word), `mentions ${word}`);
  assert.match(PROJECT_AGENTS_MD, /BEGIN:nextjs-agent-rules/, "keeps the block next dev re-adds");
});

test("older guides are replaced, the starter's first", async () => {
  const fs = fake(new Map([[APP, OLD], [STARTER, OLD]]));
  await migrateGuide(fs.read, fs.write);
  assert.deepEqual(fs.writes, [STARTER, APP]);
  assert.equal(fs.files.get(APP), PROJECT_AGENTS_MD);
});

test("a guide the user wrote stays", async () => {
  const mine = "# My app\n\nUse tabs.\n";
  const fs = fake(new Map([[APP, mine], [STARTER, OLD]]));
  await migrateGuide(fs.read, fs.write);
  assert.equal(fs.files.get(APP), mine);
  assert.deepEqual(fs.writes, [STARTER]);
});
