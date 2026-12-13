// Checks notifications (src/ui/notify.ts) in real Chrome against the dev server: toasts when
// visible, system notifications (stubbed and recorded) when hidden, tags, the rate limit, a
// click, the turn and build watchers, and the "Notify me when it's done?" offer.
// pnpm dev, then: node scripts/ui-notify.mjs [screenshot dir]
import { chromium } from "playwright-core";
const URL0 = "http://localhost:5173/app?intro=0";
const out = (...a) => console.log(...a);

const stub = () => {
  window.__calls = [];
  const Real = window.Notification;
  class Fake { constructor(title, opts) { window.__calls.push({ via: "Notification", title, opts }); this.close = () => {}; } }
  Fake.requestPermission = () => Real.requestPermission();
  Object.defineProperty(Fake, "permission", { get: () => Real.permission });
  window.Notification = Fake;
  ServiceWorkerRegistration.prototype.showNotification = async function (title, opts) { window.__calls.push({ via: "sw", title, opts: { ...opts } }); };
  let hidden = false;
  window.__hide = (h) => { hidden = h; document.dispatchEvent(new Event("visibilitychange")); };
  Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible") });
  Object.defineProperty(document, "hidden", { get: () => hidden });
  const hf = document.hasFocus.bind(document);
  document.hasFocus = () => (hidden ? false : true);
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
let ok = true;
const check = (name, cond, extra = "") => { out(`${cond ? "PASS" : "FAIL"} ${name} ${extra}`); if (!cond) ok = false; };

// 1. Permission granted.
{
  const ctx = await browser.newContext({ permissions: ["notifications"] });
  await ctx.addInitScript(stub);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => out("pageerror", e.message));
  await page.goto(URL0);
  await page.waitForFunction(() => window.v0idNotify && navigator.serviceWorker.controller, null, { timeout: 60_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);

  const r1 = await page.evaluate(() => v0idNotify({ title: "Visible one", body: "in the page", tag: "a" }));
  await page.waitForTimeout(400);
  const toastText = await page.locator("[data-sonner-toast]").allInnerTexts();
  check("visible -> toast", r1 === "toast" && toastText.some((t) => t.includes("Visible one")), JSON.stringify(toastText));
  check("visible -> no system notification", (await page.evaluate(() => __calls.length)) === 0);

  await page.evaluate(() => __hide(true));
  const r2 = await page.evaluate(() => v0idNotify({ title: "Away one", body: "in the background", tag: "b", kind: "done", action: { url: "https://example.com/" } }));
  const calls = await page.evaluate(() => __calls);
  check("hidden -> system via SW", r2 === "system" && calls[0]?.via === "sw" && calls[0].title === "Away one", JSON.stringify(calls[0]));
  check("icon + tag + url data", calls[0]?.opts.icon === "/noveo-mark.png" && calls[0]?.opts.tag === "v0id:b" && calls[0]?.opts.data?.url === "https://example.com/");
  const r3 = await page.evaluate(() => v0idNotify({ title: "Away again", tag: "b" }));
  check("same tag within 3 s collapses", r3 === "skipped");

  // A click, as the Service Worker reports it: the page runs the action.
  await page.evaluate(async () => {
    window.__ran = 0;
    await v0idNotify({ title: "Run me", tag: "c", action: { run: () => (window.__ran += 1) } });
    const id = __calls.at(-1).opts.data.id;
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "notification-click", id } }));
  });
  check("click runs the action", (await page.evaluate(() => __ran)) === 1);

  // Rate limit: 6 a minute.
  const rl = await page.evaluate(async () => { const n0 = __calls.length; for (let i = 0; i < 8; i++) await v0idNotify({ title: "spam " + i }); return __calls.length - n0; });
  check("rate-limited to 6 a minute", rl <= 6 - 2, `sent ${rl} more (2 already sent)`);

  // The turn watcher: a turn ends while away.
  await page.waitForFunction(() => window.factory?.state, null, { timeout: 30_000 });
  const before = await page.evaluate(() => __calls.length);
  await page.evaluate(() => {
    factory._set({ busy: true, turnStartedAt: Date.now() - 42_000 });
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    factory._set({
      busy: false, turnStartedAt: null,
      chat: [
        { kind: "user", id: 9001, text: "a todo app" },
        { kind: "tool", id: 9002, callId: "x", name: "write_file", arg: "app/page.jsx", state: "done", input: { path: "app/page.jsx" } },
        { kind: "agent", id: 9003, text: "Built a todo list with add and delete. I tried both." },
        { kind: "meta", id: 9004, text: "Done in 42.0 s", tone: "muted" },
      ],
    });
  });
  await page.waitForTimeout(300);
  const turnCall = (await page.evaluate(() => __calls)).slice(before).at(-1);
  // The rate limit may hold it back; report what happened.
  out("turn notification:", JSON.stringify(turnCall ?? "(rate-limited)"));

  await page.evaluate(() => __hide(false));
  await page.close();
  // Fresh page: rate limit reset, check the turn and agent-question paths.
  const p2 = await ctx.newPage();
  await p2.goto(URL0);
  await p2.waitForFunction(() => window.v0idNotify && window.factory?.state && navigator.serviceWorker.controller, null, { timeout: 60_000 });
  await p2.evaluate(() => __hide(true));
  const turn = async (agentText, meta = { text: "Done in 30 s", tone: "muted" }) => {
    await p2.evaluate(() => factory._set({ busy: true, turnStartedAt: Date.now() - 30_000 }));
    await p2.waitForTimeout(100);
    await p2.evaluate(({ agentText, meta }) => factory._set({ busy: false, turnStartedAt: null, chat: [
      { kind: "user", id: 9101, text: "x" },
      { kind: "tool", id: 9102, callId: "y", name: "edit_file", arg: "app/page.jsx", state: "done", input: { path: "app/page.jsx" } },
      ...(agentText ? [{ kind: "agent", id: 9103, text: agentText }] : []),
      { kind: "meta", id: 9104, ...meta },
    ] }), { agentText, meta });
    await p2.waitForTimeout(250);
    return p2.evaluate(() => __calls.at(-1));
  };
  let c = await turn("Built a todo list with add and delete. I tried both.");
  check("turn done -> notification with summary", c?.title?.startsWith("Done in") && c.opts.body === "Built a todo list with add and delete.", JSON.stringify({ t: c?.title, b: c?.opts.body }));
  await p2.waitForTimeout(3100);
  c = await turn("Should the list persist across reloads?");
  check("turn ends on a question -> needs input", c?.title === "fx needs your input", JSON.stringify({ t: c?.title, b: c?.opts.body }));
  await p2.waitForTimeout(3100);
  c = await turn("", { text: "error: model refused", tone: "error" });
  check("turn stopped on error", c?.title === "fx stopped on an error" && c.opts.body === "model refused", JSON.stringify({ t: c?.title, b: c?.opts.body }));
  // Build broke while away.
  await p2.evaluate(() => factory._set({ phase: "ready", buildError: "Module not found: ./Foo\n  at app/page.jsx" }));
  await p2.waitForTimeout(250);
  c = await p2.evaluate(() => __calls.at(-1));
  check("build broke while away", c?.title === "The build broke" && c.opts.body === "Module not found: ./Foo", JSON.stringify({ t: c?.title, b: c?.opts.body }));
  // Visible: the same build break makes no toast (the preview shows it).
  await p2.evaluate(() => { __hide(false); factory._set({ buildError: null }); });
  await p2.waitForTimeout(3100);
  const n0 = await p2.evaluate(() => __calls.length);
  await p2.evaluate(() => factory._set({ buildError: "Another error" }));
  await p2.waitForTimeout(300);
  const visToasts = await p2.locator("[data-sonner-toast]").allInnerTexts();
  check("build broke while watching -> nothing", (await p2.evaluate(() => __calls.length)) === n0 && !visToasts.some((t) => t.includes("build")), JSON.stringify(visToasts));
  // The agent module (with notify_user) loads.
  const agentOk = await p2.evaluate(async () => { try { const m = await import("/src/agent.ts"); return typeof m.makeAgent === "function"; } catch (e) { return String(e); } });
  check("agent module with notify_user loads", agentOk === true, String(agentOk));
  await p2.screenshot({ path: (process.argv[2] ?? "/tmp") + "/granted.png" });
  await ctx.close();
}

