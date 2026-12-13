// Monaco (VS Code's editor), bundled with the page: no CDN, since the page is cross-origin
// isolated. Loaded only when the Files tab first opens (see FilesPane's lazy import).
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker.js?worker";
import CssWorker from "monaco-editor/languages/features/css/css.worker.js?worker";
import HtmlWorker from "monaco-editor/languages/features/html/html.worker.js?worker";
import TsWorker from "monaco-editor/languages/features/typescript/ts.worker.js?worker";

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
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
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
    colors: {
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
    },
  });
  return name;
}

loader.config({ monaco });
export { monaco };

export function languageOf(path: string) {
  if (/\.(jsx?|mjs|cjs)$/.test(path)) return "javascript";
  if (/\.tsx?$/.test(path)) return "typescript";
  if (/\.json$/.test(path)) return "json";
  if (/\.css$/.test(path)) return "css";
  if (/\.html?$/.test(path)) return "html";
  if (/\.md$/.test(path)) return "markdown";
  return "plaintext";
}
