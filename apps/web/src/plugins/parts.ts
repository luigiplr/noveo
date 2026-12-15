// A package's parts, from its files: what the manifest's `noveo` key lists (gitignore-style
// globs, `!` to leave some out, matched with the `ignore` package), or the convention folders
// when it lists nothing for a kind. And the person's narrowing of them (Pi-style): omitted
// means all, [] means none, patterns pick some, `!pattern` leaves some out. A filter only ever
// narrows what the manifest declares.
import ignore from "ignore";
import type { Manifest, PartKind } from "./manifest";
import { PART_KINDS } from "./manifest";

/** Where each kind lives when the manifest doesn't say. */
const CONVENTIONS: Record<PartKind, string[]> = {
  // Each kind's folder before 1.1 too: extensions/, prompts/, themes/.
  tools: ["tools/*.js", "tools/*.mjs", "extensions/*.js", "extensions/*.mjs"],
  skills: ["skills/*"],
  commands: ["commands/*.md", "prompts/*.md"],
  templates: ["templates/*"],
  design: ["design/*.json", "themes/*.json"],
};

export type Parts = Record<PartKind, string[]>;
export type PartFilter = Partial<Record<PartKind, string[]>>;

const matcher = (patterns: string[]) => ignore({ allowRelativePaths: true }).add(patterns);
const clean = (files: string[]) => files.map((f) => f.replace(/^\.?\//, "")).filter((f) => f && !f.split("/").includes("..") && !f.startsWith("node_modules/"));

/**
 * The shallowest folders that match: for each file (each one `marker` accepts), its first
 * ancestor folder the patterns take. "skills/design" for skills/design/SKILL.md.
 */
function folders(files: string[], marker: ((f: string) => boolean) | null, patterns: string[]): string[] {
  const ig = matcher(patterns);
  const dirs = new Set<string>();
  for (const f of files) {
    if (marker && !marker(f)) continue;
    const parts = f.split("/").slice(0, -1);
    const own = parts.join("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      // A marker file names its own folder; anything else names the first folder that matches.
      if (ig.ignores(`${dir}/`) && (!marker || dir === own)) { dirs.add(dir); break; }
    }
  }
  // A skill inside another skill's folder belongs to it.
  return [...dirs].filter((d) => ![...dirs].some((o) => o !== d && d.startsWith(`${o}/`))).sort();
}

/** The parts a package declares, from its file list. */
export function resolveParts(m: Pick<Manifest, "noveo">, fileList: string[]): Parts {
  const files = clean(fileList);
  const want = (k: PartKind) => m.noveo[k] ?? CONVENTIONS[k];
  const filesMatching = (k: PartKind, ok: (f: string) => boolean) => {
    const ig = matcher(want(k));
    return files.filter((f) => ok(f) && ig.ignores(f)).sort();
  };
  return {
    tools: filesMatching("tools", (f) => /\.m?js$/.test(f)),
    skills: folders(files, (f) => f.endsWith("/SKILL.md"), want("skills")),
    commands: filesMatching("commands", (f) => f.endsWith(".md")),
    templates: folders(files, null, want("templates")),
    design: filesMatching("design", (f) => f.endsWith(".json")),
  };
}

/** How many parts of each kind, for listings. */
export const countParts = (p: Parts): Record<PartKind, number> =>
  Object.fromEntries(PART_KINDS.map((k) => [k, p[k].length])) as Record<PartKind, number>;

/** The kinds a package has at least one of. */
export const partTypes = (p: Parts): PartKind[] => PART_KINDS.filter((k) => p[k].length > 0);

/** What the person turned on: the declared parts, narrowed by `filter`. */
export function selectParts(declared: Parts, filter: PartFilter | undefined): Parts {
  const out = { ...declared };
  for (const k of PART_KINDS) {
    const f = filter?.[k];
    if (f === undefined) continue;
    if (!f.length) { out[k] = []; continue; }
    const include = f.filter((p) => !p.startsWith("!"));
    const exclude = f.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
    const inc = include.length ? matcher(include) : null;
    const exc = exclude.length ? matcher(exclude) : null;
    const hit = (ig: ReturnType<typeof matcher>, path: string) => ig.ignores(path) || ig.ignores(`${path}/`);
    out[k] = declared[k].filter((path) => (!inc || hit(inc, path)) && !(exc && hit(exc, path)));
  }
  return out;
}

/** A pattern that matches exactly this path (gitignore syntax, as selectParts reads it). */
const exact = (path: string) => path.replace(/[\\*?[\]!#]/g, "\\$&");

/**
 * The filter after the person turns one part on or off (Settings › Packages): a kind that's all
 * on drops out of the filter, one that's all off is [], and anything between lists its paths.
 */
export function togglePart(declared: Parts, filter: PartFilter | undefined, kind: PartKind, path: string, on: boolean): PartFilter | undefined {
  const now = selectParts(declared, filter)[kind];
  const want = on ? declared[kind].filter((p) => p === path || now.includes(p)) : now.filter((p) => p !== path);
  const f: PartFilter = { ...filter };
  if (want.length === declared[kind].length) delete f[kind];
  else f[kind] = want.map(exact);
  return Object.keys(f).length ? f : undefined;
}
