// find_plugins and suggest_plugin: the agent looks in the plugin hub (src/plugins/hubIndex.ts) for a
// package that already does what the person asks, and offers it. Offering is all it can do: the
// Chat shows a card whose Install button opens the package's permission screen, the same one an
// install link opens, so the person reads what it asks before anything is kept. A CLI harness
// has no Chat card, so there the offer is a toast with the same button.
import type { IndexEntry } from "@/plugins/hubIndex";
import type { HostTool } from "./types";

/** A word reduced far enough that "modelling", "modeling" and "models" meet. */
const stem = (w: string) => {
  const s = w.replace(/(?:ling|ing|ers|er|es|s)$/, "");
  return s.length >= 4 ? s : w;
};
const words = (q: string) => [...new Set(q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).map(stem))].slice(0, 8);

/** Packages ranked by how many of the query's words they name; name, keywords and categories count more than the description. */
export function rankPlugins(all: IndexEntry[], query: string, limit = 8): IndexEntry[] {
  const ws = words(query);
  if (!ws.length) return [];
  return all
    .filter((e) => e.compatible)
    .map((e) => {
      const strong = `${e.name} ${e.displayName ?? ""} ${e.keywords.join(" ")} ${e.categories.join(" ")}`.toLowerCase();
      const weak = `${e.description} ${e.templates.map((t) => `${t.name} ${t.description}`).join(" ")}`.toLowerCase();
      const score = ws.reduce((n, w) => n + (strong.includes(w) ? 3 : weak.includes(w) ? 1 : 0), 0);
      return { e, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.e.reviewed) - Number(a.e.reviewed) || b.e.downloads - a.e.downloads)
    .slice(0, limit)
    .map((r) => r.e);
}

/** Installed plugins by id, each with how an agent calls it: the Chat's tool prefix and the MCP server a harness in Linux gets. */
async function installedIds(): Promise<Map<string, string>> {
  const [{ pluginStore }, { extPrefix }, { serverName }] = await Promise.all([import("@/plugins/store"), import("@/plugins/agentTools"), import("@/plugins/guestMcp")]);
  const list = await (await pluginStore()).list();
  return new Map(list.map((e) => [e.id, e.enabled
    ? `installed: call its tools, ${extPrefix(e.name)}* here or the "${serverName(e.name)}" MCP server (noveo-mcp tools ${serverName(e.name)})`
    : "installed but switched off in Plugins"]));
}

/** When to reach for a plugin, in the Chat's prompt (src/agentPrompt.ts) and the noveo server's instructions (src/plugins/guestMcp.ts). */
export const PLUGINS_RULE = "Before building a specialised capability from scratch (3D models, diagrams, a service's API), use an installed plugin's tools if one fits. If none does, search with find_plugins and offer a fitting one with suggest_plugin before you build.";

const label = (e: IndexEntry) => e.displayName ?? e.name;

export const findPluginsTool: HostTool = {
  name: "find_plugins",
  description:
    "Searches Noveo's plugin hub: community packages that add agent tools, panes, skills, themes and templates. Search it when the user wants a specialised capability a plugin may already cover (3D modelling, diagrams, a service's API, an editor) or asks what plugins exist, before building it from scratch. If one fits, offer it with suggest_plugin.",
  idempotent: true,
  inputSchema: {
    type: "object",
    properties: { query: { type: "string", description: "A few words for what the user needs, e.g. \"3d modeling\"." } },
    required: ["query"],
  },
  async execute(input) {
    const query = String((input as { query?: unknown }).query ?? "").slice(0, 100);
    const { hubIndex } = await import("@/plugins/ui");
    const [all, have] = await Promise.all([hubIndex(), installedIds()]);
    const found = rankPlugins(all, query);
    if (!found.length) return `No plugin on the hub matches "${query}".`;
    const lines = found.map((e) => {
      const tags = [e.types.join(", "), e.reviewed ? "reviewed by Noveo" : "not reviewed", have.get(e.id) ?? ""].filter(Boolean).join("; ");
      return `- ${e.id}: ${label(e)}. ${e.description.slice(0, 200)} (${tags})`;
    });
    return `${lines.join("\n")}\n\nOffer a fitting one with suggest_plugin (its id). Unreviewed plugins are written by their authors.`;
  },
};

export function suggestPluginTool(inChat: boolean): HostTool {
  return {
    name: "suggest_plugin",
    description:
      "Shows the user a plugin from find_plugins with an Install button. They see its permissions and decide; you can't install it. At most two per turn, only ones that clearly fit the task. Then carry on without it, or end the turn if the task needs it.",
    idempotent: false,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "The plugin's id from find_plugins (npm:… or git:github.com/…)." },
        reason: { type: "string", description: "One short sentence for the user: how it helps with what they asked." },
      },
      required: ["id", "reason"],
    },
    async execute(input) {
      const { id, reason } = input as { id?: unknown; reason?: unknown };
      const { hubIndex, openPlugins } = await import("@/plugins/ui");
      const [all, have] = await Promise.all([hubIndex(), installedIds()]);
      const e = all.find((x) => x.id === id);
      if (!e) throw new Error(`no plugin "${String(id)}" on the hub; use an id find_plugins returned`);
      if (!e.compatible) throw new Error(`${label(e)} needs a newer Noveo`);
      const how = have.get(e.id);
      if (how) return `${label(e)} is ${how}. Use it instead of suggesting it.`;
      if (!inChat) {
        const { toast } = await import("sonner");
        toast(`${label(e)} could help`, {
          description: String(reason ?? "").slice(0, 160) || e.description.slice(0, 160),
          action: { label: "Install", onClick: () => openPlugins({ kind: "package", spec: e.id, install: true }) },
          duration: 30_000,
        });
      }
      return `Shown to the user with an Install button. If they install it, its tools join from their next message.`;
    },
  };
}
