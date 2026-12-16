// The agent: fx's engine on WebAssembly in this tab (libfx/browser). Its tools act on
// the in-tab Linux (src/linux.ts) and on the panel, so everything it does happens in
// the browser; only the model requests go out.
import { createFxAgent, supportsJspi } from "libfx/browser";
import type { FxAgent, FxAgentHostTool, FxProviderCredentials, FxSession, FxToolContext, FxToolObservation } from "libfx/browser";

/** A turn's prompt: text, or text and image blocks (base64). */
export type TurnPrompt = Parameters<FxSession["prompt"]>[0];
import { exec, listFiles, readFile, writeFile } from "./linux";
import { createMcpAdapter } from "libfx/mcp";
import { fxClient } from "./mcp/fxClient";
import { toolArgsFetch } from "./toolArgsFetch";
import { connectBrowserMcp, GUIDE_URI, SERVER_NAME } from "./mcp/browserServer";
import { agentConfig, baseFor, loadAgentConfig, toolOn } from "./agentConfig";
import { refreshLogs } from "./ui/guestLogs";
import { isDevCommand, runDevCommand } from "./ui/devCommand";
import { netFetch, relayedFetch, relayFirstFetch } from "./net";
import { isSkillPath, readSkillFile } from "./skills";
import { retryingFetch } from "./modelRetry";
import { guidesPrompt } from "./skillsCatalog";
import { agentPing } from "./ui/notify";
import { openAIResponsesFetch } from "./ui/oauth/openaiResponses";
import { anthropicMessagesFetch } from "./ui/oauth/anthropicMessages";
import { relayPreferred } from "./ui/modelNetwork";
import type { HostTool } from "./tools/types";
import { searchCodeTool } from "./tools/search";
import { updateTodosTool } from "./tools/todos";
import { imageTool } from "./tools/image";
import { designReviewTool, type Capture } from "./tools/designReview";
import { MAIN_AGENT_ONLY, nativeWorkspaceLine, noveoTools } from "./tools/shared";
import type { ImagePlace } from "./tools/imagePlace";
import { BackgroundTasks, backgroundTools } from "./tools/background";
import { formatTextPage } from "./tools/output";
import { PROGRESS_STEER, TurnProgress } from "./tools/progress";
import { EXPLORE_PROMPT, exploreTools } from "./tools/explore";
import { planGuard } from "./plan";
import { withPluginHooks } from "./plugins/hooks";
import { turnMode } from "./ui/planMode";
import { currentInstructions } from "./projectInstructions";
import { instructionsPrompt } from "./projectGuide";
import { basePrompt, subAgentContext } from "./agentPrompt";
import { targetOf } from "./targets";
import { nativeHostTools } from "./tools/host";
import { agentMemoryTools } from "./agentMemory/tools";
import { toolInProfile, type AgentProfile } from "./agentProfile";

const save = writeFile;

export type AgentUi = {
  text(delta: string): void;
  /** The model's reasoning as it streams, for models that share it. */
  reasoning?(delta: string): void;
  toolStart(id: string, name: string, input: unknown): void;
  toolEnd(id: string, name: string, isError: boolean, content?: string): void;
  changed(path: string): void;
  /** Rebuilds the side panel now and reports what happened (v0id-browser's check_preview). */
  check(path?: string): Promise<string>;
  /** Opens a route in the side panel and returns its text (v0id-browser's navigate). */
  navigate(path: string): Promise<string>;
  /** A get_window_state screenshot, for the transcript. */
  screenshot?(image: { data: string; mimeType: string }): void | Promise<void>;
  /** A sub-agent's progress (spawn_agent), for its row in the chat: each step as it starts and ends. */
  subagent?(callId: string, step: { id: string; name: string; arg: string; state: "run" | "done" | "error" }): void;
  /** Asks the person in the chat (ask_user) and waits for their answers, one per question. */
  ask?(questions: AskQuestion[], signal?: AbortSignal): Promise<string[]>;
  /** The project's problems as text (src/diagnostics.ts): TypeScript 7, oxlint, the dev server, the preview's console. */
  diagnose?(): Promise<string>;
  /** Screenshots of the preview at 400 and 1440 px, light and dark (design_review, src/ui/views.ts). */
  captureViews?: Capture;
  /** axe-core and timing numbers for the preview's page (audit_page, src/ui/audit.ts). */
  audit?(): Promise<string>;
  /** A background command finished, whether the turn is still running or not. */
  background?(text: string): void;
};

/** One question for the person: up to five short options, and they can always answer in their own words. */
export type AskQuestion = {
  question: string;
  options?: { label: string; description?: string }[];
};

/** v0id-browser's tools that only look: safe for libfx to run again. */
const READ_ONLY_TOOLS = new Set(["get_window_state", "check_preview", "console_messages", "network_requests", "wait_for", "screenshot_site", "web_fetch", "get_web_content", "web_search", "search_docs"]);



// The built-in prompt, by the project's kind: src/agentPrompt.ts.

