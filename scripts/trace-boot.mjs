#!/usr/bin/env node
// Records which disk pieces a first visit's boot reads, so the Service Worker can download
// them before the page asks (public/disk-sw.js, "warming"). It opens the site in Chrome on a
// fresh profile (which restores the bake's snapshot, as a first visit does), waits until
// next dev answers, asks the Service Worker for the pieces the page needed in first-use
// order, and writes dist-disk/<version>/boot.json: { version, pieces[], bytes }.
//
//   node scripts/trace-boot.mjs [url]     # default https://xn--vid-0na.dev/ (the bake must be deployed there)
//
// After a new bake: split-disk.mjs, pnpm deploy, this, pnpm deploy again (boot.json ships).
import { chromium } from "playwright-core";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.argv[2] ?? "https://xn--vid-0na.dev/";
const disks = fileURLToPath(new URL("../dist-disk/", import.meta.url));
const profile = mkdtempSync(join(tmpdir(), "v0id-trace-"));
const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
try {
  const page = await ctx.newPage();
  await page.goto(new URL("/?intro=0", BASE).href);
  await page.waitForFunction(() => window.factory?.turboReady || window.factory?.state?.phase === "error", null, { timeout: 600_000 });
  const trace = await page.evaluate(() => new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => resolve(e.data);
    const sw = navigator.serviceWorker.controller;
    if (!sw) return reject(new Error("no Service Worker in control"));
    sw.postMessage({ type: "disk-trace" }, [port2]);
    setTimeout(() => reject(new Error("the Service Worker did not answer")), 10_000);
  }));
  const version = /^\/unk\/([^/]+)\//.exec(new URL(trace.needed.find((u) => /^\/unk\/[^/]+\//.test(u)) ?? "/", BASE).pathname)?.[1];
  if (!version) throw new Error("the boot read no disk pieces");
  const dir = join(disks, version);
  if (!existsSync(dir)) throw new Error(`dist-disk/${version} is not here: the site runs a bake this checkout did not split`);
  const pieces = trace.needed.filter((u) => u.startsWith(`/unk/${version}/`) && !u.endsWith("/index.json"));
  const bytes = pieces.reduce((n, u) => n + statSync(join(dir, u.slice(`/unk/${version}/`.length))).size, 0);
  writeFileSync(join(dir, "boot.json"), JSON.stringify({ version, pieces, bytes }) + "\n");
  console.log(`dist-disk/${version}/boot.json: ${pieces.length} pieces, ${(bytes / 2 ** 20).toFixed(0)} MiB`);
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
