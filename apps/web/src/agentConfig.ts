// Settings → Agent: what the person changed about the agent. Their own instructions (added to
// every chat in every project), each project's system prompt if they rewrote it (its project
// settings, since the built-in one differs by platform), and the tools they turned off. Kept in
// IndexedDB like the rest of Settings; a change makes the next turn start a new agent
// (src/ui/factory.ts compares agentConfigKey), and src/agent.ts reads it when it makes one.
import { kv } from "@/ui/kv";

export type AgentConfig = {
  /** Added after the built-in prompt, in every chat. */
  extra: string;
  /** Each project's system prompt as the person rewrote it, by project id; none keeps the built-in one. */
  bases: Record<string, string>;
  /** Tool names turned off. */
  off: string[];
};

const KEY = "agent.config";
const EMPTY: AgentConfig = { extra: "", bases: {}, off: [] };

/** The tools, grouped as Settings shows them. `locked`: the agent can't build without it. */
export const TOOL_GROUPS: { id: string; label: string; note: string; mcp?: string; tools: { name: string; label: string; locked?: boolean }[] }[] = [
  {
    id: "files", label: "Files", note: "Read and write the app's code",
    tools: [
      { name: "list_files", label: "List files", locked: true },
      { name: "read_file", label: "Read a file", locked: true },
      { name: "write_file", label: "Write a file", locked: true },
      { name: "write_files", label: "Write files together", locked: true },
      { name: "write_and_run", label: "Write files and test" },
      { name: "edit_file", label: "Edit a file", locked: true },
      { name: "search_code", label: "Search the code" },
      { name: "code_outline", label: "Outline the code" },
      { name: "format_files", label: "Format files" },
      { name: "restore", label: "Go back to a version" },
    ],
  },
  { id: "linux", label: "Linux", note: "A shell on the Linux in this tab", tools: [{ name: "run", label: "Run commands" }, { name: "diagnostics", label: "Read the dev server's log" }] },
  {
    id: "host", label: "This computer", note: "Native tools after you allow a workspace in Network settings",
    tools: [
      { name: "host_list_files", label: "List native files" },
      { name: "host_read_file", label: "Read a native file" },
      { name: "host_write_file", label: "Write a native file" },
      { name: "host_edit_file", label: "Edit a native file" },
      { name: "host_run", label: "Run native commands" },
    ],
  },
  {
    id: "memory", label: "Memory", note: "Remember and find details across chats",
    tools: [
      { name: "save_memory", label: "Save a memory" },
      { name: "search_memory", label: "Search memories" },
      { name: "forget_memory", label: "Forget a memory" },
    ],
  },
  {
    id: "database", label: "Database", note: "The app's Postgres and data files",
    tools: [{ name: "db_schema", label: "Read the schema" }, { name: "db_query", label: "Run a query" }, { name: "migrate", label: "Migrate" }, { name: "query_data", label: "Query data files" }, { name: "query_sqlite", label: "Query SQLite" }],
  },
  {
    id: "browser", label: "Browser", note: "Look at the preview and use it", mcp: "v0id-browser",
    tools: [
      { name: "check_preview", label: "Check for errors" },
      { name: "get_window_state", label: "Screenshot" },
      { name: "navigate", label: "Open a page" },
      { name: "click", label: "Click" },
      { name: "type_text", label: "Type" },
      { name: "set_value", label: "Set a field" },
      { name: "press_key", label: "Press a key" },
      { name: "scroll", label: "Scroll" },
      { name: "move_cursor", label: "Move the cursor" },
      { name: "console_messages", label: "Read the console" },
      { name: "network_requests", label: "List requests" },
      { name: "evaluate", label: "Run JavaScript" },
      { name: "wait_for", label: "Wait for the page" },
      { name: "set_viewport", label: "Resize the preview" },
    ],
  },
  {
    id: "review", label: "Review", note: "Check the page before calling it done",
    tools: [{ name: "audit_page", label: "Accessibility check" }, { name: "design_review", label: "Design review" }, { name: "security_check", label: "Security check" }, { name: "check_everything", label: "Check everything" }],
  },
  {
    id: "web", label: "Web and docs", note: "Search the docs and the web", mcp: "v0id-browser",
    tools: [
      { name: "search_docs", label: "Search the docs" },
      { name: "web_fetch", label: "Fetch a page" },
      { name: "web_search", label: "Search the web" },
      { name: "get_web_content", label: "Read a fetched page" },
      { name: "screenshot_site", label: "Look at a site" },
    ],
  },
  {
    id: "helpers", label: "Helpers", note: "Ways to work with you",
    tools: [
      { name: "spawn_agent", label: "Sub-agents" },
      { name: "update_todos", label: "Step checklist" },
      { name: "add_integration", label: "Add integrations" },
      { name: "find_plugins", label: "Find plugins" },
      { name: "suggest_plugin", label: "Suggest plugins" },
      { name: "generate_image", label: "Make images" },
      { name: "download_image", label: "Download an image" },
      { name: "figma_frame", label: "Read Figma designs" },
      { name: "optimize_images", label: "Optimize images" },
      { name: "convert_media", label: "Convert audio and video" },
      { name: "make_pdf", label: "Make PDFs" },
      { name: "run_python", label: "Run Python" },
      { name: "ask_user", label: "Ask you questions" },
      { name: "notify_user", label: "Notifications" },
      { name: "publish", label: "Publish" },
      { name: "open_pull_request", label: "Open pull requests" },
    ],
  },
];
const LOCKED = new Set(TOOL_GROUPS.flatMap((g) => g.tools.filter((t) => t.locked).map((t) => t.name)));

let config: AgentConfig = EMPTY;
let loaded: Promise<AgentConfig> | null = null;
const listeners = new Set<() => void>();

export function loadAgentConfig(): Promise<AgentConfig> {
  return (loaded ??= kv.get<AgentConfig>(KEY).then((c) => (config = { ...EMPTY, ...c, off: (c?.off ?? []).filter((n) => !LOCKED.has(n)) }), () => config));
}
/** The config as last loaded (EMPTY before the first load). */
export const agentConfig = () => config;
export function onAgentConfigChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

export async function saveAgentConfig(patch: Partial<AgentConfig>): Promise<void> {
  await loadAgentConfig();
  config = { ...config, ...patch, off: (patch.off ?? config.off).filter((n) => !LOCKED.has(n)) };
  loaded = Promise.resolve(config);
  listeners.forEach((f) => f());
  await kv.set(KEY, config);
}

export const toolOn = (c: AgentConfig, name: string) => !c.off.includes(name);

/** A project's rewritten system prompt, or "" for the built-in one. */
export const baseFor = (c: AgentConfig, projectId: string) => c.bases[projectId]?.trim() ?? "";

/** Saves a project's system prompt; "" goes back to the built-in one. */
export function saveBase(projectId: string, text: string) {
  const { [projectId]: _, ...rest } = agentConfig().bases;
  return saveAgentConfig({ bases: text.trim() ? { ...rest, [projectId]: text } : rest });
}

/** Changes when anything here does: a new agent for the next turn. */
export const agentConfigKey = async () => JSON.stringify(await loadAgentConfig());
