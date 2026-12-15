// The Terminal tab: a shell in the tab's Linux takes keys and shows what it prints.
import { test, expect, rightTab } from "./fixtures";

test("a command typed in the terminal runs in Linux", async ({ app }) => {
  await rightTab(app, "Terminal").click();
  const pane = app.locator('[data-pane="right"]');
  await pane.getByRole("tab", { name: /^Shell/ }).first().click();
  const term = pane.locator("[data-panel]:visible .xterm-screen").first();
  await expect(term).toBeVisible();
  await term.click();
  // The terminal draws with WebGL (src/components/factory/XTerm.tsx), so its text is on a canvas,
  // not in .xterm-rows: the command writes a file, and Linux shows it was the shell that ran it.
  await app.keyboard.type("echo e2e-$((6 * 7)) > /tmp/e2e-terminal\n");
  await expect.poll(async () => (await app.evaluate(() => window.factory.exec("cat /tmp/e2e-terminal 2>/dev/null"))).output.trim(), { timeout: 60_000 }).toBe("e2e-42");
  await app.evaluate(() => window.factory.exec("rm -f /tmp/e2e-terminal"));
  await rightTab(app, "Preview").click();
});
