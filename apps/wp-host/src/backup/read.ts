// Reads a WordPress backup (a zip or tar of the site, an All-in-One WP Migration .wpress file, or
// a bare SQL dump) into the parts a restore needs: the code under wp-content, the uploads, and the
// database dump. Nothing here runs PHP; `import-sql.php.ts` imports the dump inside WordPress.
//
// Inputs can be several gigabytes. A picked ZIP is read as a Blob with random-access slices,
// tar streams stay streams, and only the entries a restore needs are inflated. zip.js does that
// inflation in its own workers; small in-memory archives keep the synchronous fflate fast path.

import { unzipSync, type UnzipFileInfo } from "fflate";
import { unpackTar } from "modern-tar";

export type Backup = {
  /** Under wp-content: plugins/, themes/, mu-plugins/ and loose files. Relative to wp-content, "/" separated. */
  code: Map<string, Uint8Array>;
  /** Under wp-content/uploads, relative to wp-content (each path starts with "uploads/"). */
  uploads: Map<string, Uint8Array>;
  /** The database dump. */
  sql: Uint8Array | null;
  /** A WordPress Playground export's SQLite database (wp-content/database/.ht.sqlite), kept apart. */
  sqlite?: Uint8Array;
  /** The dump's table prefix, if known. A .wpress dump always uses "SERVMASK_PREFIX_". */
  prefix?: string;
  siteUrl?: string;
  homeUrl?: string;
  wpVersion?: string;
  /** Plugin files like "akismet/akismet.php", if known. */
  activePlugins?: string[];
  /** The active theme's folder (the stylesheet), if known. */
  theme?: string;
  /** Drop-ins left out because they need a server (db.php, object-cache.php, advanced-cache.php). */
  dropped: string[];
  /** Bytes of uploads left out when { skipUploads }. */
  skippedUploads: number;
  format: "zip" | "wpress" | "sql" | "tar";
};

export type ReadOptions = { skipUploads?: boolean };

const fail = (message: string): never => {
  throw new Error(message);
};

const UNREADABLE = "Noveo can't read this file. Use a .zip, .wpress, .sql or .tar.gz backup.";

export async function readBackup(name: string, data: Uint8Array | Blob, opts: ReadOptions = {}): Promise<Backup> {
  if (data instanceof Blob) {
    // Reading the whole picked file would cross Chromium's 2 GiB ArrayBuffer limit. Only fall
    // back to that for formats whose reader still needs contiguous bytes.
    const head = new Uint8Array(await data.slice(0, 512).arrayBuffer());
    const lower = name.toLowerCase();
    if (isZipBytes(head)) return readZipBlob(data, opts);
    if (/\.(tar\.gz|tgz)$/.test(lower) && isGzipBytes(head)) return readTar(data.stream().pipeThrough(gunzip()), opts);
    if (isTar(head)) return readTar(data.stream(), opts);
    return readBackup(name, new Uint8Array(await data.arrayBuffer()), opts);
  }
  const lower = name.toLowerCase();
  const isGzip = isGzipBytes(data);
  const isZip = isZipBytes(data);

  if (lower.endsWith(".wpress")) return readWpress(data, opts);
  if (isZip) return readZip(data, opts);
  if (/\.(tar\.gz|tgz)$/.test(lower) && isGzip) return readTar(chunked(data).pipeThrough(gunzip()), opts);
  if (lower.endsWith(".tar") && isTar(data)) return readTar(data, opts);
  if (isGzip) {
    // A .gz of unknown kind: a dump, or a tar under another name.
    const plain = await collect(chunked(data).pipeThrough(gunzip()));
    if (isTar(plain)) return readTar(plain, opts);
    return sqlBackup(plain);
  }
  if (isTar(data)) return readTar(data, opts);
  if (looksLikeWpress(data)) return readWpress(data, opts);
  if (lower.endsWith(".sql") || looksLikeSql(data)) return sqlBackup(data);
  return fail(UNREADABLE);
}

// --- Where files go -------------------------------------------------------------------------

