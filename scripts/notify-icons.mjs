// Renders the notification icons (src/ui/notify.ts) from the ∅ mark's SVGs in public/:
// v0id-mark.png (192 px, the icon) and v0id-badge.png (96 px, white on transparent, the
// monochrome badge Android shows). Run after changing either SVG: node scripts/notify-icons.mjs
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const [name, size] of [["v0id-mark", 192], ["v0id-badge", 96]]) {
  const svg = readFileSync(new URL(`../public/${name}.svg`, import.meta.url), "utf8");
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.locator("svg").screenshot({ path: new URL(`../public/${name}.png`, import.meta.url).pathname, omitBackground: true });
}
await browser.close();
