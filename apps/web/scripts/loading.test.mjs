// Loading invariants that a production bundle's sizes depend on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const root = new URL("..", import.meta.url);
const files = ["src", "app"].flatMap((dir) => readdirSync(new URL(`${dir}/`, root), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.[jt]sx$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name)));

test("Lucide runtime imports use its direct icon modules, not the whole barrel", () => {
  const bad = [];
  for (const file of files) {
    const ast = parse(readFileSync(file, "utf8"), { sourceType: "module", plugins: ["typescript", "jsx"] });
    for (const node of ast.program.body) {
      if (node.type !== "ImportDeclaration" || node.source.value !== "lucide-react" || node.importKind === "type") continue;
      if (node.specifiers.some((spec) => spec.type !== "ImportSpecifier" || spec.importKind !== "type")) bad.push(file);
    }
  }
  assert.deepEqual(bad, [], "the client build preserves every export in lucide-react's barrel");
});

test("terminal CSS loads with the terminal, not on the landing page", () => {
  const global = readFileSync(new URL("src/style.css", root), "utf8");
  const terminal = readFileSync(new URL("src/components/factory/XTerm.tsx", root), "utf8");
  assert.ok(!global.includes("@xterm/xterm/css"));
  assert.ok(terminal.includes('import "@xterm/xterm/css/xterm.css"'));
});