/** Folders under wp-content that hold caches, other plugins' backups or update leftovers. */
const SKIP_DIRS = new Set([
  "cache",
  "upgrade",
  "upgrade-temp-backup",
  "ai1wm-backups",
  "updraft",
  "backups-dup-lite",
  "backups-dup-pro",
  "wpvividbackups",
  "backup-db",
  "et-cache",
  "wflogs",
]);
/** Folders skipped at any depth. */
const JUNK_DIRS = new Set(["__MACOSX", ".git", ".svn", ".hg"]);
const JUNK_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
/** Drop-ins that replace the database or cache layer and would break WordPress in the browser. */
const DROPINS = new Set(["db.php", "object-cache.php", "advanced-cache.php"]);
const CODE_DIRS = new Set(["plugins", "themes", "mu-plugins"]);
/**
 * A managed host's own must-use plugins: they expect the host's servers and constants (WP Engine's
 * need WPE_APIKEY, for one) and stop every page with a fatal error anywhere else. "mu-plugin.php"
 * is WP Engine's loader for wpengine-common.
 */
const HOST_MU = /^(?:mu-plugin\.php|wpengine-common|wpengine-security-auditor\.php|wpe-[^/]+|kinsta-mu-plugins(?:\.php)?|gd-system-plugin(?:\.php)?|pantheon(?:-mu-plugin)?(?:\.php)?)$/;
const SQL_RE = /\.sql(\.gz)?$/i;

/** A clean "/" path, or null for entries that must never be written (absolute tricks, ".."). */
function cleanPath(raw: string): string | null {
  const segs = raw.replace(/\\/g, "/").split("/").filter((s) => s !== "" && s !== ".");
  if (segs.some((s) => s === "..")) return null;
  return segs.join("/");
}

function isJunk(path: string): boolean {
  const segs = path.split("/");
  // A few WordPress plugins (Weglot, for one) Composer-autoload PHP from a bundled
  // node_modules folder. Keep that runtime code; JavaScript dependencies stay out.
  const jsDependency = segs.includes("node_modules") && !path.toLowerCase().endsWith(".php");
  return jsDependency || segs.some((s) => JUNK_DIRS.has(s)) || JUNK_FILES.has(segs[segs.length - 1]) || segs[segs.length - 1].startsWith("._");
}

/**
 * Finds the wp-content folder in a list of archive paths: the shallowest "wp-content/" folder, or
 * else the shallowest folder that holds plugins/, themes/ or mu-plugins/ (an archive of
 * wp-content itself). "" means the archive's root; null means there is none.
 */
export function findContentRoot(paths: Iterable<string>): string | null {
  let best: string | null = null;
  let bestDepth = Infinity;
  let loose: string | null = null;
  let looseDepth = Infinity;
  for (const path of paths) {
    const segs = path.split("/");
    const at = segs.indexOf("wp-content");
    if (at >= 0 && at < segs.length - 1 && at < bestDepth) {
      best = segs.slice(0, at + 1).join("/") + "/";
      bestDepth = at;
    }
    for (let i = 0; i < Math.min(segs.length - 1, looseDepth); i++) {
      if (CODE_DIRS.has(segs[i]) && segs.length - i > 2) {
        loose = segs.slice(0, i).join("/");
        loose = loose ? loose + "/" : "";
        looseDepth = i;
        break;
      }
    }
  }
  return best ?? loose;
}

type Place =
  | { kind: "code" | "upload"; rel: string }
  | { kind: "sql" | "sqlite" | "config" | "version" | "dropped" | "skip"; rel?: string };

/** Where an entry of wp-content belongs, by its path relative to wp-content. */
function placeContent(rel: string): Place {
  const top = rel.split("/", 1)[0];
  if (rel === "database/.ht.sqlite") return { kind: "sqlite" };
  if (top === "database" || SKIP_DIRS.has(top)) return { kind: "skip" };
  if (DROPINS.has(rel)) return { kind: "dropped", rel };
  if (top === "mu-plugins") {
    const name = rel.split("/", 2)[1] ?? "";
    if (HOST_MU.test(name)) return { kind: "dropped", rel: `mu-plugins/${name}` };
  }
  if (top === "uploads") return rel.length > 8 ? { kind: "upload", rel } : { kind: "skip" };
  if (SQL_RE.test(rel) && !CODE_DIRS.has(top)) return { kind: "sql" };
  return { kind: "code", rel };
}

