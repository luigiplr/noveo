<?php
/**
 * Plugin Name:       Noveo Connect
 * Plugin URI:        https://noveo.dev
 * Description:       Lets Noveo, running in your browser, copy this site and send back the plugins and themes you change there.
 * Version:           1.0.1
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Noveo
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       noveo-connect
 *
 * How it works
 *
 * Noveo runs entirely in the visitor's browser. This plugin gives that browser a REST API
 * (namespace noveo/v1) to download a copy of the site and to replace one plugin's or theme's
 * folder. Nothing goes through a Noveo server.
 *
 * Pairing never puts a secret in a URL. Noveo's page is cross-origin isolated, so a popup it
 * opens has no `window.opener` to post back to. Instead it works like OAuth with PKCE:
 *   1. Noveo keeps a random secret and opens Tools > Noveo with only its SHA-256 (`challenge`),
 *      its origin and a `nonce` (its state).
 *   2. An administrator chooses Allow. The plugin keeps a one-time code for ten minutes and
 *      sends the popup to Noveo's own callback page (`<origin>/oauth/callback?state=&code=`),
 *      which hands the code to the Noveo tab in the same browser.
 *   3. Noveo posts the code and its secret to /claim. Only then is the token made: it goes back
 *      once in that reply, and the site keeps just its SHA-256.
 * A link someone else crafted gets them nothing: the code goes to Noveo in the
 * administrator's browser, and the token needs the secret too.
 */

defined( 'ABSPATH' ) || exit;

const NOVEO_CONNECT_OPTION  = 'noveo_connect_links';
const NOVEO_CONNECT_ORIGINS = array(
	'https://noveo.dev',
	'https://www.noveo.dev',
	'https://noveo.localhost',
	'http://localhost:5173',
	'http://127.0.0.1:5173',
);
/** Top-level wp-content folders an export leaves out. */
const NOVEO_CONNECT_SKIP      = array( 'cache', 'upgrade', 'noveo-backups', 'database' );
/** A backup's name. 16 hex digits (8 in 1.0.0's) keep it unguessable where .htaccess isn't read (nginx). */
const NOVEO_CONNECT_BACKUP_RE = '/^[A-Za-z0-9][A-Za-z0-9._-]*-\d{8}T\d{6}Z-(?:[0-9a-f]{8}){1,2}\.zip$/';
const NOVEO_CONNECT_HEX64     = '/^[0-9a-f]{64}$/';

// --- Linked browsers --------------------------------------------------------------------

function noveo_connect_origin_allowed( $origin ) {
	return is_string( $origin ) && in_array( $origin, NOVEO_CONNECT_ORIGINS, true );
}

/** @return array<string, array{hash: string, label: string, user: int, origin: string, created: int}> */
function noveo_connect_links() {
	$links = get_option( NOVEO_CONNECT_OPTION, array() );
	return is_array( $links ) ? $links : array();
}

/** Makes a token for `$user_id`, keeps only its hash, and returns the token itself. */
function noveo_connect_create_link( $user_id, $origin ) {
	$token = bin2hex( random_bytes( 32 ) );
	$links = noveo_connect_links();

	$links[ bin2hex( random_bytes( 6 ) ) ] = array(
		'hash'    => hash( 'sha256', $token ),
		/* translators: %s: the date the browser was linked. */
		'label'   => sprintf( __( 'Noveo · %s', 'noveo-connect' ), wp_date( get_option( 'date_format' ) ) ),
		'user'    => (int) $user_id,
		'origin'  => (string) $origin,
		'created' => time(),
	);
	update_option( NOVEO_CONNECT_OPTION, $links, false );
	return $token;
}

function noveo_connect_request_token( WP_REST_Request $request ) {
	$token = $request->get_header( 'X-Noveo-Token' );
	if ( ! $token ) {
		$auth = $request->get_header( 'Authorization' );
		if ( is_string( $auth ) && preg_match( '/^Bearer\s+(\S+)$/i', $auth, $m ) ) {
			$token = $m[1];
		}
	}
	return is_string( $token ) && preg_match( NOVEO_CONNECT_HEX64, $token ) ? $token : '';
}

/** Every token-guarded route's permission check: a known token, acting as the person who linked it. */
function noveo_connect_authorize( WP_REST_Request $request ) {
	$token = noveo_connect_request_token( $request );
	if ( '' === $token ) {
		return new WP_Error( 'noveo_unauthorized', __( 'Noveo Connect needs a token.', 'noveo-connect' ), array( 'status' => 401 ) );
	}
	$hash = hash( 'sha256', $token );
	foreach ( noveo_connect_links() as $link ) {
		if ( ! is_array( $link ) || ! isset( $link['hash'] ) || ! hash_equals( (string) $link['hash'], $hash ) ) {
			continue;
		}
		$user = get_userdata( (int) $link['user'] );
		if ( ! $user ) {
			break;
		}
		wp_set_current_user( $user->ID );
		if ( ! current_user_can( 'manage_options' ) ) {
			return new WP_Error( 'noveo_forbidden', __( 'The person who linked Noveo can no longer manage this site.', 'noveo-connect' ), array( 'status' => 403 ) );
		}
		return true;
	}
	return new WP_Error( 'noveo_unauthorized', __( 'This browser is not linked to this site.', 'noveo-connect' ), array( 'status' => 401 ) );
}

