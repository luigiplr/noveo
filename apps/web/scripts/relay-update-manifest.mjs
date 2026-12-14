// Builds latest.json for Tauri's updater from the signed Relay release artifacts:
//   node apps/web/scripts/relay-update-manifest.mjs <artifacts-dir> relay-v0.1.6
// .github/workflows/desktop.yml runs this on a relay-v* tag and uploads it to the release,
// where https://github.com/luigiplr/noveo/releases/latest/download/latest.json serves it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "luigiplr/noveo";

export function updateManifest(dir, tag) {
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
    // macOS is deliberately absent: the cluster's notarization lane (infra's
    // dags/v0id-relay-release.yaml, started by hand with REF=<tag>; this repo has no webhook to it)
    // signs and staples the app, signs its updater bundle and adds the darwin entries. Never offer
    // an unsigned update.
    platforms: {
      "windows-x86_64": win,
      windows: win,
      "linux-x86_64": linux,
    },
  };
  writeFileSync(join(dir, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (process.argv[2] && process.argv[3]) {
  updateManifest(process.argv[2], process.argv[3]);
}
