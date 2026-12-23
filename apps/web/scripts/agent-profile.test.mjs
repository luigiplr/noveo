import { test } from "node:test";
import assert from "node:assert/strict";
import { profileFor, toolInFocusedProfile, toolInProfile } from "../src/agentProfile.ts";
import { CATALOG } from "../src/tools/integrationCatalog.ts";

test("ordinary coding and tests use the focused profile", () => {
  assert.equal(profileFor("Add a counter page and run its tests"), "focused");
  assert.equal(profileFor("Create two new files. No preview inspection or browser tools are needed."), "focused");
  assert.equal(profileFor("Fix the parser; don't add dependencies"), "focused");
  assert.equal(profileFor("Do not explore or inspect the preview. Create these files exactly."), "write");
});

test("specialized work gets every tool", () => {
  for (const prompt of ["Generate an image", "Publish this", "Inspect the preview", "Query the database", "Read https://example.com", "Restore a version"]) {
    assert.equal(profileFor(prompt), "full", prompt);
  }
});

test("core and authorized native tools stay on in the focused profile", () => {
  for (const name of ["write_files", "run", "diagnostics", "spawn_agent", "host_read_file"]) assert.equal(toolInFocusedProfile(name), true);
  for (const name of ["generate_image", "publish", "get_window_state", "run_sql"]) assert.equal(toolInFocusedProfile(name), false);
  assert.equal(toolInProfile("write_files", "write"), true);
  assert.equal(toolInProfile("run", "write"), true);
  assert.equal(toolInProfile("spawn_agent", "write"), false);
  assert.equal(toolInProfile("run_sql", "full"), true);
});

test("asking for a service in add_integration's catalog offers the tool", () => {
  for (const { label } of Object.values(CATALOG)) assert.equal(profileFor(`Add ${label} to my app`), "full", label);
  assert.equal(profileFor("Let people pay with a checkout page"), "full");
  assert.equal(profileFor("Send an email when someone books"), "full");
  assert.equal(profileFor("Make the header sticky"), "focused");
});