// --- CORS -------------------------------------------------------------------------------

/** CORS for Noveo's origins only, without credentials. Replaces what WordPress core sent. */
function noveo_connect_send_cors() {
	if ( headers_sent() ) {
		return;
	}
	header_remove( 'Access-Control-Allow-Origin' );
	header_remove( 'Access-Control-Allow-Credentials' );
	$origin = get_http_origin();
	if ( ! noveo_connect_origin_allowed( $origin ) ) {
		return;
	}
	header( 'Access-Control-Allow-Origin: ' . $origin );
	header( 'Access-Control-Allow-Methods: GET, POST, OPTIONS' );
	header( 'Access-Control-Allow-Headers: X-Noveo-Token, Authorization, Content-Type' );
	header( 'Access-Control-Max-Age: 600' );
	header( 'Vary: Origin', false );
}

add_filter(
	'rest_pre_serve_request',
	function ( $served, $result, $request ) {
		if ( $request instanceof WP_REST_Request && 0 === strpos( $request->get_route(), '/noveo/v1' ) ) {
			noveo_connect_send_cors();
		}
		return $served;
	},
	20,
	3
);

// --- Routes -----------------------------------------------------------------------------

add_action(
	'rest_api_init',
	function () {
		$auth = 'noveo_connect_authorize';
		$routes = array(
			'/info'         => array( 'GET', 'noveo_connect_info', $auth ),
			'/export/files' => array( 'GET', 'noveo_connect_export_files', $auth ),
			'/export/db'    => array( 'GET', 'noveo_connect_export_db', $auth ),
			'/push'         => array( 'POST', 'noveo_connect_push', $auth ),
			'/rollback'     => array( 'POST', 'noveo_connect_rollback', $auth ),
			'/backups'      => array( 'GET', 'noveo_connect_backups', $auth ),
			// Redeems a pairing code; the secret behind the code's challenge is the check.
			'/claim'        => array( 'POST', 'noveo_connect_claim', '__return_true' ),
		);
		foreach ( $routes as $route => $r ) {
			register_rest_route(
				'noveo/v1',
				$route,
				array(
					'methods'             => $r[0],
					'callback'            => $r[1],
					'permission_callback' => $r[2],
				)
			);
		}
	}
);

