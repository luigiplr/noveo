// Syntax highlighting for the chat's code blocks: shiki's core with only the languages the
// agent writes, on the JavaScript regex engine (no Wasm), in its own chunk that loads on
// the first code block. Both themes at once, as CSS variables: the page's theme picks one.
import type { HighlighterCore } from "shiki/core";

const ALIASES: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", mts: "typescript",
  sh: "bash", shell: "bash", zsh: "bash", console: "bash", shellscript: "bash", jsonc: "json", json5: "json",
  htm: "html", xml: "html", svg: "html",
};
export const LANGS = new Set(["javascript", "typescript", "jsx", "tsx", "css", "json", "bash", "html"]);
export const langOf = (lang: string | undefined) => {
  const l = (lang ?? "").toLowerCase();
  const name = ALIASES[l] ?? l;
  return LANGS.has(name) ? name : null;
};

let highlighter: Promise<HighlighterCore> | undefined;
let ready: HighlighterCore | undefined;

export function loadHighlighter(): Promise<HighlighterCore> {
  return (highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
    const h = await createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
      themes: [import("shiki/dist/themes/github-light-default.mjs"), import("shiki/dist/themes/github-dark-default.mjs")],
      langs: [
        import("shiki/dist/langs/javascript.mjs"),
        import("shiki/dist/langs/typescript.mjs"),
        import("shiki/dist/langs/jsx.mjs"),
        import("shiki/dist/langs/tsx.mjs"),
        import("shiki/dist/langs/css.mjs"),
        import("shiki/dist/langs/json.mjs"),
        import("shiki/dist/langs/bash.mjs"),
        import("shiki/dist/langs/html.mjs"),
      ],
    });
    ready = h;
    return h;
  })());
}

/** The code as highlighted HTML (inner lines only), or null while shiki loads or for another language. */
export function highlight(code: string, lang: string | undefined): string | null {
  const name = langOf(lang);
  if (!ready || !name) return null;
  try {
    const html = ready.codeToHtml(code, {
      lang: name,
      themes: { light: "github-light-default", dark: "github-dark-default" },
      defaultColor: false,
    });
    // Keep the <code> contents: the block's own <pre> carries the frame.
    const m = html.match(/<code>([\s\S]*)<\/code>/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export const highlighterReady = () => !!ready;
