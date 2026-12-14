// The design panel's controls as Tailwind classes. Each control reads its value from an element's
// classes and writes a new class in place of the old one; tailwind-merge decides which classes
// conflict, taught the project's own theme names (`text-display`, `rounded-card`) from its
// globals.css so they are sorted into the right group. Pure, tested in scripts/designClasses.test.mjs.
import { extendTailwindMerge } from "cn/config"; // shadcn's cn: tailwind-merge's API, faster

export type Prop =
  | "fontSize" | "fontWeight" | "textAlign" | "textColor" | "bgColor" | "borderColor"
  | "p" | "px" | "py" | "pt" | "pr" | "pb" | "pl"
  | "m" | "mx" | "my" | "mt" | "mr" | "mb" | "ml"
  | "gap" | "w" | "h" | "radius" | "borderWidth" | "shadow" | "opacity"
  | "display" | "flexDir" | "items" | "justify";

/** `prefix-value` classes; `sample` is one class of the group, to ask tailwind-merge what conflicts with it. */
type Spec = { prefix: string; sample: string; /** the value of the class that is the prefix alone (`border`, `rounded`) */ bare?: string };

const SPECS: Record<Prop, Spec> = {
  fontSize: { prefix: "text", sample: "text-base" },
  fontWeight: { prefix: "font", sample: "font-normal" },
  textAlign: { prefix: "text", sample: "text-left" },
  textColor: { prefix: "text", sample: "text-black" },
  bgColor: { prefix: "bg", sample: "bg-black" },
  borderColor: { prefix: "border", sample: "border-black" },
  p: { prefix: "p", sample: "p-0" }, px: { prefix: "px", sample: "px-0" }, py: { prefix: "py", sample: "py-0" },
  pt: { prefix: "pt", sample: "pt-0" }, pr: { prefix: "pr", sample: "pr-0" }, pb: { prefix: "pb", sample: "pb-0" }, pl: { prefix: "pl", sample: "pl-0" },
  m: { prefix: "m", sample: "m-0" }, mx: { prefix: "mx", sample: "mx-0" }, my: { prefix: "my", sample: "my-0" },
  mt: { prefix: "mt", sample: "mt-0" }, mr: { prefix: "mr", sample: "mr-0" }, mb: { prefix: "mb", sample: "mb-0" }, ml: { prefix: "ml", sample: "ml-0" },
  gap: { prefix: "gap", sample: "gap-0" },
  w: { prefix: "w", sample: "w-0" },
  h: { prefix: "h", sample: "h-0" },
  radius: { prefix: "rounded", sample: "rounded-none", bare: "DEFAULT" },
  borderWidth: { prefix: "border", sample: "border-0", bare: "1" },
  shadow: { prefix: "shadow", sample: "shadow-none", bare: "DEFAULT" },
  opacity: { prefix: "opacity", sample: "opacity-0" },
  display: { prefix: "", sample: "block" },
  flexDir: { prefix: "flex", sample: "flex-row" },
  items: { prefix: "items", sample: "items-start" },
  justify: { prefix: "justify", sample: "justify-start" },
};

