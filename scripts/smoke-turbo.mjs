// Full Next.js on Linux in the tab (unkernel), no model: writes an async server
// component, a client component, a server action and a route handler the way the
// agent's tools do, then checks each works in the panel and times an edit.
//   pnpm dev   (in another shell)   then   node scripts/smoke-turbo.mjs [--headed]
import { chromium } from "playwright-core";
import { rmSync } from "node:fs";
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
const t0 = Date.now();
const since = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
await page.goto("http://localhost:5173/app");
await page.waitForFunction(() => window.factory?.phase === "ready", null, { timeout: 600000 });
console.log(`${since()} Linux up`);
await page.waitForFunction(() => window.factory.turboReady, null, { timeout: 600000 });
console.log(`${since()} Turbopack ready in the tab, lane=${await page.evaluate(() => window.factory.lane)}`);

const save = (path, content) => page.evaluate(([p, c]) => window.factory.writeFile(p, c), [path, content]);
const marker = `turbo-${Date.now()}`;
await save("app/counter.jsx", `"use client";\nimport { useState } from "react";\nexport default function Counter() { const [n, setN] = useState(0); return <button id="b" onClick={() => setN(n + 1)}>clicked {n}</button>; }\n`);
await save("app/actions.js", `"use server";\nimport { revalidatePath } from "next/cache";\nconst names = globalThis.__names ??= [];\nexport async function addName(form) { names.push(String(form.get("name"))); revalidatePath("/"); }\nexport async function getNames() { return names; }\n`);
await save("app/api/hello/route.js", `export async function GET() { return Response.json({ hello: "from a route handler", node: process.version }); }\n`);
const pageSrc = (m) => `import Counter from "./counter";\nimport { addName, getNames } from "./actions";\nexport default async function Page() {\n  const names = await getNames();\n  await new Promise((r) => setTimeout(r, 10));\n  return <main style={{ padding: 40, fontFamily: "system-ui" }}>\n    <h1 id="m">${m}</h1>\n    <p id="node">server node {process.version}</p>\n    <Counter />\n    <form action={addName}><input name="name" id="name" /><button id="add">add</button></form>\n    <ul id="names">{names.map((n, i) => <li key={i}>{n}</li>)}</ul>\n  </main>;\n}\n`;
const tw = Date.now();
await save("app/page.jsx", pageSrc(marker));
await page.evaluate(() => window.factory.show("/"));
const frame = page.frameLocator("#preview");
await frame.locator("#m", { hasText: marker }).waitFor({ timeout: 60000 });
console.log(`${since()} async server component rendered ${Date.now() - tw} ms after the write: "${await frame.locator("#node").textContent()}"`);
// Click until React has hydrated the client component (its first compile happens now).
const th0 = Date.now();
for (let i = 0; i < 120; i++) {
  await frame.locator("#b").click();
  if (await frame.locator("#b", { hasText: /clicked [1-9]/ }).count()) break;
  await page.waitForTimeout(500);
}
await frame.locator("#b", { hasText: /clicked [1-9]/ }).waitFor({ timeout: 5000 });
console.log(`${since()} client component hydrated and interactive ${Date.now() - th0} ms after the page showed`);
await frame.locator("#name").fill("Ada");
await frame.locator("#add").click();
await frame.locator("#names li", { hasText: "Ada" }).waitFor({ timeout: 20000 });
console.log(`${since()} server action ran and revalidated the page`);
const api = await page.evaluate(() => fetch("/preview/api/hello").then((r) => r.json()));
console.log(`${since()} route handler: ${JSON.stringify(api)}`);

// An edit: the panel reloads once the write settles; Turbopack recompiles.
const hm = marker + "-edit";
const th = Date.now();
await save("app/page.jsx", pageSrc(hm));
await page.evaluate(() => window.factory.show());
await frame.locator("#m", { hasText: hm }).waitFor({ timeout: 60000 });
console.log(`${since()} edit: heading updated ${Date.now() - th} ms after the write`);

await save("app/page.jsx", `export default function Page() { return <h1>{missingThing.x}</h1>; }\n`);
console.log("check_preview on a server render error:\n" + (await page.evaluate(() => window.factory.check("/"))).slice(0, 700));
await save("app/page.jsx", `export default function Page() { return <h1>broken</h1> }}\n`);
console.log("check_preview on a syntax error:\n" + (await page.evaluate(() => window.factory.check("/"))).slice(0, 700));
await save("app/page.jsx", pageSrc("restored"));
await page.screenshot({ path: new URL("../.smoke-turbo.png", import.meta.url).pathname });
await ctx.close();
