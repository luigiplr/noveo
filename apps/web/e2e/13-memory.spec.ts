// Agent memory is origin-wide: a write in one tab appears in another without a reload, and a
// deletion does too. The record is global so the two tabs' different projects don't matter.
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

async function memoryPage(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("tablist", { name: "Settings" }).getByRole("tab", { name: /^Memory$/ }).click();
  return dialog;
}

test("a memory updates live across tabs", async ({ app, ctx }) => {
  const text = `Cross-tab memory ${Date.now()}`;
  const a = await memoryPage(app);
  // Memory is origin-wide, not tied to a second Linux boot or its preview server.
  const b = await ctx.newPage();
  await b.goto(new URL("/app?intro=0", app.url()).toString());
  await b.getByRole("button", { name: "Settings", exact: true }).waitFor();
  const notNow = b.getByRole("button", { name: "Not now", exact: true });
  if (await notNow.count()) await notNow.click().catch(() => {});
  try {
    const other = await memoryPage(b);
    await a.getByLabel("Worth remembering").fill(text);
    await a.getByRole("button", { name: "Add memory", exact: true }).click();

    const incoming = other.locator('[data-slot="item"]').filter({ hasText: text });
    await expect(incoming).toBeVisible();
    await other.getByRole("textbox", { name: "Search memories" }).fill("Cross-tab");
    await expect(incoming).toBeVisible();

    await incoming.getByRole("button", { name: "Delete memory", exact: true }).click();
    await expect(a.locator('[data-slot="item"]').filter({ hasText: text })).toHaveCount(0);
    await expect(other.locator('[data-slot="item"]').filter({ hasText: text })).toHaveCount(0);
  } finally {
    // Also clean up after a failed assertion, without touching any other saved memories.
    for (const page of [app, b]) {
      await page.getByRole("textbox", { name: "Search memories" }).fill("").catch(() => {});
      const row = page.locator('[data-slot="item"]').filter({ hasText: text });
      if (await row.count()) await row.getByRole("button", { name: "Delete memory", exact: true }).click().catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    }
    await b.close();
  }
});

test("project settings keep project memories out of global Settings", async ({ app }) => {
  const current = await app.evaluate(() => window.factory.state.projects.find((p) => p.current)!);
  const text = `Project-only memory ${Date.now()}`;
  const openProjectSettings = async () => {
    await app.getByRole("button", { name: current.name, exact: true }).click();
    await app.getByRole("menuitem", { name: "Project settings", exact: true }).click();
    const dialog = app.getByRole("dialog");
    await expect(dialog.getByRole("tab", { name: "Overview", exact: true })).toBeVisible();
    return dialog;
  };

  let project = await openProjectSettings();
  await expect(project.getByText(current.name, { exact: true })).toBeVisible();
  await project.getByRole("tab", { name: "Instructions", exact: true }).click();
  await expect(project.getByRole("textbox", { name: "Project instructions" })).toBeVisible();
  await project.getByRole("tab", { name: "Linux", exact: true }).click();
  await expect(project.getByRole("slider", { name: "Memory for this project" })).toBeVisible();
  await project.getByRole("tab", { name: "Memory", exact: true }).click();
  await project.getByLabel("Worth remembering").fill(text);
  await project.getByRole("button", { name: "Add memory", exact: true }).click();
  await expect(project.locator('[data-slot="item"]').filter({ hasText: text })).toBeVisible();
  await project.getByRole("button", { name: "Projects", exact: true }).click();
  await app.keyboard.press("Escape");

  const global = await memoryPage(app);
  await expect(global.locator('[data-slot="item"]').filter({ hasText: text })).toHaveCount(0);
  await app.keyboard.press("Escape");

  project = await openProjectSettings();
  await project.getByRole("tab", { name: "Memory", exact: true }).click();
  const row = project.locator('[data-slot="item"]').filter({ hasText: text });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Delete memory", exact: true }).click();
  await expect(row).toHaveCount(0);
  await project.getByRole("button", { name: "Projects", exact: true }).click();
  await app.keyboard.press("Escape");
});
