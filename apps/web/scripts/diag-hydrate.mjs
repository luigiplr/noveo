// Why a client component does not hydrate in the in-tab Turbopack lane: the panel's console.
import { chromium } from "playwright-core";
import { rmSync } from "node:fs";
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: true });
const page = await ctx.newPage(); for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("console", (m) => { if (m.location()?.url?.includes("/preview")) console.log(`[${m.type()}] ${m.text().slice(0, 300)}`); });
page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 300)));
await page.goto("http://localhost:5173/app");
await page.waitForFunction(() => window.factory?.turboReady, null, { timeout: 600000 });
await page.evaluate(() => window.factory.writeFile("app/page.jsx", `"use client";\nimport { useState, useEffect } from "react";\nexport default function Page() { const [n, setN] = useState(0); const [h, setH] = useState("no"); useEffect(() => setH("yes"), []); return <main><h1 id="h">hydrated: {h}</h1><button id="b" onClick={() => setN(n + 1)}>clicked {n}</button></main>; }\n`));
await page.evaluate(() => window.factory.show("/"));
for (let i = 0; i < 12; i++) { await page.waitForTimeout(5000); const t = await page.frameLocator("#preview").locator("#h").textContent().catch(() => "?"); console.log(`${(i + 1) * 5}s: ${t}`); if (t?.includes("yes")) break; }
console.log((await page.evaluate(() => window.factory.check("/"))).slice(0, 1500));
await ctx.close();