function noveo_connect_long_running() {
	if ( function_exists( 'set_time_limit' ) ) {
		@set_time_limit( 0 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors -- some hosts disable it.
	}
}

function noveo_connect_info() {
	global $wpdb;
	if ( ! function_exists( 'get_plugins' ) ) {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
	}
	$plugins = array();
	foreach ( get_plugins() as $file => $data ) {
		$plugins[] = array(
			'file'    => $file,
			'name'    => $data['Name'],
			'version' => $data['Version'],
			'active'  => is_plugin_active( $file ),
		);
	}
	$db = $wpdb->get_var(
		$wpdb->prepare(
			'SELECT SUM(data_length + index_length) FROM information_schema.TABLES WHERE table_schema = %s AND table_name LIKE %s',
			DB_NAME,
			$wpdb->esc_like( $wpdb->prefix ) . '%'
		)
	);
	$uploads = wp_get_upload_dir();
	$bytes   = 0;
	foreach ( noveo_connect_files( $uploads['basedir'] ) as $path ) {
		$bytes += (int) @filesize( $path );
	}
	return array(
		'wp'      => get_bloginfo( 'version' ),
		'php'     => PHP_VERSION,
		'site'    => home_url(),
		'theme'   => get_stylesheet(),
		'plugins' => $plugins,
		'sizes'   => array(
			'uploads' => $bytes,
			'db'      => (int) $db,
		),
	);
}

function noveo_connect_export_files( WP_REST_Request $request ) {
	noveo_connect_long_running();
	$root = noveo_connect_content_dir();
	$skip = NOVEO_CONNECT_SKIP;
	if ( '1' !== (string) $request->get_param( 'uploads' ) ) {
		$skip[] = 'uploads';
	}
	// List first, then make the temp file: it may land in wp-content itself.
	$files = noveo_connect_files( $root, $skip );
	require_once ABSPATH . 'wp-admin/includes/file.php'; // wp_tempnam(), which REST requests don't load.
	$zip = wp_tempnam( 'noveo-export.zip' );
	register_shutdown_function( 'noveo_connect_unlink', $zip );
	$made = noveo_connect_zip( $root, $files, $zip );
	if ( is_wp_error( $made ) ) {
		return $made;
	}
	noveo_connect_stream_start( 'application/zip', 'wp-content.zip' );
	header( 'Content-Length: ' . filesize( $zip ) );
	readfile( $zip );
	exit;
}

function noveo_connect_export_db() {
	global $wpdb;
	noveo_connect_long_running();
	$tables = array();
	foreach ( (array) $wpdb->get_results( $wpdb->prepare( 'SHOW FULL TABLES LIKE %s', $wpdb->esc_like( $wpdb->prefix ) . '%' ), ARRAY_N ) as $row ) {
		if ( isset( $row[1] ) && 'BASE TABLE' === $row[1] ) {
			$tables[] = $row[0];
		}
	}

	noveo_connect_stream_start( 'text/plain; charset=utf-8', 'database.sql' );
	echo "-- Noveo Connect database export\n";
	echo '-- prefix: ' . $wpdb->prefix . "\n";
	echo '-- siteurl: ' . get_option( 'siteurl' ) . "\n";
	echo '-- home: ' . get_option( 'home' ) . "\n";
	echo '-- generated: ' . gmdate( 'c' ) . "\n\n";
	echo "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n";

	$batch = 500;
	foreach ( $tables as $table ) {
		$quoted = '`' . str_replace( '`', '``', $table ) . '`';
		$create = $wpdb->get_row( "SHOW CREATE TABLE $quoted", ARRAY_N ); // phpcs:ignore WordPress.DB.PreparedSQL -- the name is quoted.
		if ( ! $create ) {
			continue;
		}
		echo "DROP TABLE IF EXISTS $quoted;\n" . $create[1] . ";\n\n";
		for ( $offset = 0; ; $offset += $batch ) {
			$rows = $wpdb->get_results( "SELECT * FROM $quoted LIMIT $offset, $batch", ARRAY_N ); // phpcs:ignore WordPress.DB.PreparedSQL -- integers and a quoted name.
			if ( ! $rows ) {
				break;
			}
			$values = array();
			foreach ( $rows as $row ) {
				$values[] = '(' . implode( ',', array_map( 'noveo_connect_sql_value', $row ) ) . ')';
			}
			echo "INSERT INTO $quoted VALUES\n" . implode( ",\n", $values ) . ";\n";
			flush();
			if ( count( $rows ) < $batch ) {
				break;
			}
		}
		echo "\n";
	}
	echo "SET FOREIGN_KEY_CHECKS = 1;\n";
	exit;
}

/** A value for an INSERT, escaped the way mysqli_real_escape_string does for a utf8mb4 connection. */
function noveo_connect_sql_value( $value ) {
	if ( null === $value ) {
		return 'NULL';
	}
	return "'" . strtr(
		(string) $value,
		array(
			'\\'   => '\\\\',
			"\0"   => '\\0',
			"\n"   => '\\n',
			"\r"   => '\\r',
			"'"    => "\\'",
			'"'    => '\\"',
			"\x1a" => '\\Z',
		)
	) . "'";
}

function noveo_connect_push( WP_REST_Request $request ) {
	noveo_connect_long_running();
	$body   = $request->get_json_params();
	$folder = noveo_connect_folder( isset( $body['folder'] ) ? $body['folder'] : null );
	if ( is_wp_error( $folder ) ) {
		return $folder;
	}
	$write  = isset( $body['write'] ) ? $body['write'] : array();
	$remove = isset( $body['remove'] ) ? $body['remove'] : array();
	if ( ! is_array( $write ) || ! is_array( $remove ) ) {
		return noveo_connect_bad( __( 'write and remove must be lists.', 'noveo-connect' ) );
	}

	// Check everything before touching anything.
	$files = array();
	foreach ( $write as $item ) {
		$path = is_array( $item ) && isset( $item['path'] ) ? noveo_connect_clean_path( $item['path'] ) : false;
		$data = is_array( $item ) && isset( $item['data'] ) && is_string( $item['data'] ) ? base64_decode( $item['data'], true ) : false;
		if ( false === $path || false === $data ) {
			return noveo_connect_bad( __( 'Each file needs a safe relative path and base64 data.', 'noveo-connect' ) );
		}
		$files[ $path ] = $data;
	}
	$gone = array();
	foreach ( $remove as $item ) {
		$path = noveo_connect_clean_path( $item );
		if ( false === $path ) {
			return noveo_connect_bad( __( 'Each removed path must be safe and relative.', 'noveo-connect' ) );
		}
		$gone[] = $path;
	}

	$backup = noveo_connect_backup( $folder );
	if ( is_wp_error( $backup ) ) {
		return $backup;
	}
	$base = noveo_connect_content_dir() . '/' . $folder;
	if ( ! wp_mkdir_p( $base ) ) {
		return noveo_connect_fail( __( 'Could not create the folder.', 'noveo-connect' ), $backup );
	}
	foreach ( $gone as $path ) {
		$done = noveo_connect_remove( $base, $path );
		if ( is_wp_error( $done ) ) {
			return noveo_connect_fail( $done->get_error_message(), $backup );
		}
	}
	foreach ( $files as $path => $data ) {
		$done = noveo_connect_put( $base, $path, $data );
		if ( is_wp_error( $done ) ) {
			return noveo_connect_fail( $done->get_error_message(), $backup );
		}
	}
	return array(
		'backup'  => $backup,
		'written' => count( $files ),
		'removed' => count( $gone ),
	);
}

function noveo_connect_rollback( WP_REST_Request $request ) {
	noveo_connect_long_running();
	$name = $request->get_param( 'backup' );
	if ( ! is_string( $name ) || ! preg_match( NOVEO_CONNECT_BACKUP_RE, $name ) ) {
		return noveo_connect_bad( __( 'Unknown backup.', 'noveo-connect' ) );
	}
	$dir = noveo_connect_backup_dir();
	if ( is_wp_error( $dir ) ) {
		return $dir;
	}
	$zip = $dir . '/' . $name;
	if ( ! is_file( $zip ) ) {
		return new WP_Error( 'noveo_not_found', __( 'That backup is gone.', 'noveo-connect' ), array( 'status' => 404 ) );
	}
	$entries = noveo_connect_read_zip( $zip );
	if ( is_wp_error( $entries ) ) {
		return $entries;
	}

	// Every entry must sit in one plugins/<slug> or themes/<slug> folder.
	$folder = null;
	foreach ( array_keys( $entries ) as $entry ) {
		$parts = explode( '/', $entry, 3 );
		$here  = count( $parts ) === 3 ? noveo_connect_folder( $parts[0] . '/' . $parts[1] ) : null;
		if ( ! is_string( $here ) || ( null !== $folder && $here !== $folder ) || false === noveo_connect_clean_path( $parts[2] ) ) {
			return noveo_connect_bad( __( 'This backup holds files outside one plugin or theme.', 'noveo-connect' ) );
		}
		$folder = $here;
	}
	if ( null === $folder ) {
		return noveo_connect_bad( __( 'This backup is empty.', 'noveo-connect' ) );
	}

	$before = noveo_connect_backup( $folder );
	if ( is_wp_error( $before ) ) {
		return $before;
	}
	$base = noveo_connect_content_dir() . '/' . $folder;
	noveo_connect_rmtree( $base );
	if ( ! wp_mkdir_p( $base ) ) {
		return noveo_connect_fail( __( 'Could not create the folder.', 'noveo-connect' ), $before );
	}
	$skip = strlen( $folder ) + 1;
	foreach ( $entries as $entry => $data ) {
		$done = noveo_connect_put( $base, substr( $entry, $skip ), $data );
		if ( is_wp_error( $done ) ) {
			return noveo_connect_fail( $done->get_error_message(), $before );
		}
	}
	return array(
		'restored' => $folder,
		'backup'   => $before,
	);
}

function noveo_connect_backups() {
	$dir = noveo_connect_backup_dir();
	if ( is_wp_error( $dir ) ) {
		return $dir;
	}
	$list = array();
	foreach ( (array) scandir( $dir ) as $name ) {
		if ( is_string( $name ) && preg_match( NOVEO_CONNECT_BACKUP_RE, $name ) && is_file( "$dir/$name" ) ) {
			$list[] = array(
				'name'    => $name,
				'size'    => (int) filesize( "$dir/$name" ),
				'created' => gmdate( 'c', (int) filemtime( "$dir/$name" ) ),
			);
		}
	}
	usort(
		$list,
		function ( $a, $b ) {
			return strcmp( $b['created'], $a['created'] );
		}
	);
	return $list;
}

function noveo_connect_claim( WP_REST_Request $request ) {
	$code   = $request->get_param( 'code' );
	$secret = $request->get_param( 'secret' );
	if ( ! is_string( $code ) || ! is_string( $secret ) || ! preg_match( NOVEO_CONNECT_HEX64, $code ) || ! preg_match( NOVEO_CONNECT_HEX64, $secret ) ) {
		return noveo_connect_bad( __( 'A code and a secret are needed.', 'noveo-connect' ) );
	}
	$key     = 'noveo_connect_code_' . hash( 'sha256', $code );
	$pending = get_transient( $key );
	delete_transient( $key ); // One try per code.
	if ( ! is_array( $pending ) || ! isset( $pending['challenge'], $pending['user'], $pending['origin'] ) || ! hash_equals( (string) $pending['challenge'], hash( 'sha256', $secret ) ) ) {
		return new WP_Error( 'noveo_bad_claim', __( 'This approval expired or was already used.', 'noveo-connect' ), array( 'status' => 403 ) );
	}
	$user = get_userdata( (int) $pending['user'] );
	if ( ! $user || ! user_can( $user, 'manage_options' ) ) {
		return new WP_Error( 'noveo_forbidden', __( 'Only an administrator can link Noveo.', 'noveo-connect' ), array( 'status' => 403 ) );
	}
	return array(
		'token' => noveo_connect_create_link( $user->ID, $pending['origin'] ),
		'site'  => home_url(),
		'wp'    => get_bloginfo( 'version' ),
		'php'   => PHP_VERSION,
	);
}

// --- Files ------------------------------------------------------------------------------

function noveo_connect_content_dir() {
	return untrailingslashit( wp_normalize_path( WP_CONTENT_DIR ) );
}

function noveo_connect_bad( $message ) {
	return new WP_Error( 'noveo_bad_request', $message, array( 'status' => 400 ) );
}

/** A failure after a backup was made: the reply names it so Noveo can roll back. */
function noveo_connect_fail( $message, $backup ) {
	return new WP_Error(
		'noveo_failed',
		$message,
		array(
			'status' => 500,
			'backup' => $backup,
		)
	);
}

function noveo_connect_unlink( $path ) {
	if ( is_string( $path ) && is_file( $path ) ) {
		@unlink( $path );
	}
}

/** "plugins/<slug>" or "themes/<slug>", never this plugin's own folder; a WP_Error otherwise. */
function noveo_connect_folder( $folder ) {
	if ( ! is_string( $folder ) || ! preg_match( '#^(plugins|themes)/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$#', $folder ) ) {
		return noveo_connect_bad( __( 'The folder must be plugins/<name> or themes/<name>.', 'noveo-connect' ) );
	}
	if ( 'plugins/' . dirname( plugin_basename( __FILE__ ) ) === $folder ) {
		return noveo_connect_bad( __( 'Noveo Connect does not change itself.', 'noveo-connect' ) );
	}
	return $folder;
}

/** A path relative to a folder, with no way out of it; false when it is not one. */
function noveo_connect_clean_path( $path ) {
	if ( ! is_string( $path ) || '' === $path || strlen( $path ) > 1024 ) {
		return false;
	}
	if ( false !== strpbrk( $path, "\\\0:" ) || '/' === $path[0] ) {
		return false;
	}
	foreach ( explode( '/', $path ) as $segment ) {
		if ( '' === $segment || '.' === $segment || '..' === $segment ) {
			return false;
		}
	}
	return $path;
}

/** Whether `$path`, or its nearest existing parent, resolves inside `$base` (symlinks followed). */
function noveo_connect_inside( $base, $path ) {
	$real_base = realpath( $base );
	while ( ! file_exists( $path ) && dirname( $path ) !== $path ) {
		$path = dirname( $path );
	}
	$real = realpath( $path );
	if ( false === $real_base || false === $real ) {
		return false;
	}
	$real_base = wp_normalize_path( $real_base );
	$real      = wp_normalize_path( $real );
	return $real === $real_base || 0 === strpos( $real . '/', $real_base . '/' );
}

/** Writes one file under `$base` through a temp name, so a reader never sees half of it. */
function noveo_connect_put( $base, $rel, $data ) {
	$target = $base . '/' . $rel;
	$dir    = dirname( $target );
	if ( ! noveo_connect_inside( $base, $dir ) || ! wp_mkdir_p( $dir ) || ! noveo_connect_inside( $base, $dir ) ) {
		/* translators: %s: a file path. */
		return new WP_Error( 'noveo_write', sprintf( __( 'Could not write %s.', 'noveo-connect' ), $rel ) );
	}
	if ( is_link( $target ) ) {
		@unlink( $target );
	} elseif ( is_dir( $target ) ) {
		noveo_connect_rmtree( $target );
	}
	$tmp = $dir . '/.noveo-' . bin2hex( random_bytes( 6 ) ) . '.tmp';
	if ( false === file_put_contents( $tmp, $data ) || ! @rename( $tmp, $target ) ) {
		noveo_connect_unlink( $tmp );
		/* translators: %s: a file path. */
		return new WP_Error( 'noveo_write', sprintf( __( 'Could not write %s.', 'noveo-connect' ), $rel ) );
	}
	@chmod( $target, defined( 'FS_CHMOD_FILE' ) ? FS_CHMOD_FILE : 0644 );
	if ( function_exists( 'opcache_invalidate' ) ) {
		@opcache_invalidate( $target, true );
	}
	return true;
}

function noveo_connect_remove( $base, $rel ) {
	$target = $base . '/' . $rel;
	if ( ! file_exists( $target ) && ! is_link( $target ) ) {
		return true;
	}
	if ( ! noveo_connect_inside( $base, dirname( $target ) ) || ! noveo_connect_rmtree( $target ) ) {
		/* translators: %s: a file path. */
		return new WP_Error( 'noveo_remove', sprintf( __( 'Could not remove %s.', 'noveo-connect' ), $rel ) );
	}
	return true;
}

/** Deletes a file or a folder tree. A symlink is removed itself, never followed. */
function noveo_connect_rmtree( $path ) {
	if ( is_link( $path ) || is_file( $path ) ) {
		return @unlink( $path );
	}
	if ( ! is_dir( $path ) ) {
		return true;
	}
	foreach ( (array) scandir( $path ) as $name ) {
		if ( is_string( $name ) && '.' !== $name && '..' !== $name ) {
			noveo_connect_rmtree( $path . '/' . $name );
		}
	}
	return @rmdir( $path );
}

/** Regular files under `$dir`, skipping symlinks and the named folders at its top level. */
function noveo_connect_files( $dir, array $skip_top = array() ) {
	$dir = untrailingslashit( wp_normalize_path( $dir ) );
	if ( ! is_dir( $dir ) ) {
		return array();
	}
	$filter = new RecursiveCallbackFilterIterator(
		new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ),
		function ( SplFileInfo $file ) use ( $dir, $skip_top ) {
			if ( $file->isLink() ) {
				return false;
			}
			return ! ( $skip_top && in_array( $file->getFilename(), $skip_top, true ) && untrailingslashit( wp_normalize_path( $file->getPath() ) ) === $dir );
		}
	);
	$out = array();
	foreach ( new RecursiveIteratorIterator( $filter, RecursiveIteratorIterator::LEAVES_ONLY, RecursiveIteratorIterator::CATCH_GET_CHILD ) as $file ) {
		if ( $file->isFile() ) {
			$out[] = wp_normalize_path( $file->getPathname() );
		}
	}
	return $out;
}

