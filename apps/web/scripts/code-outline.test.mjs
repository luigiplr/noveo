// code_outline's reading of a syntax tree (src/tools/outline/symbols.ts), on the grammars the page
// loads (web-tree-sitter and @vscode/tree-sitter-wasm), here in Node.   node --test scripts/code-outline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Language, Parser } from "web-tree-sitter";
import { GRAMMAR, langOf, matching, outlineSource, symbolLines } from "../src/tools/outline/symbols.ts";

await Parser.init();
const parser = new Parser();
const languages = new Map();
async function outline(lang, text) {
  const g = GRAMMAR[lang];
  if (!languages.has(g)) languages.set(g, await Language.load(fileURLToPath(import.meta.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${g}.wasm`))));
  return outlineSource(parser, languages.get(g), lang, text);
}
const lines = async (lang, text) => symbolLines((await outline(lang, text)).symbols);

test("langOf: by extension, JSX with JavaScript's grammar, nothing for the rest", () => {
  assert.equal(langOf("app/page.tsx"), "tsx");
  assert.equal(langOf("lib/a.d.ts"), "typescript");
  assert.equal(langOf("x.JSX"), "javascript");
  assert.equal(langOf("wp/functions.php"), "php");
  assert.equal(langOf("README.md"), undefined);
  assert.equal(langOf("a.b/Makefile"), undefined);
});

test("TSX: exports, components, types and class members, with their lines", async () => {
  const src = [
    `import Link from "next/link";`,
    `import { cn } from "@/lib/utils";`,
    `// é ünïcode before, so offsets count UTF-16 as JavaScript does`,
    `export default function Page({ a }: Props) {`,
    `  return <div />;`,
    `}`,
    `export const Button = ({ x }: { x: number }) => <b>{x}</b>;`,
    `const Memo = memo(function Memo() { return null; });`,
    `const local = 3;`,
    `export const metadata: Metadata = { title: "x" };`,
    `interface Props { a: string }`,
    `export type Id = string | number;`,
    `export class Store<T> extends Base {`,
    `  constructor(private x: number) { super(); }`,
    `  get(id: Id): T { return this.m[id]; }`,
    `  onClick = () => {};`,
    `}`,
    `export { cn as classNames } from "./utils";`,
    `export enum Mode { A, B }`,
  ].join("\n");
  const o = await outline("tsx", src);
  assert.deepEqual(o.imports, ["next/link", "@/lib/utils"]);
  assert.deepEqual(symbolLines(o.symbols), [
    "4: export default function Page({ a }: Props)",
    "7: export const Button = ({ x }: { x: number }) =>",
    "8: const Memo = memo(function Memo()",
    "10: export const metadata: Metadata = {…}",
    "11: interface Props",
    "12: export type Id = string | number;",
    "13: export class Store<T> extends Base",
    "  14: constructor(private x: number)",
    "  15: get(id: Id): T",
    "  16: onClick = () =>",
    `18: export { cn as classNames } from "./utils";`,
    "19: export enum Mode",
  ]);
  // A method, with the class it's in.
  assert.deepEqual(symbolLines(matching(o, "GET")), ["13: export class Store<T> extends Base", "  15: get(id: Id): T"]);
});

test("TypeScript: declare module, namespaces and CommonJS exports", async () => {
  assert.deepEqual(await lines("typescript", `declare module "x" {\n  export function f(): void;\n}\nnamespace N { export const q = 1 }\nmodule.exports = { a };`), [
    `1: declare module "x"`,
    "  2: export function f(): void;",
    "4: namespace N",
    "  4: export const q = 1",
    "5: module.exports = …",
  ]);
});

test("Python: functions, decorators and methods", async () => {
  const o = await outline("python", `import os\nfrom app.db import x\n\n@app.get("/")\nasync def root(q: str) -> dict:\n    pass\n\nclass User(Base):\n    def name(self):\n        return 1\n`);
  assert.deepEqual(o.imports, ["os", "app.db"]);
  assert.deepEqual(symbolLines(o.symbols), [`4: @app.get("/") async def root(q: str) -> dict`, "8: class User(Base)", "  9: def name(self)"]);
});

test("PHP: classes, guarded functions and WordPress hooks", async () => {
  const src = `<?php\nnamespace Acme;\nuse Foo\\Bar;\nif (!function_exists('acme_setup')) {\n  function acme_setup(): void {}\n}\nadd_action('init', 'acme_setup');\nclass Widget extends Base {\n  public function render($a) {}\n}\n?>\n<div></div>`;
  const o = await outline("php", src);
  assert.deepEqual(o.imports, ["Foo\\Bar"]);
  assert.deepEqual(symbolLines(o.symbols), ["2: namespace Acme;", "5: function acme_setup(): void", "7: add_action('init', 'acme_setup')", "8: class Widget extends Base", "  9: public function render($a)"]);
  assert.deepEqual(matching(o, "init").map((s) => s.line), [7]);
});

test("CSS: selectors and at-rules, a level deep", async () => {
  assert.deepEqual(await lines("css", `@import "tailwindcss";\n:root { --x: 1 }\n.a,\n.b > c:hover { color: red }\n@media (max-width: 10px) {\n  .c { x: y }\n}\n@keyframes spin { from {} }`), [
    "2: :root",
    "3: .a, .b > c:hover",
    "5: @media (max-width: 10px)",
    "  6: .c",
    "8: @keyframes spin",
  ]);
});

test("JSON: top-level keys in brief, comments and trailing commas allowed", async () => {
  const pkg = `{\n  // a tsconfig-style comment\n  "name": "app",\n  "scripts": { "dev": "next dev", "build": "next build" },\n  "files": ["a", "b"],\n}`;
  assert.deepEqual(await lines("json", pkg), [`3: name: "app"`, "4: scripts: { dev, build }", "5: files: [2 items]"]);
});

test("A file that doesn't parse cleanly still outlines what it can", async () => {
  assert.deepEqual(await lines("typescript", "export function ok() {}\nexport const = ;\n"), ["1: export function ok()"]);
});