// libfx 0.0.20 sends tracing headers (x-ai-trace-id, x-ai-trace-kind, ...) that AI
// Gateway's CORS preflight does not allow (2026-12-12), so a browser blocks every
// model call. Send only the headers the gateway's preflight allows, and keep the
// request otherwise as libfx made it, redirect: "manual" included.
const GATEWAY_CORS_HEADERS = new Set(
  "content-type content-encoding authorization dpop ai-gateway-auth-method ai-gateway-protocol-version ai-model-id ai-language-model-id ai-language-model-specification-version ai-language-model-streaming ai-reporting-tags ai-reporting-user http-referer x-title x-ai-gateway-api-key x-api-key anthropic-beta anthropic-version idempotency-key x-vercel-ai-gateway-team x-vercel-gateway-extended-time x-session-id x-session-affinity accept".split(" "),
);
const gatewayFetch = (net: typeof fetch): typeof fetch => (input, init) => {
  const req = new Request(input, init);
  const headers = new Headers();
  const dropped: string[] = [];
  req.headers.forEach((v, k) => (GATEWAY_CORS_HEADERS.has(k) ? headers.set(k, v) : dropped.push(k)));
  if (dropped.length) console.debug("[factory] dropped headers the gateway's CORS does not allow:", dropped.join(", "));
  return net(new Request(req, { headers, redirect: "manual" }));
};

export function canRunAgent() {
  return supportsJspi();
}

/**
 * Where model calls go. `gateway` is AI Gateway on libfx's own path (a key, CORS-filtered
 * headers); `openai` is any OpenAI Chat Completions server, as a libfx custom provider:
 * Tailscale Aperture through the dev server's /aperture proxy, OpenRouter, LiteLLM...
 */
export type ModelRoute =
  | {
      kind: "gateway"; apiKey?: string; headers?: Record<string, string>; tunnel?: boolean;
      /** Never fetch from the page directly: use the extension or paired Relay app. */
      forceRelay?: boolean;
      /** Sign in with Vercel (src/ui/oauth/vercel.ts): the login's access token, fresh per request, in place of a key. */
      token?: () => Promise<string>;
    }
  | {
      kind: "openai"; name: string; baseUrl: string; apiKey?: string; headers?: Record<string, string>; tunnel?: boolean;
      /** Never fetch from the page directly: use the extension or paired Relay app. */
      forceRelay?: boolean;
      /** A signed-in provider (src/ui/oauth): a fresh access token per request, in place of apiKey. */
      token?: () => Promise<string>;
    }
  /** ChatGPT's official dynamic-client sign-in, on OpenAI's public Responses API. */
  | { kind: "openai-responses"; credentials: () => Promise<FxProviderCredentials> }
  /** The user's ChatGPT plan through Codex. Codex refuses requests from web pages, so they always go through the tunnel. */
  | {
      kind: "codex";
      credentials: () => Promise<FxProviderCredentials>;
      onCredentials: (c: FxProviderCredentials) => void | Promise<void>;
    }
  /** The user's Grok plan through libfx's native Grok provider. */
  | {
      kind: "grok";
      credentials: () => Promise<FxProviderCredentials>;
      onCredentials: (c: FxProviderCredentials) => void | Promise<void>;
      forceRelay?: boolean;
    };

/** Adds the user's custom headers to every request, without replacing what libfx set. */
function withHeaders(base: typeof fetch, extra: Record<string, string> | undefined): typeof fetch {
  const entries = Object.entries(extra ?? {}).filter(([k]) => k.trim());
  if (!entries.length) return base;
  return (input, init) => {
    const req = new Request(input, init);
    const headers = new Headers(req.headers);
    for (const [k, v] of entries) if (!headers.has(k)) headers.set(k, v);
    return base(new Request(req, { headers, redirect: "manual" }));
  };
}

const OPENAI_DEFAULTS = { contextWindow: 200_000, maxOutputTokens: 32_000, supportsToolUse: true, supportsVision: true };

// libfx sends nothing of a tool's images to an OpenAI-compatible provider (a Chat
// Completions tool message carries text only). So a screenshot's tool text carries a
// marker, and this fetch adds the image itself as a user message right after that tool
// result. Only the newest two are sent, to keep each request small.
const screenshots = new Map<string, string>(); // marker id -> data URL
let shotSeq = 0;
export function rememberScreenshot(png: string): string {
  const id = `shot-${++shotSeq}`;
  screenshots.set(id, png);
  if (screenshots.size > 6) screenshots.delete(screenshots.keys().next().value!);
  return `[${id}]`;
}

/** Every OpenAI-compatible provider: puts the remembered screenshots back after their tool results. */
export const imageFetch = (net: typeof fetch): typeof fetch => async (input, init) => {
  const req = new Request(input, init);
  if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) return net(req);
  const body = JSON.parse(await req.text());
  const msgs: Array<{ role?: unknown; content?: unknown }> = body.messages ?? [];
  const found: Array<{ after: number; id: string }> = [];
  msgs.forEach((m, i) => {
    if (m.role !== "tool") return;
    const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
    for (const m of text.matchAll(/\[(shot-\d+)\]/g)) if (screenshots.has(m[1]!)) found.push({ after: i, id: m[1]! });
  });
  const keep = new Set(found.slice(-2).map((f) => f.id));
  // Insert after each block of consecutive tool messages, from the end so indexes hold.
  const byBlock = new Map<number, string[]>();
  for (const f of found) {
    if (!keep.has(f.id)) continue;
    let end = f.after;
    while (msgs[end + 1]?.role === "tool") end++;
    byBlock.set(end, [...(byBlock.get(end) ?? []), f.id]);
  }
  for (const end of [...byBlock.keys()].sort((a, b) => b - a)) {
    const ids = byBlock.get(end)!;
    msgs.splice(end + 1, 0, {
      role: "user",
      content: [
        { type: "text", text: `The image${ids.length > 1 ? "s" : ""} from ${ids.map((i) => `[${i}]`).join(" ")}:` },
        ...ids.map((i) => ({ type: "image_url", image_url: { url: screenshots.get(i)! } })),
      ],
    });
  }
  return net(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(body), signal: req.signal, redirect: "manual" });
};

