// The Terminal tab: a shell in the tab's Linux takes keys and shows what it prints.
import { test, expect, rightTab } from "./fixtures";

test("a command typed in the terminal runs in Linux", async ({ app }) => {
  await rightTab(app, "Terminal").click();
  const pane = app.locator('[data-pane="right"]');
  await pane.getByRole("tab", { name: /^Shell/ }).first().click();
  const term = pane.locator("[data-panel]:visible .xterm-screen").first();
  await expect(term).toBeVisible();
  await term.click();
  await app.keyboard.type("echo e2e-$((6 * 7))\n");
  await expect(pane.locator("[data-panel]:visible .xterm-rows").first()).toContainText("e2e-42", { timeout: 60_000 });
  await rightTab(app, "Preview").click();
});
