// The project sources end to end, with real Chrome on a throwaway profile (its own disk):
// the project menu, Settings' GitHub section, the GitHub dialogs (a refused token), "Import
// folder" with a small folder (through the <input webkitdirectory> fallback), "Download as
// .zip", and "New from GitHub repo" with a public repository through the REST API.
//   node scripts/ui-sources.mjs [--headed] [--from=repo]   (screenshots in .ui-shots/sources-*.png)
import { chromium } from "playwright-core";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "noveo-sources-"));
const results = {};
const t0 = Date.now();
const say = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s ${s}`);

// The folder to import: a page that says so, a nested file, and what must be skipped.
const dir = mkdtempSync(join(tmpdir(), "noveo-folder-"));
const folder = join(dir, "imported-site");
const put = (p, s) => { mkdirSync(join(folder, p, ".."), { recursive: true }); writeFileSync(join(folder, p), s); };
put("package.json", JSON.stringify({ name: "imported-site", private: true, dependencies: { next: "16.4.6", react: "19.2.9", "react-dom": "19.2.9" }, devDependencies: { tailwindcss: "4.3.5", "@tailwindcss/postcss": "4.3.5", postcss: "8.5.6" } }, null, 2));
put("postcss.config.mjs", `export default { plugins: { "@tailwindcss/postcss": {} } };\n`);
put("next.config.js", "module.exports = { reactStrictMode: true };\n");
put("app/layout.jsx", `import "./globals.css";\nexport default function RootLayout({ children }) { return <html lang="en"><body>{children}</body></html>; }\n`);
put("app/globals.css", `@import "tailwindcss";\n`);
put("app/page.jsx", `export default function Page() { return <main className="p-8"><h1>IMPORTED FROM A FOLDER</h1></main>; }\n`);
put(`app/${"deep/".repeat(30)}long-path-file.txt`, "a path over 100 bytes\n");
put("node_modules/left-pad/index.js", "module.exports = 1;\n");
put(".DS_Store", "x");

const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
page.on("console", (m) => m.text().startsWith("[import]") && say(m.text()));
page.on("framenavigated", (f) => f === page.mainFrame() && say(`navigated ${f.url()}`));
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && console.log("  console.error:", m.text().slice(0, 300)));
const shot = async (name) => { await page.screenshot({ path: `${out}/sources-${name}.png` }); say(`shot sources-${name}.png`); };
const exec = (cmd, ms = 120_000) => page.evaluate(([c, ms]) => window.factory.exec(c, ms), [cmd, ms]);
const closeDialog = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(300); };

try {
  await page.goto(process.env.URL ?? "http://localhost:5173/app");
  await page.waitForFunction(() => window.factory?.state?.phase === "ready", null, { timeout: 600_000 });
  say("ready");

  const from = process.argv.find((a) => a.startsWith("--from="))?.split("=")[1];
  if (from !== "repo") {
  // The menu and the dialogs.
  const menu = () => page.locator("header button").filter({ hasText: /My app|Project|imported|Hello/ }).first();
  await menu().click();
  await page.waitForTimeout(400);
  await shot("menu");
  await page.getByRole("menuitem", { name: "Connect GitHub" }).click();
  await page.waitForTimeout(400);
  await shot("github");
  await page.getByPlaceholder("github_pat_…").fill("ghp_notarealtoken000000000000000000000000");
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await page.locator("p.text-destructive").first().waitFor();
  results.badToken = await page.locator("p.text-destructive").first().textContent();
  await closeDialog();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.waitForTimeout(400);
  // Settings lists GitHub as one of its sections (an option in its nav, or a heading in older layouts).
  const nav = page.getByRole("option", { name: /GitHub/ }).first();
  if (await nav.count()) await nav.click(); else await page.getByText("GitHub", { exact: true }).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot("settings");
  await closeDialog();

  await menu().click();
  await page.getByRole("menuitem", { name: "Push to GitHub…" }).click();
  await page.waitForTimeout(400);
  await shot("push-signed-out");
  await closeDialog();

  // Import folder: the <input webkitdirectory> fallback, so the test can hand Chrome a folder.
  await page.evaluate(() => { delete window.showDirectoryPicker; window.showDirectoryPicker = undefined; });
  await menu().click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Import folder…" }).click();
  await (await chooser).setFiles(folder);
  await page.getByRole("heading", { name: "Import folder" }).waitFor();
  await page.waitForTimeout(300);
  results.folderSummary = await page.locator("[role=dialog] .rounded-lg.border").first().innerText();
  await shot("folder");
  const ti = Date.now();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("heading", { name: "Import folder" }).waitFor({ state: "detached", timeout: 1_800_000 });
  results.folderImportMs = Date.now() - ti;
  results.folderProject = await page.evaluate(() => window.factory.state.projects.find((p) => p.current)?.name);
  results.folderFiles = (await exec("find . -path ./node_modules -prune -o -path ./.next -prune -o -type f -print | sort")).output.trim().split("\n");
  results.folderPage = (await exec("sleep 3; curl -s localhost:${PORT:-5173}/preview | grep -o 'IMPORTED FROM A FOLDER' | head -1; cat factory-original.next.config.js; head -3 next.config.mjs")).output;
  await page.getByRole("tab", { name: "Preview" }).click().catch(() => {});
  await page.waitForTimeout(4000);
  await shot("folder-imported");

  // Download as .zip.
  await menu().click();
  const dl = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download as .zip" }).click();
  const d = await dl;
  results.zip = { name: d.suggestedFilename() };
  const zipPath = join(dir, d.suggestedFilename());
  await d.saveAs(zipPath);
  const { unzipSync } = await import("fflate");
  const { readFileSync } = await import("node:fs");
  results.zip.files = Object.keys(unzipSync(readFileSync(zipPath))).sort();

  }
  const menu2 = () => page.locator("header button").filter({ hasText: /My app|Project|imported|Hello/ }).first();
  // New from GitHub repo: a public repository, by URL, without an account.
  await menu2().click();
  await page.getByRole("menuitem", { name: "New from GitHub repo…" }).click();
  await page.getByPlaceholder("https://github.com/owner/repo").fill("https://github.com/octocat/Hello-World");
  await shot("import-github");
  const tg = Date.now();
  await page.getByRole("button", { name: "Import octocat/Hello-World" }).click();
  await page.getByRole("heading", { name: "New from GitHub repo" }).waitFor({ state: "detached", timeout: 600_000 }).catch(async () => { await shot("import-github-error"); throw new Error(await page.locator("[role=dialog]").innerText()); });
  results.repoImportMs = Date.now() - tg;
  results.repoProject = await page.evaluate(() => window.factory.state.projects.find((p) => p.current)?.name);
  await page.waitForTimeout(20_000);
  results.pageAliveAfterRepo = await page.evaluate(() => !!window.factory?.state);
  results.repoFiles = (await exec("ls -A")).output;
  results.repoLink = await page.evaluate(async () => { const { kv } = await import("/src/ui/kv.ts"); return kv.get(`github.link.${window.factory.state.projectId}`); });
  results.importLog = await page.evaluate(() => window.__importLog ?? null);
  await page.getByRole("tab", { name: "Files" }).click().catch(() => {});
  await page.waitForTimeout(2500);
  await shot("repo-files");
  results.done = "ok";
} catch (e) {
  results.done = "error: " + (e?.message ?? e);
  await shot("failure").catch(() => {});
} finally {
  console.log(JSON.stringify(results, null, 1));
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
}
