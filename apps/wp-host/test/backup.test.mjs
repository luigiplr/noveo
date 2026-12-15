// Backup reading (src/backup/read.ts) and the SQL import's PHP (src/backup/import-sql.php.ts).
//   node --test apps/wp-host/test/backup.test.mjs
//
// The PHP checks need PHP: a `php` on PATH, the @php-wasm/node package, or PHP_WASM_NODE set to
// that package's folder. Without one they are skipped.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { zipSync, strToU8 } from "fflate";
import { packTar } from "modern-tar";
import { readBackup, findContentRoot, sniffSql } from "../src/backup/read.ts";
import { IMPORT_SQL_PHP } from "../src/backup/import-sql.php.ts";

const enc = new TextEncoder();
const dec = new TextDecoder();
const text = (bytes) => dec.decode(bytes);

const DUMP = `-- MySQL dump 10.13
/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
SET NAMES utf8mb4;
DROP TABLE IF EXISTS \`wp7_options\`;
CREATE TABLE \`wp7_options\` (
  \`option_id\` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  \`option_name\` varchar(191) NOT NULL DEFAULT '',
  \`option_value\` longtext NOT NULL,
  PRIMARY KEY (\`option_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
LOCK TABLES \`wp7_options\` WRITE;
INSERT INTO \`wp7_options\` VALUES (1,'siteurl','https://old.example','yes'),(2,'home','https://old.example/','yes'),(3,'active_plugins','a:2:{i:0;s:19:\\"akismet/akismet.php\\";i:1;s:9:\\"hello.php\\";}','yes'),(4,'stylesheet','twentytwentyfour','yes');
UNLOCK TABLES;
CREATE TABLE \`wp7_posts\` (\`ID\` bigint(20) NOT NULL, PRIMARY KEY (\`ID\`));
CREATE TABLE \`wp7_users\` (\`ID\` bigint(20) NOT NULL, PRIMARY KEY (\`ID\`));
CREATE TABLE \`wp7_wc_admin_options\` (\`id\` int);
`;

// --- fixtures -------------------------------------------------------------------------------

/** A .wpress archive: per file a 4377-byte header (name 255, size 14, mtime 12, path 4096), then the bytes. */
function wpress(files) {
  const parts = [];
  const field = (s, len) => {
    const b = new Uint8Array(len);
    b.set(enc.encode(s).subarray(0, len));
    return b;
  };
  for (const [path, body] of Object.entries(files)) {
    const data = typeof body === "string" ? enc.encode(body) : body;
    const slash = path.lastIndexOf("/");
    const dir = slash < 0 ? "." : path.slice(0, slash);
    const name = path.slice(slash + 1);
    parts.push(field(name, 255), field(String(data.length), 14), field("1700000000", 12), field(dir, 4096), data);
  }
  parts.push(new Uint8Array(4377));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const pkg = (extra = {}) =>
  JSON.stringify({
    SiteURL: "https://shop.example",
    HomeURL: "https://shop.example",
    WordPress: { Version: "6.6.2" },
    Plugins: ["akismet/akismet.php"],
    Template: "twentytwentyfour",
    Stylesheet: "twentytwentyfour",
    ...extra,
  });

const ai1wmDump = "CREATE TABLE `SERVMASK_PREFIX_options` (`option_id` int);\nINSERT INTO `SERVMASK_PREFIX_options` VALUES (1,'siteurl','https://shop.example','yes');\n";

// --- readBackup -----------------------------------------------------------------------------

test("a .wpress archive splits into code, uploads and its dump", async () => {
  const data = wpress({
    "package.json": pkg(),
    "database.sql": ai1wmDump,
    "plugins/akismet/akismet.php": "<?php // akismet",
    "themes/twentytwentyfour/style.css": "/* theme */",
    "uploads/2024/01/photo.jpg": new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]),
    "object-cache.php": "<?php // redis",
    "index.php": "<?php // Silence is golden.",
    "cache/page.html": "<html>",
  });
  const b = await readBackup("site.wpress", data);
  assert.equal(b.format, "wpress");
  assert.deepEqual([...b.code.keys()].sort(), ["index.php", "plugins/akismet/akismet.php", "themes/twentytwentyfour/style.css"]);
  assert.equal(text(b.code.get("plugins/akismet/akismet.php")), "<?php // akismet");
  assert.deepEqual([...b.uploads.keys()], ["uploads/2024/01/photo.jpg"]);
  assert.equal(b.uploads.get("uploads/2024/01/photo.jpg").buffer, data.buffer, "entries are views of the input");
  assert.equal(text(b.sql), ai1wmDump);
  assert.equal(b.prefix, "SERVMASK_PREFIX_");
  assert.equal(b.siteUrl, "https://shop.example");
  assert.equal(b.wpVersion, "6.6.2");
  assert.deepEqual(b.activePlugins, ["akismet/akismet.php"]);
  assert.equal(b.theme, "twentytwentyfour");
  assert.deepEqual(b.dropped, ["object-cache.php"]);
  assert.equal(b.skippedUploads, 0);

  const skipped = await readBackup("site.wpress", data, { skipUploads: true });
  assert.equal(skipped.uploads.size, 0);
  assert.equal(skipped.skippedUploads, 5);
});

