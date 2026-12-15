// The agent's tools below the browser: fx's command lines (src/ui/shellArgs.ts), search_code's
// command run for real against a folder (src/tools/searchCommand.ts), add_integration's pins and
// install command (src/tools/integrationCatalog.ts), the checklist's folding (src/ui/todos.ts) and
// find_plugins' ranking (src/tools/plugins.ts) and the e2e run's scripted model (e2e/mockModel.ts).   node --test scripts/agent-tools.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { argsOf, todosOf, words } from "../src/ui/shellArgs.ts";
import { searchCommand } from "../src/tools/searchCommand.ts";
import { CATALOG, installCommand } from "../src/tools/integrationCatalog.ts";
import { todoRows } from "../src/ui/todos.ts";
import { rankPlugins } from "../src/tools/plugins.ts";
import { serverDoc, toolDoc } from "../src/mcp/toolDoc.ts";
import { e2eModel } from "../e2e/mockModel.ts";

test("words: quotes and escapes as a shell reads them", () => {
  assert.deepEqual(words(`browser evaluate expression='a b' x="c \\"d\\"" e\\ f`), ["browser", "evaluate", "expression=a b", 'x=c "d"', "e f"]);
  assert.deepEqual(words(`todos done="" active=''`), ["todos", "done=", "active="]);
  assert.deepEqual(words("  "), []);
});

test("words: a pipe, a redirect, a second command or an open quote isn't run in the page", () => {
  for (const line of ["browser x | head", "browser x; rm -rf /", "browser x && y", "browser x > f", "browser $(id)", "browser `id`", "browser 'open"]) {
    assert.equal(words(line), null, line);
  }
  // Inside quotes they're just text.
  assert.deepEqual(words(`browser evaluate expression='a | b; c > d'`), ["browser", "evaluate", "expression=a | b; c > d"]);
});

test("argsOf: name=value is JSON when it parses, and a string property stays text", () => {
  assert.deepEqual(argsOf(["element_index=3", "text=hello", "ok=true"]), { element_index: 3, text: "hello", ok: true });
  assert.deepEqual(argsOf(["expression=42", "n=42"], { expression: { type: "string" }, n: { type: "number" } }), { expression: "42", n: 42 });
  assert.deepEqual(argsOf(["text={\"a\":1}"], { text: { type: "string" } }), { text: '{"a":1}' });
  assert.deepEqual(argsOf(['{"expression":"[1,2].length"}']), { expression: "[1,2].length" });
  assert.deepEqual(argsOf(["a=b=c"]), { a: "b=c" });
  assert.throws(() => argsOf(["[1]"]), /name=value or a JSON object/);
  assert.throws(() => argsOf(['{"a":1']), SyntaxError);
  assert.throws(() => argsOf(["=x"]), /name=value/);
});

