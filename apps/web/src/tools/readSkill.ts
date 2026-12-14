// read_skill: the text of a guide from the agent's index (src/skillsCatalog.ts guidesPrompt),
// Noveo's own or one a connection or extension serves, through src/mcp/skillHub.ts.
import type { HostTool } from "./types";

export const readSkillTool: HostTool = {
  name: "read_skill",
  description: "Reads a guide from the guides index: its SKILL.md by uri, or one of its files by path relative to that SKILL.md (e.g. references/command.md).",
  idempotent: true,
  inputSchema: {
    type: "object",
    properties: {
      uri: { type: "string", description: "The skill's uri from the index, ending in /SKILL.md." },
      file: { type: "string", description: "A file of the skill, relative to its folder. Default: SKILL.md." },
    },
    required: ["uri"],
  },
  async execute({ uri, file }: { uri: string; file?: string }) {
    const { readSkill } = await import("@/mcp/skillHub");
    return readSkill(String(uri ?? "").trim(), file?.trim() || undefined);
  },
};
