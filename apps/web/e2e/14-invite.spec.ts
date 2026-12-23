// Opening an invite link for the first time: a browser that has never seen Noveo gets the
// welcome that asks for a name, not a crash. Its own browser, since the shared one is set up.
import { chromium } from "@playwright/test";
import { test, expect } from "./fixtures";

test("an invite link greets a first-time visitor", async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: !process.env.E2E_HEADED });
  try {
    const page = await browser.newPage({ baseURL: process.env.E2E_URL ?? "http://localhost:5173" });
    const crashes: string[] = [];
    page.on("console", (m) => { if (/Maximum update depth|getSnapshot should be cached/.test(m.text())) crashes.push(m.text().slice(0, 200)); });
    // A code that is well formed and nobody's.
    await page.goto("/join#clay-554-copper-clay");
    const welcome = page.getByRole("dialog");
    await expect(welcome).toContainText("invited", { timeout: 60_000 });
    await welcome.getByRole("textbox").fill("Sam");
    await expect(welcome.getByRole("button", { name: /Continue|Next|Join/ })).toBeEnabled();
    expect(crashes).toEqual([]);
  } finally {
    await browser.close();
  }
});