function providerOptions(route: ModelRoute, model?: string) {
  // Through the tunnel (src/net.ts), a request is curl in the page over a WebSocket to our own
  // origin: no CORS. Directly, it is the browser's fetch.
  if (route.kind === "codex") {
    return { provider: "codex" as const, credentials: () => route.credentials(), onCredentials: (c: FxProviderCredentials) => route.onCredentials(c), fetch: retryingFetch(relayFirstFetch) };
  }
  if (route.kind === "openai-responses") {
    return { provider: "codex" as const, credentials: () => route.credentials(), fetch: retryingFetch(openAIResponsesFetch) };
  }
  if (route.kind === "grok") {
    const transport: typeof fetch = (input, init) => route.forceRelay || relayPreferred() ? relayedFetch(input, init) : netFetch(input, init);
    return { provider: "grok" as const, credentials: () => route.credentials(), onCredentials: (c: FxProviderCredentials) => route.onCredentials(c), fetch: retryingFetch(transport) };
  }
  // A moment's failure (429, 5xx, a dropped connection) is tried again (src/modelRetry.ts).
  // Read the Relay default per request: a cached agent starts using it as soon as it connects.
  const routedFetch: typeof fetch = (input, init) => route.forceRelay || relayPreferred()
    ? relayedFetch(input, init)
    : route.tunnel ? netFetch(input, init) : fetch(input, init);
  const net: typeof fetch = retryingFetch(routedFetch);
  if (route.kind === "gateway") {
    const token = route.token;
    if (!token) return { apiKey: route.apiKey, fetch: withHeaders(gatewayFetch(net), route.headers) };
    // A Vercel login, as fx login uses AI Gateway: `authorization: Bearer <access token>`, the
    // token fresh per request (libfx's gateway provider takes a fixed key, so a stand-in goes in
    // and is replaced here).
    const signedIn: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      const headers = new Headers(req.headers);
      headers.set("authorization", `Bearer ${await token()}`);
      headers.delete("ai-gateway-auth-method"); // a key's marker; a login token is not a key
      return gatewayFetch(net)(new Request(req, { headers }));
    };
    return { apiKey: "vercel-login", fetch: withHeaders(signedIn, route.headers) };
  }
  const apiKey = route.apiKey?.trim();
  const token = route.token;
  // Aperture's Claude models also speak Anthropic Messages. Besides avoiding a second protocol
  // conversion upstream, the native request carries cache breakpoints; Chat Completions left every
  // turn's full system prompt and tool schemas uncached.
  const anthropic = route.name === "anthropic" || route.name === "oauth-anthropic" || (route.name === "aperture" && /^(?:anthropic\/)?claude-/i.test(model ?? ""));
  const transport = anthropic ? anthropicMessagesFetch(net, { subscription: route.name === "oauth-anthropic" }) : net;
  return {
    // libfx takes HTTPS, or HTTP on localhost (the dev server's same-origin proxies are the latter).
    // The model is listed too: fx takes image prompts only for a model it knows can read them.
    provider: { name: route.name, baseUrl: route.baseUrl.replace(/\/+$/, ""), modelDefaults: OPENAI_DEFAULTS, ...(model ? { models: { [model]: OPENAI_DEFAULTS } } : {}) },
    // libfx asks for credentials on every request, so a sign-in's token is refreshed here as it nears expiry.
    ...(token ? { credentials: async () => ({ apiKey: await token() }) } : apiKey ? { credentials: () => ({ apiKey }) } : {}),
    // A call with no arguments can stream none; libfx needs at least {} (src/toolArgsFetch.ts).
    fetch: withHeaders(imageFetch(toolArgsFetch(transport)), route.headers),
  };
}

/** Whether tool images must travel by marker (see imageFetch): every provider but AI Gateway. */
export const needsImageMarkers = (route: ModelRoute) => route.kind === "openai";

export type AgentPair = { agent: FxAgent; session: () => FxSession; close(): Promise<void> };

/**
 * v0id-browser (src/mcp/browserServer.ts) as agent tools, over libfx's MCP adapter. Read-only
 * tools are marked idempotent; screenshots also go to the transcript, and on an
 * OpenAI-compatible provider carry the marker imageFetch swaps for the image.
 */
