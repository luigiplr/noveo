// URL=<page> TAILNET=<name> SHOTS=<dir> [EMULATE_GRANT=1] [THEME=dark] [W=400]
import { chromium } from "playwright-core";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { URL: pageUrl, TAILNET, SHOTS, EMULATE_GRANT, THEME, W, TAG = "x", CHAT } = process.env;
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "ap-")), { channel: "chrome", headless: true, viewport: { width: Number(W ?? 1440), height: 900 }, deviceScaleFactor: 2, colorScheme: THEME === "dark" ? "dark" : "light" });
if (EMULATE_GRANT) {
  // Stands in for an Aperture with a CORS grant for this origin (what the admin's grant adds).
  const host = `https://aperture.${TAILNET}.ts.net`;
  const cors = (o) => ({ "access-control-allow-origin": o, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "*, Authorization" });
  await ctx.route(`${host}/**`, async (route) => {
    const req = route.request();
    const origin = req.headers()["origin"] ?? "*";
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors(origin) });
    const h = { ...req.headers() }; delete h.origin; delete h.referer; delete h.cookie;
    const r = await fetch(req.url(), { method: req.method(), headers: h, body: req.postDataBuffer() ?? undefined });
    const headers = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding)$/.test(k)));
    route.fulfill({ status: r.status, headers: { ...headers, ...cors(origin) }, body: Buffer.from(await r.arrayBuffer()) });
  });
}
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("console", (m) => /apdebug/.test(m.text()) && console.log(m.text()));
page.on("pageerror", (e) => console.log("pageerror:", e.message));
const shot = (n) => page.screenshot({ path: `${SHOTS}/${TAG}-${n}.png` });
await page.goto(pageUrl);
await page.waitForFunction(() => window.factory?.state, null, { timeout: 120000 });
await page.getByRole("button", { name: "Settings" }).first().click();
await page.waitForTimeout(500);
await page.getByRole("combobox").first().click();
await page.getByRole("option", { name: /Aperture/ }).click();
await page.waitForTimeout(500);
await shot("1-open");
const tn = page.getByPlaceholder("Tailnet name");
if (await tn.count()) await tn.fill(TAILNET);
await page.getByRole("button", { name: "Find Aperture" }).click();
await page.waitForTimeout(150);
await shot("2-searching");
await page.getByText(/^Tried /).waitFor({ timeout: 40000 });
await page.waitForTimeout(1500);
await shot("3-found");
console.log("result:", await page.locator("div.text-xs[aria-live=polite]").innerText());
console.log("baseUrl:", await page.locator("#base-url").inputValue(), await page.locator("#base-url").count());
await page.waitForTimeout(1000); console.log("baseUrl later:", await page.locator("#base-url").inputValue());
await page.getByRole("button", { name: "Check connection" }).click();
await page.getByText(/^Tried /).waitFor({ timeout: 40000 });
await page.waitForTimeout(300);
console.log("check:", await page.locator("div.text-xs[aria-live=polite]").innerText());
await page.waitForTimeout(2500);
console.log("model field:", await page.locator("#model").innerText());
await shot("4-check");
if (CHAT) {
  await page.locator("#model").click();
  await page.getByPlaceholder("Search or type a model id").fill("anthropic/claude-haiku-5.5");
  await page.waitForTimeout(300);
  await page.getByRole("option").first().click();
  await page.getByRole("button", { name: /^(Use Aperture|Save)$/ }).click();
  await page.waitForTimeout(500);
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem("factory.modelSettings.v1")));
  console.log("saved:", s.preset, s.baseUrl, s.model);
  // One small chat completion through the same route libfx uses (an OpenAI-compatible POST).
  const out = await page.evaluate(async (base) => {
    const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer aperture" }, body: JSON.stringify({ model: "anthropic/claude-haiku-5.5", max_tokens: 20, messages: [{ role: "user", content: "Say OK." }] }) });
    return `${r.status} ${(await r.text()).slice(0, 200)}`;
  }, s.baseUrl);
  console.log("chat:", out);
}
await ctx.close();
