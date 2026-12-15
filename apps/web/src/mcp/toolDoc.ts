// How noveo-mcp (./guestBridge.ts) shows a server's tools to an agent with only a shell: one compact,
// complete page per server (its instructions, every tool's whole description, and its arguments as
// a short signature instead of raw JSON Schema), so one `noveo-mcp tools <server>` is enough to
// make a correct call. A failed call prints the tool's signature again, so the retry is right the
// first time. Import-free, for the tests.

type Schema = { type?: unknown; enum?: unknown; items?: unknown; description?: unknown; properties?: unknown; required?: unknown; default?: unknown };
export type ToolInfo = { name: string; description?: string; inputSchema?: unknown };

/** A JSON Schema type as a few characters: string, number, "a"|"b", string[], object. */
function typeOf(s: Schema): string {
  if (Array.isArray(s.enum)) return s.enum.slice(0, 8).map((v) => JSON.stringify(v)).join("|") + (s.enum.length > 8 ? "|…" : "");
  if (s.type === "array") return `${s.items && typeof s.items === "object" ? typeOf(s.items as Schema) : "any"}[]`;
  if (Array.isArray(s.type)) return s.type.join("|");
  return typeof s.type === "string" ? s.type : "any";
}

/** One tool's arguments, one per line: `  name: type (required) — what it is`. */
function argLines(schema: unknown): string[] {
  const s = (schema && typeof schema === "object" ? schema : {}) as Schema;
  const props = (s.properties && typeof s.properties === "object" ? s.properties : {}) as Record<string, Schema>;
  const required = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
  return Object.entries(props).map(([name, p]) => {
    const desc = typeof p.description === "string" ? ` — ${p.description.replace(/\s+/g, " ").trim().slice(0, 300)}` : "";
    const def = p.default !== undefined ? `, default ${JSON.stringify(p.default)}` : "";
    return `  ${name}: ${typeOf(p)}${required.has(name) ? " (required)" : def ? ` (optional${def})` : " (optional)"}${desc}`;
  });
}

/** One tool, whole. */
export function toolDoc(t: ToolInfo): string {
  const args = argLines(t.inputSchema);
  return [`## ${t.name}`, (t.description ?? "").trim(), args.length ? `args:\n${args.join("\n")}` : "args: none"].filter(Boolean).join("\n");
}

/** A server's page: its instructions, then every tool, and how to call one. */
export function serverDoc(server: string, instructions: string | undefined, tools: ToolInfo[]): string {
  return [
    instructions?.trim() ? `# ${server}\n${instructions.trim()}` : `# ${server}`,
    ...tools.map(toolDoc),
    `Call one: noveo-mcp call ${server} <tool> '<json args>' (or - to read them from stdin).`,
  ].join("\n\n");
}