// The scales the controls offer. Tailwind takes any step on the spacing scale; these are the usual ones.
export const SPACING = ["0", "px", "0.5", "1", "1.5", "2", "2.5", "3", "3.5", "4", "5", "6", "7", "8", "9", "10", "11", "12", "14", "16", "20", "24", "28", "32", "36", "40", "44", "48", "52", "56", "60", "64", "72", "80", "96"];
export const FONT_SIZES = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"];
export const FONT_WEIGHTS: [string, string][] = [["thin", "Thin"], ["extralight", "Extra light"], ["light", "Light"], ["normal", "Regular"], ["medium", "Medium"], ["semibold", "Semibold"], ["bold", "Bold"], ["extrabold", "Extra bold"], ["black", "Black"]];
export const RADII = ["none", "xs", "sm", "DEFAULT", "md", "lg", "xl", "2xl", "3xl", "4xl", "full"];
export const SHADOWS = ["none", "2xs", "xs", "sm", "DEFAULT", "md", "lg", "xl", "2xl"];
export const BORDER_WIDTHS = ["0", "1", "2", "4", "8"];
export const DISPLAYS: [string, string][] = [["block", "Block"], ["inline", "Inline"], ["inline-block", "Inline block"], ["flex", "Flex"], ["inline-flex", "Inline flex"], ["grid", "Grid"], ["hidden", "Hidden"]];
export const ALIGNS: [string, string][] = [["start", "Start"], ["center", "Center"], ["end", "End"], ["stretch", "Stretch"], ["baseline", "Baseline"]];
export const JUSTIFIES: [string, string][] = [["start", "Start"], ["center", "Center"], ["end", "End"], ["between", "Space between"], ["around", "Space around"], ["evenly", "Space evenly"]];

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** Only plain classes are the panel's: `md:p-4` and `hover:bg-x` belong to their breakpoint or state. */
function isBase(token: string): boolean {
  if (token.startsWith("!") || token.endsWith("!")) return false;
  let depth = 0;
  for (const ch of token) {
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === ":" && depth === 0) return false;
  }
  return true;
}

/** The class for a control's value: `pt-4`, `text-[#ff0000]`, `-mt-2`, `rounded` for DEFAULT. */
export function classFor(prop: Prop, value: string): string {
  const { prefix, bare } = SPECS[prop];
  if (!prefix) return value;
  if (bare !== undefined && value === bare) return prefix;
  if (value.startsWith("-") && /^[mp]/.test(prop)) return `-${prefix}-${value.slice(1)}`;
  return `${prefix}-${value}`;
}

type Side = string | null;
export type Sides = { t: Side; r: Side; b: Side; l: Side };

/** The class names a project's theme adds, by namespace: `--text-display` is `text-display`. */
export function themeNames(css: string, ns: string): string[] {
  const out = new Set<string>();
  for (const block of themeBlocks(css)) {
    for (const m of block.matchAll(new RegExp(`--${ns}-([\\w.-]+?)\\s*:\\s*([^;]+);`, "g"))) {
      const name = m[1]!;
      if (name.includes("--") || name === "*") continue; // --text-lg--line-height is part of text-lg
      if (m[2]!.trim() === "initial") out.delete(name);
      else out.add(name);
    }
  }
  return [...out];
}

/** The bodies of the stylesheet's @theme blocks. */
function themeBlocks(css: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/@theme\b[^{;]*\{/g)) {
    let depth = 1, i = m.index + m[0].length;
    const from = i;
    for (; i < css.length && depth; i++) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; }
    out.push(css.slice(from, i - 1));
  }
  return out;
}

/** Only the stylesheet's @theme blocks, as CSS: what its utilities need to know. */
export const themeSource = (css: string) => themeBlocks(css).map((b) => `@theme {${b}}`).join("\n");

export type ColorToken = { name: string; value: string };

/**
 * The colours a stylesheet's @theme defines (`--color-brand: oklch(…)` is `brand`), and whether it
 * clears Tailwind's own palette (`--color-*: initial`).
 */
export function themeColors(css: string): { tokens: ColorToken[]; clearsDefaults: boolean } {
  const map = new Map<string, string>();
  let clearsDefaults = false;
  for (const block of themeBlocks(css)) {
    for (const m of block.matchAll(/--color-([\w.*-]+)\s*:\s*([^;]+);/g)) {
      const name = m[1]!, v = m[2]!.trim();
      if (name === "*") { if (v === "initial") { clearsDefaults = true; map.clear(); } continue; }
      if (v === "initial") map.delete(name);
      else map.set(name, v);
    }
  }
  return { tokens: [...map].map(([name, value]) => ({ name, value })), clearsDefaults };
}