/** Where an archive entry belongs, given the wp-content root `findContentRoot` chose. */
function place(path: string, root: string | null): Place {
  if (isJunk(path)) return { kind: "skip" };
  if (root !== null && path.startsWith(root)) return placeContent(path.slice(root.length));
  const base = path.slice(path.lastIndexOf("/") + 1);
  if (SQL_RE.test(path)) return { kind: "sql" };
  if (base === "wp-config.php") return { kind: "config" };
  if (path.endsWith("wp-includes/version.php")) return { kind: "version" };
  return { kind: "skip" };
}

/** Ranks dump candidates: near the root, named like a database dump, then the largest. */
function sqlScore(path: string, size: number): number {
  const depth = path.split("/").length - 1;
  const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const named = /(^|[^a-z])(database|db|dump|mysql|backup|wordpress|wp)([^a-z]|$)/.test(base) ? 1 : 0;
  return -depth * 4 + named * 2 + Math.log10(size + 1) / 20;
}

/** Ranks wp-config.php candidates: the one beside wp-content wins, then the shallowest. */
function configScore(path: string, root: string | null): number {
  const dir = path.slice(0, path.length - "wp-config.php".length);
  const parent = root === null ? null : root.replace(/wp-content\/$/, "");
  return (dir === parent ? 100 : 0) - path.split("/").length;
}

// --- zip ------------------------------------------------------------------------------------

function isGzipBytes(data: Uint8Array): boolean {
  return data[0] === 0x1f && data[1] === 0x8b;
}

function isZipBytes(data: Uint8Array): boolean {
  return data[0] === 0x50 && data[1] === 0x4b && (data[2] === 0x03 || data[2] === 0x05);
}

/** A ZIP on disk: central directory first, then only the planned entries, in zip.js workers. */
async function readZipBlob(data: Blob, opts: ReadOptions): Promise<Backup> {
  const { BlobReader, Uint8ArrayWriter, ZipReader } = await import("@zip.js/zip.js");
  const reader = new ZipReader(new BlobReader(data));
  let entries;
  try {
    entries = await reader.getEntries();
  } catch {
    await reader.close().catch(() => {});
    return fail("This zip file is damaged or incomplete.");
  }
  const sizes = new Map<string, number>();
  const byClean = new Map<string, (typeof entries)[number]>();
  for (const entry of entries) {
    const clean = cleanPath(entry.filename);
    if (clean && !entry.directory) {
      sizes.set(clean, entry.uncompressedSize);
      byClean.set(clean, entry);
    }
  }
  const plan = planEntries(sizes, findContentRoot(sizes.keys()), opts);
  const files = new Map<string, Uint8Array>();
  try {
    // Several entries at once: most are small, and one at a time waits on each read and inflate.
    const wanted = [...plan.wanted];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(8, wanted.length) }, async () => {
      while (next < wanted.length) {
        const path = wanted[next++]!;
        const entry = byClean.get(path);
        if (!entry?.getData) continue;
        try {
          files.set(path, await entry.getData(new Uint8ArrayWriter()));
        } catch (err) {
          fail(/compression|unknown/i.test(String(err)) ? "This zip uses a compression method Noveo can't read." : "This zip file is damaged or incomplete.");
        }
      }
    }));
    return await assemble(files, plan, "zip");
  } finally {
    await reader.close();
  }
}

function readZip(data: Uint8Array, opts: ReadOptions): Promise<Backup> {
  // Pass one reads only the central directory (every filter says no), pass two inflates the
  // entries this backup needs.
  const sizes = new Map<string, number>();
  const names = new Map<string, string>();
  try {
    unzipSync(data, {
      filter: (f: UnzipFileInfo) => {
        const clean = cleanPath(f.name);
        if (clean && !f.name.endsWith("/")) {
          names.set(f.name, clean);
          sizes.set(clean, f.originalSize);
        }
        return false;
      },
    });
  } catch {
    fail("This zip file is damaged or incomplete.");
  }
  const root = findContentRoot(sizes.keys());
  const plan = planEntries(sizes, root, opts);
  let files: Record<string, Uint8Array> = {};
  try {
    files = unzipSync(data, { filter: (f: UnzipFileInfo) => plan.wanted.has(names.get(f.name) ?? "") });
  } catch (err) {
    fail(/compression|unknown/i.test(String(err)) ? "This zip uses a compression method Noveo can't read." : "This zip file is damaged or incomplete.");
  }
  const byClean = new Map<string, Uint8Array>();
  for (const [raw, bytes] of Object.entries(files)) {
    const clean = names.get(raw);
    if (clean) byClean.set(clean, bytes);
  }
  return assemble(byClean, plan, "zip");
}

