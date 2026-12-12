// The agent's browser tool and cursor, no model: screenshot, type, press, click on a
// small todo page in the panel, with a capture mid-action to see the cursor.
import { chromium } from "playwright-core";
import { rmSync, writeFileSync } from "node:fs";
rmSync(new URL("../.smoke-profile/Default/Sessions", import.meta.url), { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(new URL("../.smoke-profile", import.meta.url).pathname, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
await page.goto("http://localhost:5173/");
await page.waitForFunction(() => window.factory?.phase === "ready" && (window.factory.runnerReady || window.factory.lane === "instant"), null, { timeout: 600000 });
const save = (p, c) => page.evaluate(async ([p, c]) => { await window.factory.writeFile(p, c); await window.factory.mirror({ [p]: c }); }, [p, c]);
await save("app/page.jsx", `"use client";
import { useState } from "react";
export default function Page() {
  const [items, setItems] = useState([]); const [t, setT] = useState(""); const [done, setDone] = useState(0);
  return <main style={{ padding: 40, fontFamily: "system-ui", maxWidth: 520 }}>
    <h1>Todos</h1>
    <form onSubmit={(e) => { e.preventDefault(); if (t) setItems([...items, t]); setT(""); }}>
      <input placeholder="What needs doing?" value={t} onChange={(e) => setT(e.target.value)} style={{ padding: 8, width: 300 }} />
      <button type="submit">Add</button>
    </form>
    <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    <button onClick={() => setDone(done + 1)}>Mark done ({done})</button>
  </main>;
}
`);
await page.evaluate(() => window.factory.show("/"));
const frame = page.frameLocator("#preview");
await frame.locator("h1", { hasText: "Todos" }).waitFor({ timeout: 30000 });
await page.waitForTimeout(500);
const act = (a) => page.evaluate((a) => window.factory.act(a), a);
const t0 = Date.now();
const shot = await act({ action: "screenshot" });
console.log(`screenshot in ${Date.now() - t0} ms: ${shot.images[0].data.length} b64 chars\n${shot.text}`);
writeFileSync(new URL("../.pilot-shot.png", import.meta.url), Buffer.from(shot.images[0].data, "base64"));
console.log(await act({ action: "type", target: "What needs doing?", text: "Buy oat milk" }));
console.log((await act({ action: "press", key: "Enter" })).slice(0, 120));
const clicking = act({ action: "click", target: "Mark done" });
await page.waitForTimeout(250);
await page.screenshot({ path: new URL("../.pilot-cursor.png", import.meta.url).pathname });
console.log((await clicking).slice(0, 140));
console.log("list now:", await frame.locator("li").allTextContents(), "| button:", await frame.locator("button", { hasText: "Mark done" }).textContent());
await ctx.close();
