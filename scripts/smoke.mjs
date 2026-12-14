// Smoke test without a model: boots the pod in real Chrome, waits for next dev,
// writes a page the way the agent's write_file tool does, and checks the preview
// iframe shows it through the Service Worker bridge. Times each step.
//   pnpm dev   (in another shell)   then   pnpm smoke [--headed]
import { chromium } from "playwright-core";
import { rmSync } from "node:fs";
// A crashed run leaves its tabs to be restored, and a restored tab holds the pod's disk lock.
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });

const URL_ = process.env.FACTORY_URL ?? "http://localhost:5173/app";
const headed = process.argv.includes("--headed");
const profile = new URL("../.smoke-profile", import.meta.url).pathname; // keeps the pod's disk between runs

const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !headed, viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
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
  if (text !== last) { console.log(`${since()} ${text}`); last = text; }
  if (phase === "ready") break;
  if (phase === "error") process.exit(1);
  if (Date.now() - t0 > Number(process.env.SMOKE_MAX_MS ?? 15 * 60_000)) {
    console.log(`--- terminal ---\n${await termText()}`);
    throw new Error("not ready in time");
  }
  await page.waitForTimeout(1000);
}

await page.evaluate(() => window.factory.setLane("instant"));
const marker = `smoke-${Date.now()}`;
const tw = Date.now();
await page.evaluate(
  (m) =>
    window.factory.writeFile(
      "app/page.jsx",
      `"use client";\nimport { useState } from "react";\nimport Link from "next/link";\nimport styles from "./page.module.css";\nexport default function Page() {\n  const [n, setN] = useState(0);\n  return <main className={styles.main}><h1 id="m">${m}</h1><button id="b" onClick={() => setN(n + 1)}>clicked {n}</button><Link id="l" href="/about">about</Link></main>;\n}\n`,
    ),
  marker,
);
await page.evaluate(() => window.factory.writeFile("app/page.module.css", ".main { padding: 40px; color: rgb(200, 30, 30); }\n"));
await page.evaluate(() => window.factory.writeFile("app/about/page.jsx", `export default function About({ params }) { return <h1 id="about">About page</h1>; }\n`));
await page.evaluate(() => window.factory.rebuild());
const frame = page.frameLocator("#preview");
await frame.locator("#m", { hasText: marker }).waitFor({ timeout: 30_000 });
const b = await page.evaluate(() => window.factory.build);
console.log(`${since()} instant lane shows the new page ${Date.now() - tw} ms after the write (esbuild ${b.ms} ms, ${b.files} files, ${(b.js.length / 1024) | 0} KB)`);
await frame.locator("#b").click();
await frame.locator("#b", { hasText: "clicked 1" }).waitFor({ timeout: 10_000 });
const color = await frame.locator("#m").evaluate((el) => getComputedStyle(el).color);
console.log(`${since()} interactive; CSS module applied: ${color}`);
await frame.locator("#l").click();
await frame.locator("#about").waitFor({ timeout: 10_000 });
console.log(`${since()} next/link client navigation to /about works`);
await page.evaluate(() => window.factory.writeFile("app/page.jsx", "export default function Page() { return <h1>{undefinedThing.x}</h1>; }\n"));
console.log("check_preview on a runtime error:\n" + (await page.evaluate(() => window.factory.check("/"))).slice(0, 400));
await page.evaluate(() => window.factory.writeFile("app/page.jsx", "export default function Page() { return <h1>broken</h1> }}\n"));
console.log("check_preview on a syntax error:\n" + (await page.evaluate(() => window.factory.check())).slice(0, 400));
await page.screenshot({ path: new URL("../.smoke.png", import.meta.url).pathname });
await ctx.close();
