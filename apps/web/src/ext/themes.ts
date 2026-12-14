// A package's themes: a design theme for the apps people build, not a reskin of Noveo. Each is a
// JSON file (themes/*.json by convention, ThemeSchema below): colour tokens, an optional dark
// set, fonts from the ones the starter has installed (so they work offline and at once) and an
// optional radius scale. Applying one writes it into the open Next.js project, between markers
// so applying another replaces it:
//   app/globals.css   an @theme block (Tailwind 4 tokens: bg-brand, font-display, rounded-lg)
//                     and the dark set under prefers-color-scheme
//   app/layout.*      an import per font package
//   package.json      the font packages, at the starter's versions, if they're missing
//   DESIGN.md         a Theme section naming the tokens and fonts, which the agent follows
import * as z from "zod";
import { activePackages } from "./active";
import { slugOf, textOf } from "./partFiles";
import type { ExtensionStore } from "./store";
import { WARM_PACKAGES } from "./warmStarter";

/** The starter's font packages and the family each one registers (packages/guest/starter/DESIGN.md). */
const THEME_FONTS: Readonly<Record<string, { family: string; fallback: string }>> = {
  "@fontsource-variable/geist": { family: "Geist Variable", fallback: "ui-sans-serif, system-ui, sans-serif" },
  "@fontsource-variable/geist-mono": { family: "Geist Mono Variable", fallback: "ui-monospace, monospace" },
  "@fontsource-variable/inter-tight": { family: "Inter Tight Variable", fallback: "ui-sans-serif, system-ui, sans-serif" },
  "@fontsource-variable/instrument-sans": { family: "Instrument Sans Variable", fallback: "ui-sans-serif, system-ui, sans-serif" },
  "@fontsource-variable/space-grotesk": { family: "Space Grotesk Variable", fallback: "ui-sans-serif, system-ui, sans-serif" },
  "@fontsource-variable/bricolage-grotesque": { family: "Bricolage Grotesque Variable", fallback: "ui-sans-serif, system-ui, sans-serif" },
  "@fontsource-variable/fraunces": { family: "Fraunces Variable", fallback: "ui-serif, Georgia, serif" },
  "@fontsource/instrument-serif": { family: "Instrument Serif", fallback: "ui-serif, Georgia, serif" },
};

const token = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "Name a token with lowercase letters, digits and hyphens.");
/** A CSS colour: hex, or a function like oklch(…). Nothing that could end the declaration. */
const color = z.string().trim().regex(/^(#[0-9a-fA-F]{3,8}|[a-z-]+\([0-9a-z.,%/\s-]+\)|[a-z]+)$/, "Use a CSS colour, like oklch(0.55 0.15 250) or #1f6feb.");
const Colors = z.record(token, color).refine((c) => Object.keys(c).length >= 1 && Object.keys(c).length <= 16, "Give between 1 and 16 colours.");
const font = z.enum(Object.keys(THEME_FONTS) as [string, ...string[]]);
const RADII = ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"] as const;

/** A theme file. */
export const ThemeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(160).default(""),
  /** Tokens: brand, ink, paper, line, accent… as --color-<name>. */
  colors: Colors,
  /** The same tokens for dark mode; any left out keep their light value. */
  dark: z.record(token, color).optional(),
  /** Font packages from the starter, by role: --font-sans, --font-display, --font-mono. */
  fonts: z.object({ sans: font.optional(), display: font.optional(), mono: font.optional() }).default({}),
  /** Tailwind's radius scale, as --radius-<size>. */
  radius: z.partialRecord(z.enum(RADII), z.string().regex(/^\d+(\.\d+)?(rem|px)$/, "Use rem or px.")).optional(),
}).superRefine((t, ctx) => {
  for (const k of Object.keys(t.dark ?? {})) if (!(k in t.colors)) ctx.addIssue({ code: "custom", path: ["dark", k], message: `${k} has no light value.` });
});
export type Theme = z.infer<typeof ThemeSchema>;

export type ThemeInfo = Theme & {
  /** "<package spec>#<slug>": applyTheme's argument. */
  id: string;
  spec: string;
  slug: string;
  packageLabel: string;
};

