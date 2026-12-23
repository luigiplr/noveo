// Two tabs: a second one boots its own Linux on another disk slot, a project open in the first
// moves to it ("Move it here") and back ("Bring it back"), and the tab that gave it away stops
// its dev server.
import { test, expect, allowIssue, current, openApp, ready } from "./fixtures";
import type { Page } from "@playwright/test";

// Whether the tab's dev server answers. Linux runs it on Bun now, where Next's "next-server"
// process title doesn't show in the process list, so the answer is the check, not pgrep.
const devServer = (page: Page) => page.evaluate(async () =>
  (await window.factory.exec(`bun -e "fetch('http://localhost:3000/preview').then(() => console.log('up'), () => console.log('down'))"`)).output.trim());

test("a project moves to another tab and back", async ({ app, ctx }) => {
  // No packed CLIs under pnpm dev, and a page whose dev server is stopped loses what it was loading
  // (the bridge's own 502 page).
  allowIssue(/harness\/index\.json|\/preview\/_next\/|__nextjs_original-stack-frames|502 \(\).*\/preview$/);
  const home = (await current(app))!;
  const b = await openApp(ctx);
  let bOwn: string | undefined;
  try {
    // Its own disk slot, and a project of its own: the first tab's shows as open elsewhere.
    expect(await b.evaluate(() => sessionStorage.getItem("v0id.slot"))).not.toBe("0");
    const own = (await current(b))!;
    bOwn = own.id;
    expect(own.id).not.toBe(home.id);
    await expect.poll(() => b.evaluate((id) => window.factory.state.projects.find((p) => p.id === id)?.elsewhere, home.id)).toBe(true);

    // B asks for it.
    await b.getByRole("button", { name: own.name, exact: true }).click();
    await b.getByRole("menuitem", { name: new RegExp(`^${home.name}`) }).click();
    const ask = b.getByRole("dialog", { name: `${home.name} is open in another tab` });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Move it here" }).click();
    await expect(ask).toBeHidden({ timeout: 180_000 });
    await expect.poll(async () => (await current(b))?.id).toBe(home.id);

    // A says where it went, and its dev server is stopped.
    const moved = app.getByRole("dialog", { name: `${home.name} moved to another tab` });
    await expect(moved).toBeVisible();
    await expect.poll(() => devServer(app)).toBe("down");

    // A brings it back; B is told.
    await moved.getByRole("button", { name: "Bring it back" }).click();
    await expect(moved).toBeHidden({ timeout: 180_000 });
    await expect(b.getByRole("dialog", { name: `${home.name} moved to another tab` })).toBeVisible();
    await expect.poll(async () => (await current(app))?.id).toBe(home.id);
    await expect.poll(() => devServer(app), { timeout: 120_000 }).toBe("up");
    await ready(app);
  } finally {
    await b.close();
    // B's project is free once its tab is gone.
    if (bOwn) {
      await expect.poll(() => app.evaluate(async (id) => {
        await window.factory.projects.refresh();
        return window.factory.state.projects.find((p) => p.id === id)?.elsewhere ?? false;
      }, bOwn)).toBe(false);
      await app.evaluate((id) => window.factory.projects.remove(id), bOwn);
    }
  }
});