/** Zips `$paths` into `$dest`, named relative to `$root`. ZipArchive, else WordPress's own PclZip. */
function noveo_connect_zip( $root, array $paths, $dest ) {
	if ( ! $paths ) {
		return new WP_Error( 'noveo_zip', __( 'There was nothing to zip.', 'noveo-connect' ), array( 'status' => 500 ) );
	}
	if ( class_exists( 'ZipArchive' ) ) {
		$zip = new ZipArchive();
		if ( true !== $zip->open( $dest, ZipArchive::CREATE | ZipArchive::OVERWRITE ) ) {
			return new WP_Error( 'noveo_zip', __( 'Could not create a zip.', 'noveo-connect' ), array( 'status' => 500 ) );
		}
		$cut = strlen( $root ) + 1;
		foreach ( $paths as $path ) {
			$zip->addFile( $path, substr( $path, $cut ) );
		}
		if ( ! $zip->close() ) {
			return new WP_Error( 'noveo_zip', __( 'Could not finish the zip.', 'noveo-connect' ), array( 'status' => 500 ) );
		}
		return $dest;
	}
	require_once ABSPATH . 'wp-admin/includes/class-pclzip.php';
	noveo_connect_unlink( $dest );
	$archive = new PclZip( $dest );
	if ( 0 === $archive->create( $paths, PCLZIP_OPT_REMOVE_PATH, $root ) ) {
		return new WP_Error( 'noveo_zip', $archive->errorInfo( true ), array( 'status' => 500 ) );
	}
	return $dest;
}

