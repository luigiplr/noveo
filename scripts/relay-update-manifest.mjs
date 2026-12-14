// Builds latest.json for Tauri's updater from the signed Relay release artifacts:
//   MACOS_NOTARIZED=1 node scripts/relay-update-manifest.mjs <artifacts-dir> relay-v0.1.6
// .github/workflows/desktop.yml runs this on a relay-v* tag and uploads it to the release,
// where https://github.com/luigiplr/noveo/releases/latest/download/latest.json serves it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "luigiplr/noveo";

/** `macos`: the macOS build was signed with the Developer ID, notarized and stapled in CI. */
export function updateManifest(dir, tag, { macos = false } = {}) {
  const version = tag.replace(/^relay-v/, "");
  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  const platform = (file, sigFile) => ({
    signature: readFileSync(join(dir, sigFile), "utf8").trim(),
    url: `${base}/${file}`,
  });
  const win = platform("noveo-relay-windows.exe", "noveo-relay-windows.exe.sig");
  const linux = platform("noveo-relay-linux.AppImage", "noveo-relay-linux.AppImage.sig");
  const manifest = {
    version,
    notes: `Noveo Relay ${version}`,
    pub_date: new Date().toISOString(),
    // Never offer a Mac an update Apple hasn't notarized: macOS joins only when CI signed and
    // stapled it. The build is Apple silicon only, so there is no plain "darwin" fallback that
    // would hand an Intel Mac an app it can't run.
    platforms: {
      ...(macos ? { "darwin-aarch64": platform("noveo-relay-macos.app.tar.gz", "noveo-relay-macos.app.tar.gz.sig") } : {}),
      "windows-x86_64": win,
      windows: win,
      "linux-x86_64": linux,
    },
  };
  writeFileSync(join(dir, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (process.argv[2] && process.argv[3]) {
  updateManifest(process.argv[2], process.argv[3], { macos: process.env.MACOS_NOTARIZED === "1" });
}