async function browserTools(route: ModelRoute, ui: AgentUi) {
  const conn = await connectBrowserMcp({ navigate: (p) => ui.navigate(p), checkPreview: (p) => ui.check(p) }, "v0id-chat");
  const mcp = await createMcpAdapter(fxClient(conn.client), { serverName: SERVER_NAME, resources: [GUIDE_URI] });
  const tools = mcp.tools.map((tool) => ({
    ...tool,
    idempotent: READ_ONLY_TOOLS.has(tool.name),
    async execute(input: unknown, ctx: FxToolContext) {
      const r = (await tool.execute(input, ctx)) as { type?: unknown; text: string; images?: { data: string; mimeType: string }[] } | null | undefined;
      if (r?.type !== "libfx.tool-result" || !r.images?.[0]) return r;
      const img = r.images[0];
      // The transcript's thumbnails belong to get_window_state (factory.ts pairs them by name).
      if (tool.name === "get_window_state") await ui.screenshot?.(img);
      return needsImageMarkers(route) ? { ...r, text: `${rememberScreenshot(`data:${img.mimeType};base64,${img.data}`)} ${r.text}` } : r;
    },
  }));
  return { tools, instructions: mcp.instructions, close: async () => { await mcp.close(); await conn.server.close(); } };
}

/** Another tool's images (figma_frame's render) reach an OpenAI-compatible provider by the same marker. */
const withImageMarker = (route: ModelRoute) => (t: FxAgentHostTool): FxAgentHostTool => !needsImageMarkers(route) ? t : {
  ...t,
  async execute(input: unknown, ctx: FxToolContext) {
    const r = (await t.execute(input, ctx)) as { type?: unknown; text?: unknown; images?: { data: string; mimeType: string }[] } | null | undefined;
    const img = r?.type === "libfx.tool-result" ? r.images?.[0] : undefined;
    if (!img || typeof r?.text !== "string" || /\[shot-\d+\]/.test(r.text)) return r;
    return { ...r, text: `${rememberScreenshot(`data:${img.mimeType};base64,${img.data}`)} ${r.text}` };
  },
};

/**
 * fx's tools: the preview's (v0id-browser), any authorized native tools, the app's files, search,
 * the checklist and run, then Noveo's tools (src/tools/shared.ts), which every harness gets.
 */
function hostTools(browser: FxAgentHostTool[], ui: AgentUi, images: ImagePlace, native: HostTool[] = [], tasks?: BackgroundTasks): FxAgentHostTool[] {
  return asFxTools([
    ...browser,
    ...native,
    {
      name: "list_files",
      description: "Lists the app's files (without node_modules and .next).",
      idempotent: true,
      inputSchema: { type: "object", properties: {} },
      async execute() {
        return (await listFiles()).join("\n");
      },
    },
    {
      name: "read_file",
      description: "Reads a UTF-8 file, including a saved command output under /tmp/noveo/. Paths are relative to /home/user/app; ~/.factory/skills/… reads the guides. Long files take offset (zero-based character) and limit (500-100000); the result names the next offset.",
      idempotent: true,
      inputSchema: { type: "object", properties: { path: { type: "string" }, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 500, maximum: 100_000 } }, required: ["path"] },
      async execute({ path, offset, limit }: { path: string; offset?: number; limit?: number }) {
        if (isSkillPath(path)) return formatTextPage(path, await readSkillFile(path), offset, limit);
        const text = await readFile(path);
        if (text === null) throw new Error(`${path} does not exist`);
        return formatTextPage(path, text, offset, limit);
      },
    },
    {
      name: "write_file",
      description: "Creates or replaces a file with the full content given. Paths are relative to /home/user/app.",
      idempotent: true,
      inputSchema: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
      async execute({ path, content }: { path: string; content: string }) {
        await save(path, content);
        ui.changed(path);
        return `wrote ${path} (${content.length} chars)`;
      },
    },
    {
      name: "write_files",
      description: "Creates or replaces several independent files atomically, one entry per file. Prefer this over repeated write_file calls when writing multiple files.",
      idempotent: true,
      inputSchema: {
        type: "object",
        properties: { files: { type: "array", minItems: 2, maxItems: 50, items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } } },
        required: ["files"],
      },
      async execute({ files }: { files: { path: string; content: string }[] }) {
        for (const { path, content } of files) {
          await save(path, content);
          ui.changed(path);
        }
        return `wrote ${files.length} files: ${files.map((f) => f.path).join(", ")}`;
      },
    },
    {
      name: "write_and_run",
      description: "Writes several files, then runs a dependent command such as their tests in one call. Prefer this for a batch write immediately followed by a test or build.",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: {
          files: { type: "array", minItems: 1, maxItems: 50, items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
          command: { type: "string" },
        },
        required: ["files", "command"],
      },
      async execute({ files, command }: { files: { path: string; content: string }[]; command: string }, { signal }: { signal: AbortSignal }) {
        for (const { path, content } of files) {
          await save(path, content);
          ui.changed(path);
        }
        const r = await exec(command, 60_000, signal);
        return `wrote ${files.length} files\n${r.output}\n[exit ${r.code ?? "stopped"}]`;
      },
    },
    {
      name: "edit_file",
      description: "Replaces one exact occurrence of old_text with new_text in a file.",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } },
        required: ["path", "old_text", "new_text"],
      },
      async execute({ path, old_text, new_text }: { path: string; old_text: string; new_text: string }) {
        const text = await readFile(path);
        if (text === null) throw new Error(`${path} does not exist`);
        const at = text.indexOf(old_text);
        if (at < 0) throw new Error("old_text was not found; read the file again");
        if (text.indexOf(old_text, at + 1) >= 0) throw new Error("old_text occurs more than once; include more context");
        await save(path, text.slice(0, at) + new_text + text.slice(at + old_text.length));
        ui.changed(path);
        return `edited ${path}`;
      },
    },
    searchCodeTool,
    updateTodosTool,
    {
      name: "run",
      description: `Runs a shell command (busybox sh) in /home/user/app on the in-tab Linux, with Bun available (no Node: run scripts with bun). Foreground commands have a 60 s limit. Large output keeps its full text in a guest file and returns a preview plus its path.${tasks ? " Set background: true for a long build or test; it returns a task id and completion arrives automatically." : ""}`,
      idempotent: false,
      inputSchema: { type: "object", properties: { command: { type: "string" }, ...(tasks ? { background: { type: "boolean", description: "Run without the 60 s foreground limit. Default false." } } : {}) }, required: ["command"] },
      async execute({ command, background }: { command: string; background?: boolean }, { signal }: { signal: AbortSignal }) {
        await refreshLogs(command);
        if (isDevCommand(command)) { const d = await runDevCommand(); return `${d.output}\n[exit ${d.code}]`; }
        if (background && tasks) return tasks.start(command, signal);
        // Stop (a cancelled turn) kills the command in the guest too.
        const r = await exec(command, 60_000, signal);
        return r.code === null ? `${r.output}\n[stopped after 60 s]` : `${r.output}\n[exit ${r.code}]`;
      },
    },
    ...(tasks ? backgroundTools(tasks) : []),
    ...noveoTools({
      changed: (p) => ui.changed(p),
      images,
      ...(ui.ask ? { ask: (q: AskQuestion[], signal?: AbortSignal) => ui.ask!(q, signal) } : {}),
      ...(ui.diagnose ? { diagnose: () => ui.diagnose!() } : {}),
      ...(ui.audit ? { audit: () => ui.audit!() } : {}),
    }),
  ]);
}
/** Noveo's host tools as libfx takes them. */
const asFxTools = (tools: (FxAgentHostTool | HostTool)[]): FxAgentHostTool[] =>
  tools.map((t) => ({ ...t, execute: (input: unknown, ctx: FxToolContext) => t.execute(input, ctx as FxToolContext & Record<string, unknown>) }));

