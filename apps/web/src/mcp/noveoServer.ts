// noveo: Noveo's own tools as one MCP server, for the harnesses that run in Linux (Claude Code,
// Codex, OpenCode, pi and fx's terminal). It lives in the page like v0id-browser, and noveo-mcp
// (./guestBridge.ts) carries it to them over stdio. It serves what fx's Chat gets as host tools
// (src/agent.ts), from the same list (src/tools/shared.ts): the preview's tools, Noveo's tools,
// and the ones that depend on what's connected (run_sql, the native workspace's host_*, memory,
// generate_image). Settings → Agent's switched-off tools are left out here as they are for fx.
//
// fx's tools a CLI brings its own of are not served, on purpose:
// - list_files, read_file, write_file, edit_file, search_code, run and the background tasks: every
//   CLI has its own file, search and shell tools, already in the project folder.
// - update_todos: each CLI keeps its checklist in its terminal (Noveo's shows above the Chat,
//   which rests while a CLI runs).
// - spawn_agent: each CLI runs its own sub-agents. ask_user: a CLI asks in its terminal.
// design_review differs in one way: the screenshots come back to the CLI's own model to review,
// instead of a reviewer call on fx's model.
import { InMemoryTransport, Server, type CallToolResult, type Tool } from "@modelcontextprotocol/server";
import type { HostTool } from "@/tools/types";

export const NOVEO_SERVER = "noveo";

type Loaded = { tools: HostTool[]; lines: string[] };

/** The tools now: the shared list, and the ones that depend on what's connected and switched on. */
async function loadTools(): Promise<Loaded> {
  const [factory, linux, { targetOf }, shared, { loadAgentConfig, toolOn }] = await Promise.all([
    import("@/ui/factory"), import("@/linux"), import("@/targets"), import("@/tools/shared"), import("@/agentConfig"),
  ]);
  const kind = linux.devKind();
  const images = targetOf(kind).images;
  // search_docs looks in this kind's docs, as before fx's turns (src/ui/factory/turn.ts).
  void import("./docsSearch").then((m) => m.setDocsKind(kind));
  const changed = () => factory.fileChanged();
  const host = {
    changed,
    images,
    diagnose: async () => {
      const [{ diagnose }, { formatDiagnostics }] = await Promise.all([import("@/ui/factory/previewCheck"), import("@/diagnostics")]);
      return formatDiagnostics(await diagnose());
    },
    audit: async () => (await import("@/ui/audit")).auditPage(),
  };
  const s = factory.getState();
  const [cfg, backend, native, memory, image, review] = await Promise.all([
    loadAgentConfig(),
    import("@/backend/connect").then(async (m) => ({ line: await m.backendPrompt(), tools: await m.backendTools(changed) })).catch(() => ({ line: "", tools: [] as HostTool[] })),
    // Only while Relay's signed health says the person chose a folder and allowed it, as for fx.
    import("@/host").then((m) => m.hostStatus()).then(async (h) => (h?.granted && h.workspace ? { line: shared.nativeWorkspaceLine(h.workspace), tools: (await import("@/tools/host")).nativeHostTools(h.workspace) } : null)).catch(() => null),
    import("@/agentMemory/store").then(async (m) => ((await m.memoryState()).enabled ? (await import("@/agentMemory/tools")).agentMemoryTools(s.projectId ?? "default") : [])).catch(() => [] as HostTool[]),
    // generate_image runs on the model source chosen in Settings, as fx's does.
    (async () => {
      const route = s.settings.unset ? null : factory.routeOf(s.settings);
      return route ? (await import("@/tools/image")).imageTool(route, changed, images) : null;
    })().catch(() => null),
    import("@/tools/designReview").then(async (m) => m.designReviewTool(async () => (await import("@/ui/views")).captureViews(), null)),
  ]);
  const tools = [...shared.noveoTools(host), ...backend.tools, ...(native?.tools ?? []), ...memory, ...(image ? [image] : []), review];
  const plugins = await import("@/plugins/guestMcp").then((m) => m.pluginsPromptLine()).catch(() => "");
  return { tools: tools.filter((t) => toolOn(cfg, t.name)), lines: [backend.line, native?.line ?? "", plugins].filter(Boolean) };
}

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });

/** A host tool's result as MCP content: text, and images where it has them (design_review). */
function asResult(r: unknown): CallToolResult {
  if (typeof r === "string") return text(r);
  const withImages = r as { text?: unknown; images?: { data: string; mimeType: string }[] } | null;
  if (withImages && typeof withImages.text === "string" && Array.isArray(withImages.images)) {
    return { content: [{ type: "text", text: withImages.text }, ...withImages.images.map((i) => ({ type: "image" as const, data: i.data, mimeType: i.mimeType }))] };
  }
  return text(r === undefined || r === null ? "" : JSON.stringify(r));
}

const asTool = (t: HostTool): Tool => ({
  name: t.name,
  description: t.description,
  inputSchema: t.inputSchema as Tool["inputSchema"],
  annotations: { idempotentHint: t.idempotent },
});

/** A fresh noveo server, with the preview's tools from its own v0id-browser. Close it when the harness disconnects. */
// oxlint-disable-next-line typescript/no-deprecated -- the low-level Server, as in ./browserServer.ts
async function createNoveoServer(): Promise<{ server: Server; close(): Promise<void> }> {
  const [{ connectBrowserMcp }, { check, navigate }, { loadAgentConfig, toolOn }] = await Promise.all([
    import("./browserServer"), import("@/ui/factory/previewCheck"), import("@/agentConfig"),
  ]);
  const browser = await connectBrowserMcp({ navigate, checkPreview: check }, NOVEO_SERVER);
  let loaded = await loadTools();
  const browserTools = async () => {
    const cfg = await loadAgentConfig();
    return (await browser.client.listTools()).tools.filter((t) => toolOn(cfg, t.name));
  };
  const instructions = [browser.client.getInstructions() ?? "", ...loaded.lines].filter(Boolean).join("\n\n");
  // oxlint-disable-next-line typescript/no-deprecated
  const server = new Server({ name: NOVEO_SERVER, title: "Noveo", version: "1.0.0" }, { capabilities: { tools: {} }, instructions });
  // The first list uses the tools just loaded; later ones read them again (a backend connected since, a tool switched off).
  let fresh = true;
  server.setRequestHandler("tools/list", async () => {
    if (!fresh) loaded = await loadTools();
    fresh = false;
    return { tools: [...(await browserTools()), ...loaded.tools.map(asTool)] };
  });
  server.setRequestHandler("tools/call", async ({ params }, ctx): Promise<CallToolResult> => {
    try {
      if ((await browserTools()).some((t) => t.name === params.name)) {
        return await browser.client.callTool({ name: params.name, arguments: params.arguments ?? {} }, { signal: ctx.mcpReq.signal });
      }
      const tool = loaded.tools.find((t) => t.name === params.name) ?? (loaded = await loadTools()).tools.find((t) => t.name === params.name);
      if (!tool) return { isError: true, content: [{ type: "text", text: `unknown_tool: ${params.name}` }] };
      return asResult(await tool.execute(params.arguments ?? {}, { signal: ctx.mcpReq.signal }));
    } catch (err) {
      // A tool's failure is a result the model reads, not a protocol error.
      return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
    }
  });
  return { server, close: async () => { await server.close().catch(() => {}); await browser.close().catch(() => {}); } };
}

/** The noveo server's client end, for noveo-mcp's bridge (a raw transport, so messages pass through as they are). */
export async function openNoveoServer() {
  const noveo = await createNoveoServer();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await noveo.server.connect(serverSide);
  return { transport: clientSide, close: noveo.close };
}
