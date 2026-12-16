// The tab's half of the bridge to agents on this computer (apps/relay/src-tauri/src/agents.rs):
// what the Relay's long poll hands over, what goes back, and the small checks around them. Plain
// functions with no imports, so scripts/outside-agents.test.mjs runs them as they are.

/** The Relay's MCP endpoint (apps/relay/src-tauri/src/agents.rs MCP_PORT). */
export const MCP_PORT = 47837;

/**
 * The tools the Relay serves (apps/relay/src-tauri/src/mcp.rs tools()), in its order: nothing else
 * runs here. The first six are in ./tools.ts, the rest in ./moreTools.ts. The browser's own agent
 * (src/webMcp) gets the same set.
 */
export const AGENT_TOOLS = [
  "list_projects", "open_project", "build", "get_preview_url", "read_file", "publish",
  "rename_project", "delete_project", "read_chat", "answer_question", "stop", "new_chat",
  "list_files", "write_file", "run_command", "check_preview", "restart_preview", "set_layout",
  "list_versions", "save_version", "restore_version", "list_models", "set_model",
  "share_project", "join_session", "get_session", "leave_session",
] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

/** Calls that change the project or put it live: one at a time. */
export const EXCLUSIVE: ReadonlySet<AgentTool> = new Set(["open_project", "build", "publish", "delete_project", "restore_version", "join_session", "leave_session"]);

export type AgentCall = { id: number; tool: AgentTool; args: Record<string, unknown>; caller: string };

/** One answer from /agents/next. */
export type Poll =
  | { kind: "call"; call: AgentCall }
  | { kind: "cancel"; id: number }
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "off" }
  /** A call for a tool this tab doesn't know: answered with an error. */
  | { kind: "unknown"; id: number; tool: string };

const isTool = (t: unknown): t is AgentTool => typeof t === "string" && (AGENT_TOOLS as readonly string[]).includes(t);
const isId = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/** Reads /agents/next's JSON; anything it doesn't recognise counts as idle. */
export function parsePoll(value: unknown): Poll {
  if (!value || typeof value !== "object") return { kind: "idle" };
  const v = value as { call?: unknown; cancel?: unknown; busy?: unknown; off?: unknown };
  if (v.off === true) return { kind: "off" };
  if (v.busy === true) return { kind: "busy" };
  if (isId(v.cancel)) return { kind: "cancel", id: v.cancel };
  const c = v.call as { id?: unknown; tool?: unknown; args?: unknown; caller?: unknown } | undefined;
  if (!c || typeof c !== "object" || !isId(c.id)) return { kind: "idle" };
  if (!isTool(c.tool)) return { kind: "unknown", id: c.id, tool: String(c.tool) };
  const args = c.args && typeof c.args === "object" && !Array.isArray(c.args) ? (c.args as Record<string, unknown>) : {};
  const caller = typeof c.caller === "string" && c.caller.trim() ? c.caller.trim().slice(0, 60) : "An agent";
  return { kind: "call", call: { id: c.id, tool: c.tool, args, caller } };
}

/** /agents/answer's body. Errors are trimmed: the agent reads them, so they stay short. */
export function answerBody(tab: string, id: number, outcome: { ok: true; result: unknown } | { ok: false; error: string }) {
  return outcome.ok ? { tab, id, ok: true, result: outcome.result } : { tab, id, ok: false, error: outcome.error.slice(0, 2000) };
}

/** /agents/progress's body: `progress` counts up with each update, as MCP wants. */
export function progressBody(tab: string, id: number, message: string, progress: number) {
  return { tab, id, message: message.replace(/\s+/g, " ").trim().slice(0, 300), progress };
}

/** A tab id the Relay accepts (agents.rs tab_id): letters, digits and dashes. */
export const newTabId = () => crypto.randomUUID();

/** A string argument, trimmed, or undefined. */
export function str(args: Record<string, unknown>, key: string, max = 20_000): string | undefined {
  const v = args[key];
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
}

/**
 * A path in the open project an agent may read: relative, inside the app, not a secrets file
 * (.env, .env.local…), not git's own files and not node_modules. Returns the clean path or why not.
 */
export function readablePath(raw: string | undefined): { path: string } | { error: string } {
  if (!raw) return { error: "Pass a path in the project, like app/page.tsx." };
  const path = raw.replace(/\\/g, "/").replace(/^\.\/+/, "");
  const parts = path.split("/");
  if (path.startsWith("/") || parts.some((p) => p === ".." || p === "") || path.includes("\0")) return { error: "Use a path inside the project, like app/page.tsx." };
  if (parts.some((p) => /^\.env(\..*)?$/i.test(p))) return { error: "Secrets files stay in the browser." };
  if (parts.some((p) => p === ".git" || p === "node_modules")) return { error: "That path isn't part of the project's source." };
  return { path };
}

/** The preview's address in this browser: /preview for next dev, /instant for the in-tab build. */
export function previewUrl(origin: string, lane: "turbo" | "instant", route?: string): string {
  const path = "/" + (route ?? "").trim().replace(/^\/+/, "");
  return `${origin}${lane === "turbo" ? "/preview" : "/instant"}${path === "/" ? "/" : path}`;
}

/** The command that adds Noveo to Claude Code. */
export function claudeCommand(): string {
  return `claude mcp add --transport http noveo http://127.0.0.1:${MCP_PORT}/mcp`;
}

/** The entry for ~/.codex/config.toml, which the ChatGPT desktop app, Codex CLI and IDE extension share. */
export function codexToml(): string {
  return `[mcp_servers.noveo]\nurl = "http://127.0.0.1:${MCP_PORT}/mcp"`;
}

/** The entry for an MCP config file (Cursor's mcp.json and the like). */
export function mcpJson(): string {
  return JSON.stringify({ mcpServers: { noveo: { url: `http://127.0.0.1:${MCP_PORT}/mcp` } } }, null, 2);
}

/** What build returns: the agent's summary, the files it changed, the preview, and any trouble. */
export function buildResult(r: { summary: string; files: string[]; preview: string; problems: string[]; stopped: boolean }): string {
  const lines = [r.stopped ? "The turn was stopped before it finished." : "", r.summary.trim() || "(The agent wrote no summary.)", ""];
  lines.push(r.files.length ? `Files changed (${r.files.length}):\n${r.files.slice(0, 200).map((f) => `- ${f}`).join("\n")}` : "No files changed.");
  if (r.problems.length) lines.push("", `Problems:\n${r.problems.map((p) => `- ${p}`).join("\n")}`);
  lines.push("", `Preview: ${r.preview} (opens only in the browser where Noveo is open)`);
  return lines.filter((l, i) => l || i > 0).join("\n").trim();
}

/** The colour an outside agent's chat messages carry as their sender's, which marks them as an agent's (collab/ChatBits.tsx). */
export const AGENT_SENDER = "var(--agent)";
