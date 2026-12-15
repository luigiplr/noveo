// Installed, enabled packages' extensions as agent tools: each extension (an MCP server
// bundle) starts in its own sandbox (./host.ts) and joins the agent through libfx's MCP
// adapter, the same path as the person's own MCP servers (src/mcp/userServers.ts), its tools
// prefixed with its package's name. Skills it serves join Settings → Skills and the guides
// index (src/mcp/skillHub.ts). One that fails to start is left out and named, so it never
// stops a turn. Only the parts the person left on run (./parts selectParts).
import { isCompatible } from "./manifest";

/** A tool-name prefix: letters, digits and _ only; the entry's file name too when a package has several. */
export function extPrefix(name: string, entry?: string): string {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const base = slug(name.replace(/^@[^/]+\//, "")).slice(0, 20) || "ext";
  const tail = entry ? slug(entry.split("/").at(-1)!.replace(/\.m?js$/, "")).slice(0, 16) : "";
  return `${base}${tail ? `_${tail}` : ""}__`;
}

export async function pluginMcpTools(): Promise<{ tools: import("libfx/mcp").McpAdapter["tools"]; instructions: string; failed: string[]; close(): Promise<void> }> {
  const { pluginStore } = await import("./store");
  const store = await pluginStore();
  const list = (await store.list()).filter((e) => e.enabled && isCompatible(e.manifest) && store.activeParts(e).tools.length);
  if (!list.length) return { tools: [], instructions: "", failed: [], close: async () => {} };
  const [{ createMcpAdapter }, { fxClient }, { startTools }, hub] = await Promise.all([
    import("libfx/mcp"), import("@/mcp/fxClient"), import("./host"), import("@/mcp/skillHub"),
  ]);
  const failed: string[] = [];
  const jobs = await Promise.all(list.map(async (e) => {
    const bundles = await store.bundles(e.id);
    const several = Object.keys(bundles).length > 1;
    return Object.entries(bundles).map(([entry, bundle]) => ({ e, entry, bundle, prefix: extPrefix(e.name, several ? entry : undefined) }));
  }));
  const running = (await Promise.all(jobs.flat().map(async ({ e, entry, bundle, prefix }) => {
    const label = e.manifest.noveo.displayName ?? e.name;
    const key = `extension:${e.id}:${entry}`;
    try {
      const run = await startTools(e, entry, bundle, await store.assets(e.id, entry));
      const mcp = await createMcpAdapter(fxClient(run.client), { serverName: `${e.name}/${entry}`, prefix });
      await hub.attachSkills(key, label, "extension", run.client).catch((err) => console.warn(`[ext] ${e.name}'s skills:`, (err as Error).message));
      return { run, mcp, label, prefix, key, about: e.manifest.description.trim() };
    } catch (err) {
      console.warn(`[ext] ${e.name} ${entry} is unavailable:`, (err as Error).message);
      failed.push(label);
      return null;
    }
  }))).filter((r) => r !== null);
  return {
    tools: running.flatMap((r) => r.mcp.tools),
    // Each one named with what it does, so the agent reaches for it before building the same thing itself.
    instructions: [
      ...running.map((r) => [`${r.label} (tools ${r.prefix}*)${r.about ? `: ${r.about.slice(0, 300)}` : ""}`, r.mcp.instructions.trim().slice(0, 2000)].filter(Boolean).join("\n")),
      // Named, so the agent tells the person instead of hunting for the missing tools.
      failed.length ? `Installed but failed to start this turn, so their tools are missing: ${failed.join(", ")}. Tell the user; reinstalling it or reloading the tab may help.` : "",
    ].filter(Boolean).join("\n\n"),
    failed,
    close: async () => {
      for (const r of running) hub.detachSkills(r.key);
      await Promise.all(running.map(async (r) => { await r.mcp.close().catch(() => {}); await r.run.close(); }));
    },
  };
}

/** Changes when the agent's set of packages or their parts does (a new agent is made then). */
export async function pluginsSignature(): Promise<string> {
  const { pluginStore } = await import("./store");
  return JSON.stringify((await (await pluginStore()).list()).filter((e) => e.enabled).map((e) => [e.source, e.grant, e.filter ?? null]));
}
