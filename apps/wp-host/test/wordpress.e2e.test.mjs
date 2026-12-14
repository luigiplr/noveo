// WordPress end to end, on the packages the WordPress host runs in the browser (WordPress
// Playground's), with the zip and SQLite driver it serves (public/wp, from `pnpm assets`):
//   - a new plugin and a new theme (src/wp/starter.ts) boot and render on the oldest, default and
//     newest PHP Noveo offers;
//   - Noveo Connect (wordpress/noveo-connect) on a "live" site: pairing, claim, info, both
//     exports, push, backups, rollback, the refusals and unlinking;
//   - a pull of that site into a second one (src/wp/actions.ts pullLiveSite: the backup reader
//     and the SQL import).
//
//   node --test --test-concurrency=1 apps/wp-host/test/wordpress.e2e.test.mjs   (about a minute)
//
// It needs public/wp (`pnpm --filter @noveo/wp-host assets`); without it, it skips.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { bootWordPressAndRequestHandler } from "@wp-playground/wordpress";
import { starterFiles, activationOf } from "../../../src/wp/starter.ts";
import { apiUrl, pairUrl, pushBody } from "../../../src/wp/connectCore.ts";
import { DEFAULT_PHP, PHP_VERSIONS } from "../../../src/wp/protocol.ts";
import { readBackup } from "../src/backup/read.ts";
import { phpRun } from "../src/phpRun.ts";
import { IMPORT_SQL_PHP } from "../src/backup/import-sql.php.ts";
import { NOVEO_MU_PLUGIN } from "../src/mu-plugin.ts";
import { ADMINER_PATH, LOADER, LOADER_PATH } from "../src/adminer.ts";

const here = dirname(fileURLToPath(import.meta.url));
const PUB = join(here, "../public/wp");
const PLUGIN = join(here, "../../../wordpress/noveo-connect/noveo-connect.php");
const ORIGIN = "https://noveo.dev";
const CONTENT = "/wordpress/wp-content";

// @php-wasm/web depends on @php-wasm/node (same release), so it is installed with the host. Its ES
// entry is loaded so it shares @php-wasm/universal with @wp-playground/wordpress.
let node = null;
try {
  const web = createRequire(join(here, "../package.json")).resolve("@php-wasm/web");
  const dir = dirname(createRequire(web).resolve("@php-wasm/node"));
  node = await import(pathToFileURL(join(dir, "index.js")).href);
} catch {}
const skip = !node ? "no @php-wasm/node here" : !existsSync(join(PUB, "wordpress.json")) ? "no public/wp (pnpm assets)" : false;

/** A fresh WordPress, as the host boots one (src/php-worker.ts), at `siteUrl`. */
async function boot(php, siteUrl) {
  const m = JSON.parse(readFileSync(join(PUB, "wordpress.json"), "utf8"));
  const handler = await bootWordPressAndRequestHandler({
    createPhpRuntime: () => node.loadNodeRuntime(php, { emscriptenOptions: { processId: 1 } }),
    phpVersion: php,
    siteUrl,
    maxPhpInstances: 1,
    wordPressZip: new File(m.parts.map((p) => readFileSync(join(PUB, p))), "wordpress.zip"),
    sqliteIntegrationPluginZip: new File([readFileSync(join(PUB, "sqlite-database-integration.zip"))], "sqlite.zip"),
    wordpressInstallMode: "download-and-install",
    constants: { PLAYGROUND_AUTO_LOGIN_AS_USER: "admin", WP_DEBUG: true, WP_DEBUG_LOG: false, WP_DEBUG_DISPLAY: true, AUTOMATIC_UPDATER_DISABLED: true, DISABLE_WP_CRON: true },
    createFiles: { "/internal/shared/mu-plugins/noveo.php": NOVEO_MU_PLUGIN },
    phpIniEntries: { allow_url_fopen: "1", disable_functions: "" },
  });
  const php0 = await handler.getPrimaryPhp();
  const path = new URL(siteUrl).pathname.replace(/\/$/, "");
  const site = {
    handler,
    php: php0,
    url: siteUrl,
    /** A request by path under the site ("/wp-admin/"), or by a full URL of it. */
    async get(p, init = {}) {
      const url = p.startsWith("http") ? new URL(p).pathname + new URL(p).search : path + p;
      return handler.request({ url, method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body });
    },
    write(files) {
      for (const [rel, data] of Object.entries(files)) {
        const full = `${CONTENT}/${rel}`;
        php0.mkdir(full.slice(0, full.lastIndexOf("/")));
        php0.writeFile(full, typeof data === "string" ? strToU8(data) : data);
      }
    },
    async eval(code) {
      const r = await phpRun(php0, { code: `<?php require '/wordpress/wp-load.php';\n${code}` });
      return r.text;
    },
  };
  await site.get("/"); // the auto-login's cookie, once
  return site;
}

