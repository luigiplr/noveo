// Screenshots of the boot scene (mid-boot) and the Chat pane, in light and dark, with real Chrome.
// node scripts/ui-chat-shots.mjs [--headed] [--only=boot,chat] [--theme=light|dark]
// The chat shots render a recorded transcript (no model needed); --live also runs a real turn.
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
const profile = `${root}.ui-profile-chat`;
rmSync(`${profile}/Default/Sessions`, { recursive: true, force: true });
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const only = arg("only")?.split(",");
const themes = arg("theme") ? [arg("theme")] : ["light", "dark"];
const want = (name) => !only || only.includes(name);
const URL_ = process.env.URL ?? "http://localhost:5173/app";

const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chrome",
  headless: !process.argv.includes("--headed"),
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
for (const p of ctx.pages()) if (p !== page) await p.close();
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("  console.error:", m.text().slice(0, 300)));

const shot = async (name, theme, opts = {}) => {
  await page.screenshot({ path: `${out}/${name}-${theme}.png`, ...opts });
  console.log(`  ${out}/${name}-${theme}.png`);
};
const setTheme = (t) => page.evaluate((t) => localStorage.setItem("factory.theme", t), t);

const md = (s) => s.replace(/^\n/, "");
function transcript(shot) {
  let id = 100;
  const tool = (name, arg, input, detail, extra = {}) => ({ kind: "tool", id: ++id, callId: `c${id}`, name, arg, state: "done", input, detail, ...extra });
  return [
    { kind: "user", id: ++id, text: "A pomodoro timer with a big circular progress ring and a log of finished sessions." },
    { kind: "agent", id: ++id, text: "I'll start with the page and a client component for the timer." },
    tool("list_files", "", {}, "app/layout.jsx\napp/page.jsx\napp/globals.css\nnext.config.mjs\npackage.json"),
    tool("write_file", "app/Timer.jsx", { path: "app/Timer.jsx", content: '"use client";\nimport { useEffect, useState } from "react";\n…' }, "wrote app/Timer.jsx (2814 chars)"),
    tool("write_file", "app/page.jsx", { path: "app/page.jsx", content: 'import Timer from "./Timer";\n…' }, "wrote app/page.jsx (412 chars)"),
    tool("check_preview", "", {}, "next dev --turbopack answered 200 for / in 318 ms.\n\nNo runtime errors in the browser.\n\nRendered text:\nFocus 25:00 Start Reset"),
    tool("get_window_state", "", {}, "snapshot s-4 · / · 6 elements\n[0] button \"Start\" 612,410\n[1] button \"Reset\" 700,410", shot ? { image: shot } : {}),
    tool("click", "[0]", { element_index: 0 }, "clicked button \"Start\""),
    { kind: "agent", id: ++id, text: md(`
Built a **pomodoro timer**: a 25-minute focus ring that counts down, then a 5-minute break, with each finished session logged below it.

The ring is an SVG circle whose \`stroke-dashoffset\` follows the time left:

\`\`\`jsx
const C = 2 * Math.PI * 120;
<circle r={120} cx={140} cy={140} fill="none"
  strokeDasharray={C}
  strokeDashoffset={C * (1 - left / total)} />
\`\`\`

I clicked **Start** and watched it tick, then tried *Reset* mid-session. Sessions persist in \`localStorage\`.
`) },
    { kind: "meta", id: ++id, text: "Done in 48.2 s · Sonnet 5.5 · 18,204 in / 2,911 out", tone: "muted" },
    { kind: "user", id: ++id, text: "Add a setting for the focus length, and show me how to run the tests." },
    { kind: "agent", id: ++id, text: "Adding a small settings row above the ring." },
    tool("edit_file", "app/Timer.jsx", { path: "app/Timer.jsx", old_text: "const FOCUS = 25 * 60;", new_text: "const [focus, setFocus] = useState(25);" }, "edited app/Timer.jsx"),
    tool("run", "npm test", { command: "npm test" }, "npm ERR! Missing script: \"test\"\n[exit 1]", { state: "error" }),
    tool("check_preview", "", {}, "next dev --turbopack answered 200 for / in 140 ms.\n\nNo runtime errors in the browser."),
    { kind: "agent", id: ++id, text: md(`
Focus length is now a stepper (5–60 min), saved with the log.

There's no test script yet. Add one with Node's runner:

\`\`\`json
{ "scripts": { "test": "node --test" } }
\`\`\`

\`\`\`bash
npm test -- --watch
\`\`\`

| Setting | Default | Range |
| --- | --- | --- |
| Focus | 25 min | 5–60 |
| Break | 5 min | 1–30 |
`) },
    { kind: "meta", id: ++id, text: "Done in 21.7 s · Sonnet 5.5 · 24,880 in / 1,204 out", tone: "muted" },
  ];
}

