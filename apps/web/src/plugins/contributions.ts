// What installed, enabled plugins add to Noveo's own surfaces, from their manifests'
// `contributes`: project kinds (New project) and deploy targets (Publish) register in the same
// registries as the built-ins (src/kinds.ts, src/deploy/targets.ts) under the plugin's name,
// model providers join Settings → AI providers (./providers.ts), and all come out again when the
// plugin is turned off or removed. Panes are listed for the right-hand pane (pluginPanes). Each
// one runs its tool in the plugin's sandbox when it's used, never before.
import { isCompatible, type Manifest } from "./manifest";
import { selectParts } from "./parts";
import type { InstalledPlugin } from "./store";

/** A package's display name. */
const pkgLabel = (e: Pick<InstalledPlugin, "name" | "manifest">) => e.manifest.noveo.displayName ?? e.name.replace(/^@[^/]+\//, "");

/** On, runnable here, and with at least one of its extensions left on. */
const runs = (e: InstalledPlugin) => e.enabled && isCompatible(e.manifest) && selectParts(e.parts, e.filter).tools.length > 0;

/**
 * Starts the package's extensions that are on, calls `tool` on the one that has it, and stops
 * them again. Returns the tool's structured result, or its text parsed as JSON when it is.
 */
export async function runPluginTool(pkgId: string, tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const [{ pluginStore }, { startTools }] = await Promise.all([import("./store"), import("./host")]);
  const store = await pluginStore();
  const e = await store.get(pkgId);
  if (!e || !runs(e)) throw new Error(`${pkgId} isn't installed or is turned off.`);
  for (const [entry, bundle] of Object.entries(await store.bundles(e.id))) {
    const run = await startTools(e, entry, bundle, await store.assets(e.id, entry));
    try {
      const { tools } = await run.client.listTools();
      if (!tools.some((t) => t.name === tool)) continue;
      const r = await run.client.callTool({ name: tool, arguments: args }, signal ? { signal } : undefined);
      const text = (r.content as Array<{ type: string; text?: string }> | undefined)?.find((c) => c.type === "text")?.text ?? "";
      if (r.isError) throw new Error(text || `${pkgLabel(e)} couldn't finish.`);
      if (r.structuredContent) return r.structuredContent as Record<string, unknown>;
      try { return JSON.parse(text) as Record<string, unknown>; } catch { return { text }; }
    } finally {
      await run.close();
    }
  }
  throw new Error(`${pkgLabel(e)} has no ${tool} tool.`);
}

/** Which package and tool start a project of an extension's kind, by kind and start id. */
const kindStarts = new Map<string, { pkg: string; tools: Record<string, string | undefined> }>();
export const extensionStart = (kind: string, start: string) => {
  const k = kindStarts.get(kind);
  return k ? { pkg: k.pkg, tool: k.tools[start] } : null;
};

let applied = new Set<string>();
let providersOff: Array<() => void> = [];

async function apply(list: InstalledPlugin[]) {
  const [{ projectKinds }, { deployTargets }, { registerProvider }] = await Promise.all([import("@/kinds"), import("@/deploy/targets"), import("./providers")]);
  for (const name of applied) { projectKinds.unregisterFrom(name); deployTargets.unregisterFrom(name); }
  applied = new Set();
  kindStarts.clear();
  for (const off of providersOff) off();
  providersOff = [];
  // Model providers run no plugin code, so they need no tools: only the plugin on and runnable here.
  for (const e of list.filter((x) => x.enabled && isCompatible(x.manifest))) {
    for (const p of e.manifest.contributes.providers) {
      try { providersOff.push(await registerProvider(e.name, pkgLabel(e), p)); }
      catch (err) { console.warn(`[plugins] ${e.name}'s model provider ${p.id}:`, (err as Error).message); }
    }
  }
  for (const e of list.filter(runs)) {
    const c: Manifest["contributes"] = e.manifest.contributes;
    const origin = { kind: "extension" as const, pkg: e.name };
    applied.add(e.name);
    const add = (fn: () => void, what: string) => { try { fn(); } catch (err) { console.warn(`[ext] ${e.name}'s ${what}:`, (err as Error).message); } };
    for (const k of c.kinds) {
      add(() => projectKinds.register({ id: k.id, label: k.label, hint: k.hint, starts: k.starts.map(({ id, label, hint, cta }) => ({ id, label, hint, cta })) }, origin), `project type ${k.id}`);
      kindStarts.set(k.id, { pkg: e.id, tools: Object.fromEntries(k.starts.map((s) => [s.id, s.tool])) });
    }
    for (const t of c.deployTargets) {
      add(() => deployTargets.register({
        id: t.id, label: t.label, blurb: t.blurb, host: t.host, nameMax: t.nameMax,
        // The extension signs in on its own (it asks for a key with secrets:request), so Publish
        // has no token of ours to ask for. No logo: the dialog shows its initial.
        needsAccount: false, logo: "",
        hostname: (name) => name,
        async deploy(ctx) {
          ctx.log(`Handing the project to ${pkgLabel(e)}`, "step");
          const r = await runPluginTool(e.id, t.tool, { name: ctx.name, projectName: ctx.projectName }, ctx.signal);
          const url = typeof r.url === "string" ? r.url : "";
          if (!/^https?:\/\//.test(url) && t.host) throw new Error(`${pkgLabel(e)} didn't say where the app is.`);
          return { url: url || ctx.name, ...(typeof r.dashboard === "string" ? { dashboard: r.dashboard } : {}) };
        },
      }, origin), `deploy target ${t.id}`);
    }
  }
}

let started = false;
/** Keeps the registries in step with the installed packages, from now on. */
export function syncContributions() {
  if (started) return;
  started = true;
  void (async () => {
    const { pluginStore } = await import("./store");
    const store = await pluginStore();
    const run = async () => apply(await store.list()).catch((e) => console.warn("[ext] contributions:", (e as Error).message));
    store.subscribe(() => void run());
    await run();
  })();
}

/** The panes enabled packages contribute, each a tab beside Preview, Terminal and Editor. */
export type PluginPane = { key: `ext:${string}`; title: string; resource: string; pkg: string; pkgLabel: string };

export function pluginPanes(list: InstalledPlugin[] | null): PluginPane[] {
  return (list ?? []).filter(runs).flatMap((e) =>
    e.manifest.contributes.panes.map((p) => ({ key: `ext:${e.id}#${p.id}` as const, title: p.title, resource: p.resource, pkg: e.id, pkgLabel: pkgLabel(e) })));
}
