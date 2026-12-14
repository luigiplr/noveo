// search_code: the app's code by content or file name, as `file:line: text`. Cheaper than
// reading files to find something, and tidier than grep through `run`: node_modules, build
// output, .git and the secrets file (.env*.local) are left out, and the output is capped.
// busybox has find and grep (no ripgrep on the disk), so it's those, in one command.
import { exec } from "@/linux";
import type { HostTool } from "./types";

const SKIP_DIRS = ["node_modules", ".next", ".git", "dist", "build", ".turbo", ".vercel", "coverage", "out"];
const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/** A glob as find's test: -name for a bare one (`*.tsx`), -path for one with a folder (`app/**\/page.tsx`). */
function globTest(glob: string): string {
  const g = glob.replace(/^\.?\//, "");
  return g.includes("/") ? `-path ${q(`./${g.replace(/\*\*\/?/g, "*")}`)}` : `-name ${q(g)}`;
}

function searchCommand(a: { pattern?: string; glob?: string; path?: string; regex?: boolean; case_sensitive?: boolean; max_results?: number }): string {
  const max = Math.min(Math.max(a.max_results ?? 80, 1), 400);
  const root = a.path ? `./${a.path.replace(/^\.?\/+/, "").replace(/\/+$/, "")}` : ".";
  if (root.split("/").includes("..")) throw new Error("path stays inside the app");
  const prune = SKIP_DIRS.map((d) => `-name ${d}`).join(" -o ");
  const files = (print: string) => `find ${q(root)} \\( ${prune} \\) -prune -o -type f ! -name '.env*' ${a.glob ? globTest(a.glob) : ""} -size -1000k ${print}`;
  if (!a.pattern) return `${files("-print")} | sed 's#^\\./##' | head -n ${max + 1}`;
  const flags = ["-n", "-H", "-I", a.regex ? "-E" : "-F", a.case_sensitive ? "" : "-i"].filter(Boolean).join(" ");
  // Long lines (minified code) are cut so one match can't fill the reply.
  return `${files("-print0")} | xargs -0 grep ${flags} -e ${q(a.pattern)} 2>/dev/null | sed 's#^\\./##' | cut -c1-240 | head -n ${max + 1}`;
}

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
