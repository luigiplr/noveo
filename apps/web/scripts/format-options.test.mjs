// The in-tab formatter (src/format/): the options from a project's biome.json or Prettier config
// (formatOptions.ts), and Biome's own Wasm formatting with them (biomeFormat.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as biome from "@biomejs/wasm-web";
import { formatOptionsFrom } from "../src/format/formatOptions.ts";
import { FormatError, formatWith } from "../src/format/biomeFormat.ts";

const files = (map) => (name) => map[name] ?? null;

// Compiled once for the file; Node compiles Wasm lazily, so this is quick.
await biome.default({ module_or_path: readFileSync(new URL(import.meta.resolve("@biomejs/wasm-web/biome_wasm_bg.wasm"))) });
const format = (path, text, map = {}) => formatWith(biome, path, text, formatOptionsFrom(files(map)));

test("no config: Prettier's defaults", () => {
  const o = formatOptionsFrom(files({}));
  assert.deepEqual(o.config, { formatter: { indentStyle: "space", indentWidth: 2, lineWidth: 80 }, javascript: { formatter: {} } });
  assert.equal(format("a.ts", "function f(x){return {a:1}}"), "function f(x) {\n  return { a: 1 };\n}\n");
  assert.equal(format("b.css", "a{color:red}"), "a {\n  color: red;\n}\n");
});

test("biome.jsonc with comments wins over .prettierrc, and Biome reads it whole", () => {
  const map = {
    "biome.jsonc": `{
      // house style
      "formatter": { "indentStyle": "space", "indentWidth": 4, "lineWidth": 100, },
      "javascript": { "formatter": { "quoteStyle": "single", "semicolons": "asNeeded" } },
      "overrides": [{ "includes": ["**/*.mjs"], "formatter": { "indentWidth": 3 } }],
      "extends": ["./elsewhere.json"],
    }`,
    ".prettierrc": `{ "tabWidth": 8 }`,
  };
  const o = formatOptionsFrom(files(map));
  assert.equal(o.config.extends, undefined);
  assert.deepEqual(o.fallback?.formatter, { indentStyle: "space", indentWidth: 4, lineWidth: 100 });
  assert.equal(format("a.ts", `if (a) { b("x"); }`, map), "if (a) {\n    b('x')\n}\n");
  assert.equal(format("a.mjs", `if (a) { b("x"); }`, map), "if (a) {\n   b('x')\n}\n");
});

test("biome.json without an indent style uses Biome's tabs", () => {
  assert.equal(format("a.js", "if(a){b}", { "biome.json": "{}" }), "if (a) {\n\tb;\n}\n");
});

test("a value this Biome refuses falls back to the common options", () => {
  const map = { "biome.json": `{ "formatter": { "indentStyle": "space", "lineWidth": 1000 }, "javascript": { "formatter": { "quoteStyle": "single" } } }` };
  assert.equal(format("a.js", `if(a){b("x")}`, map), "if (a) {\n  b('x');\n}\n");
});

test("files biome.json leaves out aren't formatted", () => {
  const map = { "biome.json": `{ "files": { "includes": ["src/**"] } }` };
  assert.throws(() => format("index.ts", "let a=1", map), (e) => e instanceof FormatError && /left out/.test(e.message));
  assert.equal(format("src/index.ts", "let a=1", map), "let a = 1;\n");
});

test("a syntax error names its line", () => {
  assert.throws(() => format("a.ts", "const x = 1;\nconst = ;"), (e) => e instanceof FormatError && e.message.startsWith("line 2: "));
});

test(".prettierrc in YAML", () => {
  const o = formatOptionsFrom(files({ ".prettierrc": "singleQuote: true\nsemi: false\ntabWidth: 4\nprintWidth: 120\ntrailingComma: es5\narrowParens: avoid\n" }));
  assert.deepEqual(o.config.formatter, { indentStyle: "space", indentWidth: 4, lineWidth: 120 });
  assert.deepEqual(o.config.javascript?.formatter, { quoteStyle: "single", semicolons: "asNeeded", trailingCommas: "es5", arrowParentheses: "asNeeded" });
  assert.equal(format("a.js", `const f = (x) => "y";`, { ".prettierrc": "singleQuote: true\nsemi: false\narrowParens: avoid\n" }), "const f = x => 'y'\n");
});

test("package.json's prettier key", () => {
  const o = formatOptionsFrom(files({ "package.json": JSON.stringify({ name: "x", prettier: { useTabs: true } }) }));
  assert.equal(o.config.formatter?.indentStyle, "tab");
});
