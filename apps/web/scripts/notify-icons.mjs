// Renders the mark's PNGs from its SVGs:
//   public/noveo-mark.png (192 px) and public/noveo-badge.png (96 px, white on transparent, the
//   monochrome badge Android shows), the notification icons (src/ui/notify.ts);
//   the extension's icons (apps/extension/public/icon, from noveo-mark.svg);
//   the Relay's running and stopped tray tiles (apps/relay/src-tauri/icons/tray{Running,Stopped}.png).
//   Its app icons come from
//   `pnpm --filter @noveo/relay-desktop exec tauri icon ../public/noveo-mark.svg`.
// Run after changing an SVG: node scripts/notify-icons.mjs
// It needs rsvg-convert (librsvg: `brew install librsvg`, `apt install librsvg2-bin`).
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const render = (svg, png, size) => execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", at(png), at(svg)]);

render("public/noveo-mark.svg", "public/noveo-mark.png", 192);
render("public/noveo-badge.svg", "public/noveo-badge.png", 96);
for (const size of [16, 48, 128]) render("public/noveo-mark.svg", `../extension/public/icon/${size}.png`, size);
render("../relay/src-tauri/icons/trayRunning.svg", "../relay/src-tauri/icons/trayRunning.png", 44);
render("../relay/src-tauri/icons/trayStopped.svg", "../relay/src-tauri/icons/trayStopped.png", 44);
