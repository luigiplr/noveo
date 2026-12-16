// WebMCP's three shapes (src/webMcp/api.ts): the tools go to whichever this browser has, in its
// shape, and an aborted signal takes them all back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findSurface, registerTools, toBrowserTool } from "../src/webMcp/api.ts";

const echo = { name: "echo", title: "Echo", description: "Says it back.", inputSchema: { type: "object", properties: { say: { type: "string" } } }, annotations: { readOnlyHint: true }, run: async (input, signal) => `${input.say} ${signal.aborted}` };
const fail = { ...echo, name: "fail", run: async () => { throw new Error("no way"); } };

/** A browser surface that keeps what it was given, and drops a tool when its signal aborts. */
function surface({ withSignal = true } = {}) {
  const tools = new Map();
  return {
    tools,
    registerTool(tool, options) {
      tools.set(tool.name, tool);
      if (withSignal) options?.signal?.addEventListener("abort", () => tools.delete(tool.name));
      return withSignal ? Promise.resolve() : undefined;
    },
    ...(withSignal ? {} : { unregisterTool(name) { tools.delete(name); } }),
  };
}

test("picks the newest shape the browser has", () => {
  const a = surface(), b = surface(), c = surface();
  assert.equal(findSurface({ toolManager: a, document: { modelContext: b }, navigator: { modelContext: c } })?.shape, "toolManager");
  assert.equal(findSurface({ document: { modelContext: b }, navigator: { modelContext: c } })?.shape, "modelContext");
  assert.equal(findSurface({ navigator: { modelContext: c } })?.shape, "navigator");
  assert.equal(findSurface({ document: { modelContext: { getTools() {} } } }), null);
  assert.equal(findSurface({}), null);
});

test("toolManager gets naturalLanguageProperties with an output schema", async () => {
  const t = toBrowserTool(echo, "toolManager");
  assert.deepEqual(Object.keys(t).sort(), ["execute", "name", "naturalLanguageProperties"]);
  assert.equal(t.naturalLanguageProperties.description, "Says it back.");
  assert.deepEqual(t.naturalLanguageProperties.outputSchema, { type: "string" });
  assert.equal(t.naturalLanguageProperties.annotations.readOnlyHint, true);
  assert.equal(t.naturalLanguageProperties.annotations.consequentialHint, false);
  assert.equal(await t.execute({ say: "hi" }, { signal: new AbortController().signal }), "hi false");
});

test("modelContext gets the flat tool, and the call's signal", async () => {
  const t = toBrowserTool(echo, "modelContext");
  assert.equal(t.title, "Echo");
  const ctl = new AbortController();
  ctl.abort();
  assert.equal(await t.execute({ say: "hi" }, { signal: ctl.signal }), "hi true");
  // Odd input is read as no arguments.
  assert.equal(await t.execute(["x"]), "undefined false");
  await assert.rejects(toBrowserTool(fail, "modelContext").execute({}), /no way/);
});

test("Chrome 146's navigator shape answers MCP content, errors included", async () => {
  assert.deepEqual(await toBrowserTool(echo, "navigator").execute({ say: "hi" }), { content: [{ type: "text", text: "hi false" }] });
  assert.deepEqual(await toBrowserTool(fail, "navigator").execute({}), { content: [{ type: "text", text: "no way" }], isError: true });
});

test("registers every tool and takes them back on abort", async () => {
  for (const [g, s] of [
    (() => { const s = surface(); return [{ toolManager: s }, s]; })(),
    (() => { const s = surface(); return [{ document: { modelContext: s } }, s]; })(),
    (() => { const s = surface({ withSignal: false }); return [{ navigator: { modelContext: s } }, s]; })(),
  ]) {
    const ctl = new AbortController();
    assert.ok(await registerTools(g, [echo, fail], ctl.signal));
    assert.deepEqual([...s.tools.keys()].sort(), ["echo", "fail"]);
    ctl.abort();
    assert.equal(s.tools.size, 0);
  }
});

test("a refused tool doesn't stop the others, and no WebMCP means null", async () => {
  const s = surface();
  const picky = { registerTool: (tool, o) => (tool.name === "fail" ? Promise.reject(new TypeError("bad")) : s.registerTool(tool, o)) };
  const warn = console.warn;
  console.warn = () => {};
  try { assert.equal(await registerTools({ toolManager: picky }, [echo, fail], new AbortController().signal), "toolManager"); } finally { console.warn = warn; }
  assert.deepEqual([...s.tools.keys()], ["echo"]);
  assert.equal(await registerTools({}, [echo], new AbortController().signal), null);
});
