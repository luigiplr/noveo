// The MCP servers every CLI harness starts with (src/harness/mcpServers.ts), all reached through
// noveo-mcp (src/mcp/guestBridge.ts): each CLI's config names the same servers, run the same way.
//   node --test scripts/harness-mcp.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addMcpServers } from "../src/harness/mcpServers.ts";
import { bridgeName } from "../src/mcp/guestBridge.ts";

const CMD = "/run/kw/bin/noveo-mcp";
const NAMES = ["noveo", "context7", "sculta"];
const launch = () => ({ args: ["--model", "m"], env: { KEY: "k" } });

test("Claude Code: one --mcp-config, before its other flags, with every server", () => {
  const l = addMcpServers("claude", launch(), NAMES, CMD);
  assert.equal(l.args[0], "--mcp-config");
  assert.deepEqual(l.args.slice(2), ["--model", "m"]);
  const { mcpServers } = JSON.parse(l.args[1]);
  assert.deepEqual(Object.keys(mcpServers), NAMES);
  assert.deepEqual(mcpServers.noveo, { type: "stdio", command: CMD, args: ["noveo"] });
  assert.deepEqual(l.env, { KEY: "k" });
});

test("Codex: -c mcp_servers.* for every server, with a tool timeout long enough to wait on the person", () => {
  const l = addMcpServers("codex", launch(), NAMES, CMD);
  for (const n of NAMES) {
    assert.ok(l.args.includes(`mcp_servers.${n}.command=${JSON.stringify(CMD)}`), n);
    assert.ok(l.args.includes(`mcp_servers.${n}.args=[${JSON.stringify(n)}]`), n);
    assert.ok(l.args.some((a) => a.startsWith(`mcp_servers.${n}.tool_timeout_sec=`)), n);
  }
  assert.deepEqual(l.args.slice(-2), ["--model", "m"]);
});

test("OpenCode: its config's mcp, merged into what the launch already set", () => {
  const base = { args: [], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ autoupdate: false, instructions: ["/h.md"], mcp: { own: { type: "remote" } } }) } };
  const l = addMcpServers("opencode", base, NAMES, CMD);
  const config = JSON.parse(l.env.OPENCODE_CONFIG_CONTENT);
  assert.equal(config.autoupdate, false);
  assert.deepEqual(config.instructions, ["/h.md"]);
  assert.deepEqual(Object.keys(config.mcp), ["own", ...NAMES]);
  assert.deepEqual(config.mcp.noveo.command, [CMD, "noveo"]);
});

test("pi, and no servers: the launch as it was (pi uses noveo-mcp from its shell)", () => {
  assert.deepEqual(addMcpServers("pi", launch(), NAMES, CMD), launch());
  assert.deepEqual(addMcpServers("claude", launch(), [], CMD), launch());
});

test("bridgeName: safe in a TOML key, a JSON config and a command line", () => {
  assert.equal(bridgeName("Context7 Docs!"), "context7-docs");
  assert.equal(bridgeName("--Sculta--"), "sculta");
  assert.equal(bridgeName("???", "ext"), "ext");
  assert.match(bridgeName("x".repeat(80)), /^x{40}$/);
});
