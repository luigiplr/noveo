/// <reference lib="webworker" />
// PHP and WordPress for one project, in a Web Worker of the host page (src/host.ts).
//
// The site lives in this origin's OPFS, sites/<project>/, mounted at /wordpress: the first
// boot installs WordPress from the zip the host serves (scripts/fetch-assets.mjs) and copies it
// there; later boots read it back. Every request and file write is journaled to OPFS as it
// happens (createDirectoryHandleMountHandler), so a closed tab loses nothing.
import { certificateToPEM, createDirectoryHandleMountHandler, generateCertificate, loadWebRuntime, type DirectoryHandleMount } from "@php-wasm/web";
import { HttpCookieStore, type PHP, type PHPRequestHandler } from "@php-wasm/universal";
import { bootWordPressAndRequestHandler } from "@wp-playground/wordpress";
import { zipSync, type Zippable } from "fflate";
import type { BackupData, FileEntry, PhpResult, PhpVersion, RestoreResult } from "@noveo/wp-protocol";
import { readBackup } from "./backup/read";
import { phpRun } from "./phpRun";
import { IMPORT_SQL_PHP } from "./backup/import-sql.php";
import { NOVEO_CRON, NOVEO_MU_PLUGIN } from "./mu-plugin";
import { ADMINER_PATH, LOADER, LOADER_PATH } from "./adminer";
import type { WorkerCall, WorkerOut, SiteRequest, SiteResponse } from "./messages";

const DOC = "/wordpress";
const CONTENT = `${DOC}/wp-content`;
/** Kept beside the site in OPFS: who to sign in as. */
const META = ".noveo.json";

let handler: PHPRequestHandler | null = null;
let php: PHP | null = null;
let booting: Promise<void> | null = null;
let siteUrl = "";
let siteMount: DirectoryHandleMount | null = null;
/** The site's cookies, ours so a restore can sign in afresh without a new worker. */
let cookies = new HttpCookieStore();
/** A restore's save to storage, still going after it replied (see restore()). */
let saving: Promise<void> = Promise.resolve();

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);
const progress = (caption: string, fraction?: number) => post({ type: "progress", caption, fraction });

async function siteDir(project: string, create: boolean): Promise<FileSystemDirectoryHandle | null> {
  const root = await navigator.storage.getDirectory();
  const sites = await root.getDirectoryHandle("sites", { create: true });
  try { return await sites.getDirectoryHandle(project, { create }); } catch { return null; }
}
async function hasFile(dir: FileSystemDirectoryHandle, name: string) {
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}
async function readMeta(dir: FileSystemDirectoryHandle): Promise<{ user?: string }> {
  try { return JSON.parse(await (await (await dir.getFileHandle(META)).getFile()).text()); } catch { return {}; }
}
async function writeMeta(dir: FileSystemDirectoryHandle, meta: { user?: string }) {
  const w = await (await dir.getFileHandle(META, { create: true })).createWritable();
  await w.write(JSON.stringify(meta));
  await w.close();
}

/** The pinned WordPress zip, joined from its parts. */
async function wordpressZip(): Promise<File> {
  const m = await (await fetch("/wp/wordpress.json")).json() as { parts: string[] };
  const parts = await Promise.all(m.parts.map(async (p) => {
    const r = await fetch(`/wp/${p}`);
    if (!r.ok) throw new Error(`WordPress didn't download (${r.status})`);
    return r.blob();
  }));
  return new File(parts, "wordpress.zip", { type: "application/zip" });
}
async function sqliteZip(): Promise<File> {
  const r = await fetch("/wp/sqlite-database-integration.zip");
  if (!r.ok) throw new Error(`The database driver didn't download (${r.status})`);
  return new File([await r.blob()], "sqlite-database-integration.zip", { type: "application/zip" });
}