/** Every theme the installed packages that are on offer. One that doesn't check out is left out. */
export async function listThemes(store?: ExtensionStore): Promise<ThemeInfo[]> {
  const out: ThemeInfo[] = [];
  for (const a of await activePackages(store)) {
    for (const path of a.parts.themes) {
      const text = textOf(a.files[path]);
      if (text === null) continue;
      let raw: unknown;
      try { raw = JSON.parse(text); } catch { console.warn(`[themes] ${a.pkg.name}'s ${path} isn't JSON.`); continue; }
      const r = ThemeSchema.safeParse(raw);
      if (!r.success) { console.warn(`[themes] ${a.pkg.name}'s ${path} doesn't check out:`, r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")); continue; }
      const slug = slugOf(path.split("/").at(-1)!.replace(/\.json$/, ""));
      out.push({ ...r.data, id: `${a.pkg.id}#${slug}`, spec: a.pkg.id, slug, packageLabel: a.label });
    }
  }
  return out;
}

// --- writing it --------------------------------------------------------------------------------

const CSS_START = "/* noveo-theme:start */";
const CSS_END = "/* noveo-theme:end */";
const MD_START = "<!-- noveo-theme:start -->";
const MD_END = "<!-- noveo-theme:end -->";

/** A font package's face; ThemeSchema only lets THEME_FONTS' packages through. */
const fontOf = (pkg: string) => THEME_FONTS[pkg]!;
const fontStack = (pkg: string) => `"${fontOf(pkg).family}", ${fontOf(pkg).fallback}`;
const fontsOf = (t: Theme) => [...new Set(Object.values(t.fonts).filter((f): f is string => !!f))];

/** The theme as CSS: an @theme block and, if it has one, its dark set. */
export function themeCss(t: Theme): string {
  const lines = [
    ...Object.entries(t.colors).map(([k, v]) => `  --color-${k}: ${v};`),
    ...Object.entries(t.fonts).filter(([, p]) => p).map(([role, p]) => `  --font-${role}: ${fontStack(p)};`),
    ...Object.entries(t.radius ?? {}).map(([k, v]) => `  --radius-${k}: ${v};`),
  ];
  const dark = Object.entries(t.dark ?? {});
  return [
    CSS_START,
    `/* ${t.name} */`,
    "@theme {", ...lines, "}",
    ...(dark.length ? ["@media (prefers-color-scheme: dark) {", "  :root {", ...dark.map(([k, v]) => `    --color-${k}: ${v};`), "  }", "}"] : []),
    CSS_END,
  ].join("\n");
}

function between(text: string, start: string, end: string, block: string): string | null {
  const a = text.indexOf(start);
  const b = text.indexOf(end, a);
  return a >= 0 && b > a ? text.slice(0, a) + block + text.slice(b + end.length) : null;
}

/**
 * Puts the theme in a globals.css: in place of an earlier one, or at the end, so its tokens
 * win over an @theme the project already has (Tailwind takes the last value of a token).
 */
export function applyToCss(css: string, t: Theme): string {
  const block = themeCss(t);
  const replaced = between(css, CSS_START, CSS_END, block);
  if (replaced !== null) return replaced;
  const body = css.replace(/\s*$/, "");
  return `${body}${body ? "\n\n" : `@import "tailwindcss";\n\n`}${block}\n`;
}

/** Adds an import for each font the layout doesn't import yet, after its own imports. */
export function applyToLayout(src: string, t: Theme): string {
  const missing = fontsOf(t).filter((p) => !new RegExp(`import\\s+["']${p.replace(/[/.]/g, "\\$&")}(?:/[^"']*)?["']`).test(src));
  if (!missing.length) return src;
  const lines = src.split("\n");
  let at = 0;
  for (let i = 0; i < lines.length; i++) if (/^\s*import\s/.test(lines[i]!)) at = i + 1;
  return [...lines.slice(0, at), ...missing.map((p) => `import "${p}";`), ...lines.slice(at)].join("\n");
}

/** Adds the font packages the project's package.json lacks, at the starter's versions. Null when nothing changes. */
function applyToPackageJson(text: string, t: Theme): string | null {
  let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try { pkg = JSON.parse(text); } catch { return null; }
  const missing = fontsOf(t).filter((p) => !pkg.dependencies?.[p] && !pkg.devDependencies?.[p] && WARM_PACKAGES[p]);
  if (!missing.length) return null;
  pkg.dependencies = { ...pkg.dependencies, ...Object.fromEntries(missing.map((p) => [p, WARM_PACKAGES[p]!])) };
  return JSON.stringify(pkg, null, 2) + "\n";
}

/** The theme as a DESIGN.md section: in place of an earlier one, or before the Colour section (or at the end). */
export function applyToDesign(md: string, t: Theme): string {
  const tokens = Object.entries(t.colors).map(([k, v]) => `\`${k}\` ${v}${t.dark?.[k] ? ` (dark ${t.dark[k]})` : ""}`);
  const fonts = Object.entries(t.fonts).filter(([, p]) => p).map(([role, p]) => `${role}: ${fontOf(p).family} (\`font-${role}\`)`);
  const block = [
    MD_START,
    `## Theme: ${t.name}`,
    "",
    ...(t.description ? [t.description, ""] : []),
    "Its tokens are in `app/globals.css`. Use them (`bg-brand`, `text-ink`, `border-line`) rather than new colours.",
    "",
    `- Colours: ${tokens.join(", ")}`,
    ...(fonts.length ? [`- Fonts: ${fonts.join(", ")}`] : []),
    ...(t.radius ? [`- Radius: ${Object.entries(t.radius).map(([k, v]) => `${k} ${v}`).join(", ")}`] : []),
    MD_END,
  ].join("\n");
  const replaced = between(md, MD_START, MD_END, block);
  if (replaced !== null) return replaced;
  const colour = md.search(/^## Colou?r\b/m);
  if (colour >= 0) return `${md.slice(0, colour)}${block}\n\n${md.slice(colour)}`;
  return `${md.replace(/\s*$/, "")}${md.trim() ? "\n\n" : ""}${block}\n`;
}

export type ProjectFiles = { readFile(path: string): Promise<string | null>; writeFile(path: string, text: string): Promise<void> };

const CSS_PATHS = ["app/globals.css", "src/app/globals.css"];
const LAYOUT_PATHS = ["app/layout.tsx", "app/layout.jsx", "app/layout.js", "app/layout.ts", "src/app/layout.tsx", "src/app/layout.jsx", "src/app/layout.js"];

async function firstOf(fs: ProjectFiles, paths: string[]) {
  for (const p of paths) {
    const text = await fs.readFile(p);
    if (text !== null) return { path: p, text };
  }
  return null;
}

/** Writes a theme into the open project. Returns the files it changed. */
export async function applyTheme(id: string, deps?: { files?: ProjectFiles; store?: ExtensionStore }): Promise<{ theme: string; changed: string[] }> {
  const t = (await listThemes(deps?.store)).find((x) => x.id === id);
  if (!t) throw new Error("That theme isn't installed, or its package is turned off.");
  const fs = deps?.files ?? (await import("@/linux"));
  const css = await firstOf(fs, CSS_PATHS);
  if (!css) throw new Error("This project has no app/globals.css to put the theme in. Themes are for Next.js apps.");
  const changed: string[] = [];
  const write = async (path: string, before: string | null, after: string | null) => {
    if (after === null || after === before) return;
    await fs.writeFile(path, after);
    changed.push(path);
  };
  await write(css.path, css.text, applyToCss(css.text, t));
  const layout = await firstOf(fs, LAYOUT_PATHS.filter((p) => p.startsWith(css.path.replace(/globals\.css$/, ""))));
  if (layout) await write(layout.path, layout.text, applyToLayout(layout.text, t));
  const pkg = await fs.readFile("package.json");
  if (pkg !== null) await write("package.json", pkg, applyToPackageJson(pkg, t));
  const design = await fs.readFile("DESIGN.md");
  await write("DESIGN.md", design, applyToDesign(design ?? "", t));
  return { theme: t.name, changed };
}
