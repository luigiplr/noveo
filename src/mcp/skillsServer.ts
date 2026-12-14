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
import { skillEntry, SkillsExtension, type Skill as McpSkill, type SkillSource } from "@modelcontextprotocol/server/ext/skills";
import { Client } from "@modelcontextprotocol/client";
import { parseDocument } from "yaml";
import { builtinSkillFiles } from "@/skillFiles";
import { listSkills, NOVEO_SKILLS, onSkillsChange, skillsReady, userSkillFiles, type Skill } from "@/skillsCatalog";

export const SKILLS_SERVER = "noveo-skills";

/** Lowercase letters, digits and single hyphens: the skills extension's rule for a name. */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A guide's files as served. The extension wants the frontmatter's name to be the folder's; an
 * added guide's folder is the slug of its name, so a name like "My Guide" is served as
 * "my-guide" (the frontmatter line only; the person's own copy is untouched).
 */
async function filesOf(s: Skill): Promise<Record<string, string> | null> {
  const files = s.builtIn ? await builtinSkillFiles(s.id) : s.id.startsWith("user/") ? await userSkillFiles(s.id.slice(5)) : null;
  if (!files?.["SKILL.md"]) return null;
  const folder = s.uri.slice(0, -"/SKILL.md".length).split("/").at(-1)!;
  const main = files["SKILL.md"];
  const m = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$)[\s\S]*)$/.exec(main);
  if (!m) return null;
  const doc = parseDocument(m[2]);
  if (doc.get("name") === folder) return files;
  if (!NAME.test(folder)) return null;
  doc.set("name", folder);
  return { ...files, "SKILL.md": m[1] + doc.toString().replace(/\n$/, "") + m[3] };
}

type Served = { entry: McpSkill; files: Record<string, string> };

/** The guides that are on, with their entries (digests per file). Rebuilt when Settings changes. */
function catalog() {
  let built: Promise<Map<string, Served>> | null = null;
  onSkillsChange(() => { built = null; });
  return () => (built ??= (async () => {
    await skillsReady();
    const out = new Map<string, Served>();
    for (const s of listSkills()) {
      if (!s.enabled || !s.uri.startsWith(NOVEO_SKILLS)) continue;
      try {
        const files = await filesOf(s);
        if (!files) continue;
        const path = s.uri.slice(NOVEO_SKILLS.length, -"/SKILL.md".length);
        out.set(s.uri, { entry: await skillEntry(path, files, { baseUri: NOVEO_SKILLS }), files });
      } catch (e) {
        console.warn(`[skills] ${s.id} can't be served:`, (e as Error).message);
      }
    }
    return out;
  })());
}

function sourceFor(served: () => Promise<Map<string, Served>>): SkillSource {
  return {
    async list() {
      return { skills: [...(await served()).values()].map((s) => s.entry) };
    },
    async get(uri) {
      return (await served()).get(uri)?.entry;
    },
    async read(uri) {
      for (const s of (await served()).values()) {
        const root = s.entry.uri.slice(0, -"SKILL.md".length);
        if (!uri.startsWith(root)) continue;
        const text = s.files[decodeURIComponent(uri.slice(root.length))];
        return text === undefined ? undefined : { text, mimeType: uri.endsWith(".md") ? "text/markdown" : "text/plain" };
      }
      return undefined;
    },
  };
}

export function createSkillsServer(): McpServer {
  const server = new McpServer({ name: SKILLS_SERVER, title: "Noveo's guides", version: "1.0.0" });
  new SkillsExtension({ source: sourceFor(catalog()), baseUri: NOVEO_SKILLS, onWarning: (w) => console.warn("[skills]", w.path, w.message) }).attach(server);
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
