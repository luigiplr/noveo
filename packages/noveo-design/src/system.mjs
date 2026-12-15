// A design system as this plugin keeps it, and the importers that make one from what people
// have: a shadcn or tweakcn theme (CSS variables on :root and .dark), a Tailwind 4 @theme block,
// any stylesheet's custom properties, or design tokens as JSON (the W3C format with $value and
// $type, and Tokens Studio's value and type). Colours are kept as OKLCH strings, which is what a
// Noveo project's tokens use; culori parses and converts every CSS colour format.
//
//   { name, colors: { token: "oklch(…)" }, dark: { token: "oklch(…)" }, fonts: { sans, display, mono },
//     radius: { sm, md, lg, … }, shadows: { sm, md, … }, warnings: [] }
import { oklch, parse } from "culori";

const TOKEN = /^[a-z][a-z0-9-]{0,47}$/;

/** A token's name in the project's style: lowercase words joined by hyphens. */
export function tokenName(raw) {
  const t = String(raw).trim().replace(/^--/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return TOKEN.test(t) ? t : null;
}

/** shadcn's colours before v4 are bare HSL channels ("222.2 84% 4.9%"). */
const BARE_HSL = /^(-?[\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?))?$/;

/** Any CSS colour as an OKLCH string (rounded so diffs stay readable), or null. */
export function toOklch(value) {
  let v = String(value).trim();
  const bare = BARE_HSL.exec(v);
  if (bare) v = `hsl(${bare[1]} ${bare[2]}% ${bare[3]}%${bare[4] ? ` / ${bare[4]}` : ""})`;
  const c = parse(v);
  if (!c) return null;
  const o = oklch(c);
  if (!o) return null;
  const r = (n, d) => Number((n ?? 0).toFixed(d));
  const alpha = o.alpha !== undefined && o.alpha < 1 ? ` / ${r(o.alpha, 3)}` : "";
  return `oklch(${r(o.l, 4)} ${r(o.c, 4)} ${r(o.h ?? 0, 2)}${alpha})`;
}

/** A font-family value's first family, without quotes. */
export const firstFamily = (stack) => String(stack).split(",")[0].trim().replace(/^["']|["']$/g, "");

/** A length a radius can be (0.5rem, 8px, calc(...) is left out). */
const LENGTH = /^\d+(\.\d+)?(rem|px|em)$/;

const empty = (name) => ({ name, colors: {}, dark: {}, fonts: {}, radius: {}, shadows: {}, warnings: [] });

/** Which font role a variable fills: --font-sans, --font-heading → display, --font-mono. */
function fontRole(name) {
  if (/mono|code/.test(name)) return "mono";
  if (/display|heading|serif|title/.test(name)) return "display";
  if (/sans|body|base|text|ui/.test(name) || name === "font") return "sans";
  return null;
}

// --- CSS --------------------------------------------------------------------------------------

/** Strips comments, then yields each rule's selector (with any wrapping at-rule) and its declarations. */
function* rules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      stack.push({ head: src.slice(start, i).trim(), at: i + 1 });
      start = i + 1;
    } else if (ch === "}") {
      const open = stack.pop();
      if (!open) { start = i + 1; continue; }
      const body = src.slice(open.at, i);
      // Only the innermost blocks hold declarations we read.
      if (!body.includes("{")) yield { head: open.head, outer: stack.map((s) => s.head), body };
      start = i + 1;
    }
  }
}

const declarations = (body) => body.split(";").map((d) => d.trim()).filter(Boolean).flatMap((d) => {
  const i = d.indexOf(":");
  return i > 0 ? [[d.slice(0, i).trim(), d.slice(i + 1).trim().replace(/\s*!important$/, "")]] : [];
});