/** Tools that drive the one shared preview (the cursor, the page's state): the main agent's alone. */
const DRIVING_TOOLS = new Set(["click", "type_text", "set_value", "press_key", "scroll", "move_cursor", "navigate"]);
const SUB = `You are a sub-agent. Another agent gave you one task; do it fully with your tools, then answer with a short report: what you did, the files you wrote, anything left open or that the caller must know. No greetings, no code in the report unless asked.
- Other sub-agents may work at the same time: write only the files your task gives you. Read anything.
- You can't click through the page or message the user; check_preview tells you whether it builds.`;
/** Sub-agents running now, across the turn: more wait for a free slot. */
let subRunning = 0;
const subQueue: (() => void)[] = [];
const MAX_SUB = 4;

/**
 * spawn_agent: a child fx agent with the same model and the shared tools (not the ones that
 * drive the preview, not MAIN_AGENT_ONLY's, not spawn_agent: no nesting), run to the end on one task.
 * Its report is the tool's result. Stop (the turn's signal) stops it too.
 */
function spawnAgent(route: ModelRoute, model: string, browser: FxAgentHostTool[], ui: AgentUi, full: boolean, kind: string, native: HostTool[]) {
  return {
    name: "spawn_agent",
    description: "Runs a sub-agent on one self-contained task and returns its short report. role: explore is read-only and fits broad code/docs research that would fill your context; builder can write the files its task owns. Several can run at once. The task must say everything: the goal, files it may own, conventions, and research already done so nobody duplicates it.",
    idempotent: false,
    // Each sub-agent writes only the files its task gives it, so calls run side by side (libfx runs
    // a tool that may write alone, one call after another).
    writes: false,
    inputSchema: {
      type: "object",
      properties: {
        description: { type: "string", description: "3-6 words on what it does, shown to the user." },
        role: { type: "string", enum: ["builder", "explore"], description: "builder (default) may write its assigned files; explore only reads." },
        task: { type: "string", description: "The complete task." },
      },
      required: ["description", "task"],
    },
    async execute({ task, role = "builder" }: { description: string; task: string; role?: "builder" | "explore" }, { signal, executionId }: { signal?: AbortSignal; executionId?: string }) {
      if (subRunning >= MAX_SUB) await new Promise<void>((r) => subQueue.push(r));
      subRunning++;
      const explore = role === "explore";
      const shared = hostTools(browser.filter((t) => !DRIVING_TOOLS.has(t.name)), ui, targetOf(kind).images, native).filter((t) => !MAIN_AGENT_ONLY.has(t.name) && toolOn(agentConfig(), t.name));
      const agent = createFxAgent({
        name: `sub-${++agentSeq}`,
        ...providerOptions(route, model),
        model,
        instructions: [explore ? EXPLORE_PROMPT : SUB, subAgentContext(full, kind), native.length ? "The authorized native workspace is available through host_* tools. Use those by default for tasks in that workspace; they are separate from the in-tab app." : "", await guidesPrompt(kind)].filter(Boolean).join("\n\n"),
        tools: explore ? exploreTools(shared) : shared,
      });
      let text = "";
      const session = agent.session();
      const progress = new TurnProgress();
      let stopped = false;
      try {
        const turn = session.prompt(task, { signal });
        for await (const ev of turn) {
          if (ev.type === "text_delta") text += ev.delta;
          if (ev.type === "tool_start") progress.start({ id: ev.id, name: ev.name, input: ev.input ?? ev.inputPreview });
          if (ev.type === "tool_end") {
            const action = progress.end(ev);
            if (action === "steer") await session.steer(PROGRESS_STEER).catch(() => {});
            if (action === "stop") { stopped = true; await session.cancel().catch(() => {}); }
          }
          // Its steps show under its row in the chat, as they happen.
          if (executionId && ev.type === "tool_start") {
            const i = (ev.input ?? ev.inputPreview ?? {}) as Record<string, unknown>;
            ui.subagent?.(executionId, { id: ev.id, name: ev.name, arg: String(i.path ?? i.command ?? i.query ?? i.url ?? "").slice(0, 120), state: "run" });
          } else if (executionId && ev.type === "tool_end") ui.subagent?.(executionId, { id: ev.id, name: ev.name, arg: "", state: ev.isError ? "error" : "done" });
        }
        const r = await turn.result;
        if (r.error && !text) throw new Error(typeof r.error === "string" ? r.error : JSON.stringify(r.error));
        const report = withoutModelEcho(text).trim().slice(0, explore ? 4000 : 6000);
        return [report || "(the sub-agent finished without a report)", stopped ? "Stopped after repeated tool calls made no progress." : ""].filter(Boolean).join("\n\n");
      } finally {
        subRunning--;
        subQueue.shift()?.();
        void Promise.resolve((agent as { close?: () => unknown }).close?.()).catch(() => {});
      }
    },
  };
}

