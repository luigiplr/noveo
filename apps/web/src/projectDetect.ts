// What a repository contains, from paths and package.json text alone. Kept pure so GitHub,
// folder imports and node:test all make the same choice without Linux or a network request.
import type { NodeKind } from "./frameworks";

export type ProjectDetection = {
  kind: NodeKind;
  /** The app package inside a workspace, relative to the repository root; empty at the root. */
  workdir?: string;
  monorepo: boolean;
};

type Manifest = {
  name?: string;
  private?: boolean;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const CONFIGS: Array<[string, NodeKind]> = [
  ["next.config.", "next"],
  ["react-router.config.", "react-router"],
  ["svelte.config.", "sveltekit"],
  ["astro.config.", "astro"],
  ["nuxt.config.", "nuxt"],
  ["vite.config.", "vite"],
];

const pathOf = (dir: string, file: string) => dir ? `${dir}/${file}` : file;

/** Detect an app from a repository's files. `read` is only asked for package manifests. */
export function detectProject(paths: Iterable<string>, read: (path: string) => string | undefined): ProjectDetection {
  const files = new Set([...paths].map((p) => p.replace(/^\.\//, "").replace(/\/+/g, "/")));
  const has = (path: string) => files.has(path);
  const manifests = new Map<string, Manifest | null>();
  const manifest = (dir: string): Manifest | null => {
    if (manifests.has(dir)) return manifests.get(dir)!;
    const raw = read(pathOf(dir, "package.json"));
    let pkg: Manifest | null = null;
    if (raw) {
      try {
        const value: unknown = JSON.parse(raw);
        if (value && typeof value === "object" && !Array.isArray(value)) pkg = value;
      } catch {}
    }
    manifests.set(dir, pkg);
    return pkg;
  };
  const deps = (dir: string) => {
    const p = manifest(dir);
    return new Set(Object.keys({ ...p?.dependencies, ...p?.devDependencies, ...p?.peerDependencies }));
  };
  const kindAt = (dir: string): NodeKind | null => {
    const d = deps(dir);
    // The more specific frameworks often carry Vite too, so dependency order matters.
    if (d.has("expo")) return "expo";
    if (d.has("next")) return "next";
    if (d.has("@sveltejs/kit")) return "sveltekit";
    if (d.has("nuxt")) return "nuxt";
    if (d.has("astro")) return "astro";
    if (d.has("@react-router/dev") || d.has("@remix-run/dev")) return "react-router";
    for (const [prefix, kind] of CONFIGS) {
      for (const ext of ["js", "mjs", "cjs", "ts", "mts", "cts"]) if (has(pathOf(dir, `${prefix}${ext}`))) return kind;
    }
    if (has(pathOf(dir, "app.json")) && (d.has("react-native") || d.has("expo"))) return "expo";
    if (d.has("vite")) return "vite";
    if (has(pathOf(dir, "index.html"))) return "static";
    return null;
  };

  const root = manifest("");
  const monorepo = has("turbo.json") || has("turbo.jsonc") || has("pnpm-workspace.yaml") || !!root?.workspaces;
  if (!monorepo) return { kind: kindAt("") ?? "next", monorepo: false };

  const rootKind = kindAt("");
  if (rootKind && (rootKind === "static" || ["app", "pages", "src"].some((entry) => [...files].some((f) => f.startsWith(`${entry}/`))))) {
    return { kind: rootKind, monorepo: true };
  }

  type Candidate = { dir: string; kind: NodeKind; score: number };
  const candidates: Candidate[] = [];
  for (const file of files) {
    if (!file.endsWith("/package.json")) continue;
    const dir = file.slice(0, -"/package.json".length);
    // Dependencies and examples are not workspace apps; normal app/package nesting is enough.
    if (!dir || dir.split("/").length > 4 || /(?:^|\/)(?:node_modules|examples?|fixtures?)(?:\/|$)/.test(dir)) continue;
    const kind = kindAt(dir);
    if (!kind) continue;
    const pkg = manifest(dir);
    const parts = dir.split("/");
    const top = parts[0] ?? "";
    const leaf = parts.at(-1) ?? "";
    let score = 0;
    if (top === "apps" || top === "app") score += 100;
    if (top === "packages" || top === "libs") score -= 45;
    if (leaf === "web" || leaf === "website") score += 45;
    if (leaf === "app" || leaf === "frontend" || leaf === "client") score += 30;
    if (leaf === "docs" || leaf === "storybook") score -= 20;
    if (pkg?.scripts?.dev) score += 20;
    if (["app", "pages", "src"].some((entry) => [...files].some((f) => f.startsWith(`${dir}/${entry}/`)))) score += 10;
    if (/(?:config|eslint|typescript|tsconfig|types|utils?|ui|components|lib)$/.test(leaf)) score -= 35;
    candidates.push({ dir, kind, score });
  }
  candidates.sort((a, b) => b.score - a.score || a.dir.localeCompare(b.dir));
  const app = candidates[0];
  if (app && app.score > 0) return { kind: app.kind, workdir: app.dir, monorepo: true };
  return { kind: kindAt("") ?? "next", monorepo: true };
}
