// Plan mode's pure parts (src/plan.ts) and the project instructions' AGENTS.md section (src/projectGuide.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, isReadOnlyCommand, keptSteps, modeCommand, questionOptions, revisePrompt, modeNote, parsePlan, planCard, planCommand, planGuard, planRefusal } from "../src/plan.ts";
import { isPlanTurn, recordTurns, resumeFrom, turnModeOf } from "../src/ui/resumeTurn.ts";
import { INSTRUCTIONS_CAP, instructionsIn, instructionsPrompt, PROJECT_AGENTS_MD, withInstructions } from "../src/projectGuide.ts";

test("a checklist reply parses into a title, steps and questions", () => {
  const plan = parsePlan(`Here's the plan.

# Habit tracker
- [ ] Add a habits list in app/page.jsx
- [x] Store habits in localStorage
1. [ ] Add a streak counter

## Questions
- Weekly or daily habits?
- **Dark mode too?**
`);
  assert.deepEqual(plan, {
    title: "Habit tracker",
    steps: ["Add a habits list in app/page.jsx", "Store habits in localStorage", "Add a streak counter"],
    questions: ["Weekly or daily habits?", "Dark mode too?"],
  });
});

test("a bold title works, and a reply without a checklist is not a plan", () => {
  assert.equal(parsePlan("**Landing page**\n- [ ] Hero\n- [ ] Pricing")?.title, "Landing page");
  assert.equal(parsePlan("- [ ] Only steps")?.title, "Plan");
  assert.equal(parsePlan("I built it.\n- a plain list"), null);
});

test("Build it sends the kept steps", () => {
  assert.equal(buildPrompt(["Hero ", "Pricing"]), "Build this plan:\n- Hero\n- Pricing");
});

test("/plan takes the ask after it", () => {
  assert.equal(planCommand("/plan a todo app"), "a todo app");
  assert.equal(planCommand("/plan"), "");
  assert.equal(planCommand("/planner"), null);
  assert.equal(planCommand("make a plan"), null);
});

test("only commands that read run in a plan turn", () => {
  for (const c of ["ls -la app", "cat package.json | grep next", "git log --oneline -5", "find app -name '*.jsx'", "grep -rn foo app && wc -l app/page.jsx"]) assert.equal(isReadOnlyCommand(c), true, c);
  for (const c of ["rm -rf app", "echo hi > app/x.js", "bun add zod", "find . -delete", "cat $(which sh)", "git commit -m x", "sed -i s/a/b/ f", "ls; rm f", "sort -o out f", ""]) assert.equal(isReadOnlyCommand(c), false, c);
});

test("write tools are refused, reading tools are not", () => {
  assert.match(planRefusal("write_file", { path: "a" }), /read-only/);
  assert.match(planRefusal("spawn_agent", {}), /read-only/);
  assert.match(planRefusal("run", { command: "rm x" }), /read-only/);
  assert.match(planRefusal("run", { command: "ls", background: true }), /background commands/);
  assert.match(planRefusal("task_stop", { id: "bg-1" }), /read-only/);
  assert.equal(planRefusal("task_status", { id: "bg-1" }), null);
  assert.equal(planRefusal("read_file", { path: "a" }), null);
  assert.equal(planRefusal("run", { command: "ls" }), null);
});

test("project instructions live between markers in AGENTS.md, before next dev's block", () => {
  const md = withInstructions(PROJECT_AGENTS_MD, "Warm tone.\nBrand blue #1e40af.");
  assert.equal(instructionsIn(md), "Warm tone.\nBrand blue #1e40af.");
  assert.ok(md.indexOf("BEGIN:project-instructions") < md.indexOf("BEGIN:nextjs-agent-rules"));
  assert.ok(md.startsWith("# App\n"));
  const again = withInstructions(md, "Short copy.");
  assert.equal(instructionsIn(again), "Short copy.");
  assert.equal(again.match(/BEGIN:project-instructions/g).length, 1);
  assert.equal(withInstructions(again, ""), PROJECT_AGENTS_MD);
  assert.equal(instructionsIn(withInstructions("", "x")), "x");
  assert.equal(instructionsIn("# no section"), null);
});

test("the prompt's copy is capped at 4 KB with a note", () => {
  assert.equal(instructionsPrompt("  "), "");
  assert.match(instructionsPrompt("Be brief."), /Be brief\.$/);
  const long = instructionsPrompt("é".repeat(5000));
  assert.match(long, /Cut here/);
  assert.ok(new TextEncoder().encode(long).length < INSTRUCTIONS_CAP + 200);
  assert.ok(!long.includes("�"));
});

test("the plan card starts with every step checked, and keeps what was saved", () => {
  const plan = parsePlan("# P\n- [ ] One\n- [ ] Two\n");
  assert.deepEqual(planCard(plan), { steps: [{ text: "One", on: true }, { text: "Two", on: true }] });
  const saved = { steps: [{ text: "One, edited", on: true }, { text: "Two", on: false }, { text: "  ", on: true }], built: true };
  assert.equal(planCard(plan, saved), saved);
  assert.deepEqual(keptSteps(saved), ["One, edited"]);
  assert.deepEqual(planCard(null), { steps: [] });
});

const store = () => {
  const s = { saves: [] };
  return Object.assign(s, { save: async (j) => { s.saves.push(structuredClone(j)); }, savePrompt: async () => {}, clear: async () => {}, saveItems: () => {} });
};
const ui = { text() {}, toolStart() {}, toolEnd() {}, changed() {}, check: async () => "", navigate: async () => "" };

