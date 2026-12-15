// search_code's command (search.ts): find with node_modules, build output, .git and .env* left
// out, then grep. ripgrep does the content search when the disk has it (scripts/bake-disk.mjs
// adds it; older disks don't), with the same excludes and the same `file:line:text` lines.
// No imports, so scripts/agent-tools.test.mjs runs the command it builds.
const SKIP_DIRS = ["node_modules", ".next", ".git", "dist", "build", ".turbo", ".vercel", "coverage", "out"];
const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/** A glob as find's test: -name for a bare one (`*.tsx`), -path for one with a folder (`app/**\/page.tsx`). */
function globTest(glob: string): string {
  const g = glob.replace(/^\.?\//, "");
  return g.includes("/") ? `-path ${q(`./${g.replace(/\*\*\/?/g, "*")}`)}` : `-name ${q(g)}`;
}

/** search_code's arguments as one shell command for the guest (rg, or busybox find, xargs and grep). */
export function searchCommand(a: { pattern?: string; glob?: string; path?: string; regex?: boolean; case_sensitive?: boolean; max_results?: number }): string {
  const max = Math.min(Math.max(a.max_results ?? 80, 1), 400);
  const root = a.path ? `./${a.path.replace(/^\.?\/+/, "").replace(/\/+$/, "")}` : ".";
  if (root.split("/").includes("..")) throw new Error("path stays inside the app");
  const prune = SKIP_DIRS.map((d) => `-name ${d}`).join(" -o ");
  const files = (print: string) => `find ${q(root)} \\( ${prune} \\) -prune -o -type f ! -name '.env*' ${a.glob ? globTest(a.glob) : ""} -size -1000k ${print}`;
  if (!a.pattern) return `${files("-print")} | sed 's#^\\./##' | head -n ${max + 1}`;
  const flags = ["-n", "-H", "-I", a.regex ? "-E" : "-F", a.case_sensitive ? "" : "-i"].filter(Boolean).join(" ");
  const grep = `${files("-print0")} | xargs -0 grep ${flags} -e ${q(a.pattern)}`;
  // rg walks the folder itself, told what find leaves out: hidden files stay in and .gitignore
  // doesn't count, as with find; the skipped folders go by name (find's -name), and so do .env*,
  // binaries and files of 1000k or more. Sorted by path, so a capped reply is the same each time.
  const skip = [...SKIP_DIRS, ".env*"].map((d) => `-g ${q(`!${d}`)}`).join(" ");
  const rgFlags = ["--no-heading", "-H", "-n", "--color never", "--no-messages", "--hidden", "--no-ignore", "--sort path", "--max-filesize 999K", a.regex ? "" : "-F", a.case_sensitive ? "-s" : "-i"].filter(Boolean).join(" ");
  const rg = `rg ${rgFlags} ${skip} ${a.glob ? `-g ${q(a.glob.replace(/^\.?\//, ""))}` : ""} -e ${q(a.pattern)} -- ${q(root)}`;
  // Long lines (minified code) are cut so one match can't fill the reply.
  return `{ if command -v rg >/dev/null 2>&1; then ${rg}; else ${grep}; fi; } 2>/dev/null | sed 's#^\\./##' | cut -c1-240 | head -n ${max + 1}`;
}
