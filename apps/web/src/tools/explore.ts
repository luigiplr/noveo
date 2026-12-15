// The read-only sub-agent role: broad research stays out of the parent's context without
// giving an exploratory task write tools it does not need.
import type { FxAgentHostTool } from "libfx/browser";
import { isReadOnlyCommand } from "@/plan";

export const EXPLORE_PROMPT = `You are an Explore sub-agent. Research the one task you were given and return a short report with findings, source or file references, and anything still uncertain. Do not change files or page state.
- Use the read-only tools. run accepts only read-only shell commands.
- Work efficiently and stop when you can answer. Do not repeat a search the task says was already done.
- No greetings and no code unless the caller asked for it.`;

const LOOKS = new Set([
  "list_files", "read_file", "host_list_files", "host_read_file", "read_skill", "search_code", "code_outline",
  "get_window_state", "check_preview", "console_messages", "network_requests", "wait_for", "screenshot_site",
  "web_fetch", "get_web_content", "web_search", "search_docs", "get_selection", "list_comments", "diff_since", "db_schema", "query_data", "run",
]);

/** Only tools that inspect. run gets a second guard for commands with side effects. */
export function exploreTools(tools: FxAgentHostTool[]): FxAgentHostTool[] {
  return tools.filter((t) => LOOKS.has(t.name)).map((t) => t.name !== "run" ? t : {
    ...t,
    description: "Runs a read-only shell command in the in-tab Linux. Writes, installs, servers and state changes are refused.",
    execute(input: unknown, ctx: Parameters<FxAgentHostTool["execute"]>[1]) {
      const command = String((input as { command?: unknown })?.command ?? "");
      if (!isReadOnlyCommand(command)) throw new Error("Explore is read-only: use a command that only reads, such as ls, cat, grep, find or git log.");
      return t.execute(input, ctx);
    },
  });
}
