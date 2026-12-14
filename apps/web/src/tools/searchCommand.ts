// search_code's command (search.ts): find with node_modules, build output, .git and .env* left
// out, then grep. No imports, so scripts/agent-tools.test.mjs runs the command it builds.
const SKIP_DIRS = ["node_modules", ".next", ".git", "dist", "build", ".turbo", ".vercel", "coverage", "out"];
const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/** A glob as find's test: -name for a bare one (`*.tsx`), -path for one with a folder (`app/**\/page.tsx`). */
function globTest(glob: string): string {
  const g = glob.replace(/^\.?\//, "");
  return g.includes("/") ? `-path ${q(`./${g.replace(/\*\*\/?/g, "*")}`)}` : `-name ${q(g)}`;
}

/** search_code's arguments as one shell command for the guest (busybox find, xargs, grep). */
export function searchCommand(a: { pattern?: string; glob?: string; path?: string; regex?: boolean; case_sensitive?: boolean; max_results?: number }): string {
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
