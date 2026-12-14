// Publish: the dialog offers each target and the download path, without publishing anything.
import { test, expect } from "./fixtures";

test("the publish dialog lists the targets", async ({ app }) => {
  await app.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: /Publish/ });
  await expect(dialog).toBeVisible();
  const targets = dialog.getByRole("radiogroup", { name: "Target" });
  for (const name of ["Vercel", "Cloudflare", "Railway", "Download"]) await expect(targets.getByRole("radio", { name })).toBeVisible();
  await targets.getByRole("radio", { name: "Download" }).click();
  await expect(targets.getByRole("radio", { name: "Download" })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("button", { name: "Download", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(dialog).toBeHidden();
});
