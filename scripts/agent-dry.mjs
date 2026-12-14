// Sends one prompt with a dummy key: proves fx's Wasm engine loads in the tab and
// reaches AI Gateway (expect an auth error in the turn's last line). With a real key
// in AI_GATEWAY_API_KEY it runs a full build turn instead.
import { chromium } from "playwright-core";
import { rmSync } from "node:fs";
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("response", (r) => /gateway|vercel/.test(r.url()) && console.log("net:", r.status(), r.request().method(), r.url()));
page.on("requestfailed", (r) => console.log("failed:", r.url(), r.failure()?.errorText));
page.on("console", (m) => (m.type() === "error" || m.text().includes("dropped headers")) && !/npmjs|404/.test(m.text()) && console.log("console:", m.text().slice(0, 300)));
page.on("request", (r) => { if (r.url().includes("/chat/completions")) { const b = r.postData() ?? ""; const n = (b.match(/image_url/g) ?? []).length; const roles = [...b.matchAll(/"role":"(\w+)"/g)].map((m) => m[1]).slice(-4).join(","); if (process.env.SHOW_REQ) console.log(`req: ${b.length} bytes, image_url x${n}, last roles ${roles}`); } });
page.on("crash", () => console.log("PAGE CRASHED"));
ctx.on("close", () => console.log("context closed"));
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.goto("http://localhost:5173/app");
await page.waitForFunction(() => window.factory?.phase === "ready", null, { timeout: 600000 });
await page.waitForTimeout(1500); // Aperture's model list, when the dev server proxies it
if (await page.isVisible("#key")) {
  await page.fill("#key", process.env.AI_GATEWAY_API_KEY ?? "dummy-key");
  await page.dispatchEvent("#key", "change");
}
console.log(`route: ${(await page.textContent("#route")) || "AI Gateway key"} · model: ${await page.inputValue("#model")}`);
await page.fill("#prompt", process.env.PROMPT ?? "A tip calculator with a split-the-bill slider.");
const t0 = Date.now();
await page.click("#send");
const tick = setInterval(async () => {
  try { console.log(`${((Date.now() - t0) / 1000) | 0}s:`, (await page.evaluate(() => [...document.querySelectorAll("#log > *")].slice(-3).map((e) => e.textContent.slice(0, 120)).join(" | ")))); } catch {}
}, 15000);
await page.waitForSelector(".turnmeta", { timeout: 600000 });
clearInterval(tick);
console.log(`after ${((Date.now() - t0) / 1000).toFixed(1)}s:`);
console.log((await page.innerText("#log")).slice(-1500));
console.log(`versions: ${await page.evaluate(() => window.factory.versions)}`);
await page.screenshot({ path: new URL("../.agent.png", import.meta.url).pathname });
await ctx.close();
