import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOCKED, scrubUrl } from "../src/usage.ts";

test("a usage recording never carries which project was open", () => {
  assert.equal(scrubUrl("https://noveo.dev/app/pmxqhmuhws2h"), "https://noveo.dev/app/:project");
  assert.equal(scrubUrl("https://noveo.dev/app/pmxqhmuhws2h/files?x=1#y"), "https://noveo.dev/app/:project/files");
  assert.equal(scrubUrl("https://noveo.dev/app?intro=0"), "https://noveo.dev/app");
  assert.equal(scrubUrl("/app"), "/app");
});

test("what people make, and what unlocks their accounts, is blocked from recordings", () => {
  for (const selector of ["iframe", ".monaco-editor", ".xterm", "[data-slot=secret-input]", "input[type=password]", "[data-ph-block]"]) {
    assert.ok(BLOCKED.split(", ").includes(selector), selector);
  }
});

test("Noveo's own control labels are read; anything someone named or wrote is not", async () => {
  const { uiText } = await import("../src/usage.ts");
  for (const label of ["Publish", "Settings", "Open the app", "Start building, no sign-up", "Restore pane"]) assert.equal(uiText(label), label);
  assert.equal(uiText("  Share \n now "), "Share now");
  for (const own of ["me@example.com", "src/app/page.tsx", "index.tsx", "tax-helper.noveo.site", "https://example.com", "Invoice 20240", "A label that someone typed which is much too long to be a button"]) {
    assert.equal(uiText(own), null, own);
  }
  assert.equal(uiText("Open Tax helper", ["Tax helper"]), null);
  assert.equal(uiText("Delete", ["Tax helper"]), "Delete");
});
