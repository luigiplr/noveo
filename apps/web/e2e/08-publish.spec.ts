// Publish: its first step offers each host and the download, without publishing anything.
import { test, expect } from "./fixtures";

test("publish lists every host, Vercel first", async ({ app }) => {
  await app.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: /Where should/ });
  await expect(dialog).toBeVisible();
  const hosts = dialog.getByRole("radiogroup", { name: "Where it goes" });
  await expect(hosts.getByRole("radio").first()).toHaveAccessibleName(/^Vercel/);
  for (const name of [/^Vercel/, /^Cloudflare/, /^Railway/, /^Download/]) await expect(hosts.getByRole("radio", { name })).toBeVisible();
  await hosts.getByRole("radio", { name: /^Download/ }).click();
  await expect(hosts.getByRole("radio", { name: /^Download/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("button", { name: /Download|Starting Linux/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
});
