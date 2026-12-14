// v0id-browser over MCP, no model: lists the tools from the client side, then
// get_window_state -> click -> type_text -> press_key -> set_value on a small page in the
// panel, and a stale element_index. With CHAT=1 it also runs one Chat turn on the model
// source in Settings and prints the tools the agent called.
//   node scripts/smoke-mcp.mjs [--headed]      (BASE=http://localhost:5173 by default)
import { chromium } from "playwright-core";
import { rmSync, writeFileSync } from "node:fs";
const base = process.env.BASE ?? "http://localhost:5173";
const profile = new URL("../.mcp-profile", import.meta.url).pathname;
rmSync(`${profile}/Default/Sessions`, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
await page.goto(base + "/");
await page.waitForFunction(() => window.factory?.phase === "ready", null, { timeout: 600000 });
console.log("lane:", await page.evaluate(() => window.factory.lane));

await page.evaluate(async (c) => { await window.factory.writeFile("app/page.jsx", c); await window.factory.show("/"); }, `"use client";
import { useState } from "react";
export default function Page() {
  const [items, setItems] = useState([]); const [t, setT] = useState(""); const [done, setDone] = useState(0); const [size, setSize] = useState("m");
  return <main style={{ padding: 40, fontFamily: "system-ui", maxWidth: 520 }}>
    <h1>Todos</h1>
    <form onSubmit={(e) => { e.preventDefault(); if (t) setItems([...items, t]); setT(""); }}>
      <input placeholder="What needs doing?" value={t} onChange={(e) => setT(e.target.value)} style={{ padding: 8, width: 300 }} />
      <button type="submit">Add</button>
    </form>
    <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    <button onClick={() => setDone(done + 1)}>Mark done ({done})</button>
    <label> Size <select value={size} onChange={(e) => setSize(e.target.value)}><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option></select></label>
    <p>size={size}</p>
  </main>;
}
`);
const frame = page.frameLocator("#preview");
await frame.locator("h1", { hasText: "Todos" }).waitFor({ timeout: 60000 });
await page.waitForTimeout(500);

const tools = await page.evaluate(() => window.factory.mcp.tools());
console.log(`tools (${tools.length}):`, tools.map((t) => t.name).join(", "));
const call = (name, args) => page.evaluate(([n, a]) => window.factory.mcp.call(n, a), [name, args]);
const textOf = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const find = (state, re) => Number(textOf(state).split("\n").find((l) => re.test(l))?.match(/^\[(\d+)\]/)?.[1]);

let t0 = Date.now();
let state = await call("get_window_state", {});
const img = state.content.find((c) => c.type === "image");
console.log(`get_window_state in ${Date.now() - t0} ms, image ${img?.mimeType} ${img?.data.length} b64 chars\n${textOf(state).split("\nPage text")[0]}`);
writeFileSync(new URL("../.mcp-shot.png", import.meta.url), Buffer.from(img.data, "base64"));

const field = find(state, /textbox "What needs doing\?"/);
const add = find(state, /button "Add"/);
const mark = find(state, /button "Mark done/);
const size = find(state, /combobox/);
console.log("\nclick field:", textOf(await call("click", { element_index: field })).split("\n")[0]);
console.log("type_text:", textOf(await call("type_text", { element_index: field, text: "Buy oat milk" })).split("\n").slice(0, 3).join(" | "));
console.log("press_key:", textOf(await call("press_key", { key: "return" })).split("\n").slice(0, 3).join(" | "));
const clicking = call("click", { element_index: mark });
await page.waitForTimeout(250);
await page.screenshot({ path: new URL("../.mcp-cursor.png", import.meta.url).pathname });
console.log("click Mark done:", textOf(await clicking).split("\n")[0]);
console.log("set_value:", textOf(await call("set_value", { element_index: size, value: "Large" })).split("\n")[0]);
console.log("type_text + click Add:", textOf(await call("type_text", { element_index: field, text: "Walk" })).split("\n")[0], "/", textOf(await call("click", { element_index: add })).split("\n")[0]);
console.log("move_cursor:", textOf(await call("move_cursor", { x: 60, y: 60 })));
console.log("list now:", await frame.locator("li").allTextContents(), "| button:", await frame.locator("button", { hasText: "Mark done" }).textContent(), "|", await frame.locator("p").textContent());

// Indices belong to their snapshot: a token from the first read is refused after a new one.
state = await call("get_window_state", { include_screenshot: false, query: "button" });
console.log("\nquery read:", textOf(state).split("\n").slice(0, 6).join(" | "));
const stale = await call("click", { element_token: `s${"1".padStart(8, "0")}:${mark}` });
console.log("stale token:", stale.isError, textOf(stale));
const bad = await call("click", { element_index: 999 });
console.log("bad index:", bad.isError, textOf(bad));
console.log("navigate:", textOf(await call("navigate", { path: "/" })).split("\n")[0]);
console.log("check_preview:", textOf(await call("check_preview", {})).split("\n").slice(0, 3).join(" | "));

if (process.env.CHAT) {
  console.log("\nChat turn on", await page.evaluate(() => `${window.factory.state.settings.preset} · ${window.factory.state.settings.model}`));
  // Screenshots must reach the model as images: on an OpenAI-compatible route (Aperture), as image_url parts.
  page.on("request", (r) => {
    if (!r.url().includes("/chat/completions")) return;
    const b = r.postData() ?? "";
    console.log(`  model request: ${b.length} bytes, image_url x${(b.match(/image_url/g) ?? []).length}, shot markers x${(b.match(/\[shot-\d+\]/g) ?? []).length}`);
  });
  t0 = Date.now();
  const why = await page.evaluate((p) => window.factory.send(p), process.env.PROMPT ?? "Use the v0id-browser tools to add a todo called \"Ship MCP\" on the page in the panel and tell me the list afterwards. Don't change any files.");
  if (why) console.log("cannot send:", why);
  await page.waitForFunction(() => !window.factory.state.busy, null, { timeout: 600000 });
  const chat = await page.evaluate(() => window.factory.state.chat.map((c) => (c.kind === "tool" ? `tool ${c.name} ${c.arg} [${c.state}]${c.image ? " +thumb" : ""}` : `${c.kind}: ${String(c.text ?? "").slice(0, 300)}`)));
  console.log(chat.join("\n"));
  console.log(`turn in ${((Date.now() - t0) / 1000).toFixed(1)} s; list now:`, await frame.locator("li").allTextContents());
}
await ctx.close();
