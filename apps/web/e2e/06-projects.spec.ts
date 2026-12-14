// Projects: make one from the starter, rename it, switch back and forth (each keeps its own
// files), then delete it.
import { test, expect, current, ready } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

/** A project card's menu (its button shows on hover), opened. */
async function cardMenu(app: Page, all: Locator, name: string) {
  const card = all.getByRole("listitem").filter({ hasText: name });
  await expect(async () => {
    await card.hover();
    await card.getByRole("button", { name: `More for ${name}` }).click();
    await expect(app.getByRole("menuitem", { name: "Rename" })).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
}

test("create, rename, switch and delete a project", async ({ app }) => {
  // Names of this run's own, so nothing left by another can match them.
  const run = Date.now().toString(36);
  const NAME = `E2E project ${run}`, RENAMED = `E2E renamed ${run}`;
  const home = (await current(app))!;
  // What a run cut short left behind.
  await app.evaluate(async (keep) => {
    await window.factory.projects.refresh();
    for (const p of window.factory.state.projects) if (p.id !== keep && p.name.startsWith("E2E ") && !p.elsewhere) await window.factory.projects.remove(p.id);
  }, home.id);

  // New project, from the switcher's menu.
  await app.getByRole("button", { name: home.name, exact: true }).click();
  await app.getByRole("menuitem", { name: /New project/ }).click();
  const dialog = app.getByRole("dialog", { name: "New project" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name").fill(NAME);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 120_000 });
  await expect.poll(async () => (await current(app))?.name, { timeout: 120_000 }).toBe(NAME);
  await ready(app);
  const made = (await current(app))!;
  expect(made.id).not.toBe(home.id);
  expect(app.url()).toContain(`/app/${made.id}`);

  // Its own files: a file written here isn't in the first project.
  await app.evaluate(() => window.factory.writeFile("app/e2e-only-here.txt", "here\n"));

  try {
    // Rename it from All projects.
    await app.getByRole("button", { name: NAME, exact: true }).click();
    await app.getByRole("menuitem", { name: /All projects/ }).click();
    const all = app.getByRole("dialog", { name: "Projects" });
    await expect(all).toBeVisible();
    await cardMenu(app, all, NAME);
    await app.getByRole("menuitem", { name: "Rename" }).click();
    await app.keyboard.press("ControlOrMeta+a");
    await app.keyboard.type(RENAMED);
    await app.keyboard.press("Enter");
    await expect.poll(async () => (await current(app))?.name).toBe(RENAMED);
    await app.keyboard.press("Escape");
    await expect(all).toBeHidden();

    // Back to the first project: the file isn't there. Then to this one again: it is.
    await app.getByRole("button", { name: RENAMED, exact: true }).click();
    await app.getByRole("menuitem", { name: new RegExp(`^${home.name}`) }).click();
    await expect.poll(async () => (await current(app))?.id, { timeout: 120_000 }).toBe(home.id);
    await ready(app);
    expect(await app.evaluate(() => window.factory.readFile("app/e2e-only-here.txt"))).toBeNull();
    await app.getByRole("button", { name: home.name, exact: true }).click();
    await app.getByRole("menuitem", { name: new RegExp(`^${RENAMED}`) }).click();
    await expect.poll(async () => (await current(app))?.id, { timeout: 120_000 }).toBe(made.id);
    await ready(app);
    expect(await app.evaluate(() => window.factory.readFile("app/e2e-only-here.txt"))).toBe("here\n");
  } finally {
    // Delete it from All projects, from the first project (the open one can't be deleted).
    if ((await current(app))?.id !== home.id) {
      await app.evaluate((id) => window.factory.projects.open(id), home.id);
      await ready(app);
    }
  }
  await app.keyboard.press("ControlOrMeta+o");
  const all = app.getByRole("dialog", { name: "Projects" });
  await expect(all).toBeVisible();
  const name = (await app.evaluate((id) => window.factory.state.projects.find((p) => p.id === id)?.name, made.id))!;
  await cardMenu(app, all, name);
  await app.getByRole("menuitem", { name: /^Delete/ }).click();
  const confirm = app.getByRole("alertdialog", { name: `Delete ${name}?` });
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => app.evaluate((id) => window.factory.state.projects.some((p) => p.id === id), made.id)).toBe(false);
  await app.keyboard.press("Escape");
});
