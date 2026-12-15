// Format Document (Shift+Alt+F, or the context menu) in the Files tab's editor, with Biome's
// formatter in the tab (./format.ts). The Wasm loads on the first format, not with the editor.
import type * as Monaco from "monaco-editor";
import { formatCode, projectFormatOptions } from "./format";

// Monaco's ids for JS (JSX included) and JSON, and Shiki's for TSX/JSX/JSONC (src/components/factory/monaco.ts).
const LANGUAGES = ["javascript", "jsx", "typescript", "tsx", "json", "jsonc", "css"];
const APP_ROOT = "/home/user/app/";

export function registerFormatter(monaco: typeof Monaco) {
  // Monaco's own formatters would compete with this one (and ignore the project's config).
  const off = { documentFormattingEdits: false, documentRangeFormattingEdits: false };
  for (const d of [monaco.typescript.javascriptDefaults, monaco.typescript.typescriptDefaults]) d.setModeConfiguration({ ...d.modeConfiguration, ...off });
  monaco.json.jsonDefaults.setModeConfiguration({ ...monaco.json.jsonDefaults.modeConfiguration, ...off });
  monaco.css.cssDefaults.setModeConfiguration({ ...monaco.css.cssDefaults.modeConfiguration, ...off });
  for (const language of LANGUAGES) {
    monaco.languages.registerDocumentFormattingEditProvider(language, {
      displayName: "Biome",
      async provideDocumentFormattingEdits(model, _options, token) {
        const path = model.uri.path.startsWith(APP_ROOT) ? model.uri.path.slice(APP_ROOT.length) : model.uri.path;
        const text = model.getValue();
        let formatted: string;
        try {
          formatted = await formatCode(path, text, await projectFormatOptions());
        } catch (e) {
          // A syntax error: leave the text as it is. The editor already marks the error.
          console.warn("[format]", path, String(e).split("\n", 1)[0]);
          return [];
        }
        if (token.isCancellationRequested || formatted === text || model.getValue() !== text) return [];
        return [{ range: model.getFullModelRange(), text: formatted }];
      },
    });
  }
}
