// WebMCP (webmachinelearning.github.io/webmcp): a page hands its tools to the agent of the
// browser it is open in, like ChatGPT's built-in browser or Chrome's. No library covers it: the
// draft has moved under the browsers that ship it, so this speaks each shape in use. Newest
// first:
// - window.toolManager.registerTool({ name, naturalLanguageProperties, execute }, { signal })
//   (the draft since December 2026);
// - document.modelContext.registerTool({ name, title, description, inputSchema, annotations,
//   execute }, { signal }) (ChatGPT's browser, Chrome's origin trial);
// - navigator.modelContext.registerTool(tool) with unregisterTool(name) (Chrome 146's preview),
//   whose execute gets no signal and answers MCP-style content.
// Aborting the signal takes every tool away. Plain functions with no imports, so
// scripts/web-mcp.test.mjs runs them against stand-ins for each shape.

type ToolHints = { readOnlyHint?: boolean; consequentialHint?: boolean; untrustedContentHint?: boolean };

/** One tool as Noveo describes it. `run` answers text for the agent, or throws why it couldn't. */
export type WebTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: ToolHints;
  run: (input: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
};

type Execute = (input: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;
type Register = (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => unknown;
type Surface = { registerTool?: Register; unregisterTool?: (name: string) => unknown };

export type WebMcpShape = "toolManager" | "modelContext" | "navigator";

/** Where this browser takes tools, if it does. */
export function findSurface(g: { toolManager?: Surface; document?: { modelContext?: Surface }; navigator?: { modelContext?: Surface } }): { shape: WebMcpShape; surface: Surface } | null {
  if (typeof g.toolManager?.registerTool === "function") return { shape: "toolManager", surface: g.toolManager };
  if (typeof g.document?.modelContext?.registerTool === "function") return { shape: "modelContext", surface: g.document.modelContext };
  if (typeof g.navigator?.modelContext?.registerTool === "function") return { shape: "navigator", surface: g.navigator.modelContext };
  return null;
}

const plain = (input: unknown): Record<string, unknown> => (input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {});

/** The tool in the shape the browser wants. */
export function toBrowserTool(t: WebTool, shape: WebMcpShape): Record<string, unknown> {
  const annotations = { readOnlyHint: false, consequentialHint: false, untrustedContentHint: false, ...t.annotations };
  const signalOf = (o: unknown) => (o && typeof o === "object" && (o as { signal?: unknown }).signal instanceof AbortSignal ? (o as { signal: AbortSignal }).signal : new AbortController().signal);
  if (shape === "navigator") {
    // Chrome 146 reads MCP's CallToolResult back, errors included.
    const execute: Execute = async (input) => {
      try { return { content: [{ type: "text", text: await t.run(plain(input), new AbortController().signal) }] }; }
      catch (e) { return { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true }; }
    };
    return { name: t.name, description: t.description, inputSchema: t.inputSchema, annotations, execute };
  }
  const execute: Execute = (input, options) => t.run(plain(input), signalOf(options));
  if (shape === "toolManager") {
    return { name: t.name, naturalLanguageProperties: { title: t.title, description: t.description, inputSchema: t.inputSchema, outputSchema: { type: "string" }, annotations }, execute };
  }
  return { name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations, execute };
}

/**
 * Hands the tools to the browser until `signal` aborts. Resolves with the shape used, or null
 * when this browser has no WebMCP. A tool the browser refuses is left out, the rest still go.
 */
export async function registerTools(g: Parameters<typeof findSurface>[0], tools: WebTool[], signal: AbortSignal): Promise<WebMcpShape | null> {
  const found = findSurface(g);
  if (!found || signal.aborted) return null;
  const { shape, surface } = found;
  await Promise.all(tools.map(async (t) => {
    try {
      const out = await surface.registerTool!.call(surface, toBrowserTool(t, shape), shape === "navigator" ? undefined : { signal });
      if (shape !== "navigator") return;
      // Chrome 146 had no signal: take the tool back by name, or with the handle it returned.
      const handle = out as { unregister?: () => unknown } | undefined;
      const off = () => { try { if (typeof surface.unregisterTool === "function") surface.unregisterTool.call(surface, t.name); else handle?.unregister?.(); } catch {} };
      if (signal.aborted) off(); else signal.addEventListener("abort", off, { once: true });
    } catch (e) {
      if (!signal.aborted) console.warn(`[webmcp] couldn't register ${t.name}`, e);
    }
  }));
  return shape;
}