/** A zip's files as name => contents (folders left out). */
function noveo_connect_read_zip( $path ) {
	$out = array();
	if ( class_exists( 'ZipArchive' ) ) {
		$zip = new ZipArchive();
		if ( true !== $zip->open( $path ) ) {
			return new WP_Error( 'noveo_zip', __( 'Could not open the backup.', 'noveo-connect' ), array( 'status' => 500 ) );
		}
		for ( $i = 0; $i < $zip->numFiles; $i++ ) {
			$name = $zip->getNameIndex( $i );
			if ( is_string( $name ) && '/' !== substr( $name, -1 ) ) {
				$out[ $name ] = (string) $zip->getFromIndex( $i );
			}
		}
		$zip->close();
		return $out;
	}
	require_once ABSPATH . 'wp-admin/includes/class-pclzip.php';
	$archive = new PclZip( $path );
	$list    = $archive->extract( PCLZIP_OPT_EXTRACT_AS_STRING );
	if ( ! is_array( $list ) ) {
		return new WP_Error( 'noveo_zip', $archive->errorInfo( true ), array( 'status' => 500 ) );
	}
	foreach ( $list as $file ) {
		if ( empty( $file['folder'] ) ) {
			$out[ $file['stored_filename'] ] = (string) $file['content'];
		}
	}
	return $out;
}