type Plan = {
  root: string | null;
  wanted: Set<string>;
  places: Map<string, Place>;
  sqlPath?: string;
  configPath?: string;
  versionPath?: string;
  skippedUploads: number;
  dropped: string[];
};

function planEntries(sizes: Map<string, number>, root: string | null, opts: ReadOptions): Plan {
  const plan: Plan = { root, wanted: new Set(), places: new Map(), skippedUploads: 0, dropped: [] };
  let sqlBest = -Infinity;
  let configBest = -Infinity;
  for (const [path, size] of sizes) {
    const p = place(path, root);
    switch (p.kind) {
      case "skip":
        continue;
      case "dropped":
        if (!plan.dropped.includes(p.rel!)) plan.dropped.push(p.rel!);
        continue;
      case "upload":
        if (opts.skipUploads) {
          plan.skippedUploads += size;
          continue;
        }
        break;
      case "sql": {
        const s = sqlScore(path, size);
        if (s > sqlBest) [sqlBest, plan.sqlPath] = [s, path];
        continue;
      }
      case "config": {
        const s = configScore(path, root);
        if (s > configBest) [configBest, plan.configPath] = [s, path];
        continue;
      }
      case "version":
        if (!plan.versionPath || path.length < plan.versionPath.length) plan.versionPath = path;
        continue;
      // Kept as they are.
      case "code":
      case "sqlite":
        break;
    }
    plan.places.set(path, p);
    plan.wanted.add(path);
  }
  for (const extra of [plan.sqlPath, plan.configPath, plan.versionPath]) if (extra) plan.wanted.add(extra);
  return plan;
}

