// The project's colour tokens (CSS custom properties: Tailwind v4's @theme, shadcn's :root) and
// which of them a Figma frame's colours are. culori parses any CSS colour (oklch, hsl, hex…) and
// measures how far apart two are (CIEDE2000), so a frame's #2563EB finds the project's
// --color-brand: oklch(0.55 0.2 260) without either side being written the same way.
import { differenceCiede2000, formatHex, parse } from "culori";
import type { UsedColor } from "./describe.ts";

export type Token = { name: string; hex: string };
export type TokenMatch = { color: UsedColor; token: Token | null };

/** Close enough to be the same colour: about what a careful eye just notices. */
const SAME = 3;

/** Custom properties that are colours, from CSS text. The first definition wins (light before .dark). */
export function cssColorTokens(css: string): Token[] {
  const raw = new Map<string, string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
    if (!raw.has(m[1]!)) raw.set(m[1]!, m[2]!.trim());
  }
  const resolve = (value: string, seen = 0): string => {
    const ref = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(value);
    return ref && seen < 4 && raw.has(ref[1]!) ? resolve(raw.get(ref[1]!)!, seen + 1) : value;
  };
  const out: Token[] = [];
  for (const [name, value] of raw) {
    // shadcn's older "222 47% 11%" form, used as hsl(var(--x)).
    const v = resolve(value);
    const color = parse(/^\d+(\.\d+)?\s+\d+(\.\d+)?%\s+\d+(\.\d+)?%$/.test(v) ? `hsl(${v})` : v);
    if (color) out.push({ name, hex: formatHex(color) });
  }
  return out;
}

const diff = differenceCiede2000();

/** Each colour with the project token it matches, or null. Alpha is left out of the match. */
export function matchColors(colors: UsedColor[], tokens: Token[]): TokenMatch[] {
  return colors.map((color) => {
    const c = parse(color.hex.split("/")[0]!);
    let best: Token | null = null;
    let distance = SAME;
    if (c) for (const t of tokens) {
      const d = diff(c, t.hex);
      if (d < distance) { distance = d; best = t; }
    }
    return { color, token: best };
  });
}

/** A token as the project writes it: a Tailwind v4 class name for --color-*, var() otherwise. */
export const tokenUse = (t: Token) => (t.name.startsWith("--color-") ? `${t.name.slice(8)} (bg-${t.name.slice(8)}, text-…)` : `var(${t.name})`);