/** wp-content/noveo-backups, made with an index.php and a deny-all .htaccess. */
function noveo_connect_backup_dir() {
	$dir = noveo_connect_content_dir() . '/noveo-backups';
	if ( ! wp_mkdir_p( $dir ) ) {
		return new WP_Error( 'noveo_backup', __( 'Could not create wp-content/noveo-backups.', 'noveo-connect' ), array( 'status' => 500 ) );
	}
	if ( ! file_exists( "$dir/index.php" ) ) {
		file_put_contents( "$dir/index.php", "<?php\n// Silence is golden.\n" );
	}
	if ( ! file_exists( "$dir/.htaccess" ) ) {
		file_put_contents( "$dir/.htaccess", "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder deny,allow\nDeny from all\n</IfModule>\n" );
	}
	return $dir;
}

/**
 * Zips a folder as it is now into noveo-backups and returns the backup's name, or null when
 * the folder doesn't exist yet. The random suffix keeps names unguessable on servers that
 * ignore .htaccess.
 */
function noveo_connect_backup( $folder ) {
	$root  = noveo_connect_content_dir();
	$files = noveo_connect_files( $root . '/' . $folder );
	if ( ! $files ) {
		return null;
	}
	$dir = noveo_connect_backup_dir();
	if ( is_wp_error( $dir ) ) {
		return $dir;
	}
	$name = sprintf( '%s-%s-%s.zip', basename( $folder ), gmdate( 'Ymd\THis\Z' ), bin2hex( random_bytes( 8 ) ) );
	$made = noveo_connect_zip( $root, $files, "$dir/$name" );
	return is_wp_error( $made ) ? $made : $name;
}

