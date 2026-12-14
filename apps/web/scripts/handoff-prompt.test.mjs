// "Use your agent" in Publish: the prompt names the file and fits the project's kind (src/deploy/handoffPrompt.ts).
//   node --test scripts/handoff-prompt.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { handoffPrompt } from "../src/deploy/handoffPrompt.ts";

test("every kind names the .zip in Downloads", () => {
  for (const kind of ["next", "expo", "wordpress", "vite"]) {
    assert.match(handoffPrompt({ kind, projectName: "Wise Heron", file: "wise-heron.zip" }), /wise-heron\.zip, in my Downloads folder/, kind);
  }
});

test("WordPress: the linked site, the folders under wp-content, a backup first", () => {
  const p = handoffPrompt({ kind: "wordpress", projectName: "Wise Heron", file: "wise-heron.zip", site: "https://heron-studio.com/", folders: ["plugins/heron-forms", "themes/heron"] });
  assert.match(p, /at heron-studio\.com/);
  assert.match(p, /wp-content\/plugins\/heron-forms, wp-content\/themes\/heron/);
  assert.match(p, /Back up the live site first/);
});

test("Expo builds with EAS and asks before touching credentials; others open a pull request", () => {
  assert.match(handoffPrompt({ kind: "expo", projectName: "Tide Pool", file: "tide-pool.zip" }), /eas-cli build[\s\S]*Ask before/);
  assert.match(handoffPrompt({ kind: "next", projectName: "Wise Heron", file: "wise-heron.zip" }), /pull request/);
});