/** Tailwind's palette as rows of hues, each with its shades from 50 to 950; black and white apart. */
export function paletteRows(tokens: ColorToken[]): { hues: { hue: string; shades: ColorToken[] }[]; plain: ColorToken[] } {
  const hues = new Map<string, ColorToken[]>();
  const plain: ColorToken[] = [];
  for (const t of tokens) {
    const m = t.name.match(/^([a-z]+)-(\d{2,3})$/);
    if (m) (hues.get(m[1]!) ?? hues.set(m[1]!, []).get(m[1]!)!).push(t);
    else plain.push(t);
  }
  return { hues: [...hues].map(([hue, shades]) => ({ hue, shades })), plain };
}

/** What a typed width or height means as a value: `64`, `1/2`, `full`, or `[320px]` for a length. Undefined when it means nothing. */
export function sizeValue(input: string): string | null | undefined {
  const v = input.trim().replace(/\s+/g, "");
  if (!v) return null;
  if (/^(auto|full|screen|svh|dvh|lvh|fit|min|max|px|prose)$/.test(v)) return v;
  if (/^\d+(\.5)?$/.test(v) || /^\d+\/\d+$/.test(v)) return v;
  if (/^\d*\.?\d+(px|rem|em|%|vh|vw|svh|dvh|ch)$/.test(v)) return `[${v}]`;
  if (/^\[[^\]\s]+\]$/.test(v)) return v;
  return undefined;
}

/** What a typed padding, margin or gap means: a step (`4`, `0.5`, `px`), `auto` for margins, `[12px]` for a length. Undefined when it means nothing. */
export function spaceValue(input: string, opts: { negative?: boolean; auto?: boolean } = {}): string | null | undefined {
  const v = input.trim().replace(/\s+/g, "");
  if (!v) return null;
  if (v === "px" || (opts.auto && v === "auto")) return v;
  if (/^-?\d+(\.\d+)?$/.test(v)) return v.startsWith("-") && (!opts.negative || v === "-0") ? undefined : v;
  if (/^\d*\.?\d+(px|rem|em|%|vh|vw)$/.test(v)) return `[${v}]`;
  if (/^\[[^\]\s]+\]$/.test(v)) return v;
  return undefined;
}

/** A computed length as the nearest way to write it: 16px is step `4`, 1px is `px`, 13px stays `13px`. */
export function stepOf(px: string): string {
  const n = parseFloat(px);
  if (!Number.isFinite(n)) return "";
  if (n === 1) return "px";
  const step = n / 4;
  return Number.isInteger(step * 2) ? String(step) : `${Math.round(n * 10) / 10}px`;
}

/** The value one step up or down the scale from `from` (a step, or a computed one off the scale). */
export function nudge(scale: string[], from: string | null, dir: 1 | -1, by = 1): string {
  // In steps of 4px: `px` is a quarter step, `13px` or `[13px]` is 3.25.
  const num = (s: string) => (s === "px" ? 0.25 : /px\]?$/.test(s) ? parseFloat(s.replace("[", "")) / 4 : parseFloat(s));
  const cur = from === null || from === "" ? 0 : num(from);
  if (!Number.isFinite(cur)) return scale[0]!;
  const sorted = scale.filter((s) => Number.isFinite(num(s)));
  let i = dir > 0 ? sorted.findIndex((s) => num(s) > cur) : sorted.findLastIndex((s) => num(s) < cur);
  if (i < 0) return dir > 0 ? sorted.at(-1)! : sorted[0]!;
  i = Math.max(0, Math.min(sorted.length - 1, i + dir * (by - 1)));
  return sorted[i]!;
}

