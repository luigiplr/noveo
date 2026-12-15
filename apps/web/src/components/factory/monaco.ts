// Monaco (VS Code's editor), bundled with the page: no CDN, since the page is cross-origin
// isolated. Loaded only when the Files tab first opens (see FilesPane's lazy import).
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker.js?worker";
import CssWorker from "monaco-editor/languages/features/css/css.worker.js?worker";
import HtmlWorker from "monaco-editor/languages/features/html/html.worker.js?worker";
import TsWorker from "monaco-editor/languages/features/typescript/ts.worker.js?worker";
import { registerFormatter } from "@/format/monacoFormat";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

// The app is JavaScript with JSX (Next.js App Router). Its packages' types are not on the
// page, so only syntax is checked: no red squiggles under `import Link from "next/link"`.
const ts = monaco.typescript;
for (const d of [ts.javascriptDefaults, ts.typescriptDefaults]) {
  d.setCompilerOptions({
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    jsx: ts.JsxEmit.Preserve,
    allowJs: true,
    allowNonTsExtensions: true,
    esModuleInterop: true,
  });
  d.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
}

/** A CSS colour (oklch included) as #rrggbb. */
function hex(css: string) {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css.trim() || "#000";
  c.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = c.getImageData(0, 0, 1, 1).data;
  return "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");
}

/** Monaco themes from the page's tokens, so the editor sits in the app's light or dark. */
export function defineThemes() {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => hex(css.getPropertyValue(n));
  const dark = document.documentElement.classList.contains("dark");
  const name = dark ? "factory-dark" : "factory-light";
  monaco.editor.defineTheme(name, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: chrome(v, dark),
  });
  return name;
}

/** The editor chrome from the app's tokens, shared by Monaco's fallback theme and Shiki's. */
function chrome(v: (n: string) => string, dark: boolean): Record<string, string> {
  return {
      "editor.background": v("--term-bg"),
      "editor.foreground": v("--foreground"),
      "editorLineNumber.foreground": v("--muted-foreground") + "80",
      "editorLineNumber.activeForeground": v("--foreground"),
      "editor.lineHighlightBackground": v("--muted") + (dark ? "80" : "a0"),
      "editor.lineHighlightBorder": "#00000000",
      "editorCursor.foreground": v("--agent"),
      "editorGutter.background": v("--term-bg"),
      "editorWidget.background": v("--popover"),
      "editorWidget.border": v("--border"),
      "scrollbarSlider.background": v("--muted-foreground") + "30",
      "scrollbarSlider.hoverBackground": v("--muted-foreground") + "50",
      "editorIndentGuide.background1": v("--border"),
      focusBorder: "#00000000",
      // The Versions diff (DiffView): additions and removals in the app's own green and red.
      "diffEditor.insertedLineBackground": v("--ok") + (dark ? "1c" : "17"),
      "diffEditor.insertedTextBackground": v("--ok") + (dark ? "3d" : "33"),
      "diffEditor.removedLineBackground": v("--destructive") + (dark ? "1c" : "12"),
      "diffEditor.removedTextBackground": v("--destructive") + (dark ? "3d" : "2b"),
      "diffEditorGutter.insertedLineBackground": v("--ok") + (dark ? "2e" : "26"),
      "diffEditorGutter.removedLineBackground": v("--destructive") + (dark ? "2e" : "1f"),
      "diffEditor.border": v("--border"),
      "diffEditor.diagonalFill": v("--border") + "90",
      "diffEditor.unchangedRegionBackground": v("--surface"),
      "diffEditor.unchangedRegionForeground": v("--muted-foreground"),
      "diffEditor.unchangedCodeBackground": v("--muted") + "40",
  };
}

loader.config({ monaco });
registerFormatter(monaco);
export { monaco };

// Syntax colours come from Shiki (VS Code's own TextMate grammars), not Monaco's simpler
// tokenizers: JSX tags, YAML, shell and the rest highlight as they do in VS Code. The
// themes are GitHub's, with the editor chrome taken from the app's tokens (defineThemes).
const LANGS = ["javascript", "jsx", "typescript", "tsx", "json", "jsonc", "css", "scss", "html", "markdown", "mdx", "yaml", "toml", "shellscript", "dotenv", "sql", "xml", "graphql", "dockerfile", "ini", "diff"] as const;
type Shiki = { highlighter: Awaited<ReturnType<typeof import("shiki")["createHighlighter"]>>; bundledThemes: typeof import("shiki")["bundledThemes"]; shikiToMonaco: typeof import("@shikijs/monaco")["shikiToMonaco"] };
let shiki: Promise<Shiki | null> | null = null;

function loadShiki(): Promise<Shiki | null> {
  return (shiki ??= (async () => {
    const [{ createHighlighter, bundledThemes }, { shikiToMonaco }, { createJavaScriptRegexEngine }] = await Promise.all([import("shiki"), import("@shikijs/monaco"), import("shiki/engine/javascript")]);
    // Shiki's JavaScript regex engine, as in the chat's code blocks: no Oniguruma Wasm to load.
    const highlighter = await createHighlighter({ themes: [], langs: [...LANGS], engine: createJavaScriptRegexEngine() });
    for (const id of LANGS) if (!monaco.languages.getLanguages().some((l) => l.id === id)) monaco.languages.register({ id });
    return { highlighter, bundledThemes, shikiToMonaco };
  })().catch((e) => { console.warn("[factory] editor colours fall back to Monaco's", e); shiki = null; return null; }));
}

/**
 * Shiki's grammars plus a GitHub theme whose editor chrome comes from the app's tokens as
 * they are now (light or dark), registered under `name`. Call again after a theme switch.
 */
export async function shikiReady(name: string): Promise<void> {
  const s = await loadShiki();
  if (!s) return;
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => hex(css.getPropertyValue(n));
  const dark = name === "factory-dark";
  const base = (await s.bundledThemes[dark ? "github-dark-default" : "github-light-default"]()).default;
  await s.highlighter.loadTheme({ ...base, name, colors: { ...base.colors, ...chrome(v, dark) } });
  s.shikiToMonaco(s.highlighter, monaco);
}

export function languageOf(path: string) {
  const name = path.split("/").pop() ?? path;
  if (/\.(jsx?|mjs|cjs)$/.test(name)) return "javascript"; // VS Code's grammar: JSX included
  if (name.endsWith(".tsx")) return "tsx";
  if (/\.(ts|mts|cts)$/.test(name)) return "typescript";
  if (/^(tsconfig|jsconfig)\.json$|\.jsonc$/.test(name)) return "jsonc";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".scss")) return "scss";
  if (name.endsWith(".css")) return "css";
  if (/\.html?$/.test(name)) return "html";
  if (name.endsWith(".mdx")) return "mdx";
  if (name.endsWith(".md")) return "markdown";
  if (/\.ya?ml$/.test(name)) return "yaml";
  if (name.endsWith(".toml")) return "toml";
  if (/^\.env(\..*)?$/.test(name)) return "dotenv";
  if (/\.(sh|bash|zsh)$/.test(name)) return "shellscript";
  if (name.startsWith("Dockerfile")) return "dockerfile";
  if (/\.(sql)$/.test(name)) return "sql";
  if (/\.(xml|svg)$/.test(name)) return "xml";
  if (/\.(graphql|gql)$/.test(name)) return "graphql";
  if (/\.(ini|cfg)$|^\.npmrc$|^\.editorconfig$/.test(name)) return "ini";
  if (/\.(diff|patch)$/.test(name)) return "diff";
  return "plaintext";
}
