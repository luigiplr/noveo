// The formatter's options from a project's own config: biome.json(c) first, then Prettier's
// (.prettierrc in JSON or YAML, or package.json's "prettier"). Only the cheap, common ones:
// indent, width, quotes, semicolons, trailing commas. Kept free of browser imports so
// scripts/format-options.test.mjs can run it in Node.
import { parse as parseYaml } from "yaml";

/** dprint's global options and dprint-plugin-biome's own (https://dprint.dev/plugins/biome/config/). */
export type FormatOptions = { global: { indentWidth?: number; useTabs?: boolean; lineWidth?: number }; plugin: Record<string, unknown> };

/** The config files that matter, app-relative, in the order they win. */
export const FORMAT_CONFIG_FILES = ["biome.json", "biome.jsonc", ".prettierrc", ".prettierrc.json", ".prettierrc.yaml", ".prettierrc.yml", "package.json"] as const;

// Prettier's defaults, which most JS projects (and Noveo's starters) follow. Biome's own default is tabs.
const PRETTIER_DEFAULTS: FormatOptions["global"] = { indentWidth: 2, useTabs: false, lineWidth: 80 };
// CSS is off in dprint-plugin-biome unless asked for.
const ALWAYS = { "css.enabled": true };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);
const num = (v: unknown) => (typeof v === "number" && v > 0 && v <= 320 ? Math.floor(v) : undefined);

/** JSON with comments and trailing commas (biome.jsonc, and biome.json allows them too). */
function parseJsonc(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Strings are matched first so a "//" inside one survives; no JSONC parser is in the bundle for this one read.
    const plain = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s: string | undefined) => s ?? "").replace(/,(\s*[}\]])/g, "$1");
    try { return JSON.parse(plain); } catch { return undefined; }
  }
}

function fromBiome(c: Obj): FormatOptions {
  const f = obj(c.formatter) ?? {};
  const js = obj(obj(c.javascript)?.formatter) ?? {};
  const plugin: Obj = { ...ALWAYS };
  for (const key of ["quoteStyle", "jsxQuoteStyle", "semicolons", "trailingCommas", "arrowParentheses", "bracketSpacing", "bracketSameLine", "quoteProperties"]) {
    if (js[key] !== undefined) plugin[key] = js[key];
  }
  return {
    // Biome's own defaults where it says nothing: tabs, 2 wide, 80 columns.
    global: { indentWidth: num(f.indentWidth) ?? 2, useTabs: f.indentStyle === undefined ? true : f.indentStyle === "tab", lineWidth: num(f.lineWidth) ?? 80 },
    plugin,
  };
}

function fromPrettier(c: Obj): FormatOptions {
  const plugin: Obj = { ...ALWAYS };
  if (typeof c.singleQuote === "boolean") plugin.quoteStyle = c.singleQuote ? "single" : "double";
  if (typeof c.jsxSingleQuote === "boolean") plugin.jsxQuoteStyle = c.jsxSingleQuote ? "single" : "double";
  if (typeof c.semi === "boolean") plugin.semicolons = c.semi ? "always" : "asNeeded";
  if (c.trailingComma === "all" || c.trailingComma === "es5" || c.trailingComma === "none") plugin.trailingCommas = c.trailingComma;
  if (c.arrowParens === "always" || c.arrowParens === "avoid") plugin.arrowParentheses = c.arrowParens === "avoid" ? "asNeeded" : "always";
  if (typeof c.bracketSpacing === "boolean") plugin.bracketSpacing = c.bracketSpacing;
  return {
    global: {
      indentWidth: num(c.tabWidth) ?? PRETTIER_DEFAULTS.indentWidth,
      useTabs: typeof c.useTabs === "boolean" ? c.useTabs : PRETTIER_DEFAULTS.useTabs,
      lineWidth: num(c.printWidth) ?? PRETTIER_DEFAULTS.lineWidth,
    },
    plugin,
  };
}

/** Options from the project's config files' text (a missing file is null); defaults without one. */
export function formatOptionsFrom(read: (name: (typeof FORMAT_CONFIG_FILES)[number]) => string | null): FormatOptions {
  for (const name of ["biome.json", "biome.jsonc"] as const) {
    const c = obj(parseJsonc(read(name) ?? ""));
    if (c) return fromBiome(c);
  }
  for (const name of [".prettierrc", ".prettierrc.json", ".prettierrc.yaml", ".prettierrc.yml"] as const) {
    const text = read(name);
    if (text === null) continue;
    let c: Obj | undefined;
    try { c = obj(parseYaml(text)); } catch { c = undefined; }
    if (c) return fromPrettier(c);
  }
  const pkg = obj(parseJsonc(read("package.json") ?? ""));
  return fromPrettier(obj(pkg?.prettier) ?? {});
}
