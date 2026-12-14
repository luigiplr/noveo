// The preview's DevTools end to end in real Chrome: open them from the preview toolbar, see
// the app's DOM in Elements, its console.log in Console (and evaluate there), its fetches in
// Network, and the connection come back after a full reload and after the preview pops out.
// node scripts/ui-devtools.mjs [--headed] [--keep-profile]
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
const profile = `${root}.ui-profile-popout`;
if (!process.argv.includes("--keep-profile")) rmSync(profile, { recursive: true, force: true });
rmSync(`${profile}/Default/Sessions`, { recursive: true, force: true });
const URL_ = (process.env.URL ?? "http://localhost:5173/app") + "?intro=0";
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = ctx.pages()[0] ?? (await ctx.newPage());
const log = (...a) => console.log(...a);
page.on("pageerror", (e) => log("  main pageerror:", e.message));
let failures = 0;
const check = (ok, what) => { log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failures++; };
const shot = (p, name) => p.screenshot({ path: `${out}/devtools-${name}.png` }).then(() => log(`  ${out}/devtools-${name}.png`));
const until = (p, f, arg, ms = 20_000) => p.waitForFunction(f, arg, { timeout: ms }).then(() => true, () => false);

await page.goto(URL_);
await page.evaluate(() => { localStorage.setItem("factory.theme", "light"); localStorage.setItem("factory.ui.tab", JSON.stringify("preview")); });
await page.reload();
log("waiting for Linux and Next.js…");
for (let i = 0; ; i++) {
  const t0 = Date.now();
  let up = false;
  while (Date.now() - t0 < 600_000) {
    const st = await page.evaluate(() => window.factory ? { phase: window.factory.state.phase, turbo: window.factory.turboReady, loaded: window.factory.state.frame.loaded, started: window.factory.state.steps?.some((s) => s.state !== "pending") } : null).catch(() => null);
    if (st && !st.started && st.phase === "booting" && Date.now() - t0 > 45_000) break;
    if (st?.phase === "ready" && st.loaded && (st.turbo || Date.now() - t0 > 180_000)) { up = true; log(`  up (${st.turbo ? "Turbopack" : "instant lane"})`); break; }
    if (!st && Date.now() - t0 > 60_000) break;
    await page.waitForTimeout(3000);
  }
  if (up) break;
  if (i === 3) throw new Error("the app did not come up");
  log("  not up yet, reloading");
  await page.reload();
}

const app = (v) => `"use client";
import { useEffect, useState } from "react";
export default function Page() {
  const [n, setN] = useState(0);
  useEffect(() => { fetch("?probe=mount-${v}").catch(() => {}); }, []);
  return <main style={{ padding: 40, fontFamily: "system-ui" }}>
    <h1 id="title">DevTools ${v}</h1>
    <button id="go" onClick={() => { setN(n + 1); console.log("hello-devtools", ${JSON.stringify(v)}, n + 1); fetch("?probe=click-${v}").catch(() => {}); }}>Go</button>
  </main>;
}
`;
const frameDoc = () => document.getElementById("preview")?.contentDocument ?? null;
await page.evaluate((src) => window.factory.writeFile("app/page.jsx", src), app("v1"));
let v1 = await until(page, (f) => eval(f)()?.body?.innerText.includes("DevTools v1"), `(${String(frameDoc)})`, 30_000);
if (!v1) { log("  no hot reload yet: rebuilding the preview"); await page.evaluate(() => window.factory.show(undefined, true)); v1 = await until(page, (f) => eval(f)()?.body?.innerText.includes("DevTools v1"), `(${String(frameDoc)})`, 90_000); }
check(v1, "the app shows v1");
if (!v1) log("  file now: " + (await page.evaluate(() => window.factory.readFile("app/page.jsx")))?.slice(0, 120));

// --- open from the toolbar ------------------------------------------------------------
const t0 = Date.now();
const [dt] = await Promise.all([ctx.waitForEvent("page"), page.locator('button[aria-label="DevTools"]').click()]);
dt.on("pageerror", (e) => log("  devtools pageerror:", e.message));
const bytes = { n: 0 };
dt.on("response", async (r) => { if (r.url().includes("/devtools/")) { try { bytes.n += (await r.body()).length; } catch {} } });
check(/^v.id · DevTools$/.test(await dt.title()), `window title: ${await dt.title()}`);
await dt.waitForSelector('iframe[title="DevTools"]', { timeout: 20_000 });
let fe = null;
for (let i = 0; i < 60 && !fe; i++) { fe = dt.frames().find((f) => f.url().includes("chii_app.html")); if (!fe) await dt.waitForTimeout(250); }
check(!!fe, "the frontend frame loaded");
const tab = (name) => fe.locator(`#tab-${name}`);
check(await tab("elements").waitFor({ timeout: 30_000 }).then(() => true, () => false), `the frontend is up in ${Date.now() - t0} ms`);
await dt.waitForTimeout(2500);

