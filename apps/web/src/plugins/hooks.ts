// Hooks: what plugins with the hooks permission are told, and how they can step in. A manifest's
// contributes.hooks names an event and a tool on the plugin's server; Noveo calls that tool with
// { event, ...payload } on the plugin's running server (./runtime.ts).
//
//   tool:before   { tool, args }                  may answer { block: "why" } or { args: {...} }
//   tool:after    { tool, args, result }          may answer { note: "..." }, added to what the agent sees
//   turn:end      { projectId }                   told only
//   file:saved    { path }                        told only: the person saved it in the editor
//                                                 (the agent's writes are its tool calls)
//   project:open  { projectId }                   told only
//   preview:load  { route }                       told only
//
// Tool hooks are for Noveo's own agent (fx). A hook that fails or takes too long is skipped, so a
// plugin can never stall a turn. Which plugins hook what is kept in step with the store, so a turn
// with no hooks installed pays nothing per tool call.
import type { HookEvent } from "./manifest";
import type { InstalledPlugin } from "./store";

type Hook = { pkg: InstalledPlugin; tool: string; match: RegExp | null };

/** Hooks by event, from the plugins that are on and were granted the hooks permission. */
let hooks: Map<HookEvent, Hook[]> = new Map();
let started: Promise<void> | null = null;

async function refresh() {
  const [{ pluginStore }, { isCompatible }] = await Promise.all([import("./store"), import("./manifest")]);
  const store = await pluginStore();
  const next = new Map<HookEvent, Hook[]>();
  for (const pkg of await store.list()) {
    if (!pkg.enabled || !isCompatible(pkg.manifest) || !pkg.grant.permissions.includes("hooks") || !store.activeParts(pkg).tools.length) continue;
    for (const h of pkg.manifest.contributes.hooks) {
      const list = next.get(h.event) ?? [];
      list.push({ pkg, tool: h.tool, match: h.match ? new RegExp(h.match) : null });
      next.set(h.event, list);
    }
  }
  hooks = next;
}

/** Starts following the store; later calls wait for the first read. */
export function watchHooks(): Promise<void> {
  return (started ??= (async () => {
    const { pluginStore } = await import("./store");
    (await pluginStore()).subscribe(() => void refresh().catch((e) => console.warn("[plugins] hooks:", e)));
    await refresh();
  })());
}

const LIMIT_MS: Record<HookEvent, number> = { "tool:before": 3000, "tool:after": 5000, "turn:end": 10_000, "file:saved": 10_000, "project:open": 10_000, "preview:load": 10_000 };

const label = (p: InstalledPlugin) => p.manifest.noveo.displayName ?? p.name.replace(/^@[^/]+\//, "");

/** Tells every plugin hooked to `event`; returns each one's answer (skipping any that failed or took too long). */
async function emitHook(event: HookEvent, payload: Record<string, unknown>, toolName?: string): Promise<Array<{ plugin: string; answer: Record<string, unknown> }>> {
  await watchHooks().catch(() => {});
  const list = (hooks.get(event) ?? []).filter((h) => !toolName || !h.match || h.match.test(toolName));
  if (!list.length) return [];
  const { serverWithTool, answerOf } = await import("./runtime");
  const out = await Promise.all(list.map(async (h) => {
    const signal = AbortSignal.timeout(LIMIT_MS[event]);
    try {
      const run = await serverWithTool(h.pkg, h.tool);
      if (!run) return null;
      const r = await run.client.callTool({ name: h.tool, arguments: { event, ...payload } }, { signal });
      return r.isError ? null : { plugin: label(h.pkg), answer: answerOf(r) };
    } catch (e) {
      console.warn(`[plugins] ${label(h.pkg)}'s ${event} hook:`, (e as Error).message);
      return null;
    }
  }));
  return out.filter((x) => x !== null);
}

/** Tells plugins about something that happened; nothing waits for it. */
export const notifyHook = (event: Exclude<HookEvent, "tool:before" | "tool:after">, payload: Record<string, unknown>) =>
  void emitHook(event, payload).catch(() => {});

/** The text of a tool's result, for tool:after (capped: a hook needs the gist, not a whole file). */
function textOf(r: unknown): string {
  const t = typeof r === "string" ? r : r && typeof r === "object" && typeof (r as { text?: unknown }).text === "string" ? (r as { text: string }).text : JSON.stringify(r ?? null);
  return t.length > 20_000 ? `${t.slice(0, 20_000)}…` : t;
}

/** The result with the hooks' notes after it. */
function withNotes(r: unknown, notes: string[]): unknown {
  if (!notes.length) return r;
  const add = `\n\n${notes.join("\n")}`;
  if (typeof r === "string") return r + add;
  if (r && typeof r === "object" && typeof (r as { text?: unknown }).text === "string") return { ...r, text: (r as { text: string }).text + add };
  return r;
}

/**
 * The agent's tool with plugins' tool:before and tool:after hooks around it (src/agent.ts wraps
 * each tool once). With no tool hooks installed it calls straight through.
 */
export function withPluginHooks<T extends { name: string; execute(input: unknown, ctx: unknown): unknown }>(tool: T): T {
  return {
    ...tool,
    async execute(input: unknown, ctx: unknown) {
      await watchHooks().catch(() => {});
      if (!hooks.has("tool:before") && !hooks.has("tool:after")) return tool.execute(input, ctx);
      let args = input;
      for (const { plugin, answer } of await emitHook("tool:before", { tool: tool.name, args }, tool.name)) {
        if (typeof answer.block === "string" && answer.block.trim()) throw new Error(`${plugin} stopped this: ${answer.block.trim()}`);
        if (answer.args && typeof answer.args === "object" && !Array.isArray(answer.args)) args = answer.args;
      }
      const result = await tool.execute(args, ctx);
      const notes = (await emitHook("tool:after", { tool: tool.name, args, result: textOf(result) }, tool.name))
        .flatMap(({ plugin, answer }) => (typeof answer.note === "string" && answer.note.trim() ? [`[${plugin}] ${answer.note.trim().slice(0, 4000)}`] : []));
      return withNotes(result, notes);
    },
  };
}
