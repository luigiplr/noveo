// The secrets' .env.local lines and redaction.   node --test scripts/secrets.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { envLine, parseEnv, redactWith } from "../src/secretsFormat.ts";

test("env lines keep values literal for Next.js's dotenv", () => {
  assert.equal(envLine("KEY", "sk_live_abc"), "KEY='sk_live_abc'");
  assert.equal(envLine("PASS", "a$b"), "PASS='a\\$b'");
  assert.equal(envLine("PEM", "line1\nline2"), 'PEM="line1\\nline2"');
  assert.equal(envLine("Q", "it's"), `Q="it's"`);
});

test("values are masked in tool output", () => {
  assert.equal(redactWith(["sk_live_abcdef", "abc"], "key=sk_live_abcdef and abc"), "key=[secret] and [secret]");
  assert.equal(redactWith([], "nothing"), "nothing");
});

test("a plain .env.local is read back, and round-trips through envLine", () => {
  const vals = { A: "x y", B: "a$b", C: "it's", D: "l1\nl2" };
  const text = "# c\nexport Z=1 # note\n" + Object.entries(vals).map(([k, v]) => envLine(k, v)).join("\n");
  assert.deepEqual(parseEnv(text), { Z: "1", ...vals });
});