/** A colour typed by hand as a value: `[#ff0000]` from `#f00`, `ff0000` or an `oklch(…)`. */
export function customColor(input: string): string | undefined {
  const v = input.trim();
  const hex = v.replace(/^#/, "");
  if (/^([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return `[#${hex.toLowerCase()}]`;
  if (/^(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([^)]*\)$/i.test(v)) return `[${v.replace(/\s+/g, "_")}]`;
  return undefined;
}

/** The class helpers, taught the project's theme (its globals.css, or nothing for Tailwind's defaults). */
export function classTools(themeCss = "") {
  const extra = (ns: string) => themeNames(themeCss, ns);
  const merge = extendTailwindMerge({
    extend: { theme: { text: extra("text"), radius: extra("radius"), shadow: extra("shadow"), "font-weight": extra("font-weight") } },
  });
  const memo = new Map<string, boolean>();
  /** Whether `token` is a class of the control's group: each one replaces the other, both ways. */
  const isMember = (token: string, prop: Prop) => {
    const key = `${prop} ${token}`;
    let hit = memo.get(key);
    if (hit === undefined) {
      const { sample } = SPECS[prop];
      hit = isBase(token) && (token === sample || (merge(`${sample} ${token}`) === token && merge(`${token} ${sample}`) === sample));
      memo.set(key, hit);
    }
    return hit;
  };

  /** The control's value in these classes, or null when none of them sets it. */
  const read = (classes: string, prop: Prop): string | null => {
    const token = words(classes).filter((t) => isMember(t, prop)).at(-1);
    if (!token) return null;
    const { prefix, bare } = SPECS[prop];
    if (!prefix) return token;
    if (token === prefix) return bare ?? null;
    if (token.startsWith("-")) return "-" + token.slice(prefix.length + 2);
    return token.slice(prefix.length + 1);
  };

  /** `classes` with `put` where the first of `out` was (or at the end), the rest of `out` gone, conflicts merged away. */
  const replace = (classes: string, out: (t: string) => boolean, put: string[]) => {
    const tokens = words(classes);
    const at = tokens.findIndex(out);
    const kept = tokens.filter((t) => !out(t));
    const where = at < 0 ? kept.length : tokens.slice(0, at).filter((t) => !out(t)).length;
    kept.splice(where, 0, ...put);
    return merge(kept.join(" "));
  };

  /** Sets the control to `value` (null removes it), keeping the class where the old one stood. */
  const apply = (classes: string, prop: Prop, value: string | null) =>
    replace(classes, (t) => isMember(t, prop), value === null ? [] : [classFor(prop, value)]);

  const groups = (kind: "p" | "m") => [kind, `${kind}x`, `${kind}y`, `${kind}t`, `${kind}r`, `${kind}b`, `${kind}l`] as Prop[];

  /** Padding or margin per side, as Tailwind applies it: a side's own class, else its axis, else all four. */
  const sides = (classes: string, kind: "p" | "m"): Sides => {
    const [all, x, y, t, r, b, l] = groups(kind).map((p) => read(classes, p)) as [Side, Side, Side, Side, Side, Side, Side];
    return { t: t ?? y ?? all, r: r ?? x ?? all, b: b ?? y ?? all, l: l ?? x ?? all };
  };

  /** Sets one side (or, with side "all", every side), and writes the four back in as few classes as say it. */
  const setSide = (classes: string, kind: "p" | "m", side: keyof Sides | "all", value: string | null) => {
    const s = sides(classes, kind);
    if (side === "all") s.t = s.r = s.b = s.l = value;
    else s[side] = value;
    const c = (p: string, v: string | null) => (v === null ? [] : [classFor(p as Prop, v)]);
    const put: string[] = [];
    if (s.t === s.r && s.r === s.b && s.b === s.l) put.push(...c(kind, s.t));
    else {
      if (s.t === s.b && s.t !== null) put.push(...c(`${kind}y`, s.t));
      else put.push(...c(`${kind}t`, s.t), ...c(`${kind}b`, s.b));
      if (s.l === s.r && s.l !== null) put.push(...c(`${kind}x`, s.l));
      else put.push(...c(`${kind}r`, s.r), ...c(`${kind}l`, s.l));
    }
    const group = groups(kind);
    return replace(classes, (t) => group.some((p) => isMember(t, p)), put);
  };

  return { merge, read, apply, sides, setSide, isMember };
}

export type ClassTools = ReturnType<typeof classTools>;
