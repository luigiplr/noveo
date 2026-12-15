// Plugins' tool servers kept running for what happens outside the agent's own tool calls: hooks
// and events (./hooks.ts) and actions from the command menu (./actions.ts). Each server starts in
// its sandbox (./host.ts) the first time something needs it, and stays up until its plugin is
// turned off, updated, has its grant changed or is removed. The agent's tools run on servers of
// their own (./agentTools.ts), started and stopped with each agent.
import { isCompatible } from "./manifest";
import type { RunningTools } from "./host";
import type { InstalledPlugin } from "./store";

type Running = { key: string; run: Promise<RunningTools>; tools: Promise<Set<string>> };

/** One running server per plugin version, grant and entry. */
const running = new Map<string, Running>();
const keyOf = (p: InstalledPlugin, entry: string) => `${p.source}#${entry}#${JSON.stringify(p.grant)}`;
let watching = false;

/** Stops the servers whose plugin is gone, off, or no longer the version and grant they started with. */
async function prune() {
  const { pluginStore } = await import("./store");
  const store = await pluginStore();
  const live = new Set<string>();
  for (const p of await store.list()) {
    if (!p.enabled || !isCompatible(p.manifest)) continue;
    for (const entry of store.activeParts(p).tools) live.add(keyOf(p, entry));
  }
  for (const [key, r] of running) {
    if (live.has(key)) continue;
    running.delete(key);
    void r.run.then((x) => x.close()).catch(() => {});
  }
}

/** The plugin's running server for `entry`, started if it isn't. */
export async function serverFor(p: InstalledPlugin, entry: string): Promise<Running> {
  const { pluginStore } = await import("./store");
  const store = await pluginStore();
  if (!watching) { watching = true; store.subscribe(() => void prune()); }
  const key = keyOf(p, entry);
  let r = running.get(key);
  if (!r) {
    const run = (async () => {
      const [{ startTools }, bundles] = await Promise.all([import("./host"), store.bundles(p.id)]);
      const bundle = bundles[entry];
      if (!bundle) throw new Error(`${p.name} has no ${entry}.`);
      return startTools(p, entry, bundle, await store.assets(p.id, entry));
    })();
    const tools = run.then(async (x) => new Set((await x.client.listTools()).tools.map((t) => t.name)));
    r = { key, run, tools };
    running.set(key, r);
    // A server that fails to start is forgotten, so the next use tries again.
    run.catch(() => { if (running.get(key) === r) running.delete(key); });
  }
  return r;
}

/** The plugin's running server that has `tool`, or null. */
export async function serverWithTool(p: InstalledPlugin, tool: string): Promise<RunningTools | null> {
  const { pluginStore } = await import("./store");
  for (const entry of (await pluginStore()).activeParts(p).tools) {
    const r = await serverFor(p, entry);
    if ((await r.tools.catch(() => new Set<string>())).has(tool)) return r.run;
  }
  return null;
}

/** A tool's answer as an object: its structured content, its text as JSON, or { text }. */
export function answerOf(r: { content?: unknown; structuredContent?: unknown; isError?: unknown }): Record<string, unknown> {
  if (r.structuredContent && typeof r.structuredContent === "object") return r.structuredContent as Record<string, unknown>;
  const text = (r.content as Array<{ type: string; text?: string }> | undefined)?.find((c) => c.type === "text")?.text ?? "";
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* plain text */ }
  return { text };
}