/** Leaves the REST server's buffering and JSON headers behind to stream a download. */
function noveo_connect_stream_start( $type, $filename ) {
	while ( ob_get_level() && @ob_end_clean() ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors -- a buffer that can't be removed ends the loop.
		continue;
	}
	noveo_connect_send_cors();
	nocache_headers();
	status_header( 200 );
	header( 'Content-Type: ' . $type );
	header( 'Content-Disposition: attachment; filename="' . $filename . '"' );
	header( 'X-Content-Type-Options: nosniff' );
}

// --- Tools > Noveo ----------------------------------------------------------------------

add_action(
	'admin_menu',
	function () {
		add_management_page( 'Noveo', 'Noveo', 'manage_options', 'noveo-connect', 'noveo_connect_page' );
	}
);
add_action( 'admin_post_noveo_connect_pair', 'noveo_connect_handle_pair' );
add_action( 'admin_post_noveo_connect_revoke', 'noveo_connect_handle_revoke' );

/** The pairing request Noveo opened this page with, checked; a WP_Error if it is not one. */
function noveo_connect_pair_request( array $source ) {
	$field = function ( $key ) use ( $source ) {
		return isset( $source[ $key ] ) && is_string( $source[ $key ] ) ? wp_unslash( $source[ $key ] ) : '';
	};
	$origin    = $field( 'origin' );
	$nonce     = $field( 'nonce' );
	$challenge = $field( 'challenge' );
	if ( ! noveo_connect_origin_allowed( $origin ) ) {
		return new WP_Error( 'noveo_origin', __( 'This link did not come from Noveo, so nothing was linked.', 'noveo-connect' ) );
	}
	if ( ! preg_match( '/^[A-Za-z0-9_-]{16,128}$/', $nonce ) || ! preg_match( NOVEO_CONNECT_HEX64, $challenge ) ) {
		return new WP_Error( 'noveo_pair', __( 'This link is incomplete. Start again from Noveo.', 'noveo-connect' ) );
	}
	return array(
		'origin'    => $origin,
		'nonce'     => $nonce,
		'challenge' => $challenge,
	);
}