/**
 * ask_user: the question card in the chat (factory.ts askUser). The turn waits for the answers;
 * Stop cancels the wait. Offered only where a person can answer (not to sub-agents).
 */
function askUser(ui: AgentUi) {
  return {
    name: "ask_user",
    description: "Asks the person in the chat one to four questions and waits for their answers (one line each, in order). Each question can offer up to five short options; they can always answer in their own words instead.",
    idempotent: false,
    inputSchema: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          items: {
            type: "object",
            properties: {
              question: { type: "string", description: "The question, one or two sentences." },
              options: {
                type: "array",
                maxItems: 5,
                items: { type: "object", properties: { label: { type: "string", description: "1-5 words." }, description: { type: "string" } }, required: ["label"] },
              },
            },
            required: ["question"],
          },
        },
      },
      required: ["questions"],
    },
    async execute({ questions }: { questions: AskQuestion[] }, ctx: { signal?: AbortSignal; observation?: FxToolObservation }) {
      const qs = (questions ?? []).slice(0, 4).map((q) => ({
        question: String(q.question ?? "").slice(0, 600),
        options: (q.options ?? []).slice(0, 5).map((o) => ({ label: String(o.label ?? "").slice(0, 60), ...(o.description ? { description: String(o.description).slice(0, 200) } : {}) })),
      }));
      if (!qs.length || qs.some((q) => !q.question)) throw new Error("ask_user needs at least one question");
      const run = async () => ({ outcome: "accepted" as const, answers: await ui.ask!(qs, ctx.signal) });
      // libfx's observation (when on) records the wait as a question; the answers come from the card either way.
      const r = ctx.observation?.wait ? await ctx.observation.wait({ kind: "question", questions: qs }, run) : await run();
      const answers: string[] = r.answers ?? [];
      return qs.map((q, i) => `${q.question}\n→ ${answers[i]?.trim() || "(no answer)"}`).join("\n\n");
    },
  };
}

/** The built-in prompt (Settings → Agent shows it, to read or rewrite). */
export { basePrompt };

let agentSeq = 0;
const ACTIVE_TURNS = new Set<FxSession>();

