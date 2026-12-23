// One Chrome and one booted tab for the whole run. Booting Linux in the tab takes a while, and
// the profile (.e2e-profile) keeps the disk between runs, so specs share this tab and leave it
// as they found it: the starter project open, on the Preview tab.
import { test as base, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NEXT_ERRORS, OVERLAY, issuesSince, mark, watch } from "./guard";

export { allowIssue } from "./guard";

const BASE = (process.env.E2E_URL ?? "http://localhost:5173").replace(/\/$/, "");
// Two runs at once (--shard) each need a profile of their own: E2E_PROFILE=<folder>.
const PROFILE = process.env.E2E_PROFILE ?? fileURLToPath(new URL("../.e2e-profile", import.meta.url));

/** The factory's state and test hooks (src/ui/factory.ts, the window.factory block). */
type Factory = {
  state: {
    phase: string; linuxReady: boolean; turboReady: boolean; busy: boolean; projectId: string | null; error?: string;
    frame: { loaded: boolean; blank: boolean }; projects: { id: string; name: string; current: boolean; elsewhere: boolean }[];
    versions: { n: number; label: string }[];
  };
  turboReady: boolean;
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, content: string): Promise<void>;
  exec(cmd: string): Promise<{ code: number | null; output: string }>;
  send(text: string): Promise<string | null>;
  steerTurn(text: string): Promise<string | null>;
  newChat(): Promise<void>;
  projects: { open(id: string): Promise<void>; create(name: string): Promise<unknown>; rename(id: string, name: string): Promise<void>; remove(id: string): Promise<void>; refresh(): Promise<void> };
};
declare global { interface Window { factory: Factory } }

/** Waits until Linux is up, next dev has compiled once and the preview has loaded. */
export async function ready(page: Page, timeout = 600_000) {
  await waitReady(page, timeout).catch(async (e: unknown) => {
    // Say why: the state, and what next dev and Linux logged last.
    const why = await page.evaluate(async () => {
      const f = window.factory as unknown as Factory & { nextLog(): Promise<string>; state: Record<string, unknown> };
      const { phase, linuxReady, turboReady, location, health, bootWaiting } = f.state as Record<string, unknown>;
      return { state: { phase, linuxReady, turboReady, location, health, bootWaiting }, next: (await f.nextLog().catch(() => "")).split("\n").slice(-25).join("\n") };
    }).catch(() => null);
    console.info("  not ready:", JSON.stringify(why?.state), `\n  next.log:\n${why?.next}`);
    throw e;
  });
}
async function waitReady(page: Page, timeout: number) {
  await page.waitForFunction(() => {
    const f = window.factory;
    if (f?.state?.phase === "error") throw new Error(`boot failed: ${f.state.error}`);
    return f?.state?.phase === "ready" && f.turboReady && f.state.frame.loaded;
  }, null, { timeout, polling: 1000 });
}

/** Opens the app in a page of `ctx` (the intro is skipped) and waits for it. */
export async function openApp(ctx: BrowserContext, path = "/app") {
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${BASE}${path}${path.includes("?") ? "&" : "?"}intro=0`);
  await ready(page);
  await dismissDialogs(page);
  return page;
}

/** A first-run dialog that would sit over the app: the Relay offer when a host refuses the page. */
async function dismissDialogs(page: Page) {
  const relay = page.getByRole("dialog").filter({ hasText: /^Connect your session to/ });
  if (await relay.count()) await relay.getByRole("button", { name: "Not now" }).click().catch(() => {});
}

export const preview = (page: Page) => page.frameLocator("#preview");
export const rightTab = (page: Page, name: "Preview" | "Terminal" | "Editor") => page.locator('[data-pane="right"]').getByRole("tab", { name, exact: true });
export const current = (page: Page) => page.evaluate(() => window.factory.state.projects.find((p) => p.current) ?? null);

/** next dev's log size now, to read only what a test added. */
const logSize = (page: Page) => page.evaluate(async () => (await window.factory.exec("wc -c < /tmp/next.log")).output.trim()).then(Number).catch(() => 0);

export const test = base.extend<{ home: void }, { ctx: BrowserContext; app: Page }>({
  // Every test starts on the Preview tab, whatever the last one left open, and fails if it
  // caused an issue it didn't check for (e2e/guard.ts).
  home: [async ({ app }, use, info) => {
    await dismissDialogs(app);
    await rightTab(app, "Preview").click();
    const from = mark();
    const logFrom = await logSize(app);
    await use();
    const found = issuesSince(from).map((i) => `${i.kind} (${i.page}): ${i.text}`);
    // The dev build's overlay (vinext): reported, then closed, so the next test starts clean.
    const overlay = app.locator('[data-testid="vinext-dev-error-overlay"], [data-testid="vinext-dev-error-indicator"]').or(app.getByText(OVERLAY));
    if (await overlay.count().catch(() => 0)) {
      found.push(`error overlay: ${(await overlay.first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`);
      await app.locator('[data-testid="vinext-dev-error-close"]').click({ timeout: 2000 }).catch(() => app.keyboard.press("Escape"));
      await app.locator('[data-testid="vinext-dev-error-indicator"]').click({ timeout: 1000 }).then(() => app.locator('[data-testid="vinext-dev-error-close"]').click({ timeout: 1000 })).catch(() => {});
    }
    const log = await app.evaluate(async (n) => (await window.factory.exec(`tail -c +$(( ${n} + 1 )) /tmp/next.log`)).output, logFrom).catch(() => "");
    const bad = log.split("\n").filter((l) => NEXT_ERRORS.test(l) && !info.annotations.some((a) => a.type === "next-error" && l.includes(a.description ?? "")));
    if (bad.length) found.push(`next dev: ${bad.slice(0, 5).join(" | ")}`);
    if (found.length) {
      // What Linux and the dev server were doing then, to tell the cause from the symptom.
      const boot = await app.evaluate(() => (window as unknown as { __bootLog(): string[] }).__bootLog().slice(-20)).catch(() => []);
      throw new Error(`issues the test didn't expect:\n  ${found.join("\n  ")}\n  boot log:\n    ${boot.join("\n    ")}`);
    }
  }, { auto: true }],
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
  ctx: [async ({}, use) => {
    // A crashed run leaves its tabs to be restored, and a restored tab holds a disk lock.
    rmSync(`${PROFILE}/Default/Sessions`, { recursive: true, force: true });
    const ctx = await chromium.launchPersistentContext(PROFILE, {
      channel: "chrome",
      headless: !process.env.E2E_HEADED,
      viewport: { width: 1440, height: 900 },
    });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem("factory.theme", "light");
        localStorage.setItem("factory.agentView", "chat");
        localStorage.setItem("factory.ui.tab", JSON.stringify("preview"));
        // Every model call the app makes in a run (a turn's status line, a chat turn) goes to the
        // dev server's scripted model (e2e/mockModel.ts): no tokens, and the same answer each run.
        localStorage.setItem("factory.modelSettings.v1", JSON.stringify({
          preset: "custom", baseUrl: `${location.origin}/e2e-model/v1`, apiKey: "", headers: [],
          model: "e2e-scripted", effort: "low",
        }));
      } catch {}
    });
    for (const p of ctx.pages()) await p.close();
    await use(ctx);
    await ctx.close();
  }, { scope: "worker" }],
  app: [async ({ ctx }, use) => {
    const page = await openApp(ctx);
    await use(page);
  }, { scope: "worker", timeout: 900_000 }],
});

export { expect };