test("a plan turn's journal says so, and the turn carried on after a reload is still one", async () => {
  const st = store();
  const rec = recordTurns(st, undefined, undefined, "plan");
  const w = rec.wrap(ui);
  rec.turn("Plan mode: ...\n\nA habit tracker");
  w.toolStart("c1", "list_files", {});
  w.toolEnd("c1", "list_files", false, "app/");
  await new Promise((r) => setTimeout(r, 300)); // the journal is written as the turn goes
  const saved = st.saves.at(-1);
  await rec.end();
  assert.equal(isPlanTurn(saved), true);

  // After the reload: the journal it goes on from keeps the flag, and so does its next recording.
  const resumed = await resumeFrom(undefined, { ...saved, attempts: 1 }, "Plan mode: ...\n\nA habit tracker", "m");
  assert.equal(isPlanTurn(resumed.journal), true);
  const again = recordTurns(store(), resumed.journal);
  assert.equal(isPlanTurn(again.journal), true);
  await again.end();

  // Cut off before it did anything: it runs again from its prompt, still a plan turn.
  const fresh = await resumeFrom(undefined, { v: 1, attempts: 1, turns: [], plan: true }, "x", "m");
  assert.equal(isPlanTurn(fresh.journal), true);
});

test("a normal turn's journal is not a plan turn", async () => {
  const rec = recordTurns(store());
  assert.equal(isPlanTurn(rec.journal), false);
  assert.equal("plan" in rec.journal, false);
  await rec.end();
  assert.equal(isPlanTurn(null), false);
});

test("a line under the title is the plan's summary", () => {
  const plan = parsePlan("# Habit tracker\nStore habits locally and show streaks.\n\n- [ ] Add a list\n- [ ] Add streaks");
  assert.equal(plan.summary, "Store habits locally and show streaks.");
  assert.equal("summary" in parsePlan("# T\n- [ ] One"), false);
});

test("answers to the plan's questions go with the build", () => {
  assert.equal(
    buildPrompt(["Hero"], ["Dark mode too?", "Which font?"], ["Yes", " "]),
    "Build this plan:\n- Hero\n\nAnswers to your questions:\n- Dark mode too? Yes",
  );
});

test("/ask and /plan switch modes; Build adds no note", () => {
  assert.deepEqual(modeCommand("/ask how does routing work?"), { mode: "ask", ask: "how does routing work?" });
  assert.deepEqual(modeCommand("/plan"), { mode: "plan", ask: "" });
  assert.equal(modeCommand("/asking"), null);
  assert.equal(planCommand("/ask x"), null);
  assert.equal(modeNote("build"), "");
  assert.match(modeNote("ask"), /^Ask mode/);
});

test("an Ask turn is read-only too, and says so in its own words", async () => {
  assert.match(planRefusal("write_file", {}, "ask"), /^Ask mode is read-only.*Answer instead\.$/);
  let mode = "ask";
  const tool = planGuard({ name: "write_file", execute: () => "wrote" }, () => mode);
  assert.throws(() => tool.execute({}, {}), /Ask mode/);
  mode = "build";
  assert.equal(tool.execute({}, {}), "wrote");
});

test("native workspace tools obey Plan and Ask mode", () => {
  assert.equal(planRefusal("host_list_files", {}, "plan"), null);
  assert.equal(planRefusal("host_read_file", { path: "src/app.ts" }, "ask"), null);
  assert.equal(planRefusal("host_run", { command: "git status --short" }, "plan"), null);
  assert.match(planRefusal("host_write_file", {}, "plan"), /read-only/);
  assert.match(planRefusal("host_run", { command: "npm install" }, "ask"), /only commands that read/);
});

test("an Ask turn's journal keeps its mode", async () => {
  const rec = recordTurns(store(), undefined, undefined, "ask");
  assert.equal(turnModeOf(rec.journal), "ask");
  assert.equal(isPlanTurn(rec.journal), false);
  await rec.end();
});

test("a revision sends the plan as it was left, with what should change", () => {
  const card = { steps: [{ text: "Hero", on: true }, { text: "Pricing", on: false }, { text: " ", on: true }], answers: ["Yes"] };
  assert.equal(
    revisePrompt("Landing page", card, ["Dark mode too?"], " Add a FAQ "),
    'Revise this plan, "Landing page":\n- Hero\n- (skipped) Pricing\n\nAnswers to your questions:\n- Dark mode too? Yes\n\nWhat should change:\nAdd a FAQ',
  );
});

test("a question's suggested answers come after Options:", () => {
  assert.deepEqual(questionOptions("Which layout? Options: Grid | List"), { text: "Which layout?", options: ["Grid", "List"] });
  assert.deepEqual(questionOptions("Photos where? (options: Front | Back | Both)"), { text: "Photos where?", options: ["Front", "Back", "Both"] });
  assert.deepEqual(questionOptions("Dark mode too?"), { text: "Dark mode too?", options: [] });
  assert.deepEqual(questionOptions("Options: just one"), { text: "Options: just one", options: [] });
  // The build gets the question without its options.
  assert.equal(buildPrompt(["Hero"], ["Which layout? Options: Grid | List"], ["Grid"]), "Build this plan:\n- Hero\n\nAnswers to your questions:\n- Which layout? Grid");
});