async function boot(project: string, version: PhpVersion, origin: string, activate?: { plugin?: string; theme?: string }) {
  await saving.catch(() => {}); // a site still saving keeps its mount until it's on disk
  siteUrl = `${origin}/site/${project}`;
  siteMount = null;
  cookies = new HttpCookieStore();
  const dir = await siteDir(project, true);
  if (!dir) throw new Error("This browser's storage isn't available");
  const existing = await hasFile(dir, "wp-load.php");
  const meta = await readMeta(dir);
  // PHP reaches the network through the browser's fetch (CORS applies), with TLS ended here
  // against a certificate made for this boot only.
  progress("Preparing", 0.04);
  const CAroot = await generateCertificate({
    subject: { commonName: "Noveo WordPress", organizationName: "Noveo", countryName: "US" },
    basicConstraints: { ca: true },
  });
  progress(existing ? "Opening your site" : "Installing WordPress", 0.1);
  // `repair`: an existing site's boot with the WordPress zip too, which fills in core files the
  // site is missing (Playground's unzip skips every file that exists, so nothing else changes).
  const start = (repair: boolean) => bootWordPressAndRequestHandler({
    createPhpRuntime: async () => {
      progress("Loading PHP", 0.15);
      const id = await loadWebRuntime(version, { tcpOverFetch: { CAroot } });
      progress("Starting PHP", 0.3);
      return id;
    },
    phpVersion: version,
    siteUrl,
    maxPhpInstances: 1,
    cookieStore: cookies,
    wordPressZip: existing && !repair ? undefined : wordpressZip(),
    sqliteIntegrationPluginZip: sqliteZip(),
    wordpressInstallMode: existing ? "install-from-existing-files-if-needed" : "download-and-install",
    constants: {
      PLAYGROUND_AUTO_LOGIN_AS_USER: meta.user ?? "admin",
      WP_DEBUG: true,
      WP_DEBUG_LOG: false,
      WP_DEBUG_DISPLAY: true,
      AUTOMATIC_UPDATER_DISABLED: true,
      // Cron runs in this worker between requests (cronSoon), not as a loopback request.
      DISABLE_WP_CRON: true,
    },
    phpIniEntries: {
      "openssl.cafile": "/internal/shared/ca-bundle.crt",
      "curl.cainfo": "/internal/shared/ca-bundle.crt",
      allow_url_fopen: "1",
      disable_functions: "",
    },
    createFiles: {
      "/internal/shared/ca-bundle.crt": certificateToPEM(CAroot.certificate),
      // Noveo pins the WordPress release it serves, so "please update" can't be acted on here.
      "/internal/shared/mu-plugins/noveo.php": NOVEO_MU_PLUGIN,
    },
    hooks: {
      beforeWordPressFiles: async (p) => {
        if (existing) await p.mount(DOC, createDirectoryHandleMountHandler(dir, { initialSync: { direction: "opfs-to-memfs", onProgress: (s) => progress("Opening your site", 0.1 + 0.5 * (s.files / Math.max(1, s.total))) }, onMount: (m) => { siteMount = m; } }));
      },
    },
    onProgress: (caption) => progress(human(caption)),
  });
  try {
    handler = await start(false);
  } catch (e) {
    // A site whose first save to storage was cut short (the tab closed) lacks some of
    // WordPress's own files and fails on every boot. Put them back and start once more.
    if (!existing) throw e;
    console.warn("[wp] the site didn't start; putting back WordPress's own files", e);
    progress("Repairing WordPress", 0.1);
    // The mount is set from the boot's hook, which TypeScript doesn't see. The failed boot's
    // PHP is left behind; the new one mounts the site again.
    const mount = () => siteMount as DirectoryHandleMount | null;
    siteMount = null;
    handler = await start(true);
    await mount()?.flush();
  }
  php = await handler.getPrimaryPhp();
  if (!existing) {
    progress("Saving your site", 0.8);
    await php.mount(DOC, createDirectoryHandleMountHandler(dir, { initialSync: { direction: "memfs-to-opfs" }, onMount: (m) => { siteMount = m; } }));
    await writeMeta(dir, { user: "admin" });
  }
  php.writeFile(LOADER_PATH, LOADER); // the database viewer's door, rewritten each boot (src/adminer.ts)
  if (activate?.plugin || activate?.theme) await activateCode(activate);
  progress("Ready", 1);
}

/** Playground's boot captions, in a few plain words. */
function human(caption: string): string {
  if (/Extracting/i.test(caption)) return "Unpacking WordPress";
  if (/installer/i.test(caption)) return "Installing WordPress";
  if (/SQLite|database/i.test(caption)) return "Setting up the database";
  if (/PHP/i.test(caption)) return "Starting PHP";
  if (/complete/i.test(caption)) return "Almost ready";
  return "Starting WordPress";
}

