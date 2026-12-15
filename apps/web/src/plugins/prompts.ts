// A package's prompts: Markdown files (prompts/*.md by convention) that become slash commands
// in the chat composer. The frontmatter has a name (the command; the file's name without .md
// when it's missing), a description for the menu and an optional argument-hint. The body is
// what the agent gets, with $ARGUMENTS replaced by whatever follows the command; a body without
// $ARGUMENTS gets the arguments after it. "/review the pricing page" runs the review prompt.
//
// Prompts are plain text from the plugin's verified files (./store.ts), so they reach the agent
// the way a typed message does and need no tools running. A tool server's own MCP prompts
// (contributes.commands) and actions (contributes.actions) join the same menu (./actions.ts).
import { parse as parseYaml } from "yaml";
// A named import: `import("lucide-react")` keeps every icon, and the bundler then puts all of
// them in a chunk every page loads, the landing page included.
import FileText from "lucide-react/icons/file-text";
import { activePlugins } from "./active";
import { slugOf, textOf } from "./partFiles";
import type { PluginStore } from "./store";

export type PromptInfo = {
  /** The word after the slash. */
  command: string;
  name: string;
  description: string;
  argumentHint?: string;
  body: string;
  /** The package's spec without its pin, and its file. */
  spec: string;
  path: string;
  pluginLabel: string;
};

/**
 * The composer's own commands (src/components/factory/chat/Slash.tsx and the ones other parts
 * of the app register): a prompt never takes one of these words, it gets its package's name in
 * front instead.
 */
const RESERVED = new Set(["new", "clear", "btw", "plan", "ask", "model", "login", "project", "cost", "history", "help", "backend", "github", "security", "projects", "about", "invite"]);

const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/;

/** A prompt file's frontmatter and body. The file's own name stands in for a missing name. */
export function parsePrompt(text: string, fileName: string): { name: string; description: string; argumentHint?: string; body: string } {
  const m = FRONTMATTER.exec(text);
  let data: Record<string, unknown> = {};
  if (m) {
    try {
      const d = parseYaml(m[1]!);
      if (d && typeof d === "object") data = d as Record<string, unknown>;
    } catch (e) {
      throw new Error(`${fileName}'s frontmatter isn't valid YAML: ${(e as Error).message.split("\n")[0]}`, { cause: e });
    }
  }
  const str = (k: string) => (typeof data[k] === "string" ? (data[k]).trim() : "");
  const name = str("name") || fileName.replace(/\.md$/, "");
  const body = (m ? m[2]! : text).trim();
  if (!body) throw new Error(`${fileName} has no prompt in it.`);
  return { name, description: str("description").slice(0, 160), ...(str("argument-hint") ? { argumentHint: str("argument-hint").slice(0, 80) } : {}), body };
}

/** The prompt's text for the agent, with the arguments in place. */
export function expandPrompt(body: string, args: string): string {
  const a = args.trim();
  if (body.includes("$ARGUMENTS")) return body.replaceAll("$ARGUMENTS", () => a);
  return a ? `${body}\n\n${a}` : body;
}

/** Every prompt the installed packages that are on offer, each with its own command word. */
export async function listPrompts(store?: PluginStore): Promise<PromptInfo[]> {
  const out: PromptInfo[] = [];
  const taken = new Set<string>();
  for (const a of await activePlugins(store)) {
    for (const path of a.parts.commands) {
      const text = textOf(a.files[path]);
      if (text === null) continue;
      try {
        const p = parsePrompt(text, path.split("/").at(-1)!);
        let command = slugOf(p.name);
        if (!command) continue;
        if (RESERVED.has(command) || taken.has(command)) command = `${slugOf(a.pkg.name)}-${command}`;
        if (taken.has(command)) continue;
        taken.add(command);
        out.push({ command, ...p, spec: a.pkg.id, path, pluginLabel: a.label });
      } catch (e) {
        console.warn(`[prompts] ${a.pkg.name}'s ${path} is left out:`, (e as Error).message);
      }
    }
  }
  return out;
}

/** "/<command> <arguments>" as the prompt's text, or null when the text isn't a package's prompt. */
export async function expandPromptCommand(text: string, store?: PluginStore): Promise<string | null> {
  const m = /^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m || RESERVED.has(m[1]!)) return null;
  const p = (await listPrompts(store)).find((x) => x.command === m[1]);
  return p ? expandPrompt(p.body, m[2] ?? "") : null;
}

let registered: Array<() => void> = [];

/** Puts each command in the composer's slash menu (again, after plugins change): Markdown ones, then the tool servers' (./actions.ts). */
export async function syncPromptCommands(): Promise<void> {
  const [prompts, { registerSlashCommand }, { contributedCommands }, { pluginStore }] = await Promise.all([
    listPrompts(), import("@/components/factory/chat/commands"), import("./actions"), import("./store"),
  ]);
  const fromServers = await contributedCommands(await pluginStore(), new Set(prompts.map((p) => p.command)), RESERVED).catch((e) => {
    console.warn("[plugins] commands:", e);
    return [];
  });
  for (const off of registered) off();
  registered = [
    ...prompts.map((p) => registerSlashCommand({
      id: p.command,
      description: p.description || p.name,
      icon: FileText,
      // The menu takes its own "/word" out once this runs: the command goes back in for the arguments.
      run: (c) => void setTimeout(() => { c.setText(`/${p.command} `); document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(); }, 0),
    })),
    ...fromServers.map((x) => registerSlashCommand(x.slash)),
  ];
}
