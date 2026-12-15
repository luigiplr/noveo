// A design system and the project it goes into. A project names its colour tokens its own way
// (the Noveo starter: brand, ink, paper, line; shadcn: primary, foreground, background, border),
// so a system's colours are matched to the project's names by role before they're tried on or
// applied: a shadcn theme's primary becomes the starter's brand. The system's own names are
// kept too, so its tokens work as it documents them.
//
// Applying writes the same block Noveo's own design systems write (src/plugins/themes.ts in Noveo,
// between /* noveo-theme:start */ and /* noveo-theme:end */), so applying one replaces the other.

const CSS_START = "/* noveo-theme:start */";
const CSS_END = "/* noveo-theme:end */";
const MD_START = "<!-- noveo-theme:start -->";
const MD_END = "<!-- noveo-theme:end -->";

/** The same role under the names projects give it. The first name is the Noveo starter's. */
const ROLES = [
  ["paper", "background", "bg", "surface", "base", "canvas"],
  ["ink", "foreground", "fg", "text", "content"],
  ["brand", "primary"],
  ["brand-ink", "primary-foreground", "on-primary", "on-brand"],
  ["line", "border", "stroke", "outline"],
  ["muted", "subtle", "muted-background"],
  ["muted-ink", "muted-foreground", "text-muted", "secondary-text"],
  ["accent", "secondary"],
  ["card", "panel", "raised"],
  ["ring", "focus"],
  ["danger", "destructive", "error"],
];

