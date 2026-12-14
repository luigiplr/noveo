// Every file of the guides baked into the image (packages/guest/skills/<id>/…), bundled as lazy chunks
// so the in-tab skills server (src/mcp/skillsServer.ts) can serve a guide's references without
// Linux, and the Worker's public endpoint (worker/mcpSkills.ts) can serve them all. A file is
// fetched only when a guide is listed or read.
const FILES = import.meta.glob(["../../../packages/guest/skills/*/**", "!../../../packages/guest/skills/*/SKILL.md"], { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;
const MAIN = import.meta.glob("../../../packages/guest/skills/*/SKILL.md", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;

/** A built-in guide's files by path inside its folder ("SKILL.md", "references/command.md"). */
export async function builtinSkillFiles(id: string): Promise<Record<string, string>> {
  const prefix = `../../../packages/guest/skills/${id}/`;
  const entries = Object.entries({ ...MAIN, ...FILES }).filter(([p]) => p.startsWith(prefix));
  return Object.fromEntries(await Promise.all(entries.map(async ([p, load]) => [p.slice(prefix.length), await load()] as const)));
}

/** Every built-in guide in packages/guest/skills, by folder, with its files. */
export async function allBuiltinSkills(): Promise<Array<{ path: string; files: Record<string, string> }>> {
  const ids = Object.keys(MAIN).map((p) => p.split("/").at(-2)!);
  return Promise.all(ids.map(async (id) => ({ path: id, files: await builtinSkillFiles(id) })));
}
