// The tab's half of the bridge to agents on this computer (src/outsideAgents/protocol.ts), against
// what the Relay sends and expects (apps/relay/src-tauri/src/agents.rs poll_json, parse_answer).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_TOOLS, MCP_PORT, answerBody, buildResult, claudeCommand, codexToml, mcpJson, parsePoll, previewUrl, progressBody, readablePath } from "../src/outsideAgents/protocol.ts";

test("reads each kind of poll answer", () => {
  assert.deepEqual(parsePoll({}), { kind: "idle" });
  assert.deepEqual(parsePoll(null), { kind: "idle" });
  assert.deepEqual(parsePoll({ busy: true }), { kind: "busy" });
  assert.deepEqual(parsePoll({ off: true }), { kind: "off" });
  assert.deepEqual(parsePoll({ cancel: 4 }), { kind: "cancel", id: 4 });
  assert.deepEqual(parsePoll({ call: { id: 7, tool: "build", args: { prompt: "a todo app" }, caller: "Claude Code" } }), {
    kind: "call", call: { id: 7, tool: "build", args: { prompt: "a todo app" }, caller: "Claude Code" },
  });
});

test("refuses calls it doesn't know and odd shapes", () => {
  assert.deepEqual(parsePoll({ call: { id: 7, tool: "run_shell", args: {} } }), { kind: "unknown", id: 7, tool: "run_shell" });
  assert.deepEqual(parsePoll({ call: { id: -1, tool: "build" } }), { kind: "idle" });
  assert.deepEqual(parsePoll({ call: { id: "7", tool: "build" } }), { kind: "idle" });
  assert.deepEqual(parsePoll({ cancel: 0 }), { kind: "idle" });
  const odd = parsePoll({ call: { id: 1, tool: "read_file", args: ["x"], caller: "" } });
  assert.deepEqual(odd, { kind: "call", call: { id: 1, tool: "read_file", args: {}, caller: "An agent" } });
});

test("answers and progress have the shape the Relay reads", () => {
  assert.deepEqual(answerBody("t", 3, { ok: true, result: "done" }), { tab: "t", id: 3, ok: true, result: "done" });
  assert.deepEqual(answerBody("t", 3, { ok: false, error: "x".repeat(5000) }).error.length, 2000);
  assert.deepEqual(progressBody("t", 3, "  writing\n app/page.tsx ", 2), { tab: "t", id: 3, message: "writing app/page.tsx", progress: 2 });
});

test("the tool list matches the Relay's", () => {
  const rust = readFileSync(new URL("../../relay/src-tauri/src/mcp.rs", import.meta.url), "utf8");
  const served = [...rust.matchAll(/Tool::new\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(served, [...AGENT_TOOLS]);
  assert.match(rust, new RegExp(`MCP_PORT`));
  const agents = readFileSync(new URL("../../relay/src-tauri/src/agents.rs", import.meta.url), "utf8");
  assert.match(agents, new RegExp(`MCP_PORT: u16 = ${MCP_PORT};`));
});

test("read_file stays in the project and away from secrets", () => {
  assert.deepEqual(readablePath("app/page.tsx"), { path: "app/page.tsx" });
  assert.deepEqual(readablePath("./src/a.ts"), { path: "src/a.ts" });
  for (const bad of [undefined, "/etc/passwd", "../x", "app/../../x", "a//b", ".env", ".env.local", "apps/web/.env.production", ".git/config", "node_modules/x/index.js", "a\0b"]) {
    assert.ok("error" in readablePath(bad), `allowed ${bad}`);
  }
});

test("preview addresses follow the lane", () => {
  assert.equal(previewUrl("https://noveo.dev", "turbo"), "https://noveo.dev/preview/");
  assert.equal(previewUrl("https://noveo.dev", "turbo", "about"), "https://noveo.dev/preview/about");
  assert.equal(previewUrl("https://noveo.dev", "instant", "/a/b"), "https://noveo.dev/instant/a/b");
});

test("the setup lines name the loopback endpoint and the token", () => {
  assert.equal(claudeCommand("noveo_x"), `claude mcp add --transport http noveo http://127.0.0.1:${MCP_PORT}/mcp --header "Authorization: Bearer noveo_x"`);
  assert.deepEqual(JSON.parse(mcpJson("noveo_x")), { mcpServers: { noveo: { url: `http://127.0.0.1:${MCP_PORT}/mcp`, headers: { Authorization: "Bearer noveo_x" } } } });
});

test("a build's answer has the summary, the files and the preview", () => {
  const text = buildResult({ summary: "Made a todo app.", files: ["app/page.tsx"], preview: "https://noveo.dev/preview/", problems: [], stopped: false });
  assert.match(text, /^Made a todo app\./);
  assert.match(text, /- app\/page\.tsx/);
  assert.match(text, /Preview: https:\/\/noveo\.dev\/preview\//);
  assert.match(buildResult({ summary: "", files: [], preview: "p", problems: ["boom"], stopped: true }), /stopped[\s\S]*No files changed[\s\S]*- boom/);
});

test("the Codex entry is TOML ChatGPT's desktop app reads", () => {
  assert.equal(codexToml("tok"), `[mcp_servers.noveo]\nurl = "http://127.0.0.1:${MCP_PORT}/mcp"\nhttp_headers = { "Authorization" = "Bearer tok" }`);
});