async function activateCode(a: { plugin?: string; theme?: string }) {
  const code = `<?php
require '${DOC}/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$plugin = ${JSON.stringify(a.plugin ?? "")};
$theme = ${JSON.stringify(a.theme ?? "")};
if ($plugin !== '' && file_exists(WP_PLUGIN_DIR . '/' . $plugin) && !is_plugin_active($plugin)) activate_plugin($plugin);
if ($theme !== '' && wp_get_theme($theme)->exists() && get_stylesheet() !== $theme) switch_theme($theme);
`;
  await phpRun(php!, { code });
}

function safePath(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (!parts.length || parts.some((s) => s === "..")) throw new Error(`Not a path under wp-content: ${p}`);
  return parts.join("/");
}
function dirname(p: string) { return p.slice(0, p.lastIndexOf("/")) || "/"; }

function writeUnder(base: string, files: FileEntry[]) {
  for (const f of files) {
    const rel = safePath(f.path);
    const full = `${base}/${rel}`;
    php!.mkdir(dirname(full));
    php!.writeFile(full, f.data);
  }
}

function sync(write: FileEntry[], remove: string[]) {
  for (const f of write) if (/^(database|uploads)\//.test(safePath(f.path))) throw new Error("The database and uploads belong to the site, not the project");
  for (const p of remove) {
    const full = `${CONTENT}/${safePath(p)}`;
    if (php!.isDir(full)) php!.rmdir(full, { recursive: true });
    else if (php!.fileExists(full)) php!.unlink(full);
  }
  writeUnder(CONTENT, write);
}

async function runPhp(code: string): Promise<PhpResult> {
  const r = await phpRun(php!, { code: code.trimStart().startsWith("<?php") ? code : `<?php\nrequire '${DOC}/wp-load.php';\n${code}` });
  return { text: r.text, errors: r.errors, exitCode: r.exitCode };
}

/** Every file under `dir`, relative to it. */
function walk(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of php!.listFiles(dir)) {
    const full = `${dir}/${name}`;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (php!.isDir(full)) out.push(...walk(full, rel));
    else out.push(rel);
  }
  return out;
}

function exportSite(): Uint8Array {
  const files: Zippable = {};
  for (const rel of walk(CONTENT)) files[`wp-content/${rel}`] = php!.readFileAsBuffer(`${CONTENT}/${rel}`);
  return zipSync(files, { level: 6 });
}

// Plugins that need a server the browser doesn't have: an object cache, image services,
// page caches that write their own config. Restored, they stay where they are; Noveo says so.
const NEEDS_SERVER = /^(redis-cache|wp-redis|object-cache-pro|memcached|w3-total-cache|wp-rocket|litespeed-cache|wp-super-cache|imagify|ewww-image-optimizer|shortpixel-image-optimiser|smush|wordfence|jetpack|updraftplus|all-in-one-wp-migration)\//;

// Page builders that keep their CSS as generated files under uploads: a backup without uploads
// (or one made before the last edit) would load none of them. Bricks only links files that exist,
// so they're written again; Elementor's cache is cleared and it rebuilds each file on first view.
const REBUILD_CSS = String.raw`if (class_exists('\Bricks\Assets_Files') && class_exists('\Bricks\Database') && \Bricks\Database::get_setting('cssLoading') === 'file') {
  \Bricks\Assets_Files::regenerate_css_files();
}
if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) {
  \Elementor\Plugin::$instance->files_manager->clear_cache();
}`;