const isDark = (head, outer) => /\.dark\b|\[data-theme=["']?dark|\[data-mode=["']?dark/.test(head) || outer.some((o) => /prefers-color-scheme:\s*dark/.test(o));

/**
 * A system from a stylesheet: the custom properties of :root, html, body, @theme and the light
 * and dark theme selectors. var() references are followed within the sheet (Tailwind 4 maps
 * --color-primary: var(--primary)).
 */
export function fromCss(css, name = "Imported") {
  const light = new Map();
  const dark = new Map();
  for (const { head, outer, body } of rules(css)) {
    const where = `${outer.join(" ")} ${head}`;
    const themeLike = /(^|[\s,])(:root|html|body|:host)\b|@theme|\.light\b|\[data-theme|\.dark\b/.test(where);
    if (!themeLike) continue;
    const target = isDark(head, outer) ? dark : light;
    for (const [k, v] of declarations(body)) if (k.startsWith("--")) target.set(k.slice(2), v);
  }
  const resolve = (map, v, depth = 0) => {
    const m = /^var\(\s*--([\w-]+)\s*(?:,\s*([^)]+))?\)$/.exec(v);
    if (!m || depth > 8) return v;
    const next = map.get(m[1]) ?? light.get(m[1]) ?? m[2];
    return next === undefined ? v : resolve(map, next.trim(), depth + 1);
  };
  const sys = empty(name);
  const take = (map, into, isDarkSet) => {
    for (const [rawKey, rawVal] of map) {
      const val = resolve(map, rawVal);
      const key = rawKey.replace(/^color-/, "");
      if (/^font-/.test(rawKey) || /^font(-family)?$/.test(rawKey)) {
        if (isDarkSet) continue;
        const role = fontRole(rawKey.replace(/^font-?(family-?)?/, "") || "sans");
        if (role && !sys.fonts[role] && !/^var\(/.test(val)) sys.fonts[role] = firstFamily(val);
        continue;
      }
      if (/^radius(-|$)/.test(rawKey)) {
        if (isDarkSet) continue;
        if (rawKey === "radius" && LENGTH.test(val)) Object.assign(sys.radius, radiusScale(val));
        else if (LENGTH.test(val)) sys.radius[rawKey.replace(/^radius-/, "")] = val;
        continue;
      }
      if (/^shadow(-|$)/.test(rawKey)) {
        if (!isDarkSet && !/^var\(/.test(val)) sys.shadows[rawKey.replace(/^shadow-?/, "") || "md"] = val;
        continue;
      }
      const color = toOklch(val);
      const t = tokenName(key);
      if (color && t) into[t] = color;
    }
  };
  take(light, sys.colors, false);
  take(dark, sys.dark, true);
  for (const k of Object.keys(sys.dark)) if (!(k in sys.colors)) { sys.colors[k] = sys.dark[k]; }
  if (!Object.keys(sys.colors).length) sys.warnings.push("No colours found. A theme sets them as custom properties on :root, like --primary: oklch(…).");
  return sys;
}

/** shadcn's single --radius as Tailwind's scale, the way shadcn's own theme derives it. */
export function radiusScale(r) {
  const m = /^(\d+(?:\.\d+)?)(rem|px|em)$/.exec(r);
  if (!m) return {};
  const n = Number(m[1]);
  const px = m[2] === "px" ? 1 : 16;
  const at = (dPx) => `${Number(Math.max(0, n + dPx / px).toFixed(4))}${m[2]}`;
  return { sm: at(-4), md: at(-2), lg: r, xl: at(4) };
}

// --- JSON tokens --------------------------------------------------------------------------------

/** Every token leaf in a W3C (DTCG) or Tokens Studio file, with its path, type and value. */
function* leaves(node, path = [], inheritedType) {
  if (!node || typeof node !== "object") return;
  const type = node.$type ?? node.type ?? inheritedType;
  if ("$value" in node || ("value" in node && (typeof node.value !== "object" || node.value === null || Array.isArray(node.value) || node.type))) {
    yield { path, type, value: "$value" in node ? node.$value : node.value };
    return;
  }
  for (const [k, v] of Object.entries(node)) if (!k.startsWith("$")) yield* leaves(v, [...path, k], type);
}

/** A system from design tokens JSON. Aliases ("{color.brand.500}") are followed. */
export function fromTokens(json, name = "Imported") {
  const all = [...leaves(json)];
  const byPath = new Map(all.map((l) => [l.path.join("."), l]));
  const resolve = (v, depth = 0) => {
    const m = typeof v === "string" ? /^\{([^}]+)\}$/.exec(v.trim()) : null;
    if (!m || depth > 8) return v;
    const hit = byPath.get(m[1]);
    return hit ? resolve(hit.value, depth + 1) : v;
  };
  const sys = empty(name);
  for (const l of all) {
    const value = resolve(l.value);
    const p = l.path.map((s) => s.toLowerCase());
    const darkSet = p.some((s) => s === "dark");
    // Group names lead the path (color.semantic.brand); inner ones stay (color.base.900 → base-900).
    const rest = p.filter((s) => s !== "light" && s !== "dark");
    while (rest.length > 1 && ["color", "colors", "semantic", "theme", "global", "tokens", "font", "fonts", "radius", "radii", "shadow", "shadows"].includes(rest[0])) rest.shift();
    const type = String(l.type ?? "").toLowerCase();
    if (type === "color" || (!type && toOklch(value) && /colou?r/.test(p[0] ?? ""))) {
      const c = toOklch(value);
      const t = tokenName(rest.join("-"));
      if (c && t) (darkSet ? sys.dark : sys.colors)[t] = c;
    } else if (type === "fontfamily" || type === "fontfamilies" || (/font/.test(p[0] ?? "") && /famil/.test(p.join(".")))) {
      const fam = Array.isArray(value) ? value[0] : firstFamily(value);
      const role = fontRole(rest.join("-")) ?? "sans";
      if (fam && !sys.fonts[role]) sys.fonts[role] = String(fam);
    } else if ((type === "dimension" || type === "borderradius" || !type) && p.some((s) => /radius|radii|rounded/.test(s)) && typeof value === "string") {
      const v = value.trim();
      const key = tokenName(rest.filter((s) => !/radius|radii|rounded|border/.test(s)).join("-")) ?? "md";
      if (LENGTH.test(v)) sys.radius[key] = v;
    } else if ((type === "shadow" || type === "boxshadow") && !darkSet) {
      const key = tokenName(rest.filter((s) => !/shadow|elevation/.test(s)).join("-")) ?? "md";
      sys.shadows[key] = shadowCss(value);
    }
  }
  for (const k of Object.keys(sys.dark)) if (!(k in sys.colors)) sys.colors[k] = sys.dark[k];
  if (!Object.keys(sys.colors).length) sys.warnings.push("No colour tokens found. Each needs a $value (or value) and a $type of color.");
  return sys;
}

/** A shadow token (a string, or W3C's { offsetX, offsetY, blur, spread, color }, or a list) as CSS. */
function shadowCss(v) {
  if (typeof v === "string") return v;
  const one = (s) => [s.inset ? "inset" : "", s.offsetX ?? s.x ?? "0", s.offsetY ?? s.y ?? "0", s.blur ?? "0", s.spread ?? "0", s.color ?? "rgb(0 0 0 / 0.1)"].map((x) => (typeof x === "number" ? `${x}px` : x)).filter(Boolean).join(" ");
  return Array.isArray(v) ? v.map(one).join(", ") : v && typeof v === "object" ? one(v) : String(v);
}

// --- either --------------------------------------------------------------------------------------

/** Reads whatever was pasted: JSON tokens, or CSS. */
export function importSystem(source, name) {
  const text = String(source ?? "").trim();
  if (!text) throw new Error("Paste a theme's CSS or a design tokens JSON file.");
  if (/^[[{]/.test(text)) {
    let json;
    try { json = JSON.parse(text); } catch { json = null; }
    if (json) return fromTokens(json, name || json.name || "Imported");
  }
  return fromCss(text, name || "Imported");
}

/** One line about a system, for the agent. */
export function summary(sys) {
  const fonts = Object.entries(sys.fonts).map(([r, f]) => `${r} ${f}`).join(", ");
  return [
    `${sys.name}: ${Object.keys(sys.colors).length} colours${Object.keys(sys.dark).length ? ` (${Object.keys(sys.dark).length} with a dark value)` : ""}`,
    fonts && `fonts ${fonts}`,
    Object.keys(sys.radius).length && `radius ${Object.entries(sys.radius).map(([k, v]) => `${k} ${v}`).join(", ")}`,
    Object.keys(sys.shadows).length && `${Object.keys(sys.shadows).length} shadows`,
  ].filter(Boolean).join("; ");
}

