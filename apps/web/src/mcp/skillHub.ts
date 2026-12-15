// Every skill the agent can read, from every MCP server that serves the skills extension
// (io.modelcontextprotocol/skills): Noveo's own guides (./skillsServer.ts, in the page), the
// person's connections (./userServers.ts) and installed extensions (src/plugins/). Each server's
// skills are listed with the SDK's SkillsClient, shown in Settings → Skills under their source
// (setRemoteSkills), and read on demand by read_skill, every file checked against the digest
// its server listed. Turning one off in Settings hides it from the index and from read_skill.
import type { Client } from "@modelcontextprotocol/client";
import type { Skill as McpSkill, SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { listSkills, NOVEO_SKILLS, setRemoteSkills, skillsReady } from "@/skillsCatalog";

type Source = {
  key: string;
  label: string;
  via: "noveo" | "connection" | "extension";
  /** A connected client, or null once its owner closed it (reopened on the next read). */
  client: Client | null;
  open?: () => Promise<Client>;
  skills: McpSkill[];
  reader?: SkillsClient;
};

const sources = new Map<string, Source>();
const NOVEO = "noveo";

async function skillsClient(client: Client): Promise<SkillsClient> {
  const { SkillsClient } = await import("@modelcontextprotocol/client/ext/skills");
  return new SkillsClient(client, { skipInvalid: true });
}

/**
 * Lists a connected server's skills (nothing happens for a server without the extension).
 * `open` reconnects it later, for a read after its owner closed `client`.
 */
export async function attachSkills(key: string, label: string, via: "connection" | "extension", client: Client, open?: () => Promise<Client>): Promise<number> {
  const reader = await skillsClient(client);
  if (!reader.supported) {
    if (sources.delete(key)) setRemoteSkills({ kind: "mcp", label, via, key }, []);
    return 0;
  }
  const { skills, invalid } = await reader.list();
  if (invalid.length) console.warn(`[skills] ${label} listed ${invalid.length} skill(s) that don't check out; they're left out.`);
  sources.set(key, { key, label, via, client, open, skills, reader });
  setRemoteSkills({ kind: "mcp", label, via, key }, skills.map((s) => ({
    uri: s.uri,
    name: String(s.frontmatter.name),
    description: String(s.frontmatter.description),
    license: typeof s.frontmatter.license === "string" ? s.frontmatter.license : undefined,
  })));
  return skills.length;
}

/** The server's client is closing: its skills stay listed, and a read reconnects. */
export function detachSkills(key: string) {
  const s = sources.get(key);
  if (s) { s.client = null; s.reader = undefined; }
}

/** The server is gone (removed, uninstalled, turned off): so are its skills. */
export function forgetSkills(key: string) {
  const s = sources.get(key);
  if (!s) return;
  sources.delete(key);
  if (s.via !== "noveo") setRemoteSkills({ kind: "mcp", label: s.label, via: s.via, key }, []);
}

let noveo: Promise<Source> | null = null;
function noveoSource(): Promise<Source> {
  return (noveo ??= (async () => {
    const { connectSkillsServer } = await import("./skillsServer");
    const { client } = await connectSkillsServer();
    const src: Source = { key: NOVEO, label: "Noveo", via: "noveo", client, skills: [], reader: await skillsClient(client) };
    sources.set(NOVEO, src);
    return src;
  })());
}

async function readerOf(s: Source): Promise<SkillsClient> {
  if (s.reader) return s.reader;
  if (!s.client) {
    if (!s.open) throw new Error(`${s.label} isn't connected.`);
    s.client = await s.open();
  }
  return (s.reader = await skillsClient(s.client));
}

/**
 * A skill's file as text: its SKILL.md, or `file` relative to the skill's folder. Refuses a
 * skill that is off or unknown. Every file is checked against its listed digest.
 */
export async function readSkill(uri: string, file?: string): Promise<string> {
  await skillsReady();
  const listed = listSkills().find((s) => s.uri === uri);
  if (!listed) throw new Error(`There's no skill at ${uri}. The guides index lists the ones there are.`);
  if (!listed.enabled) throw new Error(`${listed.name} is turned off in Settings, so don't use it.`);
  const src = uri.startsWith(NOVEO_SKILLS) ? await noveoSource() : listed.source.kind === "mcp" ? sources.get(listed.source.key) : undefined;
  if (!src) throw new Error(`${listed.name}'s server isn't connected.`);
  const reader = await readerOf(src);
  // Noveo's own catalog changes with Settings, so its entry is asked for each time.
  const entry = src.via === "noveo" ? (await reader.get(uri)).skill : src.skills.find((s) => s.uri === uri) ?? (await reader.get(uri)).skill;
  const got = await reader.read(entry, file);
  if (got.text !== undefined) return got.text;
  return `${file ?? "SKILL.md"} is a binary file (${got.bytes.length} bytes, ${got.mimeType ?? "unknown type"}).`;
}
