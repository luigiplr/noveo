// The diagnostics tool's parsers and runner, with a fake guest.   node --test scripts/diagnostics.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorsOf, fixPrompt, formatDiagnostics, parseEslint, parseNextLog, parseRuntime, parseTsc, runDiagnostics, writesNeedDiagnostics } from "../src/diagnostics.ts";

test("data-only writes skip diagnostics; code and unknown files still run them", () => {
  assert.equal(writesNeedDiagnostics([]), false);
  assert.equal(writesNeedDiagnostics(["notes.txt", "public/logo.svg", "public/font.woff2"]), false);
  assert.equal(writesNeedDiagnostics(["notes.txt", "app/page.jsx"]), true);
  assert.equal(writesNeedDiagnostics(["README.md"]), true);
  assert.equal(writesNeedDiagnostics(["data/custom"]), true);
});

test("tsc lines become problems, with continuation lines kept", () => {
  const p = parseTsc("app/page.tsx(3,5): error TS2322: Type 'string' is not assignable to type 'number'.\n  Details here.\nFound 1 error.\n");
  assert.equal(p.length, 1);
  assert.deepEqual({ file: p[0].file, line: p[0].line, col: p[0].col }, { file: "app/page.tsx", line: 3, col: 5 });
  assert.match(p[0].message, /TS2322[\s\S]*Details here/);
});

test("eslint json is read, paths made relative", () => {
  const json = JSON.stringify([{ filePath: "/home/user/app/app/page.jsx", messages: [{ ruleId: "no-unused-vars", severity: 1, message: "'x' is unused", line: 2, column: 7 }, { ruleId: null, severity: 2, message: "Parsing error", line: 9 }] }]);
  const p = parseEslint(json);
  assert.equal(p[0].file, "app/page.jsx");
  assert.equal(p[0].severity, "warning");
  assert.equal(p[1].severity, "error");
  assert.deepEqual(parseEslint("not json"), []);
});

test("next dev's log: only errors after the last good compile count", () => {
  const log = [
    "⨯ ./app/old.jsx:1:1", "  old error",
    "✓ Compiled / in 300ms",
    " GET /preview 200 in 40ms",
    "⨯ ./app/page.jsx:4:10", "Module not found: Can't resolve './missing'",
    "  > 4 | import x from './missing'",
  ].join("\n");
  const p = parseNextLog(log);
  assert.equal(p.length, 2);
  assert.equal(p[0].file, "app/page.jsx");
  assert.equal(p[0].line, 4);
  assert.ok(!p.some((x) => x.message.includes("old error")));
});

test("hydration warnings are told apart from other runtime errors", () => {
  const p = parseRuntime(["console.error: Hydration failed because the server rendered text didn't match the client.", "error: TypeError: x is undefined", "error: TypeError: x is undefined"]);
  assert.deepEqual(p.map((x) => x.source), ["hydration", "runtime"]);
});

test("checkers that aren't installed are skipped, and the result reads well", async () => {
  const r = await runDiagnostics({
    exec: async () => ({ code: 99, output: "" }),
    nextLog: async () => null,
    buildErrors: () => "Could not resolve './x'",
    runtimeErrors: async () => [],
  });
  assert.deepEqual(r.ran, ["build", "runtime"]);
  // The fast checkers couldn't be installed, then neither project checker is there.
  assert.equal(r.skipped.length, 3);
  assert.equal(errorsOf(r).length, 1);
  assert.match(formatDiagnostics(r), /1 problem:\n- \[build\]/);
  assert.match(fixPrompt(r), /Fix them/);
});

test("a clean project says so", async () => {
  const r = await runDiagnostics({ exec: async (c) => ({ code: 0, output: c.includes("eslint") ? "[]" : "" }), nextLog: async () => "✓ Ready in 2s", buildErrors: () => null, runtimeErrors: async () => [] });
  assert.match(formatDiagnostics(r), /No problems found/);
});

test("oxlint's unix format", async () => {
  const { parseOxlint } = await import("../src/diagnostics.ts");
  const out = "src/b.js:1:5: Variable 'unused' is declared but never used. [Warning/eslint(no-unused-vars)]\nsrc/a.ts:3:9: Unexpected `debugger` [Error/eslint(no-debugger)]\n\n2 problems\n";
  assert.deepEqual(parseOxlint(out), [
    { source: "oxlint", file: "src/b.js", line: 1, col: 5, severity: "warning", message: "Variable 'unused' is declared but never used. (eslint(no-unused-vars))" },
    { source: "oxlint", file: "src/a.ts", line: 3, col: 9, severity: "error", message: "Unexpected `debugger` (eslint(no-debugger))" },
  ]);
  assert.deepEqual(parseOxlint("garbage"), []);
});

test("the native checkers run when installed: TypeScript 7 and oxlint", async () => {
  const r = await runDiagnostics({
    exec: async (c) => {
      if (c.includes("bun add")) return { code: 0, output: "" };
      if (c.includes("tsc --noEmit")) return { code: 2, output: "src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n" };
      if (c.includes("oxlint")) return { code: 0, output: "src/b.js:2:1: `debugger` statement is not allowed [Warning/eslint(no-debugger)]\n" };
      return { code: 99, output: "" };
    },
    nextLog: async () => null,
    buildErrors: () => null,
    runtimeErrors: async () => [],
  });
  assert.deepEqual(r.ran, ["tsc", "oxlint", "runtime"]);
  assert.equal(errorsOf(r).length, 1);
  assert.equal(r.problems.find((p) => p.source === "oxlint")?.line, 2);
});

test("a config TypeScript 7 refuses is told apart from real errors", async () => {
  const { configRefused } = await import("../src/diagnostics.ts");
  assert.equal(configRefused("tsconfig.json(12,5): error TS5102: Option 'baseUrl' has been removed.\n"), true);
  assert.equal(configRefused("src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n"), false);
  assert.equal(configRefused(""), false);
});

test("the typecheck in the page is used when it can run, and Linux's tsc isn't", async () => {
  const commands = [];
  const r = await runDiagnostics({
    exec: async (c) => { commands.push(c); return c.includes("bun add") ? { code: 0, output: "" } : c.includes("oxlint") ? { code: 0, output: "" } : { code: 99, output: "" }; },
    typecheck: async () => ({ output: "src/a.ts(2,3): error TS2304: Cannot find name 'x'.\n" }),
    nextLog: async () => null,
    buildErrors: () => null,
    runtimeErrors: async () => [],
  });
  assert.deepEqual(r.ran, ["tsc", "oxlint", "runtime"]);
  assert.equal(errorsOf(r)[0].file, "src/a.ts");
  assert.ok(!commands.some((c) => c.includes("tsc --noEmit")), "Linux's tsc didn't run");
});

test("a refused config in the page falls back to Linux", async () => {
  const r = await runDiagnostics({
    exec: async (c) => c.includes("bun add") ? { code: 0, output: "" } : c.includes("tsc --noEmit") ? { code: 0, output: "" } : { code: 0, output: "" },
    typecheck: async () => ({ output: "tsconfig.json(12,5): error TS5102: Option 'baseUrl' has been removed.\n" }),
    nextLog: async () => null,
    buildErrors: () => null,
    runtimeErrors: async () => [],
  });
  assert.ok(r.ran.includes("tsc"));
  assert.equal(errorsOf(r).length, 0);
});
