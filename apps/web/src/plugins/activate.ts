// Brings installed packages' non-extension parts into the app, and keeps them in step with the
// store: their skills join Settings → Skills and the guides index (./pluginSkills.ts), and their
// prompts join the composer's slash menu (./prompts.ts), and Linux gets noveo-mcp for their
// extensions (./guestMcp.ts, src/mcp/guestBridge.ts). Templates and themes are read when the
// UI asks (./templates.ts, ./themes.ts), so they need nothing here. Extensions start with the
// agent (./agentTools.ts).
//
// src/skillsCatalog.ts starts this once, so the first agent's guides already list package skills.
import { activePlugins } from "./active";
import { syncPluginSkills } from "./pluginSkills";
import { syncPromptCommands } from "./prompts";

let started: Promise<void> | null = null;
let queue: Promise<void> = Promise.resolve();

async function sync() {
  const { pluginStore } = await import("./store");
  const store = await pluginStore();
  const list = await activePlugins(store);
  await Promise.all([
    syncPluginSkills(list).catch((e) => console.warn("[packages] skills:", e)),
    syncPromptCommands().catch((e) => console.warn("[packages] prompts:", e)),
    // noveo-mcp in Linux once there's an extension to reach (src/mcp/guestBridge.ts); boot adds it too.
    list.some((a) => a.parts.tools.length) && (await import("@/linux")).linuxBooted()
      ? import("@/mcp/guestBridge").then((m) => m.addGuestMcp()).catch((e) => console.warn("[packages] noveo-mcp:", e))
      : null,
  ]);
}

/** Starts once; later calls wait for the first sync. Changes to the store sync again, one at a time. */
export function activatePlugins(): Promise<void> {
  return (started ??= (async () => {
    // Plugins' hooks hear of events from the start, not only once an agent is made (./hooks.ts).
    void import("./hooks").then((h) => h.watchHooks()).catch((e) => console.warn("[plugins] hooks:", e));
    const { pluginStore } = await import("./store");
    (await pluginStore()).subscribe(() => { queue = queue.then(sync, sync); });
    queue = queue.then(sync);
    await queue;
  })());
}
