// The new UI end to end with real Chrome and the configured model source (Aperture by
// default): a Chat turn's events render, the agent's write reaches the preview, settings
// persist across a reload, and a Cmd+S save in the Files editor hot-reloads the page.
// node scripts/ui-e2e.mjs [--headed]   (PROMPT=... to change the turn)
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
rmSync(`${root}.ui-profile/Default/Sessions`, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(`${root}.ui-profile`, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
const URL_ = process.env.URL ?? "http://localhost:5173/app";
await page.goto(URL_);
await page.evaluate(() => { localStorage.setItem("factory.agentView", "chat"); localStorage.setItem("factory.theme", "light"); });

// Settings persist: add a header, reload, read it back, then remove it.
await page.reload();
await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 300_000 });
await page.getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Add header" }).click();
await page.getByPlaceholder("Header").fill("x-factory-test");
await page.getByPlaceholder("Value").fill("1");
await page.getByRole("button", { name: "Save" }).click();
await page.reload();
await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 300_000 });
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("factory.modelSettings.v1")));
console.log("settings after reload:", JSON.stringify({ preset: saved.preset, model: saved.model, headers: saved.headers }));
console.log("  in the store:", JSON.stringify(await page.evaluate(() => window.factory.state.settings.headers)));
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("factory.modelSettings.v1")); s.headers = []; localStorage.setItem("factory.modelSettings.v1", JSON.stringify(s)); });
await page.reload();
await page.waitForFunction(() => window.factory?.state?.phase === "ready" && window.factory.turboReady, null, { timeout: 300_000 });
await page.waitForTimeout(1500);

// A Chat turn.
const prompt = process.env.PROMPT ?? "Make the home page a small counter: a big number and + / − buttons. Keep it to app/page.jsx and app/globals.css. Check it with check_preview, click + twice with the v0id-browser tools, then stop.";
await page.getByPlaceholder("What should it build?").fill(prompt);
await page.keyboard.press("Enter");
const t0 = Date.now();
let shotMid = false;
while (Date.now() - t0 < 300_000) {
  const st = await page.evaluate(() => ({ busy: window.factory.state.busy, n: window.factory.state.chat.length, tools: window.factory.state.chat.filter((c) => c.kind === "tool").map((c) => c.name) }));
  if (!shotMid && st.tools.includes("get_window_state")) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/chat-turn-mid-light.png` });
    shotMid = true;
  }
  if (!st.busy && st.n > 1) break;
  await page.waitForTimeout(1000);
}
await page.waitForTimeout(1500);
const chat = await page.evaluate(() => window.factory.state.chat.map((c) => c.kind === "tool" ? `tool ${c.name} ${c.arg} [${c.state}]` : `${c.kind}: ${c.text.slice(0, 160)}`));
console.log(`turn took ${Math.round((Date.now() - t0) / 1000)} s:\n  ` + chat.join("\n  "));
await page.screenshot({ path: `${out}/chat-turn-done-light.png` });

// Files: open app/page.jsx in Monaco, edit, Cmd+S, and see the open page update without a reload.
await page.getByRole("tab", { name: "Files" }).click();
await page.locator(".monaco-editor").first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(800);
const loads = await page.evaluate(() => { const f = document.getElementById("preview"); window.__loads = 0; f.addEventListener("load", () => window.__loads++); return 0; });
await page.locator(".monaco-editor .view-lines").first().click();
await page.keyboard.press("Meta+ArrowUp");
await page.keyboard.type("// edited in the Files tab\n");
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/files-dirty-light.png` });
const t1 = Date.now();
await page.keyboard.press("Meta+s");
await page.waitForFunction(async () => (await window.factory.readFile("app/page.jsx"))?.startsWith("// edited in the Files tab"), null, { timeout: 10_000 });
console.log(`saved through writeFile in ${Date.now() - t1} ms; iframe loads since: ${await page.evaluate(() => window.__loads)}${loads}`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/files-saved-light.png` });
await ctx.close();