test("todosOf: the list in order, capped, and a wrong word says what's expected", () => {
  assert.deepEqual(todosOf(["done=Read", "active=Write", "pending=Check", "pending=  "]), {
    todos: [{ text: "Read", status: "done" }, { text: "Write", status: "active" }, { text: "Check", status: "pending" }],
  });
  assert.equal(todosOf(Array.from({ length: 20 }, (_, i) => `pending=Step ${i}`)).todos.length, 12);
  assert.equal(todosOf([`done=${"x".repeat(300)}`]).todos[0].text.length, 120);
  assert.match(todosOf(["maybe=x"]).error, /isn't done=, active= or pending=/);
  assert.match(todosOf([]).error, /todos done=/);
});

test("todoRows: from six steps, two or more finished ones fold into one row", () => {
  const list = (done, rest) => [...Array.from({ length: done }, (_, i) => ({ text: `d${i}`, status: "done" })), { text: "now", status: "active" }, ...Array.from({ length: rest }, (_, i) => ({ text: `p${i}`, status: "pending" }))];
  // Short lists show everything.
  assert.deepEqual(todoRows(list(3, 1), false), { folded: 0, rows: list(3, 1).map((t, i) => ({ ...t, i })) });
  // One finished step isn't worth a row of its own.
  assert.equal(todoRows(list(1, 5), false).folded, 0);
  const long = todoRows(list(4, 3), false);
  assert.equal(long.folded, 4);
  assert.deepEqual(long.rows.map((r) => [r.text, r.i]), [["now", 4], ["p0", 5], ["p1", 6], ["p2", 7]]);
  // "4 done" clicked: all of them again.
  assert.equal(todoRows(list(4, 3), true).rows.length, 8);
});

// Both ways the command searches: ripgrep when the disk has it (where this machine has one on
// the PATH; skipped otherwise), and find and grep without it.
const pathDirs = (process.env.PATH ?? "").split(":");
const noRgPath = pathDirs.filter((d) => !existsSync(join(d, "rg"))).join(":");
const hasRg = pathDirs.some((d) => existsSync(join(d, "rg")));
for (const [mode, PATH] of [["grep", noRgPath], ["rg", process.env.PATH]]) {
  test(`search_code's command (${mode}) finds lines and files, and leaves out secrets, deps and build output`, { skip: mode === "rg" && !hasRg && "no rg on the PATH" }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "search-code-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
    put("app/page.tsx", "export default function Page() {\n  return <h1>Needle here</h1>;\n}\n");
    put("app/it's/route.ts", "// it's a needle too\n");
    put("lib/util.ts", "const x = 'no match';\n");
    put(".github/ci.ts", "needle\n");
    put("app/blob.bin", "needle\0binary\n");
    put(".env.local", "SECRET=needle\n");
    put("node_modules/pkg/index.js", "needle\n");
    put(".next/server/page.js", "needle\n");
    put(".git/HEAD", "needle\n");
    put("dist/out.js", "needle\n");
    put("lib/build/x.ts", "needle\n");
    const run = (args) => execFileSync("sh", ["-c", searchCommand(args)], { cwd: dir, encoding: "utf8", env: { ...process.env, PATH } }).trim().split("\n").filter(Boolean).sort();

    assert.deepEqual(run({ pattern: "needle" }), [".github/ci.ts:1:needle", "app/it's/route.ts:1:// it's a needle too", "app/page.tsx:2:  return <h1>Needle here</h1>;"]);
    assert.deepEqual(run({ pattern: "needle", case_sensitive: true }), [".github/ci.ts:1:needle", "app/it's/route.ts:1:// it's a needle too"]);
    assert.deepEqual(run({ pattern: "it's" }), ["app/it's/route.ts:1:// it's a needle too"]);
    assert.deepEqual(run({ pattern: "Need.e h", regex: true }), ["app/page.tsx:2:  return <h1>Needle here</h1>;"]);
    assert.deepEqual(run({ pattern: "needle", path: "lib" }), []);
    assert.deepEqual(run({ pattern: "needle", path: "./app/" }), ["app/it's/route.ts:1:// it's a needle too", "app/page.tsx:2:  return <h1>Needle here</h1>;"]);
    assert.deepEqual(run({ pattern: "needle", glob: "*.ts" }), [".github/ci.ts:1:needle", "app/it's/route.ts:1:// it's a needle too"]);
    assert.deepEqual(run({ pattern: "needle", glob: "app/**/page.tsx" }), ["app/page.tsx:2:  return <h1>Needle here</h1>;"]);
    assert.equal(run({ pattern: "e", max_results: 1 }).length, 2, "one more than asked, so the tool can say there are more");
    assert.deepEqual(run({ glob: "*.ts" }), [".github/ci.ts", "app/it's/route.ts", "lib/util.ts"]);
    assert.deepEqual(run({ glob: "app/**/page.tsx" }), ["app/page.tsx"]);
    assert.equal(run({ glob: "*", max_results: 1 }).length, 2, "one more than asked, so the tool can say there are more");
    assert.throws(() => searchCommand({ pattern: "x", path: "../etc" }), /inside the app/);
  });
}

test("add_integration pins exact versions and keeps bun's exit code", (t) => {
  for (const [id, it] of Object.entries(CATALOG)) {
    for (const p of it.packages) assert.match(p, /^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+$/, `${id}: ${p}`);
    for (const k of it.keys) assert.match(k.name, /^[A-Z][A-Z0-9_]+$/, `${id}: ${k.name}`);
    assert.ok(it.label && it.notes, id);
  }
  // A stand-in bun on the PATH: it fails when BUN_EXIT says so.
  const bin = mkdtempSync(join(tmpdir(), "fake-bun-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, "bun"), '#!/bin/sh\nfor i in 1 2 3 4 5 6 7; do echo "line $i"; done\necho "bun $*"\nexit "${BUN_EXIT:-0}"\n');
  chmodSync(join(bin, "bun"), 0o755);
  const run = (exit) => spawnSync("sh", ["-c", installCommand(["resend@6.41.0", "@a/b@1.0.0"])], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BUN_EXIT: String(exit) }, encoding: "utf8" });
  const ok = run(0);
  assert.equal(ok.status, 0);
  assert.deepEqual(ok.stdout.trim().split("\n"), ["line 4", "line 5", "line 6", "line 7", "bun add resend@6.41.0 @a/b@1.0.0"]);
  assert.equal(run(1).status, 1);
});

/** One request to the scripted model, as the agent's provider sends it. */
function ask(body, { method = "POST", url = "/chat/completions" } = {}) {
  return new Promise((resolve) => {
    const req = Object.assign(new EventEmitter(), { method, url });
    const headers = {};
    const res = { setHeader: (k, v) => { headers[k] = v; }, end: (b) => resolve({ headers, body: b }) };
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- stand-ins with just what the handler reads
    e2eModel(req, res, () => {});
    req.emit("data", Buffer.from(JSON.stringify(body)));
    req.emit("end");
  });
}
const tools = [{ type: "function", function: { name: "x" } }];
const script = '[e2e] call search_code {"pattern":"a"}\n[e2e] call update_todos {"todos":[]}';

