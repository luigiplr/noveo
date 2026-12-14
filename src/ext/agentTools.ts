// Installed, enabled extensions as agent tools: each one's server starts in the sandbox
// (./host.ts) and joins the agent through libfx's MCP adapter, the same path as the person's
// own MCP servers (src/mcp/userServers.ts), its tools prefixed with its name. Skills it serves
// join Settings → Skills and the guides index (src/mcp/skillHub.ts). One that fails to start
// is left out and named, so it never stops a turn.
import { isCompatible } from "./manifest";

/** A tool-name prefix from the package name: letters, digits and _ only. */
export const extPrefix = (name: string) => (name.replace(/^@[^/]+\//, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "ext") + "__";

export async function extensionMcpTools(): Promise<{ tools: any[]; instructions: string; failed: string[]; close(): Promise<void> }> {
  const { extensionStore } = await import("./store");
  const store = await extensionStore();
  const list = (await store.list()).filter((e) => e.enabled && e.manifest.noveo.main && isCompatible(e.manifest));
  if (!list.length) return { tools: [], instructions: "", failed: [], close: async () => {} };
  const [{ createMcpAdapter }, { fxClient }, { startExtension }, hub] = await Promise.all([
    import("libfx/mcp"), import("@/mcp/fxClient"), import("./host"), import("@/mcp/skillHub"),
  ]);
  const failed: string[] = [];
  const running = (await Promise.all(list.map(async (e) => {
    try {
      const bundle = await store.bundle(e.name);
      if (!bundle) throw new Error("its bundle is missing; install it again");
      const run = await startExtension(e, bundle);
      const mcp = await createMcpAdapter(fxClient(run.client), { serverName: e.name, prefix: extPrefix(e.name) });
      const label = e.manifest.noveo.displayName ?? e.name;
      await hub.attachSkills(`extension:${e.name}`, label, "extension", run.client).catch((err) => console.warn(`[ext] ${e.name}'s skills:`, (err as Error).message));
      return { e, run, mcp, label };
    } catch (err) {
      console.warn(`[ext] ${e.name} is unavailable:`, (err as Error).message);
      failed.push(e.manifest.noveo.displayName ?? e.name);
      return null;
    }
  }))).filter((r) => r !== null);
  return {
    tools: running.flatMap((r) => r.mcp.tools),
    instructions: running.filter((r) => r.mcp.instructions.trim()).map((r) => `${r.label} (tools ${extPrefix(r.e.name)}*):\n${r.mcp.instructions.trim().slice(0, 2000)}`).join("\n\n"),
    failed,
    close: async () => {
      for (const r of running) hub.detachSkills(`extension:${r.e.name}`);
      await Promise.all(running.map(async (r) => { await r.mcp.close().catch(() => {}); await r.run.close(); }));
    },
  };
}

/** Changes when the agent's set of extensions does (a new agent is made then). */
export async function extensionsSignature(): Promise<string> {
  const { extensionStore } = await import("./store");
  return JSON.stringify((await (await extensionStore()).list()).filter((e) => e.enabled).map((e) => [e.name, e.version, e.grant]));
}