test("an encrypted or compressed .wpress says so", async () => {
  await assert.rejects(readBackup("a.wpress", wpress({ "package.json": pkg({ Encrypted: true }), "database.sql": "x" })), /encrypted.*without a password/);
  await assert.rejects(
    readBackup("a.wpress", wpress({ "package.json": pkg({ Compression: { Enabled: true, Type: "gzip" } }), "database.sql": "x" })),
    /compressed/,
  );
  const cut = wpress({ "package.json": pkg(), "database.sql": ai1wmDump });
  await assert.rejects(readBackup("a.wpress", cut.subarray(0, 4377 + 20)), /damaged/);
});

test("a zip of a whole WordPress folder finds wp-content, the dump and the prefix", async () => {
  const zip = zipSync({
    "site/wp-config.php": strToU8("<?php\n$table_prefix = 'wp7_';\ndefine( 'WP_HOME', 'https://old.example' );\n"),
    "site/wp-includes/version.php": strToU8("<?php\n$wp_version = '6.5.5';\n"),
    "site/wp-includes/functions.php": strToU8("<?php"),
    "site/wp-admin/index.php": strToU8("<?php"),
    "site/index.php": strToU8("<?php"),
    "site/wp-content/plugins/hello.php": strToU8("<?php // hello"),
    "site/wp-content/themes/t/style.css": strToU8("/* t */"),
    "site/wp-content/mu-plugins/load.php": strToU8("<?php"),
    "site/wp-content/uploads/2024/a.png": new Uint8Array(10),
    "site/wp-content/cache/x.html": strToU8("x"),
    "site/wp-content/plugins/foo/node_modules/x.js": strToU8("x"),
    "site/wp-content/plugins/foo/node_modules/php-package/src/Example.php": strToU8("<?php // Composer runtime"),
    "site/wp-content/plugins/foo/install.sql": strToU8("CREATE TABLE x (y int);"),
    "site/wp-content/.DS_Store": new Uint8Array(4),
    "__MACOSX/site/._wp-config.php": new Uint8Array(4),
    "backup/database.sql": strToU8(DUMP),
  });
  const b = await readBackup("site.zip", zip);
  assert.equal(b.format, "zip");
  assert.deepEqual([...b.code.keys()].sort(), ["mu-plugins/load.php", "plugins/foo/install.sql", "plugins/foo/node_modules/php-package/src/Example.php", "plugins/hello.php", "themes/t/style.css"]);
  assert.deepEqual([...b.uploads.keys()], ["uploads/2024/a.png"]);
  assert.equal(text(b.sql), DUMP);
  assert.equal(b.prefix, "wp7_");
  assert.equal(b.wpVersion, "6.5.5");
  assert.equal(b.siteUrl, "https://old.example");
  assert.equal(b.homeUrl, "https://old.example/");
  assert.deepEqual(b.activePlugins, ["akismet/akismet.php", "hello.php"]);

  const skipped = await readBackup("site.zip", zip, { skipUploads: true });
  assert.equal(skipped.uploads.size, 0);
  assert.equal(skipped.skippedUploads, 10);
});