test("the scripted model calls each tool in turn, then says the last result", async () => {
  const user = { role: "user", content: `Run it.\n${script}` };
  const first = JSON.parse((await ask({ tools, messages: [user] })).body).choices[0];
  assert.equal(first.finish_reason, "tool_calls");
  assert.deepEqual(first.message.tool_calls[0].function, { name: "search_code", arguments: '{"pattern":"a"}' });

  const r1 = { role: "tool", content: "found a" };
  const second = JSON.parse((await ask({ tools, messages: [user, { role: "assistant", tool_calls: [{}] }, r1] })).body).choices[0];
  assert.equal(second.message.tool_calls[0].function.name, "update_todos");

  const r2 = { role: "tool", content: [{ type: "text", text: "1 of 3 done" }] };
  const last = JSON.parse((await ask({ tools, messages: [user, { role: "assistant" }, r1, { role: "assistant" }, r2] })).body).choices[0];
  assert.equal(last.finish_reason, "stop");
  assert.equal(last.message.content, "e2e done: 1 of 3 done");
});

test("the scripted model streams, and answers anything else with ok", async () => {
  const streamed = await ask({ stream: true, tools, messages: [{ role: "user", content: script }] });
  assert.equal(streamed.headers["content-type"], "text/event-stream");
  const chunks = streamed.body.split("\n\n").filter(Boolean);
  assert.equal(chunks.at(-1), "data: [DONE]");
  assert.equal(JSON.parse(chunks[0].slice(6)).choices[0].delta.tool_calls[0].function.name, "search_code");
  assert.equal(JSON.parse(chunks[1].slice(6)).choices[0].finish_reason, "tool_calls");

  // A title request quotes the script but offers no tools: no tool call.
  assert.equal(JSON.parse((await ask({ messages: [{ role: "user", content: script }] })).body).choices[0].message.content, "ok");
  assert.equal(JSON.parse((await ask({ tools, messages: [{ role: "user", content: "hi" }] })).body).choices[0].message.content, "ok");
  assert.deepEqual(JSON.parse((await ask({}, { method: "GET", url: "/models" })).body).data.map((m) => m.id), ["e2e-scripted"]);
});

test("the scripted model finds the harness's own shell tool, and fails when told to", async () => {
  const shell = [{ type: "function", function: { name: "read" } }, { type: "function", function: { name: "bash", parameters: { properties: { cmd: { type: "string" } }, required: ["cmd"] } } }];
  const call = JSON.parse((await ask({ tools: shell, messages: [{ role: "user", content: '[e2e] call @shell {"command":"todos active=Look"}' }] })).body).choices[0].message.tool_calls[0].function;
  assert.deepEqual(call, { name: "bash", arguments: '{"cmd":"todos active=Look"}' });

  const failed = await new Promise((resolve) => {
    const req = Object.assign(new EventEmitter(), { method: "POST", url: "/chat/completions" });
    const res = { statusCode: 200, setHeader() {}, end(b) { resolve({ status: this.statusCode, body: JSON.parse(b) }); } };
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- stand-ins with just what the handler reads
    e2eModel(req, res, () => {});
    req.emit("data", Buffer.from(JSON.stringify({ tools, messages: [{ role: "user", content: "[e2e] fail 400 The model said no" }] })));
    req.emit("end");
  });
  assert.deepEqual(failed, { status: 400, body: { error: { message: "The model said no", type: "invalid_request_error" } } });
});

test("find_plugins: spellings meet, names outrank descriptions, incompatible ones drop out", () => {
  const entry = (id, extra) => ({ id, name: id, description: "", keywords: [], categories: [], templates: [], types: ["tool"], downloads: 0, reviewed: false, compatible: true, ...extra });
  const all = [
    entry("npm:mentions", { description: "Talks about 3D models now and then" }),
    entry("npm:sculpt", { displayName: "Sculpt", keywords: ["3d", "modeling"], downloads: 5 }),
    entry("npm:old-3d", { keywords: ["3d", "modelling"], compatible: false }),
    entry("npm:charts", { keywords: ["charts"] }),
  ];
  assert.deepEqual(rankPlugins(all, "3D modelling").map((e) => e.id), ["npm:sculpt", "npm:mentions"]);
  assert.deepEqual(rankPlugins(all, "  "), []);
});

test("noveo-mcp tools: one page with instructions, whole descriptions and readable arguments", () => {
  const tool = {
    name: "export_model",
    description: "Exports the model.\nWatertight meshes only.",
    inputSchema: { type: "object", required: ["format"], properties: {
      format: { type: "string", enum: ["glb", "stl"], description: "File type" },
      scale: { type: "number", default: 1 },
      parts: { type: "array", items: { type: "string" } },
    } },
  };
  assert.equal(toolDoc(tool), [
    "## export_model", "Exports the model.\nWatertight meshes only.", "args:",
    '  format: "glb"|"stl" (required) — File type',
    "  scale: number (optional, default 1)",
    "  parts: string[] (optional)",
  ].join("\n"));
  const page = serverDoc("sculta", "Build with box() and export.", [tool, { name: "reset" }]);
  assert.match(page, /^# sculta\nBuild with box\(\) and export\./);
  assert.match(page, /## reset\nargs: none/);
  assert.match(page, /noveo-mcp call sculta <tool>/);
});
