// tree-sitter in the page for code_outline (../outline.ts), loaded on its first call: the runtime
// and each grammar are wasm files served beside the app (Vite `?url` assets, no CDN), and a
// grammar is fetched only when a file of its language comes up. The grammars are the prebuilt
// ones VS Code ships (@vscode/tree-sitter-wasm), built from the tree-sitter project's own.
import { Language, Parser } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import cssUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-css.wasm?url";
import javascriptUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm?url";
import phpUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-php.wasm?url";
import pythonUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm?url";
import tsxUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm?url";
import typescriptUrl from "@vscode/tree-sitter-wasm/wasm/tree-sitter-typescript.wasm?url";
import { GRAMMAR, outlineSource, type FileOutline, type Grammar, type Lang } from "./symbols";

const URLS: Record<Grammar, string> = { css: cssUrl, javascript: javascriptUrl, php: phpUrl, python: pythonUrl, tsx: tsxUrl, typescript: typescriptUrl };

let parser: Promise<Parser> | undefined;
const languages = new Map<Grammar, Promise<Language>>();

function load(g: Grammar) {
  parser ??= Parser.init({ locateFile: () => runtimeUrl }).then(() => new Parser());
  let l = languages.get(g);
  if (!l) {
    l = parser.then(() => Language.load(URLS[g]));
    // A failed fetch can be tried again on the next call.
    l.catch(() => languages.delete(g));
    languages.set(g, l);
  }
  return Promise.all([parser, l]);
}

// Outlines by language and content hash: an unchanged file isn't parsed again, whatever its path.
// Insertion order evicts the oldest past the cap.
const cache = new Map<string, FileOutline>();
const CACHE_MAX = 4000;

async function hash(text: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d.subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** One file's outline, parsed once per content. */
export async function outlineOf(lang: Lang, text: string): Promise<FileOutline> {
  const key = `${lang}:${await hash(text)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [p, language] = await load(GRAMMAR[lang]);
  // setLanguage and parse run with no await between them, so calls side by side share one parser.
  const o = outlineSource(p, language, lang, text);
  cache.set(key, o);
  const oldest = cache.size > CACHE_MAX ? cache.keys().next().value : undefined;
  if (oldest) cache.delete(oldest);
  return o;
}