// 2. Permission not yet asked: the inline offer.
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(stub);
  const page = await ctx.newPage();
  page.on("framenavigated", (f) => f === page.mainFrame() && out("  (navigated)"));
  await page.goto(URL0);
  await page.waitForFunction(() => window.v0idNotify && window.factory?.state, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  check("never asks on load", (await page.locator("[data-sonner-toast]").count()) === 0 && (await page.evaluate(() => Notification.permission)) === "default");
  // Other agents' edits reload the page (Vite): try again if one lands mid-wait.
  let navs = 0;
  page.on("framenavigated", (f) => f === page.mainFrame() && navs++);
  for (let i = 0; i < 4; i++) {
    await page.waitForFunction(() => window.factory?.state && navigator.serviceWorker.controller, null, { timeout: 60_000 });
    const n = navs;
    await page.evaluate(() => factory._set({ busy: true, turnStartedAt: Date.now() }));
    await page.waitForTimeout(21_000);
    if (navs === n) break;
    out("  (reloaded mid-wait; again)");
  }
  const prompt = page.locator("[data-sonner-toast]", { hasText: "Notify me when it's done?" });
  check("long turn -> offer appears", (await prompt.count()) === 1);
  check("offer has Allow and Not now", (await prompt.getByRole("button", { name: "Allow" }).count()) === 1 && (await prompt.getByRole("button", { name: "Not now" }).count()) === 1);
  await page.screenshot({ path: (process.argv[2] ?? "/tmp") + "/offer.png" });
  await prompt.getByRole("button", { name: "Not now" }).click();
  await page.waitForTimeout(500);
  const pref = await page.evaluate(() => localStorage.getItem("factory.ui.notify"));
  check("Not now is remembered", pref?.includes('"dismissed"'), pref);
  await page.evaluate(() => factory._set({ busy: false }));
  await page.reload();
  await page.waitForFunction(() => window.factory?.state, null, { timeout: 60_000 });
  await page.evaluate(() => factory._set({ busy: true, turnStartedAt: Date.now() }));
  await page.waitForTimeout(21_000);
  check("not offered again", (await page.locator("[data-sonner-toast]", { hasText: "Notify me" }).count()) === 0);
  // Hidden with no permission: a toast waits for the user.
  await page.evaluate(() => __hide(true));
  const r = await page.evaluate(() => v0idNotify({ title: "While you were away", tag: "w" }));
  check("away without permission -> toast", r === "toast");
  await ctx.close();
}

await browser.close();
out(ok ? "ALL PASS" : "SOME FAILED");
process.exit(ok ? 0 : 1);
