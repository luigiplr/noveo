// Noveo's own tools: what an agent can do here beyond reading, writing and running files. This is
// the one list every harness gets. fx's Chat takes it as host tools (src/agent.ts hostTools);
// Claude Code, Codex, OpenCode, pi and fx's terminal reach the same tools as the `noveo` MCP
// server in Linux (src/mcp/noveoServer.ts, served by noveo-mcp, src/mcp/guestBridge.ts). The
// preview's tools (v0id-browser, src/mcp/browserServer.ts), the backend's run_sql, the native
// workspace's host_* tools, memory, generate_image and design_review join them in both places.
//
// Tools a harness brings its own of stay fx's alone, in src/agent.ts: the file tools,
// search_code, run and background tasks, update_todos, spawn_agent and ask_user.
import type { AskQuestion } from "@/agent";
import type { HostTool } from "./types";
import type { ImagePlace } from "./imagePlace";
import { auditTool } from "./audit";
import { checkEverythingTool } from "./checkEverything";
import { diagnosticsTool, findUnusedTool } from "./checks";
import { codeOutlineTool } from "./outline";
import { convertMediaTool } from "./convertMedia";
import { dataTools } from "./data";
import { dbTools } from "./db";
import { downloadImageTool } from "./downloadImage";
import { figmaFrameTool } from "./figma";
import { formatFilesTool } from "./formatFiles";
import { historyTools } from "./history";
import { makePdfTool } from "./makePdf";
import { addIntegrationTool } from "./integrations";
import { notifyUserTool } from "./notify";
import { optimizeImagesTool } from "./optimizeImages";
import { findPluginsTool, suggestPluginTool } from "./plugins";
import { publishTool } from "./publish";
import { openPullRequestTool } from "./pullRequest";
import { readSkillTool } from "./readSkill";
import { runPythonTool } from "./runPython";
import { securityTool } from "./security";
import { getSelectionTool } from "./selection";
import { commentTools } from "./comments";

/** What the tools need from the page that runs them. */
export type ToolHost = {
  /** A file a tool wrote, so the editor and the preview catch up. */
  changed(path: string): void;
  /** Where the project's images go (src/targets.ts). */
  images: ImagePlace;
  /** Asks the person in the Chat. Without it (a CLI asks in its own terminal), add_integration says which keys to ask for. */
  ask?: (questions: AskQuestion[], signal?: AbortSignal) => Promise<string[]>;
  /** The project's problems as text (src/diagnostics.ts). */
  diagnose?(): Promise<string>;
  /** axe-core and timing numbers for the preview's page (src/ui/audit.ts). */
  audit?(): Promise<string>;
};

/** Names a sub-agent (spawn_agent) doesn't get: they reach the person or put things live, which is the main agent's call. */
export const MAIN_AGENT_ONLY = new Set(["notify_user", "restore", "download_image", "audit_page", "security_check", "publish", "suggest_plugin", "open_pull_request", "check_everything"]);

/** Noveo's tools, the same for every harness. */
export function noveoTools(h: ToolHost): HostTool[] {
  return [
    readSkillTool,
    notifyUserTool,
    ...(h.diagnose ? [diagnosticsTool(h.diagnose)] : []),
    findUnusedTool,
    codeOutlineTool,
    ...historyTools(h.changed),
    getSelectionTool,
    ...commentTools,
    ...dbTools(h.changed),
    ...dataTools(h.changed),
    formatFilesTool(h.changed),
    addIntegrationTool(h.ask),
    findPluginsTool,
    // The Chat (the one host with ask) shows the offer as a card; a CLI harness gets a toast.
    suggestPluginTool(Boolean(h.ask)),
    downloadImageTool(h.changed, h.images),
    figmaFrameTool(h.changed),
    optimizeImagesTool(h.changed),
    convertMediaTool(h.changed),
    makePdfTool(h.changed),
    runPythonTool(h.changed),
    ...(h.audit ? [auditTool(h.audit)] : []),
    securityTool(),
    // The three checks above at once: only where the page's own diagnostics and audit run.
    ...(h.diagnose && h.audit ? [checkEverythingTool] : []),
    openPullRequestTool,
    publishTool(),
  ];
}

/** The line the agent reads about an authorized native workspace (Relay), beside its host_* tools. */
export const nativeWorkspaceLine = (workspace: string) =>
  `Native workspace: ${workspace}. The user allowed files and commands on this computer. Use host_* tools by default for software work there instead of the in-tab file/run tools. The open in-tab project is separate: use its ordinary tools only for that project or when the user asks. Native changes do not update the in-tab preview.`;
