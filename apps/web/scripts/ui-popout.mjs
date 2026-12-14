// Pop-out panes end to end in real Chrome: each pane moves into its own window, works there
// (the shell types, the editor saves, the preview hot-reloads and takes the agent's clicks),
// comes back when its window closes, and a reload offers to reopen it.
// Only the right pane's tabs pop out.
// node scripts/ui-popout.mjs [--headed] [--keep-profile]
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
const profile = `${root}.ui-profile-popout`;
if (!process.argv.includes("--keep-profile")) rmSync(profile, { recursive: true, force: true });
const URL_ = (process.env.URL ?? "http://localhost:5173/app") + "?intro=0";
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chrome",
  headless: !process.argv.includes("--headed"),
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
const log = (...a) => console.log(...a);
const errs = (p, tag) => {
  p.on("pageerror", (e) => log(`  ${tag} pageerror:`, e.message));
  p.on("console", (m) => m.type() === "error" && !/favicon|WebSocket|hmr/i.test(m.text()) && log(`  ${tag} console.error:`, m.text().slice(0, 200)));
};
errs(page, "main");
page.on("crash", () => log("  main page CRASHED"));
page.on("close", () => log("  main page closed"));
let failures = 0;
const check = (ok, what) => { log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failures++; };
const shot = (p, name) => p.screenshot({ path: `${out}/popout-${name}.png` }).then(() => log(`  ${out}/popout-${name}.png`));

await page.goto(URL_);
await page.evaluate(() => { localStorage.setItem("factory.theme", "light"); localStorage.setItem("factory.agentView", "terminal"); });
await page.reload();
log("waiting for Linux and Next.js…");
// The dev server can be mid-change (other edits): reload only if the app itself didn't load.
for (let i = 0; ; i++) {
  const t0 = Date.now();
  let up = false;
  while (Date.now() - t0 < 600_000) {
    const st = await page.evaluate(() => window.factory ? { phase: window.factory.state.phase, turbo: window.factory.turboReady, loaded: window.factory.state.frame.loaded, step: window.factory.state.steps?.find((s) => s.state === "active")?.label, started: window.factory.state.steps?.some((s) => s.state !== "pending") } : null).catch(() => null);
    // A first load can die while Vite optimizes newly found dependencies (504): the boot never starts.
    if (st && !st.started && st.phase === "booting" && Date.now() - t0 > 45_000) break;
    // Turbopack if it comes up within 3 minutes; the instant lane hot-reloads too.
    if (st?.phase === "ready" && st.loaded && (st.turbo || Date.now() - t0 > 180_000)) { up = true; log(`  up (${st.turbo ? "Turbopack" : "instant lane"})`); break; }
    if (!st && Date.now() - t0 > 60_000) break; // the app's code never loaded
    if ((Date.now() - t0) % 60_000 < 5000) log(`  ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(st)}`);
    await page.waitForTimeout(5000);
  }
  if (up) break;
  if (i === 3) throw new Error("the app did not come up");
  log("  not up yet, reloading");
  await page.reload();
}
await page.waitForTimeout(1500);

// First mount: every right-pane tab's host sits in its slot on the page.
for (const id of ["preview", "linux", "files"]) {
  check(await page.evaluate((id) => !!document.querySelector(`[data-pane="right"] [data-popout-host="${id}"]`), id), `${id} is placed in its slot on first mount`);
}
check(await page.evaluate(() => !!document.querySelector('[data-pane="right"] iframe#preview')), "the preview iframe is on the page");

const popButton = (side) => page.locator(`[data-pane="${side}"] button[aria-label="Pop out"]`);
async function popOut(side, tabName) {
  if (tabName) await page.getByRole("tab", { name: tabName }).click();
  const [popup] = await Promise.all([ctx.waitForEvent("page"), popButton(side).click()]);
  errs(popup, tabName ?? side);
  await popup.waitForLoadState();
  await popup.waitForTimeout(800);
  return popup;
}

