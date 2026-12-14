// Screenshots of the factory's UI states, in light and dark, with real Chrome.
// node scripts/ui-shots.mjs [--headed] [--only=boot,ready,...] [--theme=light|dark]
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
rmSync(`${root}.ui-profile/Default/Sessions`, { recursive: true, force: true });
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const only = arg("only")?.split(",");
const themes = arg("theme") ? [arg("theme")] : ["light", "dark"];
const want = (name) => !only || only.includes(name);

const ctx = await chromium.launchPersistentContext(`${root}.ui-profile`, {
  channel: "chrome",
  headless: !process.argv.includes("--headed"),
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("  console.error:", m.text().slice(0, 300)));

const shot = async (name, theme) => {
  await page.screenshot({ path: `${out}/${name}-${theme}.png` });
  console.log(`  ${name}-${theme}.png`);
};
const setTheme = (t) => page.evaluate((t) => { localStorage.setItem("factory.theme", t); document.documentElement.classList.toggle("dark", t === "dark"); }, t);

await page.goto(process.env.URL ?? "http://localhost:5173/app");
for (const theme of themes) {
  await setTheme(theme);
  await page.reload();
  await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 300_000 });
  await page.waitForTimeout(1500);
  if (want("warming") && !(await page.evaluate(() => window.factory.turboReady))) await shot("warming", theme);
  if (want("terminal")) {
    await page.getByRole("tab", { name: "fx terminal" }).click();
    await page.waitForTimeout(2500);
    await shot("terminal", theme);
  }
  if (want("chat")) {
    await page.getByRole("tab", { name: "Chat" }).click();
    await page.waitForTimeout(300);
    await shot("chat-empty", theme);
  }
  if (want("settings")) {
    await page.getByRole("button", { name: "Settings" }).click();
    await page.waitForTimeout(500);
    await shot("settings", theme);
    await page.keyboard.press("Escape");
  }
  if (want("linux")) {
    await page.getByRole("tab", { name: "Linux" }).click();
    await page.waitForTimeout(2500);
    await page.keyboard.type("uname -a && ls --color=auto\r");
    await page.waitForTimeout(4000);
    await shot("linux", theme);
  }
  if (want("files")) {
    await page.getByRole("tab", { name: "Files" }).click();
    await page.locator(".monaco-editor").first().waitFor({ timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await shot("files", theme);
  }
  if (want("max")) {
    await page.getByRole("button", { name: "Maximize pane" }).last().click();
    await page.waitForTimeout(800);
    await shot("max", theme);
    await page.getByRole("button", { name: "Restore pane" }).click();
  }
  await page.getByRole("tab", { name: "Preview" }).click();
  if (want("states")) {
    const st = (p) => page.evaluate((p) => window.factory._set(p), p);
    await page.evaluate(() => { document.getElementById("preview").src = "about:blank"; });
    await page.waitForTimeout(400);
    await st({ busy: true, activity: "writing app/page.jsx", turnStartedAt: Date.now() - 14000 });
    await page.evaluate(() => { window.factory.pilot.say("writing app/page.jsx"); return window.factory.pilot.moveTo(document.getElementById("preview").clientWidth - 230, 28); });
    await page.waitForTimeout(900);
    await shot("working", theme);
    await st({ busy: false, activity: "", turnStartedAt: null });
    await page.evaluate(() => window.factory.pilot.rest(0));
    await page.waitForTimeout(400);
    await shot("empty", theme);
    await st({ frame: { loaded: true, blank: false }, buildError: "app/page.jsx: Unexpected token (12:4)\n  10 |   return (\n  11 |     <main>\n> 12 |     <h1>Hi</h2>\n     |     ^\n  13 |   );" });
    await page.waitForTimeout(300);
    await shot("build-error", theme);
    await st({ buildError: null });
    await page.evaluate(() => window.factory.show(undefined, true));
  }
  if (want("bootstate")) {
    const st = (p) => page.evaluate((p) => window.factory._set(p), p);
    const saved = await page.evaluate(() => window.factory.state.steps);
    await st({ phase: "booting", steps: saved.map((x, i) => ({ ...x, state: i === 0 ? "done" : i === 1 ? "active" : "pending", ms: i === 0 ? 42 : undefined })) });
    await page.getByText("Show boot log").click();
    await page.waitForTimeout(500);
    await shot("boot", theme);
    await st({ phase: "error", error: "disk 0 (http): /unk/data.img: server does not support Range requests", steps: saved.map((x, i) => ({ ...x, state: i === 0 ? "done" : i === 1 ? "error" : "pending" })) });
    await page.waitForTimeout(400);
    await shot("boot-failed", theme);
    await st({ phase: "ready", error: null, steps: saved });
  }
  if (want("ready")) {
    await page.waitForFunction(() => window.factory.turboReady, null, { timeout: 300_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await shot("ready", theme);
  }
}
await ctx.close();
