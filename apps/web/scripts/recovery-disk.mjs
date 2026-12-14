// Disk pieces over a flaky network: the first request for each block or snapshot part fails
// (a 503, or a dropped connection), as a bad edge or a train's Wi-Fi does. The Service Worker
// (public/disk-sw.js) must fetch them again and boot as usual. Needs the built site, where the
// disk is served in pieces:
//   pnpm build && pnpm exec wrangler dev -c dist/server/wrangler.json --port 8787
//   FACTORY_URL=http://localhost:8787/ node scripts/recovery-disk.mjs
// (Service Worker requests reach context.route only with PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1, set here.)
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const { chromium } = await import("playwright-core");
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = process.env.FACTORY_URL ?? "http://localhost:8787/";
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...a);
const profile = mkdtempSync(join(tmpdir(), "v0id-disk-"));
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
const failed = new Set();
let failures = 0;
await ctx.route(/\/unk\/[^/]+\/(blocks|snap)\//, async (route) => {
  const url = route.request().url();
  if (failed.has(url)) return route.continue();
  failed.add(url);
  failures++;
  return failures % 2 ? route.fulfill({ status: 503, body: "" }) : route.abort("connectionreset");
});
const page = ctx.pages()[0];
try {
  await page.goto(URL_ + "?intro=0");
  const end = Date.now() + 600_000;
  for (;;) {
    const s = await page.evaluate(() => window.factory ? { phase: window.factory.state.phase, turbo: window.factory.turboReady, error: window.factory.state.error } : null).catch(() => null);
    if (s?.phase === "error") throw new Error(`boot failed: ${s.error}`);
    if (s?.turbo) break;
    if (Date.now() > end) throw new Error("not up in 10 minutes");
    await page.waitForTimeout(1000);
  }
  log(`booted with ${failures} piece requests failed once each`);
  if (!failures) throw new Error("no piece request was intercepted (is this the built site?)");
} catch (e) {
  log(`FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