/** The tokens a stylesheet defines in @theme or on :root, by kind, with their values. */
export function projectTokens(css) {
  const out = { colors: {}, fonts: {}, radius: {} };
  const src = String(css ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of src.matchAll(/--(color|font|radius)-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const kind = m[1] === "color" ? "colors" : m[1] === "font" ? "fonts" : "radius";
    out[kind][m[2]] = m[3].trim();
  }
  return out;
}

/** The system's colours under the project's names too: for each role the system fills, every name the project uses for it. */
export function mapToProject(sys, project) {
  const have = new Set(Object.keys(project.colors));
  const map = (set) => {
    const out = { ...set };
    for (const names of ROLES) {
      const from = names.find((n) => n in set);
      if (!from) continue;
      for (const n of names) if (have.has(n) && !(n in out)) out[n] = set[from];
    }
    return out;
  };
  return { ...sys, colors: map(sys.colors), dark: map(sys.dark) };
}

/** Fonts the Noveo starter installs (packages/guest/starter/DESIGN.md), by family. */
export const STARTER_FONTS = {
  "Geist Variable": "@fontsource-variable/geist",
  "Geist Mono Variable": "@fontsource-variable/geist-mono",
  "Inter Tight Variable": "@fontsource-variable/inter-tight",
  "Instrument Sans Variable": "@fontsource-variable/instrument-sans",
  "Space Grotesk Variable": "@fontsource-variable/space-grotesk",
  "Bricolage Grotesque Variable": "@fontsource-variable/bricolage-grotesque",
  "Fraunces Variable": "@fontsource-variable/fraunces",
  "Instrument Serif": "@fontsource/instrument-serif",
};

/** The starter's face for a family ("Inter Tight" → "Inter Tight Variable"), or null. */
export function starterFont(family) {
  const f = String(family).trim();
  if (STARTER_FONTS[f]) return f;
  const v = `${f} Variable`;
  return STARTER_FONTS[v] ? v : null;
}

const FALLBACK = { sans: "ui-sans-serif, system-ui, sans-serif", display: "ui-serif, Georgia, serif", mono: "ui-monospace, monospace" };
const fontStack = (role, family) => `"${starterFont(family) ?? family}", ${/serif/i.test(family) && role !== "mono" && !/sans/i.test(family) ? FALLBACK.display : FALLBACK[role] ?? FALLBACK.sans}`;

/** The system's variables, as declarations, for Tailwind 4's @theme. */
function themeLines(sys) {
  return [
    ...Object.entries(sys.colors).map(([k, v]) => `--color-${k}: ${v};`),
    ...Object.entries(sys.fonts).map(([role, f]) => `--font-${role}: ${fontStack(role, f)};`),
    ...Object.entries(sys.radius).map(([k, v]) => `--radius-${k}: ${v};`),
    ...Object.entries(sys.shadows).map(([k, v]) => `--shadow-${k}: ${v};`),
  ];
}

/**
 * The CSS that tries a system on in the preview without touching the project: the tokens on
 * :root, unlayered, so they win over Tailwind's theme layer, and shadcn's bare names for apps
 * that read those. Dark values follow the page's colour scheme, and a .dark class.
 */
export function tryOnCss(sys) {
  const bare = (set) => Object.entries(set).map(([k, v]) => `--${k}: ${v};`);
  const light = [...themeLines(sys), ...bare(sys.colors)];
  const dark = [...Object.entries(sys.dark).map(([k, v]) => `--color-${k}: ${v};`), ...bare(sys.dark)];
  const font = sys.fonts.sans ? `\nbody { font-family: var(--font-sans); }` : "";
  return [
    `/* ${sys.name}, tried on by the Design systems plugin. The project's files are unchanged. */`,
    `:root { ${light.join(" ")} }`,
    ...(dark.length ? [`@media (prefers-color-scheme: dark) { :root { ${dark.join(" ")} } }`, `.dark, :root.dark { ${dark.join(" ")} }`] : []),
  ].join("\n") + font;
}

/** The system as the project's theme block. */
export function themeBlock(sys) {
  const dark = Object.entries(sys.dark);
  return [
    CSS_START,
    `/* ${sys.name} */`,
    "@theme {", ...themeLines(sys).map((l) => `  ${l}`), "}",
    ...(dark.length ? ["@media (prefers-color-scheme: dark) {", "  :root {", ...dark.map(([k, v]) => `    --color-${k}: ${v};`), "  }", "}"] : []),
    CSS_END,
  ].join("\n");
}

function between(text, start, end, block) {
  const a = text.indexOf(start);
  const b = text.indexOf(end, a);
  return a >= 0 && b > a ? text.slice(0, a) + block + text.slice(b + end.length) : null;
}

/** globals.css with the system's block: in place of an earlier one, or at the end, so its tokens win. */
export function applyToCss(css, sys) {
  const block = themeBlock(sys);
  const replaced = between(css, CSS_START, CSS_END, block);
  if (replaced !== null) return replaced;
  const body = css.replace(/\s*$/, "");
  return `${body}${body ? "\n\n" : `@import "tailwindcss";\n\n`}${block}\n`;
}

/** The layout with an import for each starter font the system uses that it doesn't import yet. */
export function applyToLayout(src, sys, installed) {
  const pkgs = [...new Set(Object.values(sys.fonts).map((f) => STARTER_FONTS[starterFont(f)]).filter((p) => p && installed.has(p)))];
  const missing = pkgs.filter((p) => !new RegExp(`import\\s+["']${p.replace(/[/.]/g, "\\$&")}(?:/[^"']*)?["']`).test(src));
  if (!missing.length) return src;
  const lines = src.split("\n");
  let at = 0;
  for (let i = 0; i < lines.length; i++) if (/^\s*import\s/.test(lines[i])) at = i + 1;
  return [...lines.slice(0, at), ...missing.map((p) => `import "${p}";`), ...lines.slice(at)].join("\n");
}

/** Fonts the system names that the project can't load as it is: the agent installs them. */
export function fontsToInstall(sys, installed) {
  return Object.values(sys.fonts).filter((f) => {
    const p = STARTER_FONTS[starterFont(f)];
    return !p || !installed.has(p);
  });
}

/** DESIGN.md with the system's section: in place of an earlier one, or before the Colour section. */
export function applyToDesign(md, sys, notes = []) {
  const colors = Object.entries(sys.colors).map(([k, v]) => `\`${k}\` ${v}${sys.dark[k] ? ` (dark ${sys.dark[k]})` : ""}`);
  const fonts = Object.entries(sys.fonts).map(([role, f]) => `${role}: ${f} (\`font-${role}\`)`);
  const block = [
    MD_START,
    `## Theme: ${sys.name}`,
    "",
    "Its tokens are in `app/globals.css`. Use them (`bg-brand`, `text-ink`, `border-line`, or the names below) rather than new colours, raw Tailwind palette classes or hex values.",
    "",
    `- Colours: ${colors.join(", ")}`,
    ...(fonts.length ? [`- Fonts: ${fonts.join(", ")}`] : []),
    ...(Object.keys(sys.radius).length ? [`- Radius: ${Object.entries(sys.radius).map(([k, v]) => `${k} ${v}`).join(", ")}`] : []),
    ...(Object.keys(sys.shadows).length ? [`- Shadows: ${Object.keys(sys.shadows).map((k) => `\`shadow-${k}\``).join(", ")}`] : []),
    ...notes.map((n) => `- ${n}`),
    MD_END,
  ].join("\n");
  const replaced = between(md, MD_START, MD_END, block);
  if (replaced !== null) return replaced;
  const colour = md.search(/^## Colou?r\b/m);
  if (colour >= 0) return `${md.slice(0, colour)}${block}\n\n${md.slice(colour)}`;
  return `${md.replace(/\s*$/, "")}${md.trim() ? "\n\n" : ""}${block}\n`;
}
