// Handoffs read each CLI's newest session (src/harness/sessionRead.ts): COLLECT finds and prints
// the files in Linux, readSession parses them in the page. Run here against a fake HOME with each
// CLI's layout, through sh (and jq, for Codex and OpenCode).
//   node --test scripts/session-read.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { COLLECT, readSession, splitFiles } from "../src/harness/sessionRead.ts";

const DIR = "/home/user/app";
const hasJq = spawnSync("jq", ["--version"]).status === 0;

function fakeHome(files) {
  const home = mkdtempSync(join(tmpdir(), "noveo-sessions-"));
  for (const [path, [text, age = 0]] of Object.entries(files)) {
    const f = join(home, path);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
    const t = Date.now() / 1000 - age;
    utimesSync(f, t, t);
  }
  return home;
}
// Run from the fake HOME: a tool shim (mise) may read config files in the working directory.
const collect = (home, cli) => execFileSync("sh", ["-c", COLLECT, "sh", cli, DIR], { cwd: home, env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8" });
const jsonl = (...rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

test("splitFiles: path and content of each record", () => {
  assert.deepEqual(splitFiles("\x1ea\x1fone\n\x1eb/c\x1f"), [{ path: "a", text: "one\n" }, { path: "b/c", text: "" }]);
  assert.deepEqual(splitFiles(""), []);
});

test("Claude Code: the newest session of the project, its turns and tool calls", () => {
  const p = ".claude/projects/-home-user-app/";
  const home = fakeHome({
    [p + "old.jsonl"]: [jsonl({ type: "user", message: { content: "old" } }), 100],
    [p + "new.jsonl"]: [jsonl(
      { type: "user", timestamp: "2026-12-15T00:00:00Z", message: { content: "make a weather app" } },
      { type: "user", isMeta: true, message: { content: "ignored" } },
      { type: "assistant", timestamp: "2026-12-15T00:00:05Z", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "app/page.jsx" } }, { type: "text", text: "Done." }] } },
      "not json",
    )],
    ".claude/projects/-other/x.jsonl": [jsonl({ type: "user", message: { content: "other project" } })],
  });
  try {
    const r = readSession("claude", collect(home, "claude"));
    assert.ok(r.session.endsWith("new.jsonl"));
    assert.deepEqual(r.turns, [{ user: "make a weather app", did: ["Write app/page.jsx"], reply: "Done.", at: Date.parse("2026-12-15T00:00:05Z") }]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("pi: its folder for the project, user and assistant messages and tool calls", () => {
  const home = fakeHome({
    ".pi/agent/sessions/--home-user-app--/s.jsonl": [jsonl(
      { type: "message", timestamp: 1000, message: { role: "user", content: [{ type: "text", text: "hi" }] } },
      { type: "message", timestamp: 2000, message: { role: "assistant", content: [{ type: "toolCall", name: "bash", arguments: { command: "ls\nmore" } }, { type: "text", text: "Listed." }] } },
    )],
  });
  try {
    assert.deepEqual(readSession("pi", collect(home, "pi")).turns, [{ user: "hi", did: ["bash ls"], reply: "Listed.", at: 2000 }]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("Codex: the newest rollout whose first line names the project", { skip: hasJq ? false : "jq is not installed" }, () => {
  const s = ".codex/sessions/2026/12/15/";
  const home = fakeHome({
    [s + "newest-other.jsonl"]: [jsonl({ payload: { cwd: "/elsewhere" } })],
    [s + "mine.jsonl"]: [jsonl(
      { payload: { cwd: DIR } },
      { type: "response_item", timestamp: 5, payload: { type: "message", role: "user", content: [{ type: "input_text", text: "fix it" }] } },
      { type: "response_item", timestamp: 6, payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command: ["npm", "test"] }) } },
      { type: "response_item", timestamp: 7, payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Fixed." }] } },
    ), 10],
    [s + "older-mine.jsonl"]: [jsonl({ payload: { cwd: DIR } }), 100],
  });
  try {
    const r = readSession("codex", collect(home, "codex"));
    assert.ok(r.session.endsWith("mine.jsonl") && !r.session.endsWith("older-mine.jsonl"));
    assert.deepEqual(r.turns, [{ user: "fix it", did: ["shell npm test"], reply: "Fixed.", at: 7 }]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("OpenCode: the project's latest session, messages in the order they were made", { skip: hasJq ? false : "jq is not installed" }, () => {
  const st = ".local/share/opencode/storage/";
  const j = (o) => [JSON.stringify(o)];
  const home = fakeHome({
    [st + "session/p/a.json"]: j({ id: "ses_old", directory: DIR, time: { updated: 1 } }),
    [st + "session/p/b.json"]: j({ id: "ses_new", directory: DIR, time: { updated: 9 } }),
    [st + "session/p/c.json"]: j({ id: "ses_x", directory: "/other", time: { updated: 99 } }),
    // Named so the folder lists the reply first: the order comes from time.created.
    [st + "message/ses_new/a.json"]: j({ id: "msg_2", role: "assistant", time: { created: 20 } }),
    [st + "message/ses_new/b.json"]: j({ id: "msg_1", role: "user", time: { created: 10 } }),
    [st + "part/msg_1/p.json"]: j({ type: "text", text: "add login" }),
    [st + "part/msg_2/p.json"]: j({ type: "tool", tool: "edit", state: { input: { filePath: "auth.js" } } }),
    [st + "part/msg_2/q.json"]: j({ type: "text", text: "Added." }),
    [st + "part/msg_2/r.json"]: j({ type: "text", text: "synthetic", synthetic: true }),
  });
  try {
    const r = readSession("opencode", collect(home, "opencode"));
    assert.equal(r.session, "ses_new");
    assert.deepEqual(r.turns, [{ user: "add login", did: ["edit auth.js"], reply: "Added.", at: 20 }]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("no session: nothing, and no error", () => {
  const home = fakeHome({});
  try {
    for (const cli of ["claude", "pi", ...(hasJq ? ["codex", "opencode"] : [])]) assert.deepEqual(readSession(cli, collect(home, cli)), { session: "", turns: [] });
  } finally { rmSync(home, { recursive: true, force: true }); }
});