/** `kind`: the open project's (src/targets.ts), which picks the prompt, the guides and where images go. */
export async function makeAgent(route: ModelRoute, model: string, ui: AgentUi, full: boolean, checkpoint?: Uint8Array, kind = "next", effort?: "low" | "medium" | "high", projectId = "default", profile: AgentProfile = "full"): Promise<AgentPair> {
  const images = targetOf(kind).images;
  // Settings → Agent: the person's instructions, their rewrite of the prompt, the tools they turned off.
  const cfg = await loadAgentConfig();
  const memoriesOn = await import("./agentMemory/store").then((m) => m.memoryState().then((s) => s.enabled)).catch(() => false);
  const on = (t: { name: string }) => toolOn(cfg, t.name);
  const off = cfg.off.length ? `The user turned these tools off; don't ask for them: ${cfg.off.join(", ")}.` : "";
  const extra = cfg.extra.trim() ? `From the user, for every chat\n${cfg.extra.trim()}` : "";
  // The visitor's own MCP servers (Settings → Connections), connected beside the browser's.
  const [loaded, user, exts, backend, host] = await Promise.all([
    browserTools(route, ui),
    import("./mcp/userServers").then((m) => m.userMcpTools()).catch((e) => { console.warn("[mcp]", e); return null; }),
    // Installed extensions, each in its sandbox (src/plugins/agentTools.ts).
    import("./plugins/agentTools").then((m) => m.pluginMcpTools()).catch((e) => { console.warn("[ext]", e); return null; }),
    // Settings → Backend: the connected Supabase or Neon project's line and run_sql (src/backend/connect.ts).
    import("./backend/connect").then(async (m) => ({ line: await m.backendPrompt(), tools: await m.backendTools((p) => ui.changed(p)) })).catch(() => ({ line: "", tools: [] })),
    // Pairing alone grants nothing: these tools exist only while Relay's signed health confirms
    // that the user chose a folder and approved it in the native dialogs.
    import("./host").then((m) => m.hostStatus()).catch(() => null),
  ]);
  const native = host?.granted && host.workspace ? nativeHostTools(host.workspace) : [];
  const nativeLine = host?.granted && host.workspace
    ? nativeWorkspaceLine(host.workspace)
    : "";
  const browser = { ...loaded, tools: loaded.tools.filter(on) };
  let current: FxSession | undefined;
  const tasks = new BackgroundTasks(({ id, command, code }) => {
    const text = `${id} finished with exit ${code}: ${command.slice(0, 160)}`;
    ui.background?.(text);
    if (current && ACTIVE_TURNS.has(current)) {
      void current.steer(`${text}. Use task_status to read its result, then continue the request. Do not restart the command unless its result says to.`).catch(() => {});
    } else {
      // An idle session must not start another model turn by itself.
      void agentPing(`${id} finished with exit ${code}.`, "done").catch(() => {});
    }
  });
  const create = async (useEffort: boolean) => createFxAgent({
    // A saved conversation (after a reload, or another model source): new sessions continue it.
    ...(checkpoint ? { checkpoint } : {}),
    // A new agent per provider, model or prompt: agents sharing a name must share a configuration.
    name: `chat-${++agentSeq}`,
    ...providerOptions(route, model),
    ...(effort && useEffort ? { model: { id: model, effort } } : { model }),
    // The guides that are on in Settings → Skills, one line each (src/skillsCatalog.ts).
    instructions: [baseFor(cfg, projectId) || basePrompt(full, kind), extra, instructionsPrompt(currentInstructions()), await guidesPrompt(kind), backend.line, nativeLine, browser.instructions, user?.instructions ? `Connected services the user added:\n${user.instructions}` : "", exts?.instructions ? `Extensions the user installed:\n${exts.instructions}` : "", off].filter(Boolean).join("\n\n"),
    tools: [
      ...hostTools(browser.tools, ui, images, native, tasks), spawnAgent(route, model, browser.tools, ui, full, kind, native), ...(ui.ask ? [askUser(ui)] : []),
      ...asFxTools([...(memoriesOn ? agentMemoryTools(projectId) : []), imageTool(route, (p) => ui.changed(p), images), ...(ui.captureViews ? [designReviewTool(ui.captureViews, (i, p, sig) => askOnce(route, model, i, p, sig))] : []), ...(user?.tools ?? []), ...(exts?.tools ?? []), ...backend.tools]),
    ].filter((t) => on(t) && (toolInProfile(t.name, profile))).map((t) => withPluginHooks(planGuard(withImageMarker(route)(t), turnMode))), // a Plan or Ask turn only looks (src/plan.ts); plugins' hooks (src/plugins/hooks.ts)
  });
  // A custom provider can omit its model's effort metadata. As for the small status model,
  // retry the agent itself without the optional level instead of refusing every turn.
  let agent: FxAgent;
  try { agent = await create(true); }
  catch (e) {
    if (!effort || (e as { code?: unknown }).code !== "LIBFX_MODEL_UNSUPPORTED_EFFORT") throw e;
    agent = await create(false);
  }

  return {
    agent,
    session: () => (current ??= agent.session()),
    async close() {
      await tasks.close();
      await agent.close();
      await browser.close();
      await user?.close();
      await exts?.close();
    },
  };
}

/**
 * fx's engine says so in the reply's text when a server answers with another name for the model it
 * was asked for (Aperture answers "anthropic/claude-sonnet-5" for "claude-sonnet-5"). It is the
 * same model, so the line is noise to the person: it goes to the console instead.
 */
