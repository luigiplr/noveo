// Runs lab/unk.html in Chrome and prints its log and timings.
import { chromium } from "playwright-core";
const ctx = await chromium.launch({ channel: "chrome", headless: !process.argv.includes("--headed") });
const page = await ctx.newPage();
page.on("console", (m) => m.text().startsWith("[unk]") && console.log(m.text().slice(6, 400)));
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.goto("http://localhost:5190/lab/unk.html" + (process.argv[2] ?? ""));
await page.waitForFunction(() => window.unkResults?.done, null, { timeout: 1_500_000 });
console.log("RESULTS", JSON.stringify(await page.evaluate(() => window.unkResults)));
await ctx.close();
