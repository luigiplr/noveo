// Runs lab/preview.html in Chrome: does the panel hydrate through the bridge?
import { chromium } from "playwright-core";
// --persist: write a file, reload the tab, and read it back (one browser profile).
const persist = process.argv.includes("--persist");
const b = persist ? await chromium.launchPersistentContext(new URL("../.lab-profile", import.meta.url).pathname, { channel: "chrome", headless: true }) : await chromium.launch({ channel: "chrome", headless: true });
const p = await b.newPage();
p.on("console", (m) => console.log(`[${m.type()}] ${m.text().slice(0, 240)}`));
p.on("crash", () => console.log("PAGE CRASHED"));
p.on("close", () => console.log("page closed"));
p.on("framenavigated", (f) => f === p.mainFrame() && console.log("navigated", f.url()));
p.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 240)));
if (persist) {
  await p.goto("http://localhost:5190/lab/preview.html?step=write");
  await p.waitForFunction(() => window.lab?.results?.done, null, { timeout: 600000 });
  console.log("WROTE", JSON.stringify(await p.evaluate(() => window.lab.results.wrote)));
  await p.goto("http://localhost:5190/lab/preview.html?step=read");
  await p.waitForFunction(() => window.lab?.results?.done, null, { timeout: 600000 });
  console.log("READ AFTER RELOAD", JSON.stringify(await p.evaluate(() => window.lab.results.read)));
} else {
  await p.goto("http://localhost:5190/lab/preview.html");
  await p.waitForFunction(() => window.lab?.results?.done, null, { timeout: 600000 });
  console.log("RESULTS", JSON.stringify(await p.evaluate(() => window.lab.results)));
}
await b.close();
