// noveo-skills: Noveo's own guides (Settings → Skills: the built-in ones and the ones the
// person added) as an MCP server with the official skills extension (io.modelcontextprotocol/
// skills: skills/list, skills/get, skill:// resources). It lives in the page and is reached
// over the SDK's in-memory pair, like v0id-browser (./browserServer.ts). Connections and
// extensions that serve skills are read the same way (./skillHub.ts), so the agent has one
// path to every skill: an index line per skill that's on, and read_skill for the text.
//
// Only guides that are on are listed or read. A guide's files are hashed when it's listed, and
// its text is sent only when it's read.
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { builtinSkillFiles } from "@/skillFiles";
import { listSkills, NOVEO_SKILLS, onSkillsChange, skillsReady, userSkillFiles, type Skill } from "@/skillsCatalog";
import { attachSkills, servedSkills, type Served } from "./skillEntries";

const SKILLS_SERVER = "noveo-skills";

const filesOf = (s: Skill): Promise<Record<string, string> | null> =>
  s.builtIn ? builtinSkillFiles(s.id) : s.id.startsWith("user/") ? userSkillFiles(s.id.slice(5)) : Promise.resolve(null);

/** The guides that are on, with their entries (digests per file). Rebuilt when Settings changes. */
function catalog() {
  let built: Promise<Map<string, Served>> | null = null;
  onSkillsChange(() => { built = null; });
  return () => (built ??= (async () => {
    await skillsReady();
    const guides: Array<{ path: string; files: Record<string, string> }> = [];
    for (const s of listSkills()) {
      if (!s.enabled || !s.uri.startsWith(NOVEO_SKILLS)) continue;
      const files = await filesOf(s).catch((e: Error) => (console.warn(`[skills] ${s.id} can't be served:`, e.message), null));
      if (files) guides.push({ path: s.uri.slice(NOVEO_SKILLS.length, -"/SKILL.md".length), files });
    }
    return servedSkills(guides, NOVEO_SKILLS, (path, e) => console.warn(`[skills] ${path} can't be served:`, e.message));
  })());
}

function createSkillsServer(): McpServer {
  const server = new McpServer({ name: SKILLS_SERVER, title: "Noveo's guides", version: "1.0.0" });
  attachSkills(server, catalog(), NOVEO_SKILLS);
  return server;
}

/** The in-tab skills server and a client connected to it. */
export async function connectSkillsServer(): Promise<{ client: Client; close(): Promise<void> }> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createSkillsServer();
  const client = new Client({ name: "noveo", version: "1.0.0" });
  await server.connect(serverSide);
  await client.connect(clientSide);
  return { client, close: async () => { await client.close(); await server.close(); } };
}
