// MCP SDK v2 in the tab: a low-level Server and a Client over the in-memory pair, as
// src/mcp/browserServer.ts uses them, and the libfx shim (src/mcp/fxClient.ts) passing the
// turn's abort signal through.   node --test scripts/mcp-v2.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, Server } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { fxClient } from "../src/mcp/fxClient.ts";

async function pair(onCall) {
  const server = new Server({ name: "t", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", async () => ({ tools: [{ name: "echo", inputSchema: { type: "object", properties: { s: { type: "string" } } } }] }));
  server.setRequestHandler("tools/call", async (req, ctx) => onCall(req, ctx));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "noveo-test", version: "1.0.0" });
  await server.connect(b);
  await client.connect(a);
  return { client, server };
}

test("tools list and call through the libfx shim", async () => {
  const { client, server } = await pair(async ({ params }) => ({ content: [{ type: "text", text: `echo ${params.arguments?.s}` }] }));
  const fx = fxClient(client);
  const listed = await fx.listTools();
  assert.deepEqual(listed.tools.map((t) => t.name), ["echo"]);
  const r = await fx.callTool({ name: "echo", arguments: { s: "hi" } }, undefined, { signal: new AbortController().signal });
  assert.equal(r.content[0].text, "echo hi");
  assert.equal(fx.getServerVersion()?.name, "t");
  await client.close();
  await server.close();
});

test("an aborted turn cancels the call", async () => {
  const { client, server } = await pair(() => new Promise(() => {}));
  const ac = new AbortController();
  const call = fxClient(client).callTool({ name: "echo", arguments: {} }, undefined, { signal: ac.signal });
  ac.abort();
  await assert.rejects(call);
  await client.close();
  await server.close();
});