const MODEL_ECHO = /^\s*requested model "[^"\n]*", but the server answered with "[^"\n]*"\s*/;
function withoutModelEcho(text: string): string {
  const m = MODEL_ECHO.exec(text);
  if (!m) return text;
  console.info("[factory]", m[0].trim());
  return text.slice(m[0].length);
}

export async function runTurn(session: FxSession, prompt: TurnPrompt, ui: AgentUi, signal?: AbortSignal) {
  const turn = session.prompt(prompt, { signal });
  const progress = new TurnProgress();
  let stopped = false;
  ACTIVE_TURNS.add(session);
  // The reply's first text is held until a line ends (or 240 characters), so that notice can be taken out.
  let lead: string | null = "";
  const flush = () => { if (lead) { const t = withoutModelEcho(lead); if (t) ui.text(t); } lead = null; };
  try {
    for await (const ev of turn) {
      if (ev.type === "text_delta") {
        if (lead === null) ui.text(ev.delta);
        else { lead += ev.delta; if (/\n\s*\S/.test(lead) || lead.length > 240) flush(); }
        continue;
      }
      if (ev.type === "reasoning_delta") {
        // Held reply text goes first, so the transcript keeps the order the model wrote in.
        if (lead) flush();
        ui.reasoning?.(ev.delta);
        continue;
      }
      if (ev.type === "tool_start" || ev.type === "tool_end") flush();
      if (ev.type === "tool_start") {
        progress.start({ id: ev.id, name: ev.name, input: ev.input ?? ev.inputPreview });
        ui.toolStart(ev.id, ev.name, ev.input ?? ev.inputPreview);
      } else if (ev.type === "tool_end") {
        ui.toolEnd(ev.id, ev.name, ev.isError, ev.content);
        const action = progress.end(ev);
        if (action === "steer") await session.steer(PROGRESS_STEER).catch(() => {});
        if (action === "stop") { stopped = true; await session.cancel().catch(() => {}); }
      }
    }
  } finally {
    ACTIVE_TURNS.delete(session);
  }
  flush();
  const result = await turn.result;
  if (!stopped) return result;
  return { ...result, error: { name: "NoProgress", message: "Stopped after repeated tool calls made no progress. Review the steps, then ask for a different approach." } };
}

/**
 * One tool-less answer from a small model on the same route (the chat's status line,
 * src/ui/turnStatus.ts), at low effort where the model offers effort levels.
 */
export async function askSmall(route: ModelRoute, model: string, instructions: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const ask = async (effort: boolean) => {
    const agent = createFxAgent({ name: `small-${++agentSeq}`, ...providerOptions(route, model), ...(effort ? { model: { id: model, effort: "low" as const } } : { model }), instructions, tools: [] });
    let text = "";
    try {
      const turn = agent.session().prompt(prompt, { signal });
      for await (const ev of turn) if (ev.type === "text_delta") text += ev.delta;
      const r = await turn.result;
      if (r.error && !text) throw new Error(typeof r.error === "string" ? r.error : JSON.stringify(r.error));
      return withoutModelEcho(text).trim();
    } finally {
      void Promise.resolve((agent as { close?: () => unknown }).close?.()).catch(() => {});
    }
  };
  // A model without effort levels refuses one, when the agent is made or (a custom provider such
  // as Aperture) at the first prompt (LIBFX_MODEL_UNSUPPORTED_EFFORT): it is asked plainly.
  try { return await ask(true); } catch (e) { if (signal?.aborted) throw e; return ask(false); }
}

/** One tool-less turn of a child agent on the same model (design_review's reviewer): its text. */
async function askOnce(route: ModelRoute, model: string, instructions: string, prompt: TurnPrompt, signal?: AbortSignal): Promise<string> {
  const agent = createFxAgent({ name: `review-${++agentSeq}`, ...providerOptions(route, model), model, instructions, tools: [] });
  let text = "";
  try {
    const turn = agent.session().prompt(prompt, { signal });
    for await (const ev of turn) if (ev.type === "text_delta") text += ev.delta;
    const r = await turn.result;
    if (r.error && !text) throw new Error(typeof r.error === "string" ? r.error : JSON.stringify(r.error));
    return withoutModelEcho(text);
  } finally {
    void Promise.resolve((agent as { close?: () => unknown }).close?.()).catch(() => {});
  }
}

const ASIDE = `The user asks a quick side question about the conversation so far. Answer it briefly and directly from what the conversation shows. You have no tools this time; if the answer needs one, say what you would check. This answer is not part of the conversation.`;

/**
 * /btw: a side question, answered from the conversation as it stands (its checkpoint) with no
 * tools, by an agent of its own that is closed afterwards. Nothing of it reaches the main
 * conversation. `onText` gets the answer as it streams.
 */
export async function askAside(route: ModelRoute, model: string, checkpoint: Uint8Array | undefined, question: string, onText: (text: string) => void, signal?: AbortSignal): Promise<string> {
  const agent = createFxAgent({
    ...(checkpoint ? { checkpoint } : {}),
    name: `btw-${++agentSeq}`,
    ...providerOptions(route, model),
    model,
    instructions: ASIDE,
    tools: [],
  });
  let text = "";
  try {
    const turn = agent.session().prompt(question, { signal });
    for await (const ev of turn) {
      if (ev.type === "text_delta") { text += ev.delta; onText(text); }
    }
    const r = await turn.result;
    if (r.error && !text) throw new Error(typeof r.error === "string" ? r.error : JSON.stringify(r.error));
    return text;
  } finally {
    void Promise.resolve((agent as { close?: () => unknown }).close?.()).catch(() => {});
  }
}