// --- Preview ---------------------------------------------------------------------------
await page.evaluate(() => window.factory.writeFile("app/page.jsx", `"use client";
import { useState } from "react";
export default function Page() {
  const [n, setN] = useState(0);
  return <main style={{ padding: 40, fontFamily: "system-ui" }}><h1>Popout v1</h1><button onClick={() => setN(n + 1)}>Add one</button><p id="n">count {n}</p></main>;
}
`));
await page.waitForFunction(() => document.getElementById("preview")?.contentDocument?.body?.innerText.includes("Popout v1"), null, { timeout: 60_000 });
const pv = await popOut("right", "Preview");
check(/^v.id · Preview$/.test(await pv.title()), `preview window title: ${await pv.title()}`);
check(await pv.evaluate(() => !!document.querySelector('link[rel~="icon"]')?.href), "preview window has the favicon");
await pv.waitForFunction(() => document.getElementById("preview")?.contentDocument?.body?.innerText.includes("Popout v1"), null, { timeout: 60_000 });
check(true, "preview iframe reloaded once in the popup, on the same route");
// The page's stylesheets reached the popup: the same token resolves to the same colour.
const tokenBg = (p) => p.evaluate(() => { const d = document.createElement("div"); d.className = "bg-background"; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
const styled = await tokenBg(pv);
const mainBg = await tokenBg(page);
check(styled === mainBg && styled !== "rgba(0, 0, 0, 0)", `popup has the page's styles (bg ${styled} vs ${mainBg})`);
check(await page.locator('[data-popout-placeholder="preview"]').count() === 1, "main page shows a placeholder for Preview");
check(await page.getByRole("tab", { name: "Linux" }).getAttribute("aria-selected") === "true", "right side switched to the next tab");

// HMR into the popped preview.
await page.evaluate(() => window.factory.writeFile("app/page.jsx", (window.__src = `"use client";
import { useState } from "react";
export default function Page() {
  const [n, setN] = useState(0);
  return <main style={{ padding: 40, fontFamily: "system-ui" }}><h1>Popout v2 hot</h1><button onClick={() => setN(n + 1)}>Add one</button><p id="n">count {n}</p></main>;
}
`)));
await pv.waitForFunction(() => document.getElementById("preview")?.contentDocument?.body?.innerText.includes("Popout v2 hot"), null, { timeout: 60_000 }).then(() => check(true, "preview hot-reloaded in the popup"), () => check(false, "preview hot-reloaded in the popup"));

// The agent sees and clicks the popped preview.
const state = await page.evaluate(async () => {
  const r = await window.factory.mcp.call("get_window_state", { query: "add one" });
  return { text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), image: r.content.some((c) => c.type === "image" && c.data.length > 1000) };
});
check(state.image, "agent screenshot of the popped preview has an image");
const idx = state.text.match(/\[(\d+)\][^\n]*Add one/)?.[1];
check(idx !== undefined, `agent sees the button in the popped preview (index ${idx})`);
await page.evaluate(async (i) => window.factory.mcp.call("click", { element_index: Number(i) }), idx ?? 0);
await pv.waitForTimeout(400);
const count = await pv.evaluate(() => document.getElementById("preview").contentDocument.getElementById("n")?.textContent);
check(count === "count 1", `agent click landed in the popped preview: ${count}`);
const cursor = await pv.evaluate(() => { const c = document.querySelector(".pilot"); return c && !c.hidden && c.ownerDocument === document; });
check(cursor, "agent cursor shows in the popup");
await shot(pv, "preview-window");
await shot(page, "main-with-preview-out");

// Theme follows into the popup.
await page.evaluate(() => localStorage.setItem("factory.theme", "light"));
await page.locator('header button[aria-label^="Theme"]').click(); // light -> dark
await pv.waitForTimeout(200);
check(await pv.evaluate(() => document.documentElement.classList.contains("dark")), "theme toggle reaches the popup");
await page.locator('header button[aria-label^="Theme"]').click(); // dark -> system
await page.locator('header button[aria-label^="Theme"]').click(); // system -> light

// --- Linux -----------------------------------------------------------------------------
const lx = await popOut("right", "Linux");
check(/^v.id · Linux$/.test(await lx.title()), `linux window title: ${await lx.title()}`);
await lx.waitForSelector(".xterm-screen", { timeout: 60_000 });
await lx.waitForTimeout(1500);
await lx.locator(".xterm-host:has(.xterm-screen) >> visible=true").first().click();
await lx.keyboard.type("echo popped-$((6*7))\n");
await lx.waitForFunction(() => [...document.querySelectorAll(".xterm-rows")].some((r) => r.textContent.includes("popped-42")), null, { timeout: 20_000 }).then(() => check(true, "typed in the popped Linux shell"), () => check(false, "typed in the popped Linux shell"));
const cols0 = await lx.evaluate(() => document.querySelector(".xterm-rows > div")?.textContent.length ?? 0);
await lx.setViewportSize({ width: 1100, height: 700 });
await lx.waitForTimeout(800);
const cols1 = await lx.evaluate(() => document.querySelector(".xterm-rows > div")?.textContent.length ?? 0);
log(`  xterm row width ${cols0} -> ${cols1} chars after resizing the window`);
await shot(lx, "linux-window");

// --- Files -----------------------------------------------------------------------------
const fl = await popOut("right", "Files");
check(await page.locator('[data-pane="right"]').getAttribute("data-pane-state") === "hidden", "right side gives way once all its tabs are out");
check(await page.locator('button[aria-label="Bring back Preview"]').count() === 1, "a slim strip offers to bring them back");
await fl.waitForTimeout(800);
await fl.getByText("page.jsx").first().click().catch(() => {});
await fl.locator(".monaco-editor").first().waitFor({ timeout: 60_000 });
await fl.waitForTimeout(800);
await fl.locator(".monaco-editor .view-lines").first().click();
await fl.keyboard.press("Meta+ArrowUp");
await fl.keyboard.type("// edited in a popped Files window\n");
await fl.keyboard.press("Meta+s");
await page.waitForFunction(async () => (await window.factory.readFile("app/page.jsx"))?.startsWith("// edited in a popped Files window"), null, { timeout: 10_000 })
  .then(() => check(true, "edited and saved in the popped editor"), () => check(false, "edited and saved in the popped editor"));
const edge = () => fl.evaluate(() => { const r = document.querySelector(".monaco-editor")?.getBoundingClientRect(); return r && { w: Math.round(r.width), right: Math.round(r.right) }; });
await fl.setViewportSize({ width: 1100, height: 650 });
await fl.waitForTimeout(600);
const ed0 = await edge();
await fl.setViewportSize({ width: 900, height: 600 });
await fl.waitForTimeout(600);
const ed1 = await edge();
check(ed0.w !== ed1.w && Math.abs(ed1.right - 900) < 24, `editor relayouts with the popup (width ${ed0.w} -> ${ed1.w}, right edge ${ed1.right} of 900)`);
await shot(fl, "files-window");
await shot(page, "main-right-side-out");

// --- Back again ----------------------------------------------------------------------------
await lx.close();
await page.waitForTimeout(1500);
check(await page.locator('[data-pane="right"]').getAttribute("data-pane-state") !== "hidden", "closing the Linux window brings the right side back");
check(await page.getByRole("tab", { name: "Linux" }).getAttribute("aria-selected") === "true", "Linux shows again when it comes back");
check(await page.evaluate(() => document.querySelector('[data-popout-host="linux"]')?.ownerDocument === document), "Linux's DOM is back in the main page");
check(await page.evaluate(() => [...document.querySelectorAll('[data-popout-host="linux"] .xterm-rows')].some((r) => r.textContent.includes("popped-42"))), "the shell kept its scrollback");
await page.locator('[data-popout-host="linux"] .xterm-host:has(.xterm-screen) >> visible=true').first().click();
await page.keyboard.type("echo back-$((2+3))\n");
await page.waitForFunction(() => [...document.querySelectorAll('[data-popout-host="linux"] .xterm-rows')].some((r) => r.textContent.includes("back-5")), null, { timeout: 20_000 })
  .then(() => check(true, "the shell works after coming back"), () => check(false, "the shell works after coming back"));

// "Bring back" in the popup's header.
await pv.locator('button[aria-label="Bring back"]').click();
await page.waitForTimeout(1500);
check(pv.isClosed(), "Bring back closes the Preview window");
check(await page.evaluate(() => document.getElementById("preview")?.ownerDocument === document && document.getElementById("preview").contentDocument?.body?.innerText.includes("Popout v2 hot")), "preview is back on the same route");
await shot(page, "main-after-back");

// --- DevTools (their own window only) -------------------------------------------------------
{
  const [dt] = await Promise.all([ctx.waitForEvent("page"), page.locator('button[aria-label="DevTools"]').click()]);
  await dt.waitForTimeout(2500);
  check(/^v.id · DevTools$/.test(await dt.title()), `devtools window title: ${await dt.title()}`);
  const fe = dt.frameLocator('iframe[title="DevTools"]');
  const installed = await dt.locator('iframe[title="DevTools"]').count() === 1;
  if (installed) {
    await dt.waitForTimeout(4000);
    const tabs = await fe.locator(".tabbed-pane-header-tab").allTextContents().catch(() => []);
    log(`  devtools tabs: ${tabs.join(", ")}`);
    check(tabs.some((t) => /Elements/.test(t)), "the DevTools frontend loaded and shows Elements");
  } else check(await dt.getByText("DevTools aren't installed").count() === 1, "DevTools say they aren't installed (chii, chobitsu missing)");
  await shot(dt, "devtools-window");
  await dt.close();
  await page.waitForTimeout(1200);
  check(await page.locator('button[aria-label="DevTools"]').getAttribute("aria-pressed") === "false", "closing the DevTools window resets the button");
}

// --- Reload with panes still out ------------------------------------------------------------
check(!fl.isClosed(), "Files still out before the reload");
await page.reload();
await page.waitForTimeout(1500);
check(fl.isClosed(), "reloading the page closes its pop-outs");
await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 600_000 });
const hint = page.getByText(/were in their own windows|was in its own window/);
check(await hint.count() === 1, `reopen hint: ${await hint.textContent().catch(() => "none")}`);
await shot(page, "reopen-hint");
const [again] = await Promise.all([ctx.waitForEvent("page"), page.getByRole("button", { name: /^Reopen/ }).click()]);
await again.waitForTimeout(800);
log(`  reopened: ${await again.title()}`);
check(/^v.id · Files$/.test(await again.title()), "one click reopens a pane");
await again.close();
await page.waitForTimeout(800);

log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
await ctx.close();
process.exit(failures ? 1 : 0);
