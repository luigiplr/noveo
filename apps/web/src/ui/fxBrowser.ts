// `noveo-browser` in the fx terminal: v0id-browser's tools (src/mcp/browserServer.ts, the ones
// the chat agent has) as a shell command. libfx 0.0.20's terminal takes no host tools and no
// MCP servers (its wasm has no import for either), but its shell runs through the host
// (fxHost.ts workspace.exec), so this command is answered here in the page and never reaches
// Linux. Screenshots go to the guest's /tmp, where fx's vision tool can open them.
//
//   noveo-browser                      the tools and their arguments
//   noveo-browser get_window_state     a tool, no arguments
//   noveo-browser click element_index=3
//   noveo-browser evaluate '{"expression":"document.title"}'
import type { BrowserMcp } from "@/mcp/browserServer";
import { guestExec } from "@/linux";
import { check, navigate } from "./factory/previewCheck";

const NAME = "noveo-browser";
const SHOTS = "/tmp/noveo-browser";

/** Whether `command` is a `noveo-browser` call (on its own; see run for compound commands). */
export const isBrowserCommand = (command: string) => new RegExp(`^\\s*${NAME}(\\s|$)`).test(command);

let mcp: Promise<BrowserMcp> | undefined;
const client = () => (mcp ??= import("@/mcp/browserServer").then((m) => m.connectBrowserMcp({ navigate, checkPreview: check }, "fx"))).then((c) => c.client);

/** Shell words, with '…' and "…" quoting; null when the line has a pipe, `;`, `&&`, `>` or the like outside quotes. */
function words(line: string): string[] | null {
  const out: string[] = [];
  let cur = "", has = false, q: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "\\" && i + 1 < line.length && '"\\$`'.includes(line[i + 1]!)) cur += line[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (c === "\\" && i + 1 < line.length) { cur += line[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has) out.push(cur); cur = ""; has = false; continue; }
    if ("|;&<>`$()".includes(c)) return null;
    cur += c; has = true;
  }
  if (q) return null;
  if (has) out.push(cur);
  return out;
}

/** `{"a":1}` or `a=1 b=text`: values are JSON when they parse, text otherwise. */
function argsOf(rest: string[]): Record<string, unknown> {
  if (!rest.length) return {};
  if (rest.length === 1 && rest[0]!.trim().startsWith("{")) {
    const v: unknown = JSON.parse(rest[0]!);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("arguments must be a JSON object");
    return v as Record<string, unknown>;
  }
  const a: Record<string, unknown> = {};
  for (const w of rest) {
    const at = w.indexOf("=");
    if (at < 1) throw new Error(`"${w}" isn't name=value or a JSON object`);
    const raw = w.slice(at + 1);
    try { a[w.slice(0, at)] = JSON.parse(raw); } catch { a[w.slice(0, at)] = raw; }
  }
  return a;
}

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

/** Runs a `noveo-browser` command line: the output and exit code a shell command would give. */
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
    const args = argsOf(rest);
    // name=value parses as JSON: a string argument (text=123) stays the text it was typed as.
    const props = ((await c.listTools()).tools.find((t) => t.name === tool)?.inputSchema as Schema | undefined)?.properties ?? {};
    for (const [k, v] of Object.entries(args)) if (props[k]?.type === "string" && typeof v !== "string") args[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
    const r = await c.callTool({ name: tool, arguments: args });
    const parts: string[] = [];
    for (const c of r.content as { type: string; text?: string; data?: string; mimeType?: string }[]) {
      if (c.type === "text" && c.text) parts.push(c.text);
      if (c.type === "image" && c.data) {
        const ext = c.mimeType === "image/jpeg" ? "jpg" : "png";
        const path = `${SHOTS}/shot-${++shot}.${ext}`;
        const bytes = Uint8Array.from(atob(c.data), (ch) => ch.charCodeAt(0));
        const wrote = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", path], { input: bytes });
        parts.push(wrote.exitCode === 0 ? `Screenshot: ${path} (open it with the vision tool to look at it)` : `Screenshot couldn't be saved: ${String(wrote.stderr)}`);
      }
    }
    return { code: r.isError ? 1 : 0, output: parts.join("\n\n") };
  } catch (e) {
    return { code: 1, output: `${NAME} ${tool}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** What fx is told about the command, added to the home AGENTS.md it reads (never written to the disk). */
export const BROWSER_GUIDE = `
## The preview: \`${NAME}\`

The app runs in a preview panel beside this terminal. \`${NAME}\` drives it like a person, as a
shell command run on its own (no pipes or \`&&\`). \`${NAME}\` lists the tools, \`${NAME} <tool> --help\`
shows one.

- \`${NAME} check_preview\` after a change: build, server and runtime errors, and the page's text.
- \`${NAME} get_window_state\` saves a screenshot (open it with the vision tool) and lists the page's
  elements as \`[index] role "label"\`; \`${NAME} click element_index=3\`, \`type_text text="hi"\`,
  \`press_key key=Return\`, \`scroll direction=down\`, \`navigate path=/about\` act on them.
- Like DevTools: \`console_messages\`, \`network_requests failed=true\`,
  \`evaluate expression='getComputedStyle(document.body).backgroundColor'\`, \`wait_for text=Saved\`.
- Arguments are \`name=value\` (values parse as JSON when they can) or one \`'{json}'\` object.
`;
