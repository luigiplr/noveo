// .env.local's lines (src/envFormat.ts).   node --test scripts/env-file.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { envLine, parseEnv, setEnvText } from "../src/envFormat.ts";

test("env lines keep values literal for Next.js's dotenv", () => {
  assert.equal(envLine("KEY", "sk_live_abc"), "KEY='sk_live_abc'");
  assert.equal(envLine("PASS", "a$b"), "PASS='a\\$b'");
  assert.equal(envLine("PEM", "line1\nline2"), 'PEM="line1\\nline2"');
  assert.equal(envLine("Q", "it's"), `Q="it's"`);
});

test("a plain .env.local is read back, and round-trips through envLine", () => {
  const vals = { A: "x y", B: "a$b", C: "it's", D: "l1\nl2" };
  const text = "# c\nexport Z=1 # note\n" + Object.entries(vals).map(([k, v]) => envLine(k, v)).join("\n");
  assert.deepEqual(parseEnv(text), { Z: "1", ...vals });
});

test("setting variables keeps the rest of the file in place", () => {
  const before = "# mine\nA=1\nB=2\n";
  assert.equal(setEnvText(before, { A: "x", C: "3" }), "# mine\nA='x'\nB=2\nC='3'\n");
  assert.equal(setEnvText(before, { B: "" }), "# mine\nA=1\n");
  assert.equal(setEnvText("", { K: "v" }), "K='v'\n");
  assert.equal(setEnvText("K=v\n", { K: "" }), "");
  assert.equal(setEnvText("", { K: "" }), "");
});