const sees = (text, ms = 15_000) => fe.getByText(text, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);

// Elements: the preview's DOM.
await tab("elements").click();
check(await sees("font-family"), "Elements shows the preview's DOM (its <main>)");
await shot(dt, "elements");
log(`  frontend bytes so far: ${(bytes.n / 1e6).toFixed(1)} MB`);

// Console: an app log, and an evaluation.
await tab("console").click();
await dt.waitForTimeout(800);
const clickGo = () => page.evaluate(() => document.getElementById("preview").contentDocument.getElementById("go").click());
await clickGo();
check(await sees("hello-devtools"), "Console shows the app's console.log");
const prompt = fe.locator("#console-prompt .cm-content, #console-prompt [contenteditable]").first();
await prompt.click();
await dt.keyboard.type("document.getElementById('title').textContent + ' / ' + (6*7)");
await dt.keyboard.press("Enter");
check(await sees("DevTools v1 / 42"), "Console evaluates in the preview's page");
await shot(dt, "console");

// Network: the page's fetches.
await tab("network").click();
await dt.waitForTimeout(800);
await clickGo();
check(await sees("probe=click-v1"), "Network lists the app's fetch");
await shot(dt, "network");

// --- a full reload of the preview ----------------------------------------------------------
await page.evaluate((src) => window.factory.writeFile("app/page.jsx", src), app("v2"));
await until(page, (f) => eval(f)()?.body?.innerText.includes("DevTools v2"), `(${String(frameDoc)})`, 60_000);
await page.evaluate(() => window.factory.show(undefined, true)); // the user's Rebuild: a full reload
await until(page, (f) => eval(f)()?.body?.innerText.includes("DevTools v2"), `(${String(frameDoc)})`, 60_000);
await dt.waitForTimeout(3000);
await tab("elements").click();
check(await sees("font-family"), "after a full reload, Elements shows the page's tree");
await tab("console").click();
await dt.waitForTimeout(500);
await clickGo();
check(await sees('hello-devtools v2'), "after a full reload, Console gets the new page's logs");
await fe.locator("#console-prompt .cm-content, #console-prompt [contenteditable]").first().click();
await dt.keyboard.type("document.getElementById('title').textContent + ' #' + 7");
await dt.keyboard.press("Enter");
check(await sees("DevTools v2 #7"), "after a full reload, Console evaluates in the new page");
await shot(dt, "after-reload");

// --- the preview pops out (its iframe reloads in the popup) --------------------------------------
const [pv] = await Promise.all([ctx.waitForEvent("page"), page.locator('[data-pane="right"] button[aria-label="Pop out"]').click()]);
await pv.waitForTimeout(800);
await until(pv, () => document.getElementById("preview")?.contentDocument?.body?.innerText.includes("DevTools v2"), null, 60_000);
await dt.waitForTimeout(3000);
await pv.evaluate(() => document.getElementById("preview").contentDocument.getElementById("go").click());
check(await sees("hello-devtools v2 2") || await sees("hello-devtools v2 1"), "with the preview popped out, Console still gets its logs");
await tab("elements").click();
check(await sees("font-family"), "with the preview popped out, Elements shows its tree");
await tab("console").click();
await fe.locator("#console-prompt .cm-content, #console-prompt [contenteditable]").first().click();
await dt.keyboard.type("document.getElementById('title').textContent + ' in ' + (window.parent !== window.top ? 'nested' : 'popup')");
await dt.keyboard.press("Enter");
check(await sees("DevTools v2 in popup"), "Console evaluates in the popped preview's page");
await shot(dt, "after-popout");
await pv.close();
await page.waitForTimeout(1500);

await dt.close();
await page.waitForTimeout(800);
check(await page.locator('button[aria-label="DevTools"]').getAttribute("aria-pressed") === "false", "closing the window resets the button");
log(`  frontend transferred: ${(bytes.n / 1e6).toFixed(1)} MB`);
log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
await ctx.close();
process.exit(failures ? 1 : 0);
