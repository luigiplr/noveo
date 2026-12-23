// The must-use plugin every site in the host runs (src/php-worker.ts writes it to Playground's
// shared mu-plugins). It keeps page loads from waiting on the network: in the tab, PHP's HTTP goes
// out through the browser's fetch with TLS done in WebAssembly, so each call WordPress makes while
// building a page adds seconds.
//
// - Core's version, PHP ("serve happy") and browser ("browse happy") checks: Noveo pins the
//   WordPress release and the PHP version, so their nags can't be acted on here. Skipped.
// - Plugin and theme update checks run on the Plugins, Themes and Updates screens, where someone
//   is looking for updates, instead of on whatever admin page loads first.
// - The dashboard's Events and News widget (more calls to wordpress.org) and the welcome panel
//   are left off.
// - WP-Cron runs in the worker between requests (NOVEO_CRON), not as the loopback request that
//   would come back to this same, busy PHP. DISABLE_WP_CRON is set by the host.
// - WordPress's HTTP API checks certificates against its own bundle
//   (wp-includes/certificates/ca-bundle.crt). Here every TLS connection is ended in the worker
//   with a certificate signed for this boot only, which only the host's bundle trusts:
//   /internal/shared/ca-bundle.crt, the one PHP's openssl.cafile and curl.cainfo point at.
// - The block editor puts its canvas in a frame with a blob: address, whose requests Chrome doesn't
//   give the Service Worker: the canvas's styles came back as 404s. The frame opens at the site's
//   own noveo-frame address instead (public/sw.js answers it), which writes the same HTML.
//
// Pure: scripts and tests import it as is.

export const NOVEO_MU_PLUGIN = `<?php
/* Plugin Name: Noveo (WordPress in the browser) */

add_filter('http_request_args', function ($args) {
  if (is_readable('/internal/shared/ca-bundle.crt')) $args['sslcertificates'] = '/internal/shared/ca-bundle.crt';
  return $args;
}, 99);

add_filter('pre_site_transient_update_core', function () {
  return (object) array('last_checked' => time(), 'version_checked' => $GLOBALS['wp_version'], 'updates' => array());
});

add_filter('pre_http_request', function ($pre, $args, $url) {
  if (preg_match('~^https?://api\\.wordpress\\.org/core/(version-check|serve-happy|browse-happy)/~', $url)) {
    return new WP_Error('noveo_skipped', 'Not checked in the browser.');
  }
  return $pre;
}, 10, 3);

add_action('admin_init', function () {
  remove_action('admin_init', '_maybe_update_core');
  remove_action('admin_init', '_maybe_update_plugins');
  remove_action('admin_init', '_maybe_update_themes');
}, 0); // Core still checks on load-plugins.php, load-themes.php, load-update.php and load-update-core.php.

add_action('wp_dashboard_setup', function () {
  remove_meta_box('dashboard_primary', 'dashboard', 'side');
}, 99);
add_action('admin_init', function () { remove_action('welcome_panel', 'wp_welcome_panel'); });

add_action('admin_print_scripts', function () {
  $frame = wp_json_encode(home_url('/noveo-frame#'));
  echo "<script>(function (frame) {
  var create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = function (o) {
    var url = create.call(URL, o);
    return o instanceof Blob && o.type === 'text/html' ? frame + url : url;
  };
  URL.revokeObjectURL = function (url) {
    url = String(url);
    revoke.call(URL, url.indexOf(frame) === 0 ? url.slice(frame.length) : url);
  };
})($frame);</script>";
}, 0);
`;

/** Runs the cron events that are due, as wp-cron.php would, without a loopback request. */
export const NOVEO_CRON = `<?php
define('DOING_CRON', true);
require '/wordpress/wp-load.php';
$crons = function_exists('wp_get_ready_cron_jobs') ? wp_get_ready_cron_jobs() : array();
$ran = 0;
foreach ($crons as $timestamp => $hooks) {
  foreach ($hooks as $hook => $events) {
    foreach ($events as $event) {
      if ($event['schedule']) wp_reschedule_event($timestamp, $event['schedule'], $hook, $event['args'], true);
      wp_unschedule_event($timestamp, $hook, $event['args'], true);
      do_action_ref_array($hook, $event['args']);
      $ran++;
    }
  }
}
echo $ran;
`;
