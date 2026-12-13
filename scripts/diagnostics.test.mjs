// The diagnostics tool's parsers and runner, with a fake guest.   node --test scripts/diagnostics.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorsOf, fixPrompt, formatDiagnostics, parseEslint, parseNextLog, parseRuntime, parseTsc, runDiagnostics } from "../src/diagnostics.ts";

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
  assert.equal(r.skipped.length, 2);
  assert.equal(errorsOf(r).length, 1);
  assert.match(formatDiagnostics(r), /1 problem:\n- \[build\]/);
  assert.match(fixPrompt(r), /Fix them/);
});

test("a clean project says so", async () => {
  const r = await runDiagnostics({ exec: async (c) => ({ code: 0, output: c.includes("eslint") ? "[]" : "" }), nextLog: async () => "✓ Ready in 2s", buildErrors: () => null, runtimeErrors: async () => [] });
  assert.match(formatDiagnostics(r), /No problems found/);
});
