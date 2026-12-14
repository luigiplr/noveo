// Fault drills for the app's self-recovery, without a model: boots the factory in Chrome
// (a fresh profile each run), breaks one piece at a time and checks it comes back with no
// one clicking anything.
//   pnpm dev   (in another shell)   then   node scripts/recovery.mjs [drill ...] [--headed]
// With no drill named, runs them all. FACTORY_URL picks the server (default :5173).
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = process.env.FACTORY_URL ?? "http://localhost:5173/app";
const headed = process.argv.includes("--headed");
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));

const t0 = Date.now();
const since = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const log = (...a) => console.log(since(), ...a);

async function open() {
  const profile = mkdtempSync(join(tmpdir(), "v0id-recovery-"));
  const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !headed, viewport: { width: 1400, height: 900 } });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on("console", (m) => {
    const t = m.text();
    if (t.startsWith("[factory]") || t.startsWith("[recover]") || m.type() === "error") console.log(`  console.${m.type()}: ${t.slice(0, 300)}`);
  });
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  const close = async () => { await ctx.close(); rmSync(profile, { recursive: true, force: true }); };
  return { ctx, page, close };
}

/** Waits for `fn` (evaluated in the page) to be truthy; logs the status line as it changes. */
async function until(page, fn, arg, { ms = 300_000, what = "condition" } = {}) {
  const end = Date.now() + ms;
  let last = "";
  for (;;) {
    const v = await page.evaluate(fn, arg).catch((e) => { if (String(e).includes("Execution context was destroyed")) return undefined; throw e; });
    if (v) return v;
    const s = await page.evaluate(() => { const st = window.factory?.state; return st ? `${st.phase} health=${st.previewHealth} note=${st.previewNote ?? ""}` : "loading"; }).catch(() => "loading");
    if (s !== last) { log(`  ${s}`); last = s; }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await page.waitForTimeout(500);
  }
}

async function boot(page) {
  await page.goto(URL_ + "?intro=0");
  await until(page, () => window.factory?.turboReady && window.factory.state.previewHealth === "up", null, { what: "next dev up" });
  log("booted; next dev up");
}

const previewShows = (page, text) => until(page, (t) => {
  try { return document.querySelector("#preview")?.contentDocument?.body?.innerText.includes(t); } catch { return false; }
}, text, { ms: 180_000, what: `preview showing "${text}"` });

const guest = (page, cmd, ms = 60_000) => page.evaluate(([c, m]) => window.factory.exec(c, m), [cmd, ms]);

async function writePage(page, marker, extra = "") {
  await page.evaluate(([m, x]) => window.factory.writeFile("app/page.jsx", `${x}export default function Page() { return <h1 id="m">${m}</h1>; }\n`), [marker, extra]);
}