async function restore(project: string, name: string, data: BackupData, skipUploads: boolean): Promise<RestoreResult> {
  progress("Reading the backup", 0.05);
  // Each phase's time, in this worker's console: a slow restore says where it was slow.
  const t0 = performance.now();
  const lap = (what: string, since: number) => console.info(`[wp] restore: ${what} ${((performance.now() - since) / 1000).toFixed(1)}s`);
  const backup = await readBackup(name, data, { skipUploads });
  lap("read the backup", t0);
  const dir = await siteDir(project, true);
  let tables = 0;
  let wpVersion = backup.wpVersion;
  if (backup.sqlite) {
    progress("Moving the database", 0.3);
    php!.mkdir(`${CONTENT}/database`);
    php!.writeFile(`${CONTENT}/database/.ht.sqlite`, backup.sqlite);
  }
  if (backup.sql) {
    progress("Moving the database to SQLite", 0.3);
    php!.writeFile("/tmp/noveo-import.sql", backup.sql);
    php!.writeFile("/tmp/noveo-import.json", JSON.stringify({ sqlPath: "/tmp/noveo-import.sql", fromPrefix: backup.prefix ?? "wp_", toPrefix: "wp_", newUrl: siteUrl, oldUrl: backup.siteUrl ?? backup.homeUrl ?? "" }));
    // The import posts how far into the dump it is (noveo_progress in import-sql.php.ts).
    const stop = php!.onMessage((data) => {
      try {
        const m = JSON.parse(data) as { noveoImport?: string; fraction?: number };
        if (m.noveoImport === "import") progress("Moving the database to SQLite", 0.3 + 0.35 * (m.fraction ?? 0));
        else if (m.noveoImport === "addresses") progress("Updating the site's address", 0.66);
      } catch {}
    });
    let r: Awaited<ReturnType<typeof phpRun>>;
    const t1 = performance.now();
    try { r = await phpRun(php!, { code: IMPORT_SQL_PHP }); } finally { await stop(); }
    lap("database", t1);
    const last = r.text.trim().split("\n").pop() ?? "";
    let out: { tables?: number; failed?: number; errors?: string[]; wpVersion?: string; seconds?: Record<string, number> } = {};
    try { out = JSON.parse(last); } catch { throw new Error(`The database didn't import: ${(r.errors || r.text).slice(-400)}`); }
    console.info("[wp] restore: database phases", out.seconds, `${out.tables} tables, ${out.failed} failed`, out.errors);
    tables = out.tables ?? 0;
    wpVersion = wpVersion ?? out.wpVersion;
    if (dir) await writeMeta(dir, { user: "noveo" });
  } else if (backup.sqlite) {
    const r = await runPhp(`update_option('siteurl', ${JSON.stringify(siteUrl)}); update_option('home', ${JSON.stringify(siteUrl)});
$u = get_user_by('login', 'noveo');
if (!$u) { $id = wp_create_user('noveo', wp_generate_password(32), 'noveo@localhost.invalid'); (new WP_User($id))->set_role('administrator'); }
else { $u->set_role('administrator'); }
echo json_encode(['tables' => count($GLOBALS['wpdb']->get_col('SHOW TABLES'))]);`);
    try { tables = JSON.parse(r.text.trim().split("\n").pop() ?? "{}").tables ?? 0; } catch {}
    if (dir) await writeMeta(dir, { user: "noveo" });
  }
  progress("Copying files", 0.7);
  const t2 = performance.now();
  const code: FileEntry[] = [...backup.code].map(([path, d]) => ({ path, data: d }));
  writeUnder(CONTENT, code);
  writeUnder(CONTENT, [...backup.uploads].map(([path, d]) => ({ path, data: d })));
  lap("copy files", t2);
  progress("Rebuilding styles", 0.9);
  await runPhp(REBUILD_CSS).catch(() => {});
  const active = backup.activePlugins ?? [];
  // The site runs from memory already: sign in as the restored admin on the next request (the
  // constant is read per request, and no old cookie gets in the way) instead of a new worker.
  php!.defineConstant("PLAYGROUND_AUTO_LOGIN_AS_USER", "noveo");
  cookies.cookies = {};
  // Storage catches up in the background, beside Noveo copying the code into the project;
  // Noveo waits for both ("saved"), and a boot here waits for it too.
  const t3 = performance.now();
  const mount = siteMount;
  saving = (async () => {
    await mount?.flush();
    lap("save to storage", t3);
    lap("total", t0);
  })();
  saving.catch((e) => console.error("[wp] restore: saving failed", e));
  lap("ready to open", t0);
  progress("Ready", 1);
  return {
    files: code,
    wpVersion,
    siteUrl: backup.siteUrl ?? backup.homeUrl,
    tables,
    skippedUploads: backup.skippedUploads,
    unsupported: active.filter((p) => NEEDS_SERVER.test(p)).map((p) => p.split("/")[0]),
  };
}

