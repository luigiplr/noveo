// State survives a reload, and projects keep their own conversation. Real Chrome, the
// configured model source (Aperture). node scripts/ui-persist.mjs [--headed]
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
rmSync(`${root}.ui-profile/Default/Sessions`, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(`${root}.ui-profile`, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
const ready = () => page.waitForFunction(() => window.factory?.state?.phase === "ready" && window.factory.state.projectId, null, { timeout: 300_000 });
const st = () => page.evaluate(() => ({ chat: window.factory.state.chat.length, project: window.factory.state.projectId, projects: window.factory.state.projects.map((p) => p.name), lane: window.factory.lane, route: window.factory.state.route }));
const turn = async (text) => {
  await page.getByPlaceholder("What should it build?").fill(text);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.factory.state.busy, null, { timeout: 10_000 }).catch(() => {});
  await page.waitForFunction(() => !window.factory.state.busy, null, { timeout: 180_000 });
  return page.evaluate(() => window.factory.state.chat.filter((c) => c.kind === "agent").at(-1)?.text ?? "");
};

await page.goto(process.env.URL ?? "http://localhost:5173/app");
await page.evaluate(() => { localStorage.setItem("factory.theme", "light"); localStorage.setItem("factory.agentView", "chat"); });
await page.reload();
await ready();
// Earlier runs leave projects behind: keep the open one and "My app".
await page.evaluate(async () => {
  for (const p of window.factory.state.projects) if (!p.current && p.name !== "My app") await window.factory.projects.remove(p.id);
});
const startId = await page.evaluate(() => window.factory.state.projectId);
console.log("start:", JSON.stringify(await st()));

// 1. Chat continues after a reload.
const a1 = await turn("Remember the word PELICAN. Reply with just: noted. Don't use any tools.");
console.log("turn 1:", a1.slice(0, 80));
// UI choices: Files tab, Instant lane, left pane maximized.
await page.getByRole("tab", { name: "Files" }).click();
await page.waitForTimeout(1500);
await page.reload();
await ready();
await page.waitForTimeout(1500);
console.log("after reload:", JSON.stringify(await st()), "| tab:", await page.evaluate(() => localStorage.getItem("factory.ui.tab")));
await page.screenshot({ path: `${out}/persist-reload-light.png` });
const a2 = await turn("What word did I ask you to remember? One word.");
console.log("turn 2 (after reload):", a2.slice(0, 80));

// 2. Projects: a new one starts empty; the first comes back with its chat.
await page.getByRole("tab", { name: "Preview" }).click();
await page.locator("header button", { hasText: /./ }).filter({ has: page.locator("svg.lucide-chevrons-up-down") }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/projects-menu-light.png` });
await page.getByRole("menuitem", { name: "New project" }).click();
await page.getByPlaceholder("Project name").fill("Second app");
await page.keyboard.press("Enter");
await page.waitForFunction(() => window.factory.state.projects.length >= 2 && window.factory.state.chat.length === 0, null, { timeout: 60_000 });
console.log("new project:", JSON.stringify(await st()));
await page.waitForTimeout(800);
await page.locator("header button").filter({ has: page.locator("svg.lucide-chevrons-up-down") }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/projects-menu-2-light.png` });
const idx = await page.evaluate((id) => window.factory.state.projects.findIndex((p) => p.id === id), startId);
const first = await page.evaluate((id) => window.factory.state.projects.find((p) => p.id === id)?.name, startId);
await page.getByRole("menuitem").nth(idx).click();
await page.waitForFunction((id) => window.factory.state.projectId === id && window.factory.state.chat.length > 0, startId, { timeout: 60_000 });
console.log("back to", first + ":", JSON.stringify(await st()));

// 3. Settings: an untouched Custom form shows no errors; Save shows them inline.
await page.getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Custom" }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/settings-custom-untouched-light.png` });
await page.getByRole("button", { name: "Save" }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/settings-custom-save-light.png` });
await page.keyboard.press("Escape");
await page.evaluate(() => localStorage.setItem("factory.theme", "dark"));
await page.reload();
await ready();
await page.waitForTimeout(2000);
await page.screenshot({ path: `${out}/header-dark.png` });
await ctx.close();