const drills = {
  /** next dev killed outright (an emulator trap does this): the watchdog starts it again. */
  async "kill-next"(page) {
    await guest(page, "pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; true");
    log("killed next dev");
    await until(page, () => window.factory.state.previewHealth !== "up", null, { ms: 30_000, what: "the watchdog to notice" });
    await until(page, () => window.factory.state.previewHealth === "up", null, { what: "next dev back" });
    const marker = `back-${Date.now()}`;
    await writePage(page, marker);
    await previewShows(page, marker);
    log("next dev is back and the preview follows writes");
  },

  /**
   * The guest flat out (a big first compile on a slow device): next dev is busy, not dead, and
   * must not be restarted; the preview must still show the page afterwards.
   */
  async "busy-guest"(page) {
    const marker = `busy-${Date.now()}`;
    await writePage(page, marker);
    await previewShows(page, marker);
    const cpus = Number((await guest(page, "nproc")).output.trim()) || 4;
    await guest(page, `for i in $(seq ${cpus * 2}); do (timeout 60 node -e 'for(;;){}' >/dev/null 2>&1 &); done; true`, 10_000);
    log(`${cpus * 2} CPU hogs for 60 s`);
    await page.evaluate(() => { window.__healthSeen = new Set(); window.__healthTimer = setInterval(() => window.__healthSeen.add(window.factory.state.previewHealth), 200); });
    // The frame reloads under load, as a route change or a rebuild would.
    await page.evaluate(() => window.factory.show(undefined, true));
    await page.waitForTimeout(65_000);
    const seen = await page.evaluate(() => [...window.__healthSeen]);
    log(`health while busy: ${seen.join(", ")}`);
    await previewShows(page, marker);
    if (seen.some((h) => h !== "up")) throw new Error(`next dev was restarted though it was only busy (${seen.join(", ")})`);
    log("next dev was left alone and the preview shows the page");
  },

  /** next dev crash-loops on start: it is killed every time it comes up, three times over. */
  async "crash-loop"(page) {
    // Kill it whenever it appears, for ~40 s: more than restartPreview's three attempts.
    await guest(page, "(end=$(( $(date +%s) + 40 )); while [ $(date +%s) -lt $end ]; do pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; sleep 1; done) >/dev/null 2>&1 &", 5000);
    log("killing next dev for 40 s");
    await until(page, () => window.factory.state.previewHealth !== "up", null, { ms: 30_000, what: "the watchdog to notice" });
    await until(page, () => window.factory.state.previewHealth === "up", null, { ms: 600_000, what: "next dev back after the loop" });
    log("next dev is back after the crash loop");
  },

  /** Turbopack's cache corrupted on disk: next dev is restarted with the cache cleared. */
  async "corrupt-cache"(page) {
    await guest(page, "pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; for f in $(find .next/cache -type f 2>/dev/null | head -400); do head -c 64 /dev/urandom > $f; done; true", 120_000);
    log("corrupted .next/cache and killed next dev");
    await until(page, () => window.factory.state.previewHealth === "up", null, { ms: 600_000, what: "next dev back" });
    const marker = `cache-${Date.now()}`;
    await writePage(page, marker);
    await previewShows(page, marker);
    log("preview works after the cache was corrupted");
  },

  /** Something else holds port 3000 when next dev starts. */
  async "port-taken"(page) {
    await guest(page, "pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; (setsid nohup node -e \"require('net').createServer(()=>{}).listen(3000)\" >/dev/null 2>&1 &); sleep 2; true", 30_000);
    log("killed next dev; a stray process holds :3000");
    await until(page, () => window.factory.state.previewHealth !== "up", null, { ms: 30_000, what: "the watchdog to notice" });
    await until(page, () => window.factory.state.previewHealth === "up", null, { ms: 600_000, what: "next dev back" });
    const marker = `port-${Date.now()}`;
    await writePage(page, marker);
    await previewShows(page, marker);
    log("next dev is back on :3000");
  },

  /** A dependency in package.json missing from node_modules: `pnpm install` puts it back. */
  async "missing-dep"(page) {
    // clsx: small, and not in the starter, so it isn't in node_modules yet.
    const pkg = JSON.parse((await page.evaluate(() => window.factory.readFile("package.json"))));
    pkg.dependencies = { ...pkg.dependencies, clsx: "2.1.1" };
    await page.evaluate((t) => window.factory.writeFile("package.json", t), JSON.stringify(pkg, null, 2) + "\n");
    await guest(page, "rm -rf node_modules/clsx node_modules/.pnpm/clsx@*; true");
    const marker = `dep-${Date.now()}`;
    await writePage(page, marker, `import clsx from "clsx";\nconst _c = clsx("a");\n`);
    log("page imports clsx, which is listed but not installed");
    await previewShows(page, marker);
    log("the dependency was installed and the page shows");
  },

  /** The Service Worker unregistered under a running page: preview requests stop reaching it. */
  async "sw-gone"(page) {
    await page.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); });
    log("unregistered the Service Worker");
    const marker = `sw-${Date.now()}`;
    await writePage(page, marker);
    await page.evaluate(() => window.factory.show(undefined, true));
    await previewShows(page, marker);
    log("the preview shows the page with the worker re-registered");
  },

  /** The preview frame is left on the bridge's "refused" page: it reloads once next dev answers. */
  async "refused-page"(page) {
    await guest(page, "pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; true");
    await page.evaluate(() => window.factory.show(undefined, true));
    await until(page, () => !!document.querySelector("#preview")?.contentDocument?.documentElement.hasAttribute("data-v0id-preview-down"), null, { ms: 30_000, what: "the refused page" });
    log("the frame shows the refused page");
    await until(page, () => window.factory.state.previewHealth === "up", null, { what: "next dev back" });
    await until(page, () => !document.querySelector("#preview")?.contentDocument?.documentElement.hasAttribute("data-v0id-preview-down"), null, { ms: 60_000, what: "the frame to leave the refused page" });
    log("the frame left the refused page by itself");
  },

};

/** The browser's storage full when the app saves something: it makes room and saves it. */
drills["quota"] = async (page) => {
  // A snapshot file to be freed, and one IndexedDB put that fails as a full disk does.
  await page.evaluate(async () => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("v0id-snapshots", { create: true });
    const w = await (await d.getFileHandle("test.snap", { create: true })).createWritable();
    await w.write(new Uint8Array(8 << 20));
    await w.close();
    const put = IDBObjectStore.prototype.put;
    let once = true;
    IDBObjectStore.prototype.put = function (...a) {
      if (once && this.name === "kv") { once = false; throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); }
      return put.apply(this, a);
    };
  });
  log("filled: the next kv write fails with QuotaExceededError");
  const ok = await page.evaluate(async () => {
    const { kv } = await import("/src/ui/kv.ts"); // dev server only
    await kv.set("recovery.test", "saved");
    return kv.get("recovery.test");
  });
  const snapGone = await page.evaluate(async () => { try { await (await navigator.storage.getDirectory()).getDirectoryHandle("v0id-snapshots"); return false; } catch { return true; } });
  log(`kv write after the quota error: ${ok}; snapshots freed: ${snapGone}`);
  if (ok !== "saved") throw new Error("the write was lost");
};

/** A snapshot that resumes into a machine that doesn't answer: Linux boots cold instead (dev servers only). */
drills["hung-restore"] = Object.assign(async (page) => {
  await page.addInitScript(() => sessionStorage.setItem("v0id.fault", "hung-restore"));
  await boot(page);
  const lines = await page.evaluate(() => window.__bootLog().filter((l) => /snapshot not restored|starting next dev/.test(l)));
  console.log(lines.join("\n"));
  if (!lines.some((l) => l.includes("did not answer"))) throw new Error("the fault did not fire");
  log("booted cold after the restored machine did not answer");
}, { ownBoot: true });

const names = only.length ? only : Object.keys(drills);
let failed = 0;
for (const name of names) {
  const drill = drills[name];
  if (!drill) { console.log(`no drill ${name}; have: ${Object.keys(drills).join(", ")}`); process.exit(2); }
  log(`=== ${name}`);
  const { page, close } = await open();
  try {
    if (!drill.ownBoot) await boot(page);
    await drill(page);
    log(`=== ${name}: recovered`);
  } catch (e) {
    failed++;
    log(`=== ${name}: FAILED: ${e.message}`);
    const tail = await guest(page, "tail -20 /tmp/next.log", 10_000).catch(() => null);
    if (tail) console.log(tail.output);
    await page.screenshot({ path: `.recovery-${name}.png` }).catch(() => {});
  } finally {
    await close();
  }
}
process.exit(failed ? 1 : 0);
