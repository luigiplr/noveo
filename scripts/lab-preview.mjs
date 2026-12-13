// Runs lab/preview.html in Chrome: does the panel hydrate through the bridge?
import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage();
p.on("console", (m) => console.log(`[${m.type()}] ${m.text().slice(0, 240)}`));
p.on("crash", () => console.log("PAGE CRASHED"));
p.on("close", () => console.log("page closed"));
p.on("framenavigated", (f) => f === p.mainFrame() && console.log("navigated", f.url()));
p.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 240)));
await p.goto("http://localhost:5173/lab/preview.html");
await p.waitForFunction(() => window.lab?.results?.done, null, { timeout: 600000 });
console.log("RESULTS", JSON.stringify(await p.evaluate(() => window.lab.results)));
await b.close();
