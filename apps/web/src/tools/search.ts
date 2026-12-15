// search_code: the app's code by content or file name, as `file:line: text`. Cheaper than
// reading files to find something, and tidier than grep through `run`: node_modules, build
// output, .git and the secrets file (.env*.local) are left out, and the output is capped.
// One command: ripgrep where the disk has it, else busybox find and grep (searchCommand.ts).
import { exec } from "@/linux";
import { searchCommand } from "./searchCommand";
import type { HostTool } from "./types";

export const searchCodeTool: HostTool = {
  name: "search_code",
  description:
    "Searches the app's files: with pattern, the lines that contain it (`file:line: text`, case-insensitive plain text unless regex/case_sensitive); without, the file names matching glob. Leaves out node_modules, .next, .git and build output. Use it to find where something is before reading files.",
  idempotent: true,
  writes: false,
  inputSchema: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Text to find (a regular expression with regex: true)." },
      glob: { type: "string", description: "Only files matching this, e.g. \"*.tsx\" or \"app/**/page.tsx\"." },
      path: { type: "string", description: "A folder to search in, relative to the app. Default: the whole app." },
      regex: { type: "boolean", description: "pattern is an extended regular expression." },
      case_sensitive: { type: "boolean" },
      max_results: { type: "integer", minimum: 1, maximum: 400, description: "Default 80." },
    },
  },
  async execute(input, { signal }) {
    const a = input as Parameters<typeof searchCommand>[0];
    if (!a.pattern && !a.glob) throw new Error("pass pattern, glob or both");
    const max = Math.min(Math.max(a.max_results ?? 80, 1), 400);
    const r = await exec(searchCommand(a), 30_000, signal);
    const lines = r.output.split("\n").filter(Boolean);
    if (!lines.length) return a.pattern ? `No matches for ${JSON.stringify(a.pattern)}${a.glob ? ` in ${a.glob}` : ""}.` : `No files match ${a.glob}.`;
    const more = lines.length > max ? `\n… more than ${max}; narrow it with glob or path, or raise max_results.` : "";
    return lines.slice(0, max).join("\n") + more;
  },
};
