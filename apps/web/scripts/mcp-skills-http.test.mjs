// /mcp/skills (worker/mcpSkills.ts): the built-in guides over stateless Streamable HTTP, with the
// skills extension, as Claude Code or another MCP client outside the browser reaches them.
//   node --test scripts/mcp-skills-http.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createSkillsMcp } from "../worker/mcpSkills.ts";

const ROOT = new URL("../../../packages/guest/skills/", import.meta.url).pathname;

/** The guides from disk, as the Worker gets them from its bundle (src/skillFiles.ts). */
async function fromDisk() {
  const ids = readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  return ids.map((id) => {
    const dir = join(ROOT, id);
    const files = Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => [relative(dir, join(d.parentPath, d.name)), readFileSync(join(d.parentPath, d.name), "utf8")]));
    return { path: id, files };
  });
}

const mcp = createSkillsMcp(fromDisk);
let id = 0;

async function call(method, params) {
  const res = await mcp.serve(new Request("https://noveo.dev/mcp/skills", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  }));
  assert.ok(res, "the endpoint answers its path");
  assert.equal(res.status, 200);
  const text = await res.text();
  // JSON, or one SSE event carrying it.
  const body = res.headers.get("content-type")?.includes("text/event-stream") ? text.split("\n").find((l) => l.startsWith("data: ")).slice(6) : text;
  const msg = JSON.parse(body);
  assert.equal(msg.error, undefined, JSON.stringify(msg.error));
  return msg.result;
}

test("initialize declares the skills extension; skills/list and a read serve the built-in guides", async () => {
  const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } });
  assert.equal(init.serverInfo.name, "noveo-skills");
  assert.ok(init.capabilities.extensions?.["io.modelcontextprotocol/skills"], "skills extension declared");

  const { skills } = await call("skills/list", {});
  const uris = skills.map((s) => s.uri);
  assert.ok(uris.includes("skill://noveo/design/SKILL.md"), uris.join(", "));
  assert.equal(skills.length, (await fromDisk()).length);

  const read = await call("resources/read", { uri: "skill://noveo/design/SKILL.md" });
  assert.match(read.contents[0].text, /^---\nname: design\n/);
});

test("other paths pass; a preflight from any origin is allowed", async () => {
  assert.equal(await mcp.serve(new Request("https://noveo.dev/mcp/other", { method: "POST" })), null);
  const pre = new Request("https://noveo.dev/mcp/skills", { method: "OPTIONS", headers: { origin: "https://example.com", "access-control-request-headers": "content-type, mcp-protocol-version" } });
  const res = mcp.cors(await mcp.serve(pre), pre);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("access-control-allow-headers"), "content-type, mcp-protocol-version");
});
