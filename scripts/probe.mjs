// Runs shell commands in the pod of a booted factory page, for debugging.
import { chromium } from "playwright-core";
import { rmSync } from "node:fs";
// A crashed run leaves its tabs to be restored, and a restored tab holds the pod's disk lock.
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: true });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("console", (m) => m.text().startsWith("[factory]") && console.log(m.text()));
await page.goto("http://localhost:5173/?noboot");
await page.waitForFunction(() => window.factory && window.factory.phase !== "loading" && window.factory.phase !== "booting", null, { timeout: 60000 });
for (const c of process.argv.slice(2)) {
  const t = Date.now();
  const r = await page.evaluate(([c, ms]) => window.factory.exec(c, Number(ms)), [c, process.env.EXEC_MS ?? 15000]);
  console.log(`$ ${c}   [${r.code}, ${Date.now() - t} ms]\n${r.output}`);
}
await ctx.close();
