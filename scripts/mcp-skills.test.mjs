// Skills over MCP the way src/mcp/skillsServer.ts serves Noveo's guides and src/mcp/skillHub.ts
// reads every server's: a SkillSource of entries built with skillEntry, and SkillsClient on the
// other side checking each file against its digest.   node --test scripts/mcp-skills.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, McpServer, Server } from "@modelcontextprotocol/server";
import { SkillsExtension, skillEntry } from "@modelcontextprotocol/server/ext/skills";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient, SkillVerificationError } from "@modelcontextprotocol/client/ext/skills";

async function link(server) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "noveo", version: "1.0.0" });
  await server.connect(b);
  await client.connect(a);
  return client;
}

test("list, read SKILL.md and a reference, refuse a tampered file", async () => {
  const base = "skill://noveo/";
  const files = { "SKILL.md": "---\nname: design\ndescription: How to design a page.\n---\nRead references/a.md.\n", "references/a.md": "A" };
  const entry = await skillEntry("design", files, { baseUri: base });
  let served = files;
  const source = {
    list: async () => ({ skills: [entry] }),
    get: async (uri) => (uri === entry.uri ? entry : undefined),
    read: async (uri) => {
      const rel = uri.slice(`${base}design/`.length);
      return served[rel] === undefined ? undefined : { text: served[rel] };
    },
  };
  const server = new McpServer({ name: "noveo-skills", version: "1.0.0" });
  new SkillsExtension({ source, baseUri: base, onWarning: () => {} }).attach(server);
  const client = await link(server);
  const skills = new SkillsClient(client, { skipInvalid: true });
  assert.equal(skills.supported, true);
  const { skills: listed } = await skills.list();
  assert.deepEqual(listed.map((s) => s.uri), ["skill://noveo/design/SKILL.md"]);
  assert.match((await skills.read(listed[0])).text, /Read references/);
  assert.equal((await skills.read(listed[0], "references/a.md")).text, "A");
  served = { ...files, "references/a.md": "B" };
  await assert.rejects(skills.read(listed[0], "references/a.md"), (e) => e instanceof SkillVerificationError);
  await client.close();
  await server.close();
});

test("the frontmatter name must be the folder's", async () => {
  await assert.rejects(skillEntry("user/my-guide", { "SKILL.md": "---\nname: My Guide\ndescription: x\n---\n" }));
  const ok = await skillEntry("user/my-guide", { "SKILL.md": "---\nname: my-guide\ndescription: x\n---\n" }, { baseUri: "skill://noveo/" });
  assert.equal(ok.uri, "skill://noveo/user/my-guide/SKILL.md");
});

test("a server without the extension lists nothing", async () => {
  const server = new Server({ name: "plain", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", async () => ({ tools: [] }));
  const client = await link(server);
  assert.equal(new SkillsClient(client).supported, false);
  await client.close();
  await server.close();
});
