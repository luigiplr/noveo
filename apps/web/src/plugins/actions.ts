// Slash commands from plugins' tool servers, beside the Markdown ones (./prompts.ts), in the same
// menu with the same naming rule:
//   contributes.commands   /<id> puts the server's MCP prompt in the composer, for the person to send
//   contributes.actions    /<id> calls the server's tool and says what it answered
// Both run on the plugin's running server (./runtime.ts), started the first time one is used.
import { toast } from "sonner";
import type { SlashCommand } from "@/components/factory/chat/commands";
import { isCompatible } from "./manifest";
import { slugOf } from "./partFiles";
import type { PluginStore } from "./store";

type Named = { command: string; slash: SlashCommand };

/** Each plugin's contributed commands and actions, named so none takes a word in `taken`. */
export async function contributedCommands(store: PluginStore, taken: Set<string>, reserved: ReadonlySet<string>): Promise<Named[]> {
  const [{ serverWithTool, answerOf, serverFor }, { Puzzle, SquareSlash }] = await Promise.all([import("./runtime"), import("lucide-react")]);
  const out: Named[] = [];
  const name = (id: string, pkgName: string) => {
    let c = slugOf(id);
    if (!c) return null;
    if (reserved.has(c) || taken.has(c)) c = `${slugOf(pkgName)}-${c}`;
    if (taken.has(c)) return null;
    taken.add(c);
    return c;
  };
  for (const p of await store.list()) {
    if (!p.enabled || !isCompatible(p.manifest) || !store.activeParts(p).tools.length) continue;
    const label = p.manifest.noveo.displayName ?? p.name.replace(/^@[^/]+\//, "");
    for (const cmd of p.manifest.contributes.commands) {
      const command = name(cmd.id, p.name);
      if (!command) continue;
      out.push({ command, slash: {
        id: command,
        description: cmd.description || `${label}: ${cmd.prompt}`,
        icon: SquareSlash,
        async run(c) {
          try {
            // The prompt can be on any of the plugin's servers: the first that has it answers.
            let text = "";
            for (const entry of store.activeParts(p).tools) {
              const r = await (await serverFor(p, entry)).run;
              const got = await r.client.getPrompt({ name: cmd.prompt, arguments: {} }).catch(() => null);
              if (!got) continue;
              text = got.messages.map((m) => (m.content.type === "text" ? m.content.text : "")).filter(Boolean).join("\n\n");
              break;
            }
            if (!text) throw new Error(`${label} has no prompt called ${cmd.prompt}.`);
            setTimeout(() => { c.setText(text); document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(); }, 0);
          } catch (e) {
            toast.error((e as Error).message);
          }
        },
      } });
    }
    for (const a of p.manifest.contributes.actions) {
      const command = name(a.id, p.name);
      if (!command) continue;
      out.push({ command, slash: {
        id: command,
        description: a.hint || a.label,
        icon: Puzzle,
        run: () => void toast.promise((async () => {
          const run = await serverWithTool(p, a.tool);
          if (!run) throw new Error(`${label} has no ${a.tool} tool.`);
          const r = await run.client.callTool({ name: a.tool, arguments: {} });
          const ans = answerOf(r);
          const said = typeof ans.text === "string" ? ans.text : JSON.stringify(ans);
          if (r.isError) throw new Error(said || `${a.label} didn't work.`);
          return said;
        })(), {
          loading: `${a.label}…`,
          success: (said: string) => (said.trim() ? said.trim().slice(0, 300) : `${a.label}: done`),
          error: (e: Error) => e.message,
        }),
      } });
    }
  }
  return out;
}
