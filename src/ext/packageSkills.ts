// Installed packages' skills, served the way Noveo's own guides are (src/mcp/skillsServer.ts):
// an MCP server in the page with the skills extension, one per package, built from the files
// that were verified at install (./store.ts) and never fetched again. src/mcp/skillHub.ts lists
// each with the SDK's SkillsClient, so they show in Settings → Skills under the package (where
// they're turned on and off), join the guides index, and read_skill checks every file against
// its digest. Only the skill folders the person left on in the package's parts are served.
//
// A skill folder follows Agent Skills: SKILL.md with a name that matches the folder's own name.
// One whose name doesn't is skipped with a warning, as the SDK does.
import type { Client } from "@modelcontextprotocol/client";
import type { ActivePackage } from "./active";
import { filesUnder, slugOf } from "./partFiles";

/** The base of a package's skill URIs: skill://package/<package slug>/<skill>/SKILL.md. */
export const packageSkillPrefix = (name: string) => `package/${slugOf(name) || "package"}`;

/** A package's skill files, laid out as the SDK's catalog reads them: <skill folder name>/<path>. */
export function skillFilesOf(a: ActivePackage): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const folder of a.parts.skills) {
    const name = folder.split("/").at(-1)!;
    if (used.has(name)) { console.warn(`[skills] ${a.pkg.name} has two skills called ${name}; the second is left out.`); continue; }
    const files = filesUnder(a.files, folder);
    if (!files["SKILL.md"]) continue;
    used.add(name);
    for (const [p, bytes] of Object.entries(files)) out[`${name}/${p}`] = bytes;
  }
  return out;
}

/** One package's skills as an in-page MCP server, and a client connected to it. Null when it has none. */
export async function connectPackageSkills(a: ActivePackage): Promise<{ client: Client; close(): Promise<void> } | null> {
  const files = skillFilesOf(a);
  if (!Object.keys(files).length) return null;
  const [{ InMemoryTransport, McpServer }, { SkillsExtension, memorySkillFiles }, { Client }] = await Promise.all([
    import("@modelcontextprotocol/server"), import("@modelcontextprotocol/server/ext/skills"), import("@modelcontextprotocol/client"),
  ]);
  const catalog = await SkillsExtension.load(memorySkillFiles(files), {
    prefix: packageSkillPrefix(a.pkg.name),
    pageSize: Infinity,
    onWarning: (w) => console.warn(`[skills] ${a.pkg.name}:`, w.path, w.message),
  });
  if (!catalog.entries.length) return null;
  const server = new McpServer({ name: `${a.pkg.name} skills`, version: a.pkg.version });
  catalog.attach(server);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "noveo", version: "1.0.0" });
  await server.connect(serverSide);
  await client.connect(clientSide);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

type Served = { signature: string; close(): Promise<void> };
const served = new Map<string, Served>();
const keyOf = (id: string) => `package:${id}`;

/**
 * Serves the skills of the packages that are on, and stops serving the rest. A package whose
 * pin and parts haven't changed keeps its server.
 */
export async function syncPackageSkills(list: ActivePackage[]): Promise<void> {
  const hub = await import("@/mcp/skillHub");
  const want = new Map(list.map((a) => [keyOf(a.pkg.id), a]));
  for (const [key, s] of served) {
    const a = want.get(key);
    if (a && s.signature === signatureOf(a)) continue;
    served.delete(key);
    hub.forgetSkills(key);
    await s.close().catch(() => {});
  }
  for (const [key, a] of want) {
    if (served.has(key)) continue;
    try {
      const conn = await connectPackageSkills(a);
      if (!conn) continue;
      served.set(key, { signature: signatureOf(a), close: conn.close });
      await hub.attachSkills(key, a.label, "extension", conn.client);
    } catch (e) {
      console.warn(`[skills] ${a.pkg.name}'s skills can't be served:`, (e as Error).message);
    }
  }
}

const signatureOf = (a: ActivePackage) => JSON.stringify([a.pkg.source, a.parts.skills]);