/** The PHP problems a WP_DEBUG page printed. */
const problems = (html) => [...html.matchAll(/<b>(Fatal error|Parse error|Warning|Deprecated|Notice)<\/b>:\s*([^<]{0,200})/g)].map((m) => `${m[1]}: ${m[2].trim()}`);

async function page(site, path) {
  const r = await site.get(path);
  assert.equal(r.httpStatusCode, 200, `${path} answered ${r.httpStatusCode}: ${r.text.slice(0, 300)}`);
  assert.deepEqual(problems(r.text), [], `${path} printed PHP problems`);
  return r.text;
}

// The same PHP the host runs to switch a new plugin or theme on (src/php-worker.ts activateCode).
const activate = (a) => `require_once ABSPATH . 'wp-admin/includes/plugin.php';
$plugin = ${JSON.stringify(a.plugin ?? "")}; $theme = ${JSON.stringify(a.theme ?? "")};
if ($plugin !== '' && file_exists(WP_PLUGIN_DIR . '/' . $plugin) && !is_plugin_active($plugin)) { $r = activate_plugin($plugin); if (is_wp_error($r)) echo 'ERR ', $r->get_error_message(); }
if ($theme !== '' && wp_get_theme($theme)->exists() && get_stylesheet() !== $theme) switch_theme($theme);
echo json_encode(['plugin' => $plugin === '' || is_plugin_active($plugin), 'theme' => get_stylesheet()]);`;