async function assemble(files: Map<string, Uint8Array>, plan: Plan, format: "zip" | "tar"): Promise<Backup> {
  const backup: Backup = {
    code: new Map(),
    uploads: new Map(),
    sql: null,
    dropped: plan.dropped,
    skippedUploads: plan.skippedUploads,
    format,
  };
  for (const [path, p] of plan.places) {
    const bytes = files.get(path);
    if (!bytes) continue;
    if (p.kind === "code") backup.code.set(p.rel, bytes);
    else if (p.kind === "upload") backup.uploads.set(p.rel, bytes);
    else if (p.kind === "sqlite") backup.sqlite = bytes;
  }
  if (plan.root === null && !plan.sqlPath && !backup.sqlite) fail("No WordPress site found in this backup.");

  if (plan.sqlPath) {
    const raw = files.get(plan.sqlPath)!;
    backup.sql = /\.gz$/i.test(plan.sqlPath) ? await collect(chunked(raw).pipeThrough(gunzip())) : raw;
    Object.assign(backup, sniffSql(backup.sql));
  }
  if (plan.configPath) {
    const config = latin1(files.get(plan.configPath)!);
    // The dump's own prefix is the one the import renames, so wp-config.php's only fills in.
    backup.prefix ??= /\$table_prefix\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(config)?.[1];
    const siteUrl = /define\(\s*['"]WP_SITEURL['"]\s*,\s*['"]([^'"]+)['"]/.exec(config)?.[1];
    const homeUrl = /define\(\s*['"]WP_HOME['"]\s*,\s*['"]([^'"]+)['"]/.exec(config)?.[1];
    backup.siteUrl ??= siteUrl;
    backup.homeUrl ??= homeUrl;
  }
  if (plan.versionPath) {
    backup.wpVersion = /\$wp_version\s*=\s*['"]([^'"]+)['"]/.exec(latin1(files.get(plan.versionPath)!))?.[1];
  }
  return clean(backup);
}

// --- tar ------------------------------------------------------------------------------------

function isTar(data: Uint8Array): boolean {
  // "ustar" at offset 257 (POSIX and GNU tar both write it).
  return data.length >= 512 && data[257] === 0x75 && data[258] === 0x73 && data[259] === 0x74 && data[260] === 0x61 && data[261] === 0x72;
}

/**
 * Tar has no directory to read ahead of time, so one streaming pass guesses which entries are
 * uploads (an "uploads" folder right under wp-content, or near the top when the archive is
 * wp-content itself) to leave them out early, then the usual plan sorts what was kept.
 */
async function readTar(input: Uint8Array | ReadableStream<Uint8Array>, opts: ReadOptions): Promise<Backup> {
  const sizes = new Map<string, number>();
  let skippedUploads = 0;
  let entries: Awaited<ReturnType<typeof unpackTar>>;
  try {
    entries = await unpackTar(input, {
      filter: (h) => {
        if (h.type && h.type !== "file") return false;
        const path = cleanPath(h.name);
        if (!path || isJunk(path)) return false;
        if (opts.skipUploads && looksLikeUpload(path)) {
          skippedUploads += h.size;
          sizes.set(path, 0);
          return false;
        }
        return true;
      },
    });
  } catch {
    return fail("This archive is damaged or incomplete.");
  }
  const files = new Map<string, Uint8Array>();
  for (const e of entries) {
    const path = cleanPath(e.header.name);
    if (path && e.data) {
      files.set(path, e.data);
      sizes.set(path, e.data.length);
    }
  }
  const plan = planEntries(sizes, findContentRoot(sizes.keys()), opts);
  plan.skippedUploads = skippedUploads;
  return assemble(files, plan, "tar");
}

function looksLikeUpload(path: string): boolean {
  const segs = path.split("/");
  const wc = segs.indexOf("wp-content");
  if (wc >= 0) return segs[wc + 1] === "uploads" && segs.length > wc + 2;
  const at = segs.indexOf("uploads");
  return at >= 0 && at <= 1 && segs.length > at + 1;
}

// --- .wpress (All-in-One WP Migration) ------------------------------------------------------
//
// Ai1wm_Compressor writes each file as a 4377-byte header, pack('a255a14a12a4096'): the file's
// name, its size and mtime as ASCII decimals, and its folder (relative to wp-content, "." for
// the top), each NUL padded; then the file's bytes. A header of 4377 NULs ends the archive.

const WP_HEADER = 4377;
const WP_NAME = 255;
const WP_SIZE = 14;
const WP_MTIME = 12;
const WP_PATH = 4096;
/** The archive's own files at its top, not part of wp-content. */
const WPRESS_META = new Set(["package.json", "multisite.json", "blogs.json", "settings.json", "database.sql", "filemap.list"]);
const utf8 = new TextDecoder();

function cString(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return utf8.decode(end < 0 ? bytes : bytes.subarray(0, end));
}

/** The decimal in a NUL-padded ASCII field, or -1 when it isn't one. */
function decimal(bytes: Uint8Array): number {
  let n = 0;
  let digits = 0;
  for (const b of bytes) {
    if (b === 0) break;
    if (b < 0x30 || b > 0x39) return -1;
    n = n * 10 + (b - 0x30);
    digits++;
  }
  return digits ? n : -1;
}

type WpressEntry = { path: string; start: number; size: number };

function wpressEntries(data: Uint8Array): WpressEntry[] {
  const damaged = "This .wpress file is damaged or incomplete.";
  const entries: WpressEntry[] = [];
  let off = 0;
  for (;;) {
    if (off === data.length) break; // some writers omit the end block
    if (off + WP_HEADER > data.length) fail(damaged);
    const header = data.subarray(off, off + WP_HEADER);
    if (header[0] === 0 && header.every((b) => b === 0)) break;
    const name = cString(header.subarray(0, WP_NAME));
    const size = decimal(header.subarray(WP_NAME, WP_NAME + WP_SIZE));
    const dir = cString(header.subarray(WP_NAME + WP_SIZE + WP_MTIME, WP_NAME + WP_SIZE + WP_MTIME + WP_PATH));
    off += WP_HEADER;
    if (!name || size < 0 || off + size > data.length) fail(damaged);
    const path = cleanPath(dir === "." || dir === "" ? name : `${dir}/${name}`);
    if (path) entries.push({ path, start: off, size });
    off += size;
  }
  return entries;
}

function looksLikeWpress(data: Uint8Array): boolean {
  if (data.length < WP_HEADER) return false;
  const name = data.subarray(0, WP_NAME);
  return name[0] !== 0 && decimal(data.subarray(WP_NAME, WP_NAME + WP_SIZE)) >= 0 && /^[\w.-]+$/.test(cString(name));
}

type WpressPackage = {
  SiteURL?: string;
  HomeURL?: string;
  WordPress?: { Version?: string };
  Plugins?: string[];
  Template?: string;
  Stylesheet?: string;
  Encrypted?: unknown;
  Compression?: unknown;
};

async function readWpress(data: Uint8Array, opts: ReadOptions): Promise<Backup> {
  const entries = wpressEntries(data);
  const view = (e: WpressEntry) => data.subarray(e.start, e.start + e.size);
  const meta = new Map(entries.filter((e) => WPRESS_META.has(e.path)).map((e) => [e.path, e] as const));

  let pkg: WpressPackage = {};
  const pkgEntry = meta.get("package.json");
  if (pkgEntry) {
    try {
      pkg = JSON.parse(utf8.decode(view(pkgEntry)));
    } catch {
      fail("This .wpress file is damaged or incomplete.");
    }
  } else if (!entries.length) {
    fail("This .wpress file is empty.");
  }
  if (pkg.Encrypted) fail("This backup is encrypted. Export it again without a password.");
  if (compressed(pkg.Compression)) fail("This backup is compressed. Export it again with compression turned off.");
  if (meta.has("multisite.json")) fail("Multisite backups can't be restored yet.");

  const backup: Backup = {
    code: new Map(),
    uploads: new Map(),
    sql: null,
    dropped: [],
    skippedUploads: 0,
    format: "wpress",
    siteUrl: pkg.SiteURL,
    homeUrl: pkg.HomeURL,
    wpVersion: pkg.WordPress?.Version,
    activePlugins: Array.isArray(pkg.Plugins) ? pkg.Plugins.filter((p) => typeof p === "string") : undefined,
    theme: pkg.Stylesheet ?? pkg.Template,
  };
  for (const e of entries) {
    if (meta.get(e.path) === e || isJunk(e.path)) continue;
    const p = placeContent(e.path);
    if (p.kind === "code") backup.code.set(p.rel, view(e));
    else if (p.kind === "upload") {
      if (opts.skipUploads) backup.skippedUploads += e.size;
      else backup.uploads.set(p.rel, view(e));
    } else if (p.kind === "dropped" && !backup.dropped.includes(p.rel!)) backup.dropped.push(p.rel!);
  }
  const db = meta.get("database.sql");
  if (db) {
    backup.sql = view(db);
    const sniffed = sniffSql(backup.sql);
    backup.siteUrl ??= sniffed.siteUrl;
    backup.homeUrl ??= sniffed.homeUrl;
    backup.activePlugins ??= sniffed.activePlugins;
    backup.theme ??= sniffed.theme;
    // ai1wm writes every table name (and the prefixed option and user meta keys) with this
    // placeholder in place of the site's own prefix.
    backup.prefix = "SERVMASK_PREFIX_";
  }
  return clean(backup);
}

/** True when package.json's Compression says the files are compressed (newer ai1wm versions). */
function compressed(value: unknown): boolean {
  if (!value) return false;
  if (typeof value === "object") {
    const v = value as { Enabled?: unknown; Type?: unknown };
    if ("Enabled" in v) return Boolean(v.Enabled);
    return Boolean(v.Type && v.Type !== "none");
  }
  return value !== "none" && value !== "0";
}

// --- SQL ------------------------------------------------------------------------------------

function looksLikeSql(data: Uint8Array): boolean {
  const head = latin1(data.subarray(0, 4096));
  return /^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/;?|#[^\n]*\n)*(CREATE|INSERT|DROP|SET|LOCK|START|BEGIN|USE)\b/i.test(head);
}

function sqlBackup(sql: Uint8Array): Backup {
  if (!looksLikeSql(sql)) fail(UNREADABLE);
  return clean({ code: new Map(), uploads: new Map(), sql, dropped: [], skippedUploads: 0, format: "sql", ...sniffSql(sql) });
}

const CORE_TABLES = ["options", "posts", "postmeta", "users", "usermeta", "terms", "term_taxonomy", "comments"];

type Sniffed = Pick<Backup, "prefix" | "siteUrl" | "homeUrl" | "activePlugins" | "theme">;

/**
 * Reads what a dump says about its site: the table prefix (the one whose core tables are all
 * there), and the siteurl, home, active_plugins and stylesheet options. The dump is read as
 * Latin-1 in windows that overlap, so nothing ever holds the whole dump as a string.
 */
export function sniffSql(sql: Uint8Array): Sniffed {
  const WINDOW = 8 << 20;
  const OVERLAP = 64 << 10;
  const created = new Set<string>();
  const inserted = new Set<string>();
  const options = new Map<string, string>();
  const re =
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([\w$]+)`?|INSERT\s+(?:IGNORE\s+)?INTO\s+`?([\w$]+)`?|\(\s*'?\d+'?\s*,\s*'(siteurl|home|active_plugins|stylesheet)'\s*,\s*'((?:[^'\\]|\\.)*)'/gi;
  for (let start = 0; start < sql.length; start += WINDOW) {
    const text = latin1(sql.subarray(start, Math.min(sql.length, start + WINDOW + OVERLAP)));
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[1]) created.add(m[1]);
      else if (m[2]) {
        if (inserted.size < 5000) inserted.add(m[2]);
      } else if (m[3] && !options.has(m[3].toLowerCase())) options.set(m[3].toLowerCase(), unescapeSql(m[4]));
    }
  }
  const out: Sniffed = {};
  const prefix = pickPrefix(created.size ? created : inserted);
  if (prefix !== undefined) out.prefix = prefix;
  if (options.has("siteurl")) out.siteUrl = options.get("siteurl");
  if (options.has("home")) out.homeUrl = options.get("home");
  if (options.has("stylesheet")) out.theme = options.get("stylesheet");
  const plugins = options.get("active_plugins");
  if (plugins !== undefined) out.activePlugins = [...plugins.matchAll(/s:\d+:"([^"]*)"/g)].map((m) => m[1]);
  return out;
}

function pickPrefix(tables: Set<string>): string | undefined {
  let best: string | undefined;
  let bestScore = 0;
  for (const t of tables) {
    if (!t.endsWith("options")) continue;
    const p = t.slice(0, -"options".length);
    const score = CORE_TABLES.filter((c) => tables.has(p + c)).length;
    if (score > bestScore || (score === bestScore && best !== undefined && p.length < best.length)) [best, bestScore] = [p, score];
  }
  return best;
}

function unescapeSql(s: string): string {
  return s.replace(/\\(.)/g, (_, c: string) => ({ n: "\n", r: "\r", t: "\t", "0": "\0" })[c] ?? c).replace(/''/g, "'");
}

// --- Bytes ----------------------------------------------------------------------------------

const latin1Decoder = new TextDecoder("latin1");
function latin1(bytes: Uint8Array): string {
  return latin1Decoder.decode(bytes);
}

/** The input as a stream of 1 MB views, so piping it never copies the whole thing at once. */
function chunked(data: Uint8Array): ReadableStream<Uint8Array> {
  const CHUNK = 1 << 20;
  let off = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (off >= data.length) return controller.close();
      controller.enqueue(data.subarray(off, Math.min(data.length, off + CHUNK)));
      off += CHUNK;
    },
  });
}

function gunzip(): ReadableWritablePair<Uint8Array, Uint8Array> {
  return new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = stream.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      parts.push(r.value);
      total += r.value.length;
    }
  } catch {
    fail("This archive is damaged or incomplete.");
  }
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Drops keys left undefined, so results compare and serialize cleanly. */
function clean(b: Backup): Backup {
  for (const k of Object.keys(b) as (keyof Backup)[]) if (b[k] === undefined) delete b[k];
  return b;
}
