// The preview's controls: a route typed in the address field, the rebuild button, device sizes.
import { test, expect, preview, allowIssue } from "./fixtures";

test("the address field opens a route of the app", async ({ app }) => {
  // Asked for before next dev has seen the new route, it 404s once or twice: the retry below.
  allowIssue(/404.*\/preview\/e2e-route/);
  const route = "app/e2e-route/page.jsx";
  await app.evaluate((f) => window.factory.writeFile(f, `export default function Page() {\n  return <p data-e2e="route">A second page</p>;\n}\n`), route);
  try {
    const path = app.getByLabel("Path");
    const page = preview(app).locator('[data-e2e="route"]');
    // next dev can take a moment to see a new route: until then the page is a 404, so ask again.
    await expect(async () => {
      await path.fill("/e2e-route");
      await path.press("Enter");
      await expect(page).toHaveText("A second page", { timeout: 10_000 }).catch(async (e: unknown) => {
        console.info("  preview:", JSON.stringify(await app.evaluate(() => {
          const s = window.factory.state as unknown as Record<string, unknown>;
          const fr = document.querySelector<HTMLIFrameElement>("#preview");
          return { lane: s.lane, location: s.location, framePath: s.framePath, href: fr?.contentWindow?.location.href, text: fr?.contentDocument?.body?.innerText.slice(0, 60) };
        })));
        throw e;
      });
    }).toPass({ timeout: 120_000 });
    await app.getByRole("button", { name: "Rebuild the preview" }).click();
    await expect(preview(app).locator('[data-e2e="route"]')).toHaveText("A second page", { timeout: 90_000 });
  } finally {
    // Off the page before it goes, or Next's client asks for a route that is gone.
    const path = app.getByLabel("Path");
    await path.fill("/");
    await path.press("Enter");
    await expect.poll(() => app.evaluate(() => (window.factory.state as unknown as { framePath: string }).framePath)).toBe("/");
    // framePath is where it's going; the page itself has to have left, or it asks for the route once more.
    await expect(preview(app).locator('[data-e2e="route"]')).toHaveCount(0, { timeout: 60_000 });
    await app.evaluate(() => window.factory.exec("rm -rf app/e2e-route"));
    // A fresh page, so Next's client forgets the route it had (it would ask for it again later).
    await app.getByRole("button", { name: "Rebuild the preview" }).click();
    await expect(preview(app).locator("body")).toBeAttached();
    await app.waitForTimeout(3000);
  }
});

test("the preview switches device sizes", async ({ app }) => {
  // The test before deletes app/e2e-route; Next's dev client can ask for it once more after it's gone.
  allowIssue(/404.*\/preview\/e2e-route/);
  const frame = app.locator("iframe#preview");
  const size = app.getByRole("button", { name: /^Preview size: / });
  // The size is remembered: start from Desktop.
  await size.click();
  await app.getByRole("menuitemradio", { name: "Desktop" }).click();
  await expect(app.getByRole("button", { name: /^Preview size: Desktop/ })).toBeVisible();
  const wide = (await frame.boundingBox())!.width;
  const menuGone = () => expect(app.getByRole("menu")).toHaveCount(0);
  await menuGone();
  await size.click();
  await app.getByRole("menuitemradio", { name: "Phone" }).click();
  await expect(app.getByRole("button", { name: /^Preview size: Phone/ })).toBeVisible();
  await expect.poll(async () => (await frame.boundingBox())?.width ?? wide).toBeLessThan(wide * 0.6);
  await menuGone();
  await size.click();
  await app.getByRole("menuitemradio", { name: "Desktop" }).click();
  await expect(app.getByRole("button", { name: /^Preview size: Desktop/ })).toBeVisible();
});

test("a crashed CSS process restarts next dev", async ({ app }) => {
  // A page still loading when next dev goes down loses what it had asked for.
  allowIssue(/502.*\/preview|\/preview.*502|GET \S+\/preview\/_next/);
  // What Turbopack logs when Bun crashes under PostCSS: every page is a 500 until a restart.
  const restarts = () => app.evaluate(() => (window as unknown as { __bootLog(): string[] }).__bootLog().filter((l) => l.includes("next dev restarted")).length);
  const before = await restarts();
  await app.evaluate(() => window.factory.exec("echo 'Node.js subprocess crashed while evaluating loaders [postcss]: failed to receive message' >> /tmp/next.log"));
  await expect.poll(restarts, { timeout: 120_000 }).toBe(before + 1);
  await expect(preview(app).locator("body")).not.toBeEmpty({ timeout: 60_000 });
});

test("the preview comes back when the window crosses the phone width", async ({ app }) => {
  // The two layouts each mount their own frame: the preview follows onto the new one.
  const size = app.viewportSize()!;
  await expect(preview(app).locator("body")).not.toBeEmpty({ timeout: 60_000 });
  try {
    await app.setViewportSize({ width: 400, height: 900 });
    await expect.poll(() => app.evaluate(() => document.querySelector<HTMLIFrameElement>("#preview")!.contentWindow!.location.pathname), { timeout: 30_000 }).toBe("/preview");
  } finally {
    await app.setViewportSize(size);
  }
  await expect.poll(() => app.evaluate(() => document.querySelector<HTMLIFrameElement>("#preview")!.contentWindow!.location.pathname), { timeout: 30_000 }).toBe("/preview");
  await expect(preview(app).locator("body")).not.toBeEmpty({ timeout: 30_000 });
});
