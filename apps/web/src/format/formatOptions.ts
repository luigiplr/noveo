// The formatter's settings from a project's own config: biome.json(c) as Biome reads it, else
// Prettier's (.prettierrc in JSON or YAML, or package.json's "prettier") mapped onto Biome's
// options: indent, width, quotes, semicolons, trailing commas. Kept free of browser imports so
// scripts/format-options.test.mjs can run it in Node.
import type { Configuration, FormatterConfiguration, JsFormatterConfiguration } from "@biomejs/wasm-web";
import { parse as parseYaml } from "yaml";

/**
 * A Biome configuration for the project, and a plainer one to use if Biome refuses it (a
 * biome.json written for another Biome version can hold values this one rejects).
 */
export type FormatOptions = { config: Configuration; fallback?: Configuration };

/** The config files that matter, app-relative, in the order they win. */
export const FORMAT_CONFIG_FILES = ["biome.json", "biome.jsonc", ".prettierrc", ".prettierrc.json", ".prettierrc.yaml", ".prettierrc.yml", "package.json"] as const;

// Prettier's defaults, which most JS projects (and Noveo's starters) follow. Biome's own default is tabs.
const PRETTIER_DEFAULTS = { indentWidth: 2, useTabs: false, lineWidth: 80 };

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

// The keys Biome would resolve against other files or the disk, which the tab doesn't give it:
// `extends` names other configs, `vcs` reads .gitignore, `root` is for nested configs.
const UNRESOLVED = new Set(["extends", "vcs", "root"]);

function fromBiome(c: Obj): FormatOptions {
  const config = Object.fromEntries(Object.entries(c).filter(([k]) => !UNRESOLVED.has(k))) as Configuration;
  // The fallback: only the common options, which every Biome version spells the same way.
  const f = obj(c.formatter) ?? {};
  const js = obj(obj(c.javascript)?.formatter) ?? {};
  const jsFormatter: Obj = {};
  for (const key of ["quoteStyle", "jsxQuoteStyle", "semicolons", "trailingCommas", "arrowParentheses", "bracketSpacing", "bracketSameLine", "quoteProperties"]) {
    if (js[key] !== undefined) jsFormatter[key] = js[key];
  }
  const formatter: FormatterConfiguration = {};
  if (f.indentStyle === "space" || f.indentStyle === "tab") formatter.indentStyle = f.indentStyle;
  if (num(f.indentWidth)) formatter.indentWidth = num(f.indentWidth);
  if (num(f.lineWidth)) formatter.lineWidth = num(f.lineWidth);
  return { config, fallback: { formatter, javascript: { formatter: jsFormatter } } };
}

function fromPrettier(c: Obj): FormatOptions {
  const js: JsFormatterConfiguration = {};
  if (typeof c.singleQuote === "boolean") js.quoteStyle = c.singleQuote ? "single" : "double";
  if (typeof c.jsxSingleQuote === "boolean") js.jsxQuoteStyle = c.jsxSingleQuote ? "single" : "double";
  if (typeof c.semi === "boolean") js.semicolons = c.semi ? "always" : "asNeeded";
  if (c.trailingComma === "all" || c.trailingComma === "es5" || c.trailingComma === "none") js.trailingCommas = c.trailingComma;
  if (c.arrowParens === "always" || c.arrowParens === "avoid") js.arrowParentheses = c.arrowParens === "avoid" ? "asNeeded" : "always";
  if (typeof c.bracketSpacing === "boolean") js.bracketSpacing = c.bracketSpacing;
  const useTabs = typeof c.useTabs === "boolean" ? c.useTabs : PRETTIER_DEFAULTS.useTabs;
  return {
    config: {
      formatter: { indentStyle: useTabs ? "tab" : "space", indentWidth: num(c.tabWidth) ?? PRETTIER_DEFAULTS.indentWidth, lineWidth: num(c.printWidth) ?? PRETTIER_DEFAULTS.lineWidth },
      javascript: { formatter: js },
    },
  };
}

/** Options from the project's config files' text (a missing file is null); Prettier's defaults without one. */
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
