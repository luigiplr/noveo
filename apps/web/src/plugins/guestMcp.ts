// Plugin extensions for the harnesses in Linux, not only Noveo's own agent: each extension that is
// on is one of noveo-mcp's servers (src/mcp/guestBridge.ts), opened in its sandbox (./host.ts
// openSandbox) and reached over postMessage. The server runs in the browser at full speed, its
// WebAssembly compiled by the browser rather than under emulation in Linux, and with exactly the
// grant the person gave it, as with Noveo's agent.
import { bridgeName, type BridgeServer } from "@/mcp/guestBridge";
import { isCompatible } from "./manifest";

/** A plugin's server name: its npm name without the scope or a noveo- prefix ("noveo-sculta" → "sculta"). */
const serverName = (pkgName: string) =>
  bridgeName(pkgName.replace(/^@[^/]+\//, "").replace(/^noveo-/, ""), "ext");

/** Every extension that is on, as a bridge server (a plugin's later entries get "-<file>"). */
export async function pluginServers(): Promise<BridgeServer[]> {
  const { pluginStore } = await import("./store");
  const store = await pluginStore();
  const out: BridgeServer[] = [];
  for (const pkg of await store.list()) {
    if (!pkg.enabled || !isCompatible(pkg.manifest)) continue;
    // Only the extension parts the person left on (./parts selectParts).
    const entries = Object.entries(await store.bundles(pkg.id));
    entries.forEach(([entry, bundle], i) => {
      const file = entry.split("/").at(-1)!.replace(/\.m?js$/, "");
      out.push({
        name: i ? `${serverName(pkg.name)}-${bridgeName(file)}` : serverName(pkg.name),
        label: pkg.manifest.noveo.displayName ?? pkg.name,
        aliases: [pkg.name],
        async open() {
          const [{ openSandbox }, { PostMessageTransport }] = await Promise.all([import("./host"), import("@modelcontextprotocol/ext-apps/app-bridge")]);
          const box = await openSandbox(pkg, entry, bundle, await store.assets(pkg.id, entry));
          return { transport: new PostMessageTransport(box.win, box.win), close: () => box.close() };
        },
      });
    });
  }
  return out;
}
