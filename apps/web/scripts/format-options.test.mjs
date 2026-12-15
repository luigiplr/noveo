// The in-tab formatter's options from a project's biome.json or Prettier config (src/format/formatOptions.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatOptionsFrom } from "../src/format/formatOptions.ts";

const files = (map) => (name) => map[name] ?? null;

test("no config: Prettier's defaults, with CSS on", () => {
  const o = formatOptionsFrom(files({}));
  assert.deepEqual(o.global, { indentWidth: 2, useTabs: false, lineWidth: 80 });
  assert.deepEqual(o.plugin, { "css.enabled": true });
});

test("biome.jsonc with comments wins over .prettierrc", () => {
  const o = formatOptionsFrom(files({
    "biome.jsonc": `{
      // house style
      "formatter": { "indentStyle": "space", "indentWidth": 4, "lineWidth": 100, },
      "javascript": { "formatter": { "quoteStyle": "single", "semicolons": "asNeeded" } },
      "files": { "includes": ["src/**//*.ts"] }
    }`,
    ".prettierrc": `{ "tabWidth": 8 }`,
  }));
  assert.deepEqual(o.global, { indentWidth: 4, useTabs: false, lineWidth: 100 });
  assert.equal(o.plugin.quoteStyle, "single");
  assert.equal(o.plugin.semicolons, "asNeeded");
});

test("biome.json without an indent style uses Biome's tabs", () => {
  assert.equal(formatOptionsFrom(files({ "biome.json": "{}" })).global.useTabs, true);
});

test(".prettierrc in YAML", () => {
  const o = formatOptionsFrom(files({ ".prettierrc": "singleQuote: true\nsemi: false\ntabWidth: 4\nprintWidth: 120\ntrailingComma: es5\narrowParens: avoid\n" }));
  assert.deepEqual(o.global, { indentWidth: 4, useTabs: false, lineWidth: 120 });
  assert.deepEqual(o.plugin, { "css.enabled": true, quoteStyle: "single", semicolons: "asNeeded", trailingCommas: "es5", arrowParentheses: "asNeeded" });
});

test("package.json's prettier key", () => {
  const o = formatOptionsFrom(files({ "package.json": JSON.stringify({ name: "x", prettier: { useTabs: true } }) }));
  assert.equal(o.global.useTabs, true);
});
