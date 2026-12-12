// Runs shell commands in the pod of a booted factory page, for debugging.
import { chromium } from "playwright-core";
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: true });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("console", (m) => m.text().startsWith("[factory]") && console.log(m.text()));
await page.goto("http://localhost:5173/?noboot");
await page.waitForFunction(() => window.factory && window.factory.phase !== "loading" && window.factory.phase !== "booting", null, { timeout: 60000 });
for (const c of process.argv.slice(2)) {
  const t = Date.now();
  const r = await page.evaluate(([c, ms]) => window.factory.exec(c, Number(ms)), [c, process.env.EXEC_MS ?? 15000]);
  console.log(`$ ${c}   [${r.code}, ${Date.now() - t} ms]\n${r.output}`);
}
await ctx.close();
