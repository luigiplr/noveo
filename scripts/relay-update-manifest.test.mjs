import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { updateManifest } from "./relay-update-manifest.mjs";

test("writes macOS, Windows and Linux updater entries for a relay tag", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-manifest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "noveo-relay-macos.app.tar.gz.sig"), "mac-sig\n");
  writeFileSync(join(dir, "noveo-relay-windows.exe.sig"), "win-sig\n");
  writeFileSync(join(dir, "noveo-relay-linux.AppImage.tar.gz.sig"), "linux-sig\n");

  const manifest = updateManifest(dir, "relay-v0.1.6");
  assert.equal(manifest.version, "0.1.6");
  assert.equal(manifest.platforms["darwin-aarch64"].signature, "mac-sig");
  assert.equal(manifest.platforms.darwin.url, "https://github.com/luigiplr/noveo/releases/download/relay-v0.1.6/noveo-relay-macos.app.tar.gz");
  assert.equal(manifest.platforms["windows-x86_64"].signature, "win-sig");
  assert.equal(manifest.platforms.windows.url, "https://github.com/luigiplr/noveo/releases/download/relay-v0.1.6/noveo-relay-windows.exe");
  assert.equal(manifest.platforms["linux-x86_64"].signature, "linux-sig");
  assert.equal(manifest.platforms["linux-x86_64"].url, "https://github.com/luigiplr/noveo/releases/download/relay-v0.1.6/noveo-relay-linux.AppImage.tar.gz");

  const parsed = JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"));
  assert.equal(parsed.version, "0.1.6");
});
