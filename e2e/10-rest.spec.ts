// A hidden tab rests its dev server (src/ui/devFreeze.ts): after a quiet minute its processes
// are paused, and they resume, warm, as soon as the tab shows again.
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/** Headless Chrome never hides a tab: say it is hidden (or not) the way the page would see it. */
const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  if (h) Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  else delete (document as unknown as Record<string, unknown>).visibilityState;
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const logged = (page: Page, line: string) => page.evaluate((l) => (window as unknown as { __bootLog(): string[] }).__bootLog().filter((x) => x.includes(l)).length, line);

test("a hidden tab's dev server rests, then resumes warm", async ({ app }) => {
  test.setTimeout(300_000);
  const rested = await logged(app, "dev server resting");
  const resumed = await logged(app, "dev server resumed");
  await setHidden(app, true);
  try {
    await expect.poll(() => logged(app, "dev server resting"), { timeout: 200_000, intervals: [5000] }).toBe(rested + 1);
  } finally {
    await setHidden(app, false);
  }
  await expect.poll(() => logged(app, "dev server resumed")).toBe(resumed + 1);
  // Warm: it answers at once, no restart.
  const r = await app.evaluate(() => window.factory.exec(`node -e "fetch('http://localhost:3000/preview').then((r) => console.log(r.status))"`));
  expect(r.output.trim()).toBe("200");
  expect(await logged(app, "restarting it")).toBe(0);
});
