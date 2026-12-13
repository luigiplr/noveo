// "Fix it": the message the agent gets for an error in the preview.   node --test scripts/fixPrompt.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixMessage, tailLines } from "../src/ui/fixPrompt.ts";

test("the log is cut to its last lines", () => {
  const log = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n") + "\n\n";
  const tail = tailLines(log, 40).split("\n");
  assert.equal(tail.length, 40);
  assert.equal(tail[0], "line 60");
  assert.equal(tail.at(-1), "line 99");
});

test("one message: a short request, with the error, route and log attached", () => {
  const m = fixMessage({ error: "Module not found: './Timer'", log: "✓ Ready\n⨯ Module not found", route: "/about" });
  assert.equal(m.text, "Fix the error in the preview.");
  assert.equal(m.files.length, 1);
  assert.match(m.files[0].text, /^Route: \/about\n\nError:\nModule not found: '.\/Timer'\n\nLast lines of \/tmp\/next.log:\n✓ Ready\n⨯ Module not found$/);
  assert.doesNotMatch(fixMessage({ error: "x", log: null, route: "" }).files[0].text, /next\.log/);
});