await page.goto(URL_);
for (const theme of themes) {
  await setTheme(theme);
  if (want("boot")) {
    // A first visit (a fresh profile: no disk cached, no Turbopack cache) boots slowly enough to watch.
    const dir = `${root}.ui-profile-chat-boot`;
    rmSync(dir, { recursive: true, force: true });
    const cold = await chromium.launchPersistentContext(dir, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const cp = cold.pages()[0] ?? (await cold.newPage());
    await cp.goto(URL_);
    await cp.evaluate((t) => localStorage.setItem("factory.theme", t), theme);
    await cp.reload();
    await cp.locator(".void-scene canvas").waitFor({ timeout: 30_000 }).catch(() => console.log("  no boot canvas"));
    for (let i = 0, n = 0; i < 120 && n < 4; i++) {
      await cp.waitForTimeout(500);
      const st = await cp.evaluate(() => ({ done: !document.querySelector(".void-scene"), steps: window.factory?.state?.steps?.map((s) => s.state[0]).join("") }));
      if (st.done) { console.log("  boot finished"); break; }
      if (i === 1 || i % 8 === 4) { await cp.screenshot({ path: `${out}/boot-${++n}-${theme}.png` }); console.log(`  ${out}/boot-${n}-${theme}.png steps ${st.steps}`); }
    }
    await cold.close();
    await page.reload();
    await page.getByRole("tab", { name: "Preview" }).click().catch(() => {});
  } else {
    await page.reload();
  }
  if (want("chat")) {
    await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 300_000 });
    await page.waitForTimeout(1200);
    await page.getByRole("tab", { name: "Chat" }).click();
    // The preview, small, as the screenshot the browser tool would have taken.
    const png = await page.locator("#preview-pane").screenshot({ type: "jpeg", quality: 70, scale: "css" });
    const img = `data:image/jpeg;base64,${png.toString("base64")}`;
    const saved = await page.evaluate(() => window.factory.state.chat);
    await page.evaluate((items) => window.factory._set({ chat: items }), transcript(img));
    await page.waitForTimeout(1500); // shiki loads on the first code block
    await shot("chat", theme);
    // The tool group open, one tool row expanded with its screenshot.
    await page.getByRole("button", { name: /7 steps/ }).first().click().catch(() => {});
    await page.getByRole("button", { name: /get_window_state/ }).first().click().catch(() => {});
    await page.waitForTimeout(400);
    await page.evaluate(() => { const v = document.querySelector(".chat [data-role=user]")?.closest(".overflow-y-auto") ?? document.querySelector(".chat .overflow-y-auto"); if (v) v.scrollTop = 0; });
    await page.waitForTimeout(300);
    await shot("chat-tools", theme);
    // Hover the last user message: copy and edit.
    await page.evaluate(() => { const v = document.querySelector(".chat .overflow-y-auto"); if (v) v.scrollTop = v.scrollHeight; });
    await page.waitForTimeout(300);
    await page.locator(".chat [data-role=user]").last().hover({ timeout: 5000 }).catch((e) => console.log("  hover:", e.message.split("\n")[0]));
    await page.waitForTimeout(300);
    await shot("chat-hover", theme);
    // Slash commands: "/" opens the menu, typing filters it, Enter runs one.
    await page.locator(".chat-input").click();
    await page.keyboard.type("/");
    await page.waitForTimeout(400);
    await shot("chat-slash", theme);
    await page.keyboard.type("mo");
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    await shot("chat-slash-model", theme);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    await page.keyboard.type("/help");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    await shot("chat-slash-help", theme);
    // Empty state.
    await page.evaluate(() => window.factory._set({ chat: [] }));
    await page.waitForTimeout(400);
    await shot("chat-empty", theme);
    await page.evaluate((items) => window.factory._set({ chat: items }), saved);
  }
}

if (process.argv.includes("--live")) {
  await page.getByRole("tab", { name: "Chat" }).click();
  await page.locator(".chat-input").fill(process.env.PROMPT ?? "A tiny counter with + and - buttons. Keep it short.");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.factory.state.busy, null, { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(8000);
  await shot("chat-live-running", themes.at(-1));
  await page.waitForFunction(() => !window.factory.state.busy, null, { timeout: 300_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await shot("chat-live-done", themes.at(-1));
}
await ctx.close();
