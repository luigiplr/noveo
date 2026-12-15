// What keeps a project on its design system: finding what a file uses instead of the project's
// tokens, with the nearest token for each colour (by distance in OKLab, culori's
// differenceEuclidean). Used by the hook on the agent's writes and by design_audit.
//
// It looks for, outside the theme block itself:
//   - colour literals: hex, rgb(), hsl(), oklch(), oklab(), lab(), lch(), hwb()
//   - Tailwind's palette classes (bg-blue-500, text-white) when the project has colour tokens
//   - arbitrary values: bg-[#123], text-[13px], p-[7px], rounded-[10px]
//   - font-family set inline instead of a --font token
import { differenceEuclidean, parse } from "culori";

const CHECKED = /\.(tsx|jsx|ts|js|mjs|css|scss|html|vue|svelte|astro|mdx)$/;
/** Files that define tokens rather than use them, and what isn't the project's own. */
const SKIPPED = /(^|\/)(node_modules|\.next|dist|build|out|\.git|public)\//;

export const checks = (path) => CHECKED.test(path) && !SKIPPED.test(path);

const PALETTE = "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTIL = "bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|divide|placeholder|caret|accent|shadow|border-[trblxy]";
const PALETTE_CLASS = new RegExp(`(?<![\\w-])(?:[a-z-]+:)*(${UTIL})-(${PALETTE})-(\\d{2,3})(?:\\/\\d+)?(?![\\w-])|(?<![\\w-])(?:[a-z-]+:)*(${UTIL})-(white|black)(?:\\/\\d+)?(?![\\w-])`, "g");
const ARBITRARY = /(?<![\w-])(?:[a-z-]+:)*([a-z]+(?:-[a-z]+)*)-\[([^\]\s]+)\](?![\w-])/g;
const COLOR_FN = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\([^)]*\)/g;
const HEX = /(?<![\w&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
const FONT_FAMILY = /font-family\s*:\s*(?!\s*var\()([^;}"']+|["'][^"']+["'][^;}]*)/g;
const FONT_STYLE = /fontFamily\s*:\s*["'`]([^"'`]+)["'`]/g;

const dist = differenceEuclidean("oklab");

/** The token nearest a colour, and how near (0 is the same colour), or null. */
export function nearest(value, tokens) {
  const c = parse(String(value).trim());
  if (!c) return null;
  let best = null;
  for (const [name, v] of Object.entries(tokens)) {
    const t = parse(v);
    if (!t) continue;
    const d = dist(c, t);
    if (!best || d < best.d) best = { name, d };
  }
  return best;
}

/** Tailwind's palette value for a class, as a colour culori reads (blue-500 → its OKLCH), roughly: hue from the family, lightness from the step. */
const FAMILY_HUE = { red: 25, orange: 50, amber: 70, yellow: 95, lime: 130, green: 150, emerald: 162, teal: 182, cyan: 200, sky: 230, blue: 260, indigo: 275, violet: 292, purple: 305, fuchsia: 322, pink: 350, rose: 10 };
function paletteColor(family, step) {
  const l = 0.98 - (Number(step) / 1000) * 0.8;
  const neutral = /^(slate|gray|zinc|neutral|stone)$/.test(family);
  return `oklch(${l.toFixed(3)} ${neutral ? 0.01 : 0.15} ${FAMILY_HUE[family] ?? 250})`;
}

/** Line numbers by offset. */
function lineAt(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
}

/** The text with the theme block, comments and imports blanked out (offsets kept), so they aren't reported. */
function scannable(text, path) {
  let t = text.replace(/\/\* noveo-theme:start \*\/[\s\S]*?\/\* noveo-theme:end \*\//g, (m) => m.replace(/[^\n]/g, " "));
  // A stylesheet's own @theme and :root define tokens: that's where literals belong.
  if (/\.(css|scss)$/.test(path)) t = t.replace(/@theme\s*(inline\s*)?\{[\s\S]*?\}|:root\s*\{[\s\S]*?\}|\.dark\s*\{[\s\S]*?\}/g, (m) => m.replace(/[^\n]/g, " "));
  t = t.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
  return t.replace(/^\s*import\s[^\n]*$/gm, (m) => m.replace(/[^\n]/g, " "));
}

const LENGTH_ARBITRARY = /^-?\d+(\.\d+)?(px|rem|em)$/;
const SIZE_UTIL = /^(text|p[trblxy]?|m[trblxy]?|gap(-[xy])?|space-[xy]|w|h|min-w|min-h|max-w|max-h|rounded(-[trbl]{1,2})?|leading|tracking|top|right|bottom|left|inset(-[xy])?|size)$/;

/**
 * What a file uses instead of the project's tokens. `tokens`: the project's colour tokens (name →
 * value). Each finding: { line, found, kind, use } where `use` is what to write instead.
 */
export function auditText(text, path, tokens) {
  const out = [];
  if (!checks(path)) return out;
  const src = scannable(String(text), path);
  const at = lineAt(src);
  const hasTokens = Object.keys(tokens).length > 0;
  const suggest = (value) => {
    const n = hasTokens ? nearest(value, tokens) : null;
    return n ? `a token, like ${n.name}${n.d > 0.08 ? " (or add one to the theme)" : ""}` : "a colour token in the theme";
  };
  const seen = new Set();
  const add = (offset, found, kind, use) => {
    const line = at(offset);
    const key = `${line}:${found}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ line, found, kind, use });
  };
  for (const m of src.matchAll(ARBITRARY)) {
    const [whole, util, value] = m;
    if (/^(#|rgb|hsl|oklch|oklab|lab|lch|hwb)/i.test(value)) add(m.index, whole, "colour", suggest(value.replace(/_/g, " ")));
    else if (LENGTH_ARBITRARY.test(value) && SIZE_UTIL.test(util)) add(m.index, whole, "size", util === "text" ? "the type scale (text-sm, text-base…)" : util.startsWith("rounded") ? "the radius scale (rounded-md, rounded-lg…)" : "Tailwind's 4 px scale");
  }
  if (hasTokens) {
    for (const m of src.matchAll(PALETTE_CLASS)) {
      const family = m[2] ?? m[5];
      const value = m[3] ? paletteColor(family, m[3]) : family === "white" ? "#fff" : "#000";
      add(m.index, m[0], "colour", suggest(value));
    }
  }
  for (const m of src.matchAll(HEX)) {
    // An arbitrary class already reported it.
    if (/\[[^\]]*$/.test(src.slice(Math.max(0, m.index - 40), m.index))) continue;
    add(m.index, m[0], "colour", suggest(m[0]));
  }
  for (const m of src.matchAll(COLOR_FN)) {
    if (/var\(/.test(m[0])) continue;
    if (/\[[^\]]*$/.test(src.slice(Math.max(0, m.index - 40), m.index))) continue;
    add(m.index, m[0], "colour", suggest(m[0]));
  }
  for (const m of [...src.matchAll(FONT_FAMILY), ...src.matchAll(FONT_STYLE)]) add(m.index, m[0].trim().slice(0, 60), "font", "a font token (font-sans, font-display, font-mono)");
  return out.sort((a, b) => a.line - b.line);
}

/** Findings as lines for the agent: "path:line found: use …". */
export function report(findings, limit = 40) {
  const lines = findings.slice(0, limit).map((f) => `${f.path ? `${f.path}:` : "line "}${f.line} ${f.found}: use ${f.use}`);
  if (findings.length > limit) lines.push(`…and ${findings.length - limit} more.`);
  return lines.join("\n");
}