async function forget(project: string) {
  const root = await navigator.storage.getDirectory();
  const sites = await root.getDirectoryHandle("sites", { create: true });
  await sites.removeEntry(project, { recursive: true }).catch(() => {});
}

/** A file served as it is, without PHP. */
function isStatic(url: string): boolean {
  const path = decodeURIComponent(new URL(url).pathname).slice(new URL(siteUrl).pathname.length);
  return !path.endsWith(".php") && !!php?.isFile(`${DOC}${path}`);
}

// One PHP instance runs the site, and with one, Playground answers a request that overlaps
// another with a 500 (it doesn't wait). The block editor asks for several things at once: they queue.
let lastPage: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const mine = lastPage.then(run);
  lastPage = mine.catch(() => {});
  return mine;
}

async function answer(req: SiteRequest): Promise<SiteResponse> {
  if (booting) await booting;
  if (!handler) throw new Error("WordPress isn't running");
  if (req.url.includes("/wp-admin/noveo-database.php")) await adminer();
  const ask = () => handler!.request({ url: req.url, method: req.method as never, headers: req.headers, body: req.body });
  const r = await (isStatic(req.url) ? ask() : inTurn(ask));
  cronSoon();
  return { status: r.httpStatusCode, headers: r.headers, body: r.bytes, errors: r.errors };
}

/** Adminer, fetched from the host's assets the first time the database viewer opens. */
let adminerLoad: Promise<void> | null = null;
function adminer(): Promise<void> {
  if (php?.fileExists(ADMINER_PATH)) return Promise.resolve();
  return (adminerLoad ??= (async () => {
    const r = await fetch("/wp/adminer.php");
    if (!r.ok) throw new Error(`The database viewer didn't download (${r.status})`);
    php!.mkdir(ADMINER_PATH.slice(0, ADMINER_PATH.lastIndexOf("/")));
    php!.writeFile(ADMINER_PATH, new Uint8Array(await r.arrayBuffer()));
  })().finally(() => { adminerLoad = null; }));
}

// WP-Cron, run here once the site has been quiet for a moment, at most once a minute.
let cronTimer: ReturnType<typeof setTimeout> | undefined;
let cronLast = 0;
function cronSoon() {
  clearTimeout(cronTimer);
  cronTimer = setTimeout(() => {
    if (!php || Date.now() - cronLast < 60_000) return;
    cronLast = Date.now();
    phpRun(php, { code: NOVEO_CRON }).catch((e) => console.warn("[wp] cron", e));
  }, 3000);
}

self.addEventListener("message", async (e: MessageEvent<WorkerCall>) => {
  const m = e.data;
  try {
    let value: unknown;
    const transfer: Transferable[] = [];
    switch (m.type) {
      case "boot":
        booting = boot(m.project, m.php, m.origin, m.activate);
        try { await booting; } finally { booting = null; }
        break;
      case "request": {
        const r = await answer(m.req);
        value = r;
        transfer.push(r.body.buffer);
        break;
      }
      case "sync":
        if (booting) await booting;
        sync(m.write, m.remove);
        break;
      case "php":
        if (booting) await booting;
        value = await runPhp(m.code);
        break;
      case "export": {
        if (booting) await booting;
        const zip = exportSite();
        value = zip;
        transfer.push(zip.buffer);
        break;
      }
      case "restore": {
        if (booting) await booting;
        const r = await restore(m.project, m.name, m.data, !!m.skipUploads);
        value = r;
        // A restored site's code can be hundreds of MB. Move each buffer once instead of
        // structured-cloning it into the host page (the host transfers it to Noveo the same way).
        const seen = new Set<ArrayBufferLike>();
        for (const f of r.files) {
          if (seen.has(f.data.buffer)) continue;
          seen.add(f.data.buffer);
          transfer.push(f.data.buffer as ArrayBuffer);
        }
        break;
      }
      case "forget":
        await forget(m.project);
        break;
      case "saved":
        await saving;
        break;
    }
    post({ type: "reply", id: m.id, ok: true, value }, transfer);
  } catch (err) {
    post({ type: "reply", id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
