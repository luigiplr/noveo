// Smoke test without a model: boots the pod in real Chrome, waits for next dev,
// writes a page the way the agent's write_file tool does, and checks the preview
// iframe shows it through the Service Worker bridge. Times each step.
//   pnpm dev   (in another shell)   then   pnpm smoke [--headed]
import { chromium } from "playwright-core";

const URL_ = process.env.FACTORY_URL ?? "http://localhost:5173/";
const headed = process.argv.includes("--headed");
const profile = new URL("../.smoke-profile", import.meta.url).pathname; // keeps the pod's disk between runs

const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !headed, viewport: { width: 1400, height: 900 } });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("console", (m) => {
  const t = m.text();
  if (t.startsWith("[factory]") || m.type() === "error") console.log(`  console.${m.type()}: ${t.slice(0, 300)}`);
});
page.on("pageerror", (e) => console.log("  pageerror:", e.message));

const t0 = Date.now();
const since = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
await page.goto(URL_);
console.log(`isolated: ${await page.evaluate(() => crossOriginIsolated)}`);

let last = "";
let lastDump = Date.now();
const termText = () => page.evaluate(() => [...document.querySelectorAll("#console .xterm-rows > div")].map((d) => d.textContent.trimEnd()).filter(Boolean).slice(-15).join("\n"));
for (;;) {
  if (process.env.SMOKE_DUMP && Date.now() - lastDump > 30_000) {
    lastDump = Date.now();
    console.log(`--- ${since()} terminal ---\n${await termText()}`);
    console.log(`--- curl: ${(await page.evaluate(() => window.factory.exec("curl -s -m 5 -o /dev/null -w '%{http_code}' localhost:3000/preview", 10000))).output}`);
  }
  const phase = await page.evaluate(() => window.factory?.phase ?? "loading");
  const text = await page.textContent("#status-text");
  if (text !== last) console.log(`${since()} ${text}`), (last = text);
  if (phase === "ready") break;
  if (phase === "error") process.exit(1);
  if (Date.now() - t0 > Number(process.env.SMOKE_MAX_MS ?? 15 * 60_000)) {
    console.log(`--- terminal ---\n${await termText()}`);
    throw new Error("not ready in time");
  }
  await page.waitForTimeout(1000);
}

const marker = `smoke-${Date.now()}`;
const tw = Date.now();
await page.evaluate(
  (m) =>
    window.factory.writeFile(
      "app/page.jsx",
      `"use client";\nimport { useState } from "react";\nexport default function Page() {\n  const [n, setN] = useState(0);\n  return <main style={{ padding: 40 }}><h1 id="m">${m}</h1><button id="b" onClick={() => setN(n + 1)}>clicked {n}</button></main>;\n}\n`,
    ),
  marker,
);
await page.evaluate(() => window.factory.reloadPreview(0));
const frame = page.frameLocator("#preview");
await frame.locator("#m", { hasText: marker }).waitFor({ timeout: 180_000 });
console.log(`${since()} preview shows the new page ${((Date.now() - tw) / 1000).toFixed(1)}s after the write`);
await frame.locator("#b").click();
await frame.locator("#b", { hasText: "clicked 1" }).waitFor({ timeout: 30_000 });
console.log(`${since()} the page is interactive (client component hydrated)`);
console.log(`preview requests through the bridge: ${await page.evaluate(() => window.factory.previewRequests)}`);
await page.screenshot({ path: new URL("../.smoke.png", import.meta.url).pathname });
await ctx.close();
