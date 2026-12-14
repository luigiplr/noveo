// Adminer (https://www.adminer.org, Apache-2.0 or GPL-2.0) on a site's SQLite database: the
// database viewer the WordPress toolbar opens at /wp-admin/noveo-database.php.
//
// phpMyAdmin can't be used: it needs a MySQL server, and the site's database is SQLite behind
// the SQLite driver's MySQL emulation. Adminer reads SQLite itself.
//
// The worker writes LOADER into the site (wp-admin/, so not into the project's wp-content) at
// every boot, and fetches Adminer from the host's assets the first time the page is asked for.
// The loader lets only a signed-in administrator of that site in, then opens the one database
// file without Adminer's login form: the WordPress sign-in is the check.

/** Where the worker keeps Adminer (memory only, never in the site's storage). */
export const ADMINER_PATH = "/internal/shared/adminer/adminer.php";
/** The loader, inside the site. */
export const LOADER_PATH = "/wordpress/wp-admin/noveo-database.php";

export const LOADER = `<?php
// Written by Noveo (apps/wp-host/src/adminer.ts): Adminer on this site's SQLite database.
require dirname(__DIR__) . '/wp-load.php';
if (!is_user_logged_in()) { auth_redirect(); }
if (!current_user_can('manage_options')) { wp_die('Only an administrator can open the database.', 403); }
if (!defined('FQDB') || !is_file(FQDB)) { wp_die('This site has no SQLite database.', 404); }
// Adminer's own CSS, scripts and logo (?file=…) go straight through; anything else names this
// site's database or is sent to it.
if (!isset($_GET['file']) && (!isset($_GET['sqlite']) || ($_GET['db'] ?? '') !== FQDB)) {
  wp_safe_redirect(admin_url('noveo-database.php?sqlite=&username=&db=' . rawurlencode(FQDB)));
  exit;
}
// Adminer calls this once its session has started. It opens a database only with a password in
// that session, and this one has none: an empty one is put there.
function adminer_object() {
  $_SESSION['pwds']['sqlite'][''][''] = '';
  return new class extends \\Adminer\\Adminer {
    function name() { return 'Database'; }
    function credentials() { return array('', '', ''); }
    function login($login, $password) { return true; }
    function databases($flush = true) { return array(FQDB); }
  };
}
require '${ADMINER_PATH}';
`;