const oldest = PHP_VERSIONS.at(-1), newest = PHP_VERSIONS[0];
for (const php of [...new Set([oldest, DEFAULT_PHP, newest])]) {
  test(`a new plugin and a new theme run on PHP ${php}`, { skip }, async () => {
    const site = await boot(php, `https://wp.noveo.dev/site/starter-${php.replace(".", "")}`);
    try {
    const plugin = { start: "plugin", php, slug: "hello-noveo" };
    const theme = { start: "theme", php, slug: "noveo-blocks" };
    // A project's files are wp-content; AGENTS.md and .gitignore stay in the project.
    const files = (s) => Object.fromEntries(Object.entries(starterFiles("Hello Noveo", s)).filter(([p]) => p.includes("/")));
    site.write({ ...files(plugin), ...files(theme) });
    for (const s of [plugin, theme]) {
      const out = await site.eval(activate(activationOf(s)));
      assert.doesNotMatch(out, /ERR|Fatal|Warning/, out);
    }
    assert.deepEqual(JSON.parse((await site.eval(activate({}))).trim().split("\n").pop()), { plugin: true, theme: "noveo-blocks" });
    const home = await page(site, "/");
    assert.match(home, /--wp--preset--color--muted:\s*#52525b/, "the new theme's theme.json styles the front page");
    await page(site, "/wp-admin/");
    const plugins = await page(site, "/wp-admin/plugins.php");
    assert.match(plugins, /Hello Noveo/);
    await page(site, "/wp-admin/site-editor.php");
    await page(site, "/wp-admin/post-new.php");
    } finally {
      site.php.exit();
    }
  });
}

// Playground signs every cookieless request in as the site's admin (the visitor owns the site), so
// the loader's administrator check can't be seen failing here; it guards a copy run elsewhere.
test("Database opens Adminer on the site's SQLite file and no other", { skip: skip || (!existsSync(join(PUB, "adminer.php")) && "no public/wp/adminer.php") }, async () => {
  const site = await boot(DEFAULT_PHP, "https://wp.noveo.dev/site/db");
  try {
    // As the worker does: the loader at boot, Adminer when the page is first asked for.
    site.php.writeFile(LOADER_PATH, LOADER);
    site.php.mkdir(ADMINER_PATH.slice(0, ADMINER_PATH.lastIndexOf("/")));
    site.php.writeFile(ADMINER_PATH, readFileSync(join(PUB, "adminer.php")));
    const first = await site.get("/wp-admin/noveo-database.php");
    assert.equal(first.httpStatusCode, 302);
    const at = first.headers.location[0];
    assert.match(at, /noveo-database\.php\?sqlite=&username=&db=/);
    const home = await page(site, at);
    assert.match(home, /<title>Database: /);
    assert.match(home, /wp_posts/);
    const db = new URL(at).searchParams.get("db");
    const rows = await page(site, `/wp-admin/noveo-database.php?sqlite=&username=&db=${encodeURIComponent(db)}&select=wp_options`);
    assert.match(rows, /siteurl/);
    const files = [...new Set([...home.matchAll(/\?file=([a-z]+\.(?:css|js|svg))/g)].map((m) => m[1]))];
    assert.ok(files.length >= 2, `Adminer's assets: ${files}`);
    for (const file of files.map((f) => [null, f])) {
      const r = await site.get(`/wp-admin/noveo-database.php?file=${file[1]}&version=6.3.1`);
      assert.equal(r.httpStatusCode, 200, `Adminer's ${file[1]}`);
    }
    // Only the site's own database: any other file goes back to it.
    const other = await site.get(`/wp-admin/noveo-database.php?sqlite=&username=&db=${encodeURIComponent("/etc/passwd")}`);
    assert.equal(other.httpStatusCode, 302);
    assert.equal(other.headers.location[0], at);
  } finally {
    site.php.exit();
  }
});

// --- Noveo Connect ------------------------------------------------------------------------------

let live, token;
const LIVE = "https://live.example";

/** A REST call to the live site in the style Noveo uses, with Noveo's origin. */
async function api(route, { method = "GET", body, params, auth = true, rest = "pretty" } = {}) {
  const headers = { origin: ORIGIN };
  if (auth) headers["x-noveo-token"] = token;
  if (body !== undefined) headers["content-type"] = "application/json";
  return live.get(apiUrl(LIVE, rest, route, params), { method, headers, body });
}
const json = (r) => JSON.parse(r.text);

test("Noveo Connect links a live site, exports it, takes a push and rolls it back", { skip }, async (t) => {
  live = await boot(DEFAULT_PHP, LIVE);
  t.after(() => live.php.exit());
  live.write({
    "plugins/noveo-connect/noveo-connect.php": readFileSync(PLUGIN),
    "plugins/shop-tweaks/shop-tweaks.php": "<?php\n/* Plugin Name: Shop Tweaks */\nadd_filter('the_content', fn($c) => $c . '<p class=\"tweak\">v1</p>');\n",
  });
  assert.doesNotMatch(await live.eval(activate({ plugin: "noveo-connect/noveo-connect.php" })) + await live.eval(activate({ plugin: "shop-tweaks/shop-tweaks.php" })), /ERR|Fatal|Warning/);
  await live.eval(`wp_insert_post(['post_title' => 'Hello from live', 'post_status' => 'publish', 'post_content' => 'Café ✓ <b>bold</b>']);`);

  await t.test("without a token, the plugin answers with its own 401, CORS for Noveo only", async () => {
    const r = await api("/info", { auth: false });
    assert.equal(r.httpStatusCode, 401);
    assert.equal(json(r).code, "noveo_unauthorized");
    assert.equal(r.headers["access-control-allow-origin"]?.[0], ORIGIN);
    const other = await live.get(apiUrl(LIVE, "pretty", "/info"), { headers: { origin: "https://evil.example" } });
    assert.equal(other.headers["access-control-allow-origin"], undefined);
    const pre = await live.get(apiUrl(LIVE, "pretty", "/info"), { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "GET", "access-control-request-headers": "x-noveo-token" } });
    assert.match(String(pre.headers["access-control-allow-headers"]), /X-Noveo-Token/i);
  });

  /** Tools > Noveo with a pairing request, then Allow (or Cancel): where the popup is sent back to. */
  async function approve(secret, decision = "allow") {
    const nonce = randomBytes(16).toString("hex");
    const challenge = createHash("sha256").update(secret).digest("hex");
    const ask = await page(live, pairUrl(LIVE, { origin: ORIGIN, nonce, challenge }));
    assert.match(ask, /Let Noveo in this browser into this site\?/);
    assert.doesNotMatch(ask, new RegExp(secret), "the page never sees the secret");
    const form = Object.fromEntries([...ask.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, "&")]));
    assert.equal(form.challenge, challenge);
    const r = await live.get("/wp-admin/admin-post.php", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", referer: pairUrl(LIVE, { origin: ORIGIN, nonce, challenge }) },
      body: new URLSearchParams({ ...form, decision }).toString(),
    });
    assert.equal(r.httpStatusCode, 302, r.text.slice(0, 300));
    const back = new URL(r.headers.location[0]);
    assert.equal(back.origin + back.pathname, `${ORIGIN}/oauth/callback`);
    assert.equal(back.searchParams.get("state"), nonce);
    return back.searchParams;
  }
  const claim = (code, secret) => api("/claim", { method: "POST", auth: false, body: JSON.stringify({ code, secret }) });

  await t.test("pairing: Cancel sends back an error and no code", async () => {
    const back = await approve(randomBytes(32).toString("hex"), "cancel");
    assert.equal(back.get("error"), "access_denied");
    assert.equal(back.get("code"), null);
  });

  await t.test("pairing: a guessed secret spends the code", async () => {
    const secret = randomBytes(32).toString("hex");
    const code = (await approve(secret)).get("code");
    assert.equal((await claim(code, "0".repeat(64))).httpStatusCode, 403);
    assert.equal((await claim(code, secret)).httpStatusCode, 403, "one try per code");
  });

  await t.test("pairing: the administrator allows, the code and secret buy a token, once", async () => {
    const secret = randomBytes(32).toString("hex");
    const code = (await approve(secret)).get("code");
    assert.match(code, /^[0-9a-f]{64}$/);
    const r = await claim(code, secret);
    assert.equal(r.httpStatusCode, 200, r.text);
    token = json(r).token;
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal((await claim(code, secret)).httpStatusCode, 403, "a code works once");
  });

  await t.test("info, in both REST styles", async () => {
    for (const rest of ["pretty", "query"]) {
      const r = await api("/info", { rest });
      assert.equal(r.httpStatusCode, 200, r.text);
      const info = json(r);
      assert.equal(info.site, LIVE);
      assert.ok(info.plugins.some((p) => p.file === "shop-tweaks/shop-tweaks.php" && p.active));
    }
  });

  let pulled;
  await t.test("exports: wp-content as a zip without uploads, and the database as a dump", async () => {
    live.write({ "uploads/2026/12/big.jpg": new Uint8Array(1000), "cache/page.html": "x" });
    const files = await api("/export/files", { params: { uploads: "0" } });
    assert.equal(files.httpStatusCode, 200, files.text.slice(0, 300));
    assert.equal(files.headers["access-control-allow-origin"]?.[0], ORIGIN);
    const zip = unzipSync(new Uint8Array(files.bytes));
    const paths = Object.keys(zip).filter((p) => !p.endsWith("/"));
    assert.ok(paths.includes("plugins/shop-tweaks/shop-tweaks.php"), paths.slice(0, 20).join(" "));
    assert.ok(!paths.some((p) => p.startsWith("uploads/") || p.startsWith("cache/") || p.startsWith("database/")), "no uploads, caches or SQLite file");
    const withUploads = unzipSync(new Uint8Array((await api("/export/files", { params: { uploads: "1" } })).bytes));
    assert.ok("uploads/2026/12/big.jpg" in withUploads);

    const db = await api("/export/db");
    assert.equal(db.httpStatusCode, 200, db.text.slice(0, 300));
    assert.match(db.text, /CREATE TABLE/);
    assert.match(db.text, /Hello from live/);
    pulled = { files: Object.entries(zip).filter(([p]) => !p.endsWith("/")), sql: new Uint8Array(db.bytes) };
  });

  await t.test("a pull restores into another site: its code, its posts, its addresses", async (t) => {
    const copy = await boot(DEFAULT_PHP, "https://wp.noveo.dev/site/pulled");
    t.after(() => copy.php.exit());
    // As pullLiveSite builds it: database.sql beside wp-content.
    const tree = { "database.sql": pulled.sql };
    for (const [p, d] of pulled.files) tree[`wp-content/${p}`] = d;
    const backup = await readBackup("live.example.zip", zipSync(tree, { level: 0 }), { skipUploads: true });
    copy.php.writeFile("/tmp/noveo-import.sql", backup.sql);
    copy.php.writeFile("/tmp/noveo-import.json", JSON.stringify({ sqlPath: "/tmp/noveo-import.sql", fromPrefix: backup.prefix ?? "wp_", toPrefix: "wp_", newUrl: copy.url, oldUrl: backup.siteUrl ?? "" }));
    const out = JSON.parse((await phpRun(copy.php, { code: IMPORT_SQL_PHP })).text.trim().split("\n").pop());
    assert.equal(out.failed, 0, JSON.stringify(out.errors));
    copy.write(Object.fromEntries(backup.code));
    const post = await page(copy, "/?p=" + (await copy.eval(`echo get_page_by_title('Hello from live', OBJECT, 'post')?->ID;`)).trim());
    assert.match(post, /Café ✓/);
    assert.match(post, /class="tweak">v1</, "the pulled plugin runs");
    assert.doesNotMatch(post, /live\.example/, "addresses point at the copy");
    // The host then restarts the site signed in as "noveo" (src/host.ts), an administrator the import makes.
    assert.ok(out.userId > 0);
    assert.equal((await copy.eval(`echo user_can(get_user_by('login', 'noveo'), 'manage_options') ? 'yes' : 'no';`)).trim(), "yes");
  });

  let backupName;
  await t.test("a push replaces one plugin's folder, after a backup", async () => {
    const write = [{ path: "shop-tweaks.php", data: strToU8("<?php\n/* Plugin Name: Shop Tweaks */\nadd_filter('the_content', fn($c) => $c . '<p class=\"tweak\">v2</p>');\n") }, { path: "inc/new.php", data: strToU8("<?php // new") }];
    const r = await api("/push", { method: "POST", body: pushBody("plugins/shop-tweaks", write, []) });
    assert.equal(r.httpStatusCode, 200, r.text);
    backupName = json(r).backup;
    // 64 random bits: unguessable even where the folder's .htaccess isn't read (nginx, and here).
    assert.match(backupName, /^shop-tweaks-\d{8}T\d{6}Z-[0-9a-f]{16}\.zip$/);
    assert.match(live.php.readFileAsText(`${CONTENT}/plugins/shop-tweaks/shop-tweaks.php`), /v2/);
    assert.ok(live.php.fileExists(`${CONTENT}/plugins/shop-tweaks/inc/new.php`));
    const post = await page(live, "/?p=" + (await live.eval(`echo get_page_by_title('Hello from live', OBJECT, 'post')?->ID;`)).trim());
    assert.match(post, /class="tweak">v2</);
    const list = json(await api("/backups"));
    assert.ok(list.some((b) => b.name === backupName), JSON.stringify(list));
    assert.ok(live.php.fileExists(`${CONTENT}/noveo-backups/.htaccess`) && live.php.fileExists(`${CONTENT}/noveo-backups/index.php`));
  });

  await t.test("a rollback puts the folder back as the backup had it", async () => {
    const r = await api("/rollback", { method: "POST", body: JSON.stringify({ backup: backupName }) });
    assert.equal(r.httpStatusCode, 200, r.text);
    assert.equal(json(r).restored, "plugins/shop-tweaks");
    assert.match(live.php.readFileAsText(`${CONTENT}/plugins/shop-tweaks/shop-tweaks.php`), /v1/);
    assert.ok(!live.php.fileExists(`${CONTENT}/plugins/shop-tweaks/inc/new.php`), "files the push added are gone");
  });

  await t.test("the plugin refuses what Noveo itself would never send", async () => {
    const raw = (folder, path) => JSON.stringify({ folder, write: [{ path, data: Buffer.from("<?php // x").toString("base64") }], remove: [] });
    for (const [folder, path] of [
      ["plugins/shop-tweaks", "../../../wp-config.php"],
      ["plugins/shop-tweaks", "/etc/passwd"],
      ["plugins/../mu-plugins", "x.php"],
      ["uploads", "x.php"],
      ["plugins/noveo-connect", "noveo-connect.php"],
    ]) {
      const r = await api("/push", { method: "POST", body: raw(folder, path) });
      assert.notEqual(r.httpStatusCode, 200, `${folder} ${path} was taken: ${r.text}`);
    }
    assert.ok(!live.php.fileExists("/wordpress/x.php") && !live.php.fileExists(`${CONTENT}/mu-plugins/x.php`));
    const bad = await api("/rollback", { method: "POST", body: JSON.stringify({ backup: "../../wp-config.php" }) });
    assert.notEqual(bad.httpStatusCode, 200);
  });

  await t.test("revoking on Tools > Noveo unlinks the browser", async () => {
    const tools = await page(live, "/wp-admin/tools.php?page=noveo-connect");
    const form = tools.match(/<form[^>]*>(?:(?!<\/form>)[\s\S])*noveo_connect_revoke(?:(?!<\/form>)[\s\S])*<\/form>/)?.[0];
    assert.ok(form, "a Revoke button");
    const fields = Object.fromEntries([...form.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const r = await live.get("/wp-admin/admin-post.php", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", referer: `${LIVE}/wp-admin/tools.php?page=noveo-connect` },
      body: new URLSearchParams(fields).toString(),
    });
    assert.equal(r.httpStatusCode, 302, r.text.slice(0, 300));
    assert.equal((await api("/info")).httpStatusCode, 401);
  });
});
