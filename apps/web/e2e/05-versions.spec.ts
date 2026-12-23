// Versions: a change saved as a version shows in History, an older one can be viewed and
// restored, and the restore is itself a new version.
import { test, expect, rightTab } from "./fixtures";

test("save a version, then restore the one before it", async ({ app }) => {
  const FILE = "app/e2e-version.txt";
  const count = () => app.evaluate(() => window.factory.state.versions.length);
  // A known base to go back to, new each run: the disk is kept, and the same text is no change.
  const FIRST = `first ${Date.now()}\n`;
  await app.evaluate(([f, t]) => window.factory.writeFile(f, t), [FILE, FIRST] as const);
  await rightTab(app, "Editor").click();
  const pane = app.locator('[data-pane="right"]');
  await pane.getByRole("tab", { name: "Versions", exact: true }).click();
  const save = pane.getByRole("button", { name: "Save version" });
  await expect(save).toBeVisible();
  let n = await count();
  await save.click();
  await expect(app.getByText("Saved as a new version")).toBeVisible();
  await expect.poll(count).toBe(n + 1);

  await app.evaluate((f) => window.factory.writeFile(f, "second\n"), FILE);
  // A saved version stays selected; the button is on the pending changes.
  await pane.getByRole("button", { name: /^Unsaved changes/ }).click();
  await expect(save).toBeVisible();
  n = await count();
  await save.click();
  await expect.poll(count).toBe(n + 1);

  // History lists them; open the one before the latest and restore it.
  await app.getByRole("button", { name: "History", exact: true }).click();
  const history = app.locator('section[aria-label="History"]');
  await expect(history).toBeVisible();
  const rows = history.locator("ol > li button, ol button");
  expect(await rows.count()).toBeGreaterThan(1);
  await rows.nth(1).click();
  const banner = app.getByRole("status").filter({ hasText: "Viewing" });
  await expect(banner).toBeVisible();
  n = await count();
  await banner.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(app.getByText(/^Restored /).first()).toBeVisible();
  await expect.poll(count).toBe(n + 1);
  await expect.poll(() => app.evaluate((f) => window.factory.readFile(f), FILE)).toBe(FIRST);
  await app.getByRole("button", { name: "Close history" }).click();

  // Leave no trace in the files.
  await app.evaluate((f) => window.factory.exec(`rm -f ${f}`), FILE);
  await rightTab(app, "Preview").click();
});
