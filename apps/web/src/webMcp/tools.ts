// Noveo's tools for the browser's own agent (WebMCP, ./api.ts): the Relay's whole set
// (src/outsideAgents/protocol.ts AGENT_TOOLS), each run through the same code as a Relay call
// (src/outsideAgents/tools.ts runTool), so the bar shows it, Stop ends it, and one that changes
// the project waits for another agent's to finish. No tool reads or sets keys and sign-ins.
// Browsers turn WebMCP off on a page with too many tools, so each tool covers a whole job.
import { AGENT_TOOLS, type AgentTool } from "@/outsideAgents/protocol";
import { trackCall } from "@/outsideAgents/bridge";
import { moreTools } from "@/outsideAgents/moreTools";
import type { WebTool } from "./api";

/** Who the bar and the Chat say is asking. WebMCP doesn't say which agent it is. */
const CALLER = "Your browser's agent";
const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const text = (description: string) => ({ type: "string", description });
const read = { readOnlyHint: true };

/** A tool run as the Relay would run it: the bar shows it and Stop ends it. */
function relayTool(tool: AgentTool, title: string, description: string, inputSchema: Record<string, unknown>, annotations?: WebTool["annotations"]): WebTool {
  return {
    name: tool, title, description, inputSchema, annotations,
    async run(args, signal) {
      const ctl = new AbortController();
      const track = trackCall(tool, CALLER, ctl);
      if (!track) throw new Error("Noveo is busy with another agent's request. Try again when it's done.");
      const halt = () => ctl.abort();
      signal.addEventListener("abort", halt, { once: true });
      try {
        const { runTool } = await import("@/outsideAgents/tools");
        const out = await runTool({ id: 0, tool, args, caller: CALLER }, ctl.signal, () => {});
        if (track.stoppedByPerson()) throw new Error("The person stopped this in Noveo.");
        if (!out.ok) throw new Error(out.error);
        return out.result;
      } finally {
        signal.removeEventListener("abort", halt);
        track.done();
      }
    },
  };
}

const isTool = (name: string): name is AgentTool => (AGENT_TOOLS as readonly string[]).includes(name);

export const webTools: WebTool[] = [
  relayTool("list_projects", "List projects", "Lists the projects in the Noveo tab open in this browser: id, name, stack, and which one is open. Projects live in this browser's storage, so another browser has its own.", obj(), read),
  relayTool("open_project", "Open or create a project", "Opens a project by id (from list_projects), or makes a new one from a starter when you pass kind instead (next by default; list_projects shows the stacks). Returns the project now open.", obj({
    id: text("A project id from list_projects."),
    kind: text("A stack for a new project, like next or wordpress. Leave id out."),
    name: text("A name for the new project."),
  })),
  relayTool("build", "Build with Noveo's agent", "Asks Noveo's agent in this tab to build or change the open project, and waits for it to finish. Returns its summary, the files it changed and the preview URL. Takes minutes. The person sees the request in the Chat and can stop it.", obj({
    prompt: text("What to build or change, as you'd ask a developer."),
    project: text("A project id to open first. Left out: the open project."),
  }, ["prompt"])),
  relayTool("get_preview_url", "Preview address", "The open project's preview address. It works only in this browser, while the Noveo tab stays open.", obj({ path: text("A route, like /about. Default /.") }), read),
  relayTool("read_file", "Read a file", "Reads a text file from the open project by its path (like app/page.tsx). Secrets files (.env*) are never returned.", obj({ path: text("A path in the project.") }, ["path"]), read),
  relayTool("publish", "Publish", "Publishes the open project to one of its sites. The person approves it on a card in the tab; if they decline, don't ask again unless they say so. Returns the live URL, or why it didn't publish.", obj({
    site: text("production, preview, development, or a site's name. Left out: the project's default site, which is never production when there's another."),
  }), { consequentialHint: true }),
  ...moreTools.flatMap((t) => (isTool(t.name) ? [relayTool(t.name, t.title, t.description, t.inputSchema, t.annotations)] : [])),
];