test("a zip Blob is read in slices, never as one giant ArrayBuffer", async () => {
  const zip = zipSync({
    "wp-content/plugins/a/a.php": strToU8("<?php // a"),
    "wp-content/uploads/a.bin": new Uint8Array(12),
    "wp-content/mysql.sql": strToU8(DUMP),
  });
  const blob = new Blob([zip]);
  blob.arrayBuffer = () => { throw new Error("the whole Blob must not be read"); };
  const b = await readBackup("site.zip", blob, { skipUploads: true });
  assert.equal(text(b.code.get("plugins/a/a.php")), "<?php // a");
  assert.equal(text(b.sql), DUMP);
  assert.equal(b.uploads.size, 0);
  assert.equal(b.skippedUploads, 12);
});

test("a managed host's own mu-plugins and server drop-ins are left out, each named once", async () => {
  const zip = zipSync({
    "wp-content/mu-plugins/mu-plugin.php": strToU8("<?php // WP Engine System"),
    "wp-content/mu-plugins/wpengine-common/plugin.php": strToU8("<?php"),
    "wp-content/mu-plugins/wpengine-common/css/a.css": strToU8(""),
    "wp-content/mu-plugins/wpe-cache-plugin.php": strToU8("<?php"),
    "wp-content/mu-plugins/wpe-cache-plugin/x.php": strToU8("<?php"),
    "wp-content/mu-plugins/kinsta-mu-plugins.php": strToU8("<?php"),
    "wp-content/mu-plugins/site-tweaks.php": strToU8("<?php"),
    "wp-content/mu-plugins/my-wpe-notes/n.php": strToU8("<?php"),
    "wp-content/object-cache.php": strToU8("<?php"),
    "wp-content/plugins/wpe-like-name/p.php": strToU8("<?php"),
    "database.sql": strToU8(DUMP),
  });
  const b = await readBackup("site.zip", zip);
  assert.deepEqual([...b.code.keys()].sort(), ["mu-plugins/my-wpe-notes/n.php", "mu-plugins/site-tweaks.php", "plugins/wpe-like-name/p.php"]);
  assert.deepEqual([...b.dropped].sort(), [
    "mu-plugins/kinsta-mu-plugins.php",
    "mu-plugins/mu-plugin.php",
    "mu-plugins/wpe-cache-plugin",
    "mu-plugins/wpe-cache-plugin.php",
    "mu-plugins/wpengine-common",
    "object-cache.php",
  ]);
});

test("a zip of wp-content itself, and a Playground export with its SQLite database", async () => {
  const bare = zipSync({ "plugins/a/a.php": strToU8("<?php"), "themes/t/style.css": strToU8(""), "dump.sql.gz": gzipSync(DUMP) });
  const b = await readBackup("wp-content.zip", bare);
  assert.deepEqual([...b.code.keys()].sort(), ["plugins/a/a.php", "themes/t/style.css"]);
  assert.equal(text(b.sql), DUMP);

  const playground = zipSync({
    "wp-content/plugins/a/a.php": strToU8("<?php"),
    "wp-content/database/.ht.sqlite": strToU8("SQLite format 3\0"),
    "wp-content/database/.htaccess": strToU8("deny from all"),
    "wp-content/db.php": strToU8("<?php // sqlite drop-in"),
  });
  const p = await readBackup("export.zip", playground);
  assert.deepEqual([...p.code.keys()], ["plugins/a/a.php"]);
  assert.equal(text(p.sqlite), "SQLite format 3\0");
  assert.equal(p.sql, null);
  assert.deepEqual(p.dropped, ["db.php"]);

  await assert.rejects(readBackup("x.zip", zipSync({ "notes.txt": strToU8("hi") })), /No WordPress site/);
});

