// Pi's Claude sign-in support is shipped with the CLI, including the loader its minimal
// single-file bundle leaves external. Both packages stay pinned and integrity-checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIS } from "../src/harness/catalog.ts";

test("Pi bundles Claude OAuth compatibility and its extension loader", () => {
  const extras = CLIS.pi.extensions ?? [];
  const plugin = extras.find((extra) => extra.name === "pi-claude-pro");
  const loader = extras.find((extra) => extra.name === "jiti");

  assert.equal(plugin?.tarball, "https://registry.npmjs.org/pi-claude-pro/-/pi-claude-pro-1.4.7.tgz");
  assert.equal(plugin?.path, "package/extensions/pi-claude-pro");
  assert.equal(plugin?.target, "/home/user/.pi/agent/extensions/pi-claude-pro");
  assert.equal(loader?.tarball, "https://registry.npmjs.org/jiti/-/jiti-2.7.0.tgz");
  assert.equal(loader?.path, "package/node_modules/jiti");

  for (const extra of extras) assert.match(extra.sha512, /^[a-f0-9]{128}$/);
});
