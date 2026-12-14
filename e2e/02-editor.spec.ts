// The editor: open a file, change it, save with Cmd/Ctrl+S, and the preview hot-reloads with it.
import { test, expect, preview, rightTab } from "./fixtures";

const FILE = "app/page.jsx";
const PAGE = `export default function Page() {\n  return <h1 data-e2e="editor">Hello from the editor</h1>;\n}\n`;

test("an edit saved in the editor reaches the file and the preview", async ({ app, ctx }) => {
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(app.url()).origin });
  // Back to the starter's page first (a run cut short can leave its edit behind).
  await app.evaluate((f) => window.factory.exec(`cp ~/.factory/starter/${f} ${f}`), FILE);
  const before = await app.evaluate((f) => window.factory.readFile(f), FILE);
  expect(before).toContain("export default");
  try {
    await rightTab(app, "Editor").click();
    const pane = app.locator('[data-pane="right"]');
    await pane.getByRole("tab", { name: "Files", exact: true }).click();
    await pane.getByRole("button", { name: "page.jsx", exact: true }).first().click();
    const editor = pane.locator(".monaco-editor").first();
    await expect(editor).toBeVisible();
    await editor.locator(".view-lines").click();
    await app.keyboard.press("ControlOrMeta+a");
    // Pasted, not typed: typing goes through Monaco's auto-closing and auto-indent.
    await app.evaluate((t) => navigator.clipboard.writeText(t), PAGE);
    await app.keyboard.press("ControlOrMeta+v");
    await expect(editor.locator(".view-lines")).toContainText("Hello from the editor");
    await expect(pane.getByText("⌘S to save")).toBeVisible();
    await app.keyboard.press("ControlOrMeta+s");
    await expect(pane.getByText("⌘S to save")).toHaveCount(0);
    await expect.poll(() => app.evaluate((f) => window.factory.readFile(f), FILE)).toContain("Hello from the editor");
    await rightTab(app, "Preview").click();
    await expect(preview(app).locator('[data-e2e="editor"]')).toHaveText("Hello from the editor", { timeout: 60_000 });
  } finally {
    await app.evaluate((f) => window.factory.exec(`cp ~/.factory/starter/${f} ${f}`), FILE);
    await expect.poll(() => app.evaluate((f) => window.factory.readFile(f), FILE)).toBe(before);
    await rightTab(app, "Preview").click();
  }
});
