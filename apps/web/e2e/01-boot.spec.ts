// Boot: the page is cross-origin isolated, Linux comes up in the tab, next dev compiles, and the
// preview frame loads through the Service Worker.
import { test, expect, preview } from "./fixtures";

test("boots Linux and the dev server in the tab", async ({ app }) => {
  expect(await app.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await app.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const uname = await app.evaluate(() => window.factory.exec("uname -sm"));
  expect(uname.code).toBe(0);
  expect(uname.output).toContain("Linux");
  await expect(app.locator("iframe#preview")).toBeAttached();
  await expect(preview(app).locator("body")).toBeAttached();
  await expect(app.getByText("Couldn't start")).toHaveCount(0);
});

test("the dev server answers inside Linux", async ({ app }) => {
  const r = await app.evaluate(() => window.factory.exec(`node -e "fetch('http://localhost:3000/preview').then((r) => console.log(r.status))"`));
  expect(r.output.trim()).toBe("200");
});

test("every model call in a run is Haiku at low effort", async ({ app }) => {
  const s = await app.evaluate(() => (window.factory.state as unknown as { settings: { model: string; effort?: string } }).settings);
  expect(s.model).toMatch(/claude-haiku/);
  expect(s.effort).toBe("low");
});
