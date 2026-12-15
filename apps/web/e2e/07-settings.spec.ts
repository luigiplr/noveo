// Settings: every page opens, the theme is set there, and it sticks.
import { test, expect } from "./fixtures";

const PAGES = [/AI provider/, /^General$/, /^Agent$/, /^Memory$/, /^Linux$/, /^Computer$/, /^Backend$/, /^Plugins$/, /GitHub/, /^Figma$/];

test("every settings page opens", async ({ app }) => {
  await app.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  const nav = dialog.getByRole("tablist", { name: "Settings" });
  for (const name of PAGES) {
    const tab = nav.getByRole("tab", { name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    // Each page renders without throwing (a dev build shows its error overlay over the page).
    await expect(app.getByText(/Unhandled|Something went wrong/)).toHaveCount(0);
  }
  await app.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the theme changes from settings and sticks", async ({ app }) => {
  const dark = () => app.evaluate(() => document.documentElement.classList.contains("dark"));
  await app.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("tablist", { name: "Settings" }).getByRole("tab", { name: /^General$/ }).click();
  await dialog.getByRole("radio", { name: "Dark" }).or(dialog.getByRole("button", { name: "Dark", exact: true })).first().click();
  await expect.poll(dark).toBe(true);
  await dialog.getByRole("radio", { name: "Light" }).or(dialog.getByRole("button", { name: "Light", exact: true })).first().click();
  await expect.poll(dark).toBe(false);
  await app.keyboard.press("Escape");
  await expect.poll(() => app.evaluate(() => localStorage.getItem("factory.theme"))).toContain("light");
});
