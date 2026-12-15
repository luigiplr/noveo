// Brings installed packages' non-extension parts into the app, and keeps them in step with the
// store: their skills join Settings → Skills and the guides index (./packageSkills.ts), and their
// prompts join the composer's slash menu (./prompts.ts), and Linux gets noveo-mcp for their
// extensions (./guestMcp.ts). Templates and themes are read when the
// UI asks (./templates.ts, ./themes.ts), so they need nothing here. Extensions start with the
// agent (./agentTools.ts).
//
// src/skillsCatalog.ts starts this once, so the first agent's guides already list package skills.
import { activePackages } from "./active";
import { syncPackageSkills } from "./packageSkills";
import { syncPromptCommands } from "./prompts";

let started: Promise<void> | null = null;
let queue: Promise<void> = Promise.resolve();

async function sync() {
  const { extensionStore } = await import("./store");
  const store = await extensionStore();
  const list = await activePackages(store);
  await Promise.all([
    syncPackageSkills(list).catch((e) => console.warn("[packages] skills:", e)),
    syncPromptCommands().catch((e) => console.warn("[packages] prompts:", e)),
    // noveo-mcp in Linux once there's an extension to reach (./guestMcp.ts); CLIs started later add it too.
    list.some((a) => a.parts.extensions.length) && (await import("@/linux")).linuxBooted()
      ? import("./guestMcp").then((m) => m.addGuestMcp()).catch((e) => console.warn("[packages] noveo-mcp:", e))
      : null,
  ]);
}

/** Starts once; later calls wait for the first sync. Changes to the store sync again, one at a time. */
export function activatePackages(): Promise<void> {
  return (started ??= (async () => {
    const { extensionStore } = await import("./store");
    (await extensionStore()).subscribe(() => { queue = queue.then(sync, sync); });
    queue = queue.then(sync);
    await queue;
  })());
}
