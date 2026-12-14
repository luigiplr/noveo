// `browser` in the fx terminal: v0id-browser's tools (src/mcp/browserServer.ts, the ones
// the chat agent has) as a shell command. libfx 0.0.20's terminal takes no host tools and no
// MCP servers (its wasm has no import for either), but its shell runs through the host
// (fxHost.ts workspace.exec), so this command is answered here in the page and never reaches
// Linux. Screenshots go to the guest's /tmp, where fx's vision tool can open them.
//
//   browser                      the tools and their arguments
//   browser get_window_state     a tool, no arguments
//   browser click element_index=3
//   browser evaluate '{"expression":"document.title"}'
import type { BrowserMcp } from "@/mcp/browserServer";
import { guestExec } from "@/linux";
import { check, navigate } from "./factory/previewCheck";
import { argsOf, words } from "./shellArgs";

const NAME = "browser";
const SHOTS = "/tmp/browser";

/** Whether `command` is a `browser` call (on its own; see run for compound commands). */
export const isBrowserCommand = (command: string) => new RegExp(`^\\s*${NAME}(\\s|$)`).test(command);

let mcp: Promise<BrowserMcp> | undefined;
const client = () => (mcp ??= import("@/mcp/browserServer").then((m) => m.connectBrowserMcp({ navigate, checkPreview: check }, "fx"))).then((c) => c.client);

type Schema = { properties?: Record<string, { type?: string | string[]; enum?: unknown[]; description?: string }>; required?: string[] };

async function help(): Promise<string> {
  const { tools } = await (await client()).listTools();
  const lines = tools.map((t) => {
    const s = t.inputSchema as Schema;
    const args = Object.keys(s.properties ?? {}).map((k) => `${k}${s.required?.includes(k) ? "" : "?"}`).join(" ");
    return `  ${t.name}${args ? ` ${args}` : ""}\n      ${(t.description ?? "").split(/(?<=\.)\s/)[0]}`;
  });
  return `${NAME} <tool> [name=value ... | '{json}']: drive the app's preview panel.\n\n${lines.join("\n")}\n\n${NAME} <tool> --help shows a tool's arguments.`;
}

async function toolHelp(name: string): Promise<string | null> {
  const t = (await (await client()).listTools()).tools.find((x) => x.name === name);
  if (!t) return null;
  const s = t.inputSchema as Schema;
  const args = Object.entries(s.properties ?? {}).map(([k, p]) => `  ${k}${s.required?.includes(k) ? " (required)" : ""}: ${p.enum ? p.enum.map(String).join(" | ") : [p.type ?? "any"].flat().join(" or ")}. ${p.description ?? ""}`);
  return `${t.name}: ${t.description ?? ""}\n${args.length ? `\n${args.join("\n")}` : "\nNo arguments."}`;
}

let shot = 0;

/** Runs a `browser` command line: the output and exit code a shell command would give. */
export async function runBrowserCommand(command: string): Promise<{ code: number; output: string }> {
  const w = words(command.trim());
  if (!w) return { code: 2, output: `${NAME}: run it on its own, without pipes, redirects or other commands.` };
  const [, tool, ...rest] = w;
  try {
    if (!tool || tool === "help" || tool === "--help" || tool === "-h") return { code: 0, output: await help() };
    if (rest[0] === "--help" || rest[0] === "-h") {
      const h = await toolHelp(tool);
      return h ? { code: 0, output: h } : { code: 2, output: `${NAME}: no tool "${tool}". Run ${NAME} for the list.` };
    }
    const c = await client();
    const props = ((await c.listTools()).tools.find((t) => t.name === tool)?.inputSchema as Schema | undefined)?.properties ?? {};
    const args = argsOf(rest, props);
    const r = await c.callTool({ name: tool, arguments: args });
    const parts: string[] = [];
    for (const c of r.content as { type: string; text?: string; data?: string; mimeType?: string }[]) {
      if (c.type === "text" && c.text) parts.push(c.text);
      if (c.type === "image" && c.data) {
        const ext = c.mimeType === "image/jpeg" ? "jpg" : "png";
        const path = `${SHOTS}/shot-${++shot}.${ext}`;
        const bytes = Uint8Array.from(atob(c.data), (ch) => ch.charCodeAt(0));
        const wrote = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", path], { input: bytes });
        parts.push(wrote.exitCode === 0 ? `Screenshot: ${path}` : `Screenshot couldn't be saved: ${String(wrote.stderr)}`);
      }
    }
    return { code: r.isError ? 1 : 0, output: parts.join("\n\n") };
  } catch (e) {
    return { code: 1, output: `${NAME} ${tool}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** What fx is told about the command, added to the home AGENTS.md it reads (never written to the disk). */
export const BROWSER_GUIDE = `
## Preview

\`${NAME}\` drives the app's preview panel; run it alone (no pipes). \`${NAME}\` lists its tools. E.g.
\`${NAME} check_preview\`, \`${NAME} get_window_state\` (screenshot path for vision, elements as [index]),
\`${NAME} click element_index=3\`, \`${NAME} console_messages\`, \`${NAME} evaluate expression='document.title'\`.
For 3+ steps, \`todos done="…" active="…" pending="…"\` (the whole list each time) shows your checklist to the user.
\`integrate stripe|resend|supabase|ai|upstash\` asks the user for its keys, installs it and prints setup notes.
`;
