// Skill files → MCP skills (the official skills extension, io.modelcontextprotocol/skills:
// skills/list, skills/get, skill:// resources). Shared by the in-tab server (./skillsServer.ts,
// built-in and added guides) and the Worker's public endpoint (worker/mcpSkills.ts, built-in
// guides only). Package imports only, so the Worker and node:test load it as it is.
import type { McpServer } from "@modelcontextprotocol/server";
import { skillEntry, SkillsExtension, type Skill as McpSkill, type SkillSource } from "@modelcontextprotocol/server/ext/skills";
import { parseDocument } from "yaml";

/** Lowercase letters, digits and single hyphens: the skills extension's rule for a name. */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A guide's files as served from `folder`. The extension wants the frontmatter's name to be the
 * folder's; an added guide's folder is the slug of its name, so a name like "My Guide" is served
 * as "my-guide" (the frontmatter line only; the files themselves are untouched).
 */
function servedFiles(folder: string, files: Record<string, string>): Record<string, string> | null {
  const main = files["SKILL.md"];
  if (!main) return null;
  const m = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$)[\s\S]*)$/.exec(main);
  if (!m) return null;
  const doc = parseDocument(m[2]!);
  if (doc.get("name") === folder) return files;
  if (!NAME.test(folder)) return null;
  doc.set("name", folder);
  return { ...files, "SKILL.md": m[1] + doc.toString().replace(/\n$/, "") + m[3] };
}

export type Served = { entry: McpSkill; files: Record<string, string> };

/**
 * Entries (with a digest per file) for guides at `path` under `baseUri`, keyed by their SKILL.md
 * URI. A guide that can't be served is skipped and reported.
 */
export async function servedSkills(
  guides: Iterable<{ path: string; files: Record<string, string> }>,
  baseUri: string,
  onSkip: (path: string, error: Error) => void,
): Promise<Map<string, Served>> {
  const out = new Map<string, Served>();
  for (const g of guides) {
    try {
      const files = servedFiles(g.path.split("/").at(-1)!, g.files);
      if (!files) continue;
      const entry = await skillEntry(g.path, files, { baseUri });
      out.set(entry.uri, { entry, files });
    } catch (e) {
      onSkip(g.path, e as Error);
    }
  }
  return out;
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

/** Serves `served` on `server` with the skills extension. */
export function attachSkills(server: McpServer, served: () => Promise<Map<string, Served>>, baseUri: string): void {
  new SkillsExtension({ source: sourceFor(served), baseUri, onWarning: (w) => console.warn("[skills]", w.path, w.message) }).attach(server);
}