function noveo_connect_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'Only an administrator can link Noveo.', 'noveo-connect' ), 403 );
	}
	// phpcs:disable WordPress.Security.NonceVerification.Recommended -- reading, not acting.
	$pair    = isset( $_GET['pair'] ) ? noveo_connect_pair_request( $_GET ) : null;
	$revoked = isset( $_GET['revoked'] );
	// phpcs:enable
	echo '<div class="wrap"><h1>Noveo</h1>';

	if ( $revoked ) {
		echo '<div class="notice notice-success"><p>' . esc_html__( 'That browser is unlinked.', 'noveo-connect' ) . '</p></div>';
	}
	if ( is_wp_error( $pair ) ) {
		echo '<div class="notice notice-error"><p>' . esc_html( $pair->get_error_message() ) . '</p></div>';
	} elseif ( is_array( $pair ) ) {
		$user = wp_get_current_user();
		echo '<div class="card" style="max-width:34rem">';
		echo '<h2>' . esc_html__( 'Let Noveo in this browser into this site?', 'noveo-connect' ) . '</h2>';
		echo '<p>' . sprintf(
			/* translators: 1: Noveo's address, 2: the administrator's display name. */
			esc_html__( 'Noveo at %1$s will be able to copy this site, database included, and replace the plugin and theme folders you send from it. It acts as %2$s.', 'noveo-connect' ),
			'<strong>' . esc_html( wp_parse_url( $pair['origin'], PHP_URL_HOST ) ) . '</strong>',
			'<strong>' . esc_html( $user->display_name ) . '</strong>'
		) . '</p>';
		echo '<p>' . esc_html__( 'A backup is kept before every change. You can unlink it here at any time.', 'noveo-connect' ) . '</p>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="noveo_connect_pair">';
		foreach ( $pair as $key => $value ) {
			echo '<input type="hidden" name="' . esc_attr( $key ) . '" value="' . esc_attr( $value ) . '">';
		}
		wp_nonce_field( 'noveo_connect_pair' );
		echo '<p><button type="submit" name="decision" value="allow" class="button button-primary">' . esc_html__( 'Allow', 'noveo-connect' ) . '</button> ';
		echo '<button type="submit" name="decision" value="cancel" class="button">' . esc_html__( 'Cancel', 'noveo-connect' ) . '</button></p>';
		echo '</form></div>';
	} else {
		echo '<p>' . esc_html__( 'Link this site from Noveo to copy it into your browser and send plugin or theme changes back.', 'noveo-connect' ) . '</p>';
	}

	echo '<h2>' . esc_html__( 'Linked browsers', 'noveo-connect' ) . '</h2>';
	$links = noveo_connect_links();
	if ( ! $links ) {
		echo '<p>' . esc_html__( 'No browsers are linked.', 'noveo-connect' ) . '</p></div>';
		return;
	}
	echo '<table class="widefat striped" style="max-width:48rem"><thead><tr><th>' . esc_html__( 'Name', 'noveo-connect' ) . '</th><th>' . esc_html__( 'Linked by', 'noveo-connect' ) . '</th><th>' . esc_html__( 'From', 'noveo-connect' ) . '</th><th></th></tr></thead><tbody>';
	foreach ( $links as $id => $link ) {
		$owner = get_userdata( (int) ( isset( $link['user'] ) ? $link['user'] : 0 ) );
		echo '<tr><td>' . esc_html( isset( $link['label'] ) ? $link['label'] : '' ) . '</td>';
		echo '<td>' . esc_html( $owner ? $owner->display_name : '—' ) . '</td>';
		echo '<td>' . esc_html( isset( $link['origin'] ) ? (string) wp_parse_url( $link['origin'], PHP_URL_HOST ) : '' ) . '</td><td>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin:0">';
		echo '<input type="hidden" name="action" value="noveo_connect_revoke"><input type="hidden" name="id" value="' . esc_attr( $id ) . '">';
		wp_nonce_field( 'noveo_connect_revoke_' . $id );
		echo '<button type="submit" class="button button-link-delete">' . esc_html__( 'Revoke', 'noveo-connect' ) . '</button></form></td></tr>';
	}
	echo '</tbody></table></div>';
}

/** Allow or Cancel: either way the popup goes back to Noveo's callback page, which closes it. */
function noveo_connect_handle_pair() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'Only an administrator can link Noveo.', 'noveo-connect' ), 403 );
	}
	check_admin_referer( 'noveo_connect_pair' );
	$pair = noveo_connect_pair_request( $_POST );
	if ( is_wp_error( $pair ) ) {
		wp_die( esc_html( $pair->get_error_message() ), 400 );
	}
	$back = $pair['origin'] . '/oauth/callback';
	if ( ! isset( $_POST['decision'] ) || 'allow' !== $_POST['decision'] ) {
		wp_redirect( add_query_arg( array( 'state' => $pair['nonce'], 'error' => 'access_denied' ), $back ) ); // phpcs:ignore WordPress.Security.SafeRedirect -- an allowlisted Noveo origin.
		exit;
	}
	$code = bin2hex( random_bytes( 32 ) );
	set_transient(
		'noveo_connect_code_' . hash( 'sha256', $code ),
		array(
			'challenge' => $pair['challenge'],
			'user'      => get_current_user_id(),
			'origin'    => $pair['origin'],
		),
		10 * MINUTE_IN_SECONDS
	);
	wp_redirect( add_query_arg( array( 'state' => $pair['nonce'], 'code' => $code ), $back ) ); // phpcs:ignore WordPress.Security.SafeRedirect -- an allowlisted Noveo origin.
	exit;
}

function noveo_connect_handle_revoke() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'Only an administrator can unlink Noveo.', 'noveo-connect' ), 403 );
	}
	$id = isset( $_POST['id'] ) && is_string( $_POST['id'] ) ? sanitize_key( wp_unslash( $_POST['id'] ) ) : '';
	check_admin_referer( 'noveo_connect_revoke_' . $id );
	$links = noveo_connect_links();
	unset( $links[ $id ] );
	update_option( NOVEO_CONNECT_OPTION, $links, false );
	wp_safe_redirect( admin_url( 'tools.php?page=noveo-connect&revoked=1' ) );
	exit;
}

register_uninstall_hook( __FILE__, 'noveo_connect_uninstall' );

/** Forgets every linked browser. Backups in wp-content/noveo-backups stay: they are the site's. */
function noveo_connect_uninstall() {
	delete_option( NOVEO_CONNECT_OPTION );
}