test("a .sql and a .sql.gz", async () => {
  const plain = await readBackup("db.sql", enc.encode(DUMP));
  assert.equal(plain.format, "sql");
  assert.equal(plain.prefix, "wp7_");
  assert.equal(plain.code.size, 0);
  const gz = await readBackup("db.sql.gz", gzipSync(DUMP));
  assert.equal(gz.format, "sql");
  assert.equal(text(gz.sql), DUMP);
  assert.equal(gz.prefix, "wp7_");
  await assert.rejects(readBackup("photo.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), /can't read this file/);
});

test("a .tar.gz follows the zip rules", async () => {
  const file = (name, body) => {
    const data = typeof body === "string" ? enc.encode(body) : body;
    return { header: { name, size: data.length, type: "file" }, body: data };
  };
  const tar = await packTar([
    file("public_html/wp-config.php", "<?php $table_prefix = 'abc_';"),
    file("public_html/wp-content/plugins/p/p.php", "<?php // p"),
    file("public_html/wp-content/uploads/a.bin", new Uint8Array(7)),
    file("public_html/wp-content/upgrade/x.zip", "x"),
    file("public_html/wp-admin/admin.php", "<?php"),
    file("db.sql", DUMP),
  ]);
  const b = await readBackup("site.tar.gz", gzipSync(tar));
  assert.equal(b.format, "tar");
  assert.deepEqual([...b.code.keys()], ["plugins/p/p.php"]);
  assert.deepEqual([...b.uploads.keys()], ["uploads/a.bin"]);
  assert.equal(b.prefix, "wp7_", "the dump's own prefix wins over wp-config.php");
  assert.equal(text(b.sql), DUMP);

  const skipped = await readBackup("site.tgz", gzipSync(tar), { skipUploads: true });
  assert.equal(skipped.uploads.size, 0);
  assert.equal(skipped.skippedUploads, 7);
  const plainTar = await readBackup("site.tar", tar);
  assert.equal(plainTar.code.size, 1);
});

test("findContentRoot and sniffSql", () => {
  assert.equal(findContentRoot(["a/b/wp-content/plugins/x/y.php", "a/wp-content/themes/t/s.css"]), "a/wp-content/");
  assert.equal(findContentRoot(["backup/plugins/x/y.php", "backup/themes/t/s.css"]), "backup/");
  assert.equal(findContentRoot(["readme.txt"]), null);
  assert.equal(sniffSql(enc.encode(DUMP)).prefix, "wp7_", "the prefix with core tables, not wp7_wc_admin_");
});

// --- PHP ------------------------------------------------------------------------------------

async function phpRunner() {
  if (spawnSync("php", ["-v"]).status === 0) {
    return async (code) => {
      const dir = mkdtempSync(join(tmpdir(), "noveo-php-"));
      try {
        writeFileSync(join(dir, "t.php"), code);
        const lint = spawnSync("php", ["-l", join(dir, "t.php")], { encoding: "utf8" });
        assert.equal(lint.status, 0, lint.stdout + lint.stderr);
        return spawnSync("php", [join(dir, "t.php")], { encoding: "utf8" }).stdout;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
  }
  let node;
  let universal;
  try {
    const dir = process.env.PHP_WASM_NODE;
    node = await import(dir ? pathToFileURL(join(dir, "index.js")).href : "@php-wasm/node");
    universal = await import(dir ? pathToFileURL(join(dir, "../universal/index.js")).href : "@php-wasm/universal");
  } catch {
    return null;
  }
  const php = new universal.PHP(await node.loadNodeRuntime("8.3", { emscriptenOptions: { processId: 1 } }));
  after(() => php.exit());
  return async (code) => {
    const r = await php.run({ code });
    assert.equal(r.errors, "", r.errors);
    return r.text;
  };
}

const runPhp = await phpRunner();

/** The script without WordPress: its functions only, and a stand-in for is_serialized(). */
const library = IMPORT_SQL_PHP.replace(
  "require '/wordpress/wp-load.php';",
  "define('NOVEO_IMPORT_LIBRARY_ONLY', true);\nfunction is_serialized($d) { return is_string($d) && (bool) preg_match('/^(?:[adObis]:|N;)/', $d); }",
);

test("the PHP splits a dump into statements and renames the prefix", { skip: !runPhp && "no PHP here" }, async () => {
  assert.ok(IMPORT_SQL_PHP.startsWith("<?php\nrequire '/wordpress/wp-load.php';"));
  const dump = `-- comment line
/*!40101 SET NAMES utf8 */;
# hash comment
SET FOREIGN_KEY_CHECKS=0;
CREATE TABLE \`old_posts\` (
  \`ID\` int, -- trailing comment
  \`c\` text /* block */
) /*!50100 PARTITION BY HASH(ID) */;
INSERT INTO \`old_posts\` VALUES (1,'it''s; fine -- not a comment'),(2,'back\\\\slash \\'q\\' ; /* no */'),(3,"dq ; \\" x");
INSERT INTO \`old_posts\` VALUES (4,'multi
line; value');
DELIMITER ;;
CREATE TRIGGER t BEFORE INSERT ON old_posts FOR EACH ROW BEGIN SET NEW.c = 'a'; END ;;
DELIMITER ;
LOCK TABLES \`old_posts\` WRITE;
UNLOCK TABLES;
INSERT INTO other_table VALUES (5);
ALTER TABLE \`old_posts\` ADD PRIMARY KEY (\`ID\`)`;
  const out = await runPhp(`${library}
$fh = fopen('php://memory', 'w+'); fwrite($fh, ${JSON.stringify(dump).replace(/\$/g, "\\$")}); rewind($fh);
$imp = new Noveo_Importer('old_', 'wp_');
$out = array();
noveo_split_sql($fh, function ($s) use ($imp, &$out) { $r = $imp->rewrite($s); if ($r !== null) $out[] = $r; });
echo json_encode($out);`);
  const stmts = JSON.parse(out);
  assert.equal(stmts.length, 5, out);
  assert.match(stmts[0], /^CREATE TABLE `wp_posts` \(/);
  assert.doesNotMatch(stmts[0], /trailing comment|block|PARTITION/);
  assert.equal(stmts[1], "INSERT INTO `wp_posts` VALUES (1,'it''s; fine -- not a comment'),(2,'back\\\\slash \\'q\\' ; /* no */'),(3,\"dq ; \\\" x\")");
  assert.equal(stmts[2], "INSERT INTO `wp_posts` VALUES (4,'multi\nline; value')");
  assert.equal(stmts[3], "INSERT INTO other_table VALUES (5)");
  assert.equal(stmts[4], "ALTER TABLE `wp_posts` ADD PRIMARY KEY (`ID`)");
});

test("the PHP drops _binary and other charset introducers, never inside a string", { skip: !runPhp && "no PHP here" }, async () => {
  const cases = [
    [String.raw`INSERT INTO t VALUES (_binary '\0%09}',1),(_utf8mb4'x',2),(_binary 0x00ff,3)`, String.raw`INSERT INTO t VALUES ('\0%09}',1),('x',2),(0x00ff,3)`],
    [String.raw`INSERT INTO t VALUES ('say _binary ''x''',1),("_latin1 'y'",2)`, null],
    [String.raw`INSERT INTO t VALUES ('it\'s _binary \'z\'',1)`, null],
    ["INSERT INTO t VALUES ('plain',1)", null],
  ];
  const input = Buffer.from(JSON.stringify(cases.map(([sql]) => sql))).toString("base64");
  const out = await runPhp(`${library}
echo json_encode(array_map('noveo_strip_introducers', json_decode(base64_decode('${input}'))));`);
  assert.deepEqual(JSON.parse(out), cases.map(([sql, want]) => want ?? sql));
});

test("the PHP replaces addresses inside serialized data", { skip: !runPhp && "no PHP here" }, async () => {
  const out = await runPhp(`${library}
$map = noveo_url_map(array('https://old.example'), 'http://localhost:5280/scope/');
$values = array(
  'see https://old.example/a and http://old.example/b and //old.example/c',
  serialize(array('url' => 'https://old.example/x', 'n' => 3, 'nested' => serialize('https://old.example'))),
  '{"u":"https:\\/\\/old.example\\/p"}',
  serialize(array('o' => new ArrayObject(array('https://old.example')))),
  'a:1:{s:3:"bad";s:99:"broken',
);
echo json_encode(array_map(function ($v) use ($map) { return noveo_replace_value($v, $map); }, $values), JSON_UNESCAPED_SLASHES);`);
  const [plain, ser, json, obj, broken] = JSON.parse(out);
  assert.equal(plain, "see http://localhost:5280/scope/a and http://localhost:5280/scope/b and //localhost:5280/scope/c");
  assert.match(ser, /s:29:"http:\/\/localhost:5280\/scope\/x"/);
  assert.match(ser, /s:35:"s:27:"http:\/\/localhost:5280\/scope";"/);
  assert.equal(json, '{"u":"http:\\/\\/localhost:5280\\/scope\\/p"}');
  assert.match(obj, /https:\/\/old\.example/, "objects stay as they were");
  assert.equal(broken, 'a:1:{s:3:"bad";s:99:"broken');
});
