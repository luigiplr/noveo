// The PHP that imports a backup's SQL dump into the running WordPress (SQLite database
// integration), run with `php.run({ code: IMPORT_SQL_PHP })` after WordPress is installed.
//
// Its input is a JSON file, /tmp/noveo-import.json unless NOVEO_IMPORT_CONFIG names another:
//   { sqlPath, fromPrefix, toPrefix, newUrl, oldUrl? }
// `fromPrefix` is the dump's table prefix ("SERVMASK_PREFIX_" for a .wpress dump), `toPrefix`
// the host's ($table_prefix, "wp_" by default). Without `oldUrl` the dump's own siteurl and home
// are the addresses replaced.
//
// Its last output line is JSON: { tables, failed, statements, errors, userId, wpVersion, oldUrl,
// replaced, output } or { error }. `errors` holds the first five failures; `output` anything else
// PHP printed, cut short.
//
// The dump is read a line at a time and split by hand: no maintained PHP library splits MySQL
// dumps as a stream, and WP-CLI's `db import` hands the file to the mysql client, which the
// browser doesn't have. The search-replace follows WP-CLI's (unserialize, replace, serialize),
// but leaves any serialized object alone instead of loading its class.
//
// No backticks appear in the PHP below; "\x60" (in double quotes, or a regex) stands for one.

export const IMPORT_SQL_PHP = String.raw`<?php
require '/wordpress/wp-load.php';

/** Thrown when a serialized value holds an object, which is left as it was. */
final class Noveo_Skip extends Exception {}

/**
 * Splits a MySQL dump into statements, one line at a time. Quotes (with backslash escapes),
 * comments (--, #, and block comments, MySQL's conditional /*! ... *\/ ones included) and
 * DELIMITER sections (stored routines and triggers, which are skipped) are understood.
 * Calls $emit with each statement, without its ";".
 */
function noveo_split_sql($fh, callable $emit) {
	$stmt = '';
	$quote = '';
	$in_comment = false;
	$delimiter = ';';
	$specials = "'\"\x60;-#/";
	while (($line = fgets($fh)) !== false) {
		if ($quote === '' && !$in_comment && ($stmt === '' || ctype_space($stmt))) {
			$stmt = '';
			if (preg_match('~^\s*DELIMITER\s+(\S+)~i', $line, $m)) {
				$delimiter = $m[1];
				continue;
			}
			if ($delimiter !== ';') continue;
		}
		$n = strlen($line);
		$i = 0;   // where the scan is
		$seg = 0; // start of the text not yet added to $stmt
		while ($i < $n) {
			if ($in_comment) {
				$end = strpos($line, '*/', $i);
				if ($end === false) {
					$i = $seg = $n;
					break;
				}
				$i = $seg = $end + 2;
				$in_comment = false;
				$stmt .= ' ';
				continue;
			}
			if ($quote !== '') {
				$j = $i + strcspn($line, $quote === "\x60" ? "\x60" : '\\' . $quote, $i);
				if ($j >= $n) {
					$i = $n;
					break;
				}
				if ($line[$j] === '\\') {
					$i = $j + 2;
					continue;
				}
				$quote = '';
				$i = $j + 1;
				continue;
			}
			$j = $i + strcspn($line, $specials, $i);
			if ($j >= $n) {
				$i = $n;
				break;
			}
			$c = $line[$j];
			$next = $j + 1 < $n ? $line[$j + 1] : '';
			if ($c === "'" || $c === '"' || $c === "\x60") {
				$quote = $c;
				$i = $j + 1;
			} elseif ($c === ';') {
				$stmt .= substr($line, $seg, $j - $seg);
				$emit($stmt);
				$stmt = '';
				$i = $seg = $j + 1;
			} elseif ($c === '#' || ($c === '-' && $next === '-' && ($j + 2 >= $n || ctype_space($line[$j + 2])))) {
				$stmt .= substr($line, $seg, $j - $seg) . "\n";
				$i = $seg = $n;
			} elseif ($c === '/' && $next === '*') {
				$stmt .= substr($line, $seg, $j - $seg);
				$in_comment = true;
				$i = $seg = $j + 2;
			} else {
				$i = $j + 1;
			}
		}
		if ($seg < $n) $stmt .= substr($line, $seg);
	}
	if (trim($stmt) !== '') $emit($stmt);
}

/** Runs a dump's statements against $wpdb, renaming tables from one prefix to another. */
final class Noveo_Importer {
	public $tables = 0;
	public $failed = 0;
	public $statements = 0;
	public $errors = array();
	public $created = array();
	private $from;
	private $to;
	private $head_re;
	private $batch = 0;
	private $in_tx = false;

	public function __construct($from, $to) {
		$this->from = $from;
		$this->to = $to;
		$this->head_re = '~^(\s*(?:CREATE\s+(?:TEMPORARY\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?'
			. '|INSERT(?:\s+(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE))*(?:\s+INTO)?'
			. '|REPLACE(?:\s+(?:LOW_PRIORITY|DELAYED))?(?:\s+INTO)?'
			. '|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|ALTER\s+(?:IGNORE\s+)?TABLE|TRUNCATE(?:\s+TABLE)?'
			. '|LOCK\s+TABLES)\s+\x60?)' . preg_quote($from, '~') . '~i';
	}

	/** The statement with its table renamed, or null for one to skip. */
	public function rewrite($sql) {
		$sql = trim($sql);
		if ($sql === '') return null;
		$head = substr($sql, 0, 512);
		if (preg_match('~^(?:SET|LOCK|UNLOCK|START\s+TRANSACTION|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|USE|DELIMITER'
			. '|CREATE\s+(?:DATABASE|SCHEMA|ALGORITHM|DEFINER|SQL\s+SECURITY|(?:OR\s+REPLACE\s+)?VIEW|TRIGGER|FUNCTION|PROCEDURE|EVENT)'
			. '|DROP\s+(?:DATABASE|SCHEMA|VIEW|TRIGGER|FUNCTION|PROCEDURE|EVENT)|ANALYZE|OPTIMIZE|FLUSH|CHECK|REPAIR)\b~i', $head)) {
			return null;
		}
		if ($this->from !== '' && $this->from !== $this->to) {
			$to = $this->to;
			$new_head = preg_replace_callback($this->head_re, function ($m) use ($to) {
				return $m[1] . $to;
			}, $head, 1);
			if (is_string($new_head) && $new_head !== $head) $sql = $new_head . substr($sql, strlen($head));
		}
		return noveo_strip_introducers($sql);
	}

	public function statement($sql) {
		$sql = $this->rewrite($sql);
		if ($sql === null) return;
		if (preg_match('~^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?\x60?([^\x60\s(]+)~i', $sql, $m)) {
			$this->run("DROP TABLE IF EXISTS \x60" . $m[1] . "\x60");
			if ($this->run($sql)) {
				$this->tables++;
				$this->created[] = $m[1];
			}
			return;
		}
		$this->run($sql);
	}

	private function run($sql) {
		global $wpdb;
		$this->statements++;
		try {
			$ok = $wpdb->query($sql) !== false;
			$error = $wpdb->last_error;
		} catch (Throwable $e) {
			$ok = false;
			$error = $e->getMessage();
		}
		if (!$ok) {
			$this->failed++;
			if (count($this->errors) < 5) {
				$this->errors[] = substr(preg_replace('~\s+~', ' ', substr($sql, 0, 200)), 0, 100) . ' ... ' . substr((string) $error, 0, 300);
			}
		}
		if (defined('SAVEQUERIES') && SAVEQUERIES) $wpdb->queries = array();
		// Commit in batches: one transaction per statement is slow on the browser's storage.
		if (++$this->batch >= 200) $this->commit(true);
		return $ok;
	}

	public function commit($again = false) {
		global $wpdb;
		if ($this->in_tx) $wpdb->query('COMMIT');
		$this->in_tx = $again && $wpdb->query('START TRANSACTION') !== false;
		$this->batch = 0;
	}
}

/** The value with every key of $map replaced, looking inside serialized data. */
/**
 * Drops MySQL's charset introducers (_binary '...', _utf8mb4 '...'), which mysqldump writes for
 * binary columns and the SQLite driver passes on to SQLite, which rejects them. The literal after
 * one keeps its bytes. String literals are matched first, so text inside them is never touched.
 */
function noveo_strip_introducers($sql) {
	if (!preg_match('~\b_(?:binary|utf8mb4|utf8mb3|utf8|latin1|ascii)\s*+(?:[\x27"]|[xX]\x27|0x)~', $sql)) return $sql;
	$out = preg_replace_callback(
		'~\x27(?:[^\x27\\\\]++|\\\\.|\x27\x27)*+\x27|"(?:[^"\\\\]++|\\\\.|"")*+"|\x60[^\x60]*+\x60'
		. '|\b_(?:binary|utf8mb4|utf8mb3|utf8|latin1|ascii)\s*+(?=[\x27"]|[xX]\x27|0x)~s',
		function ($m) { return $m[0][0] === '_' ? '' : $m[0]; },
		$sql
	);
	return is_string($out) ? $out : $sql;
}

function noveo_replace_value($value, array $map) {
	if (!is_string($value) || $value === '') return $value;
	if (is_serialized($value)) {
		$data = @unserialize($value, array('allowed_classes' => false));
		if ($data === false && $value !== 'b:0;') return $value;
		try {
			return serialize(noveo_replace_deep($data, $map));
		} catch (Noveo_Skip $e) {
			return $value;
		}
	}
	return strtr($value, $map);
}

function noveo_replace_deep($data, array $map) {
	if (is_string($data)) return noveo_replace_value($data, $map);
	if (is_array($data)) {
		foreach ($data as $k => $v) $data[$k] = noveo_replace_deep($v, $map);
		return $data;
	}
	if (is_object($data)) throw new Noveo_Skip();
	return $data;
}

/** Old address => new, in plain, scheme-relative and JSON-escaped forms, http and https. */
function noveo_url_map(array $olds, $new) {
	$new = rtrim($new, '/');
	$new_rel = preg_replace('~^[a-z][a-z0-9+.-]*:~i', '', $new);
	$map = array();
	foreach ($olds as $old) {
		$old = rtrim((string) $old, '/');
		if ($old === '' || $old === $new) continue;
		$rel = preg_replace('~^[a-z][a-z0-9+.-]*:~i', '', $old);
		foreach (array('http:' . $rel, 'https:' . $rel) as $full) {
			$map[$full] = $new;
			$map[str_replace('/', '\\/', $full)] = str_replace('/', '\\/', $new);
		}
		if (strpos($rel, '//') === 0) {
			$map[$rel] = $new_rel;
			$map[str_replace('/', '\\/', $rel)] = str_replace('/', '\\/', $new_rel);
		}
	}
	foreach ($map as $k => $v) {
		if ($k === $v) unset($map[$k]);
	}
	return $map;
}

/** Replaces addresses in the text columns of $tables, row by row. Returns the rows changed. */
function noveo_search_replace(array $tables, array $map, $needle) {
	global $wpdb;
	$changed = 0;
	foreach ($tables as $table) {
		$cols = $wpdb->get_results("DESCRIBE \x60$table\x60", ARRAY_A);
		if (!$cols) $cols = $wpdb->get_results("SHOW COLUMNS FROM \x60$table\x60", ARRAY_A);
		if (!$cols) continue;
		$pk = array();
		$text = array();
		foreach ($cols as $c) {
			if (isset($c['Key']) && $c['Key'] === 'PRI') $pk[] = $c['Field'];
			if (preg_match('~char|text~i', (string) $c['Type'])) $text[] = $c['Field'];
		}
		// Like WP-CLI, a table without a single-column primary key is left alone.
		if (count($pk) !== 1) continue;
		$pk = $pk[0];
		$like = $wpdb->prepare('LIKE %s', '%' . $wpdb->esc_like($needle) . '%');
		foreach ($text as $col) {
			if ($col === $pk) continue;
			$last = null;
			do {
				$after = $last === null ? '' : $wpdb->prepare(" AND \x60$pk\x60 > %s", $last);
				$rows = $wpdb->get_results(
					"SELECT \x60$pk\x60 AS id, \x60$col\x60 AS v FROM \x60$table\x60 WHERE \x60$col\x60 $like$after ORDER BY \x60$pk\x60 LIMIT 500",
					ARRAY_A
				);
				foreach ((array) $rows as $row) {
					$last = $row['id'];
					$new = noveo_replace_value($row['v'], $map);
					if ($new !== $row['v']) {
						$wpdb->query($wpdb->prepare("UPDATE \x60$table\x60 SET \x60$col\x60 = %s WHERE \x60$pk\x60 = %s", $new, $row['id']));
						$changed++;
					}
				}
			} while ($rows && count($rows) === 500);
		}
	}
	return $changed;
}

function noveo_option_raw($name) {
	global $wpdb;
	return $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $name));
}

function noveo_import() {
	global $wpdb;
	$path = defined('NOVEO_IMPORT_CONFIG') ? NOVEO_IMPORT_CONFIG : '/tmp/noveo-import.json';
	$cfg = json_decode((string) @file_get_contents($path), true);
	if (!is_array($cfg) || empty($cfg['sqlPath']) || empty($cfg['newUrl'])) return array('error' => 'The import settings are missing.');
	$from = isset($cfg['fromPrefix']) ? (string) $cfg['fromPrefix'] : '';
	$to = isset($cfg['toPrefix']) ? (string) $cfg['toPrefix'] : $wpdb->prefix;
	if (!preg_match('~^\w*$~', $from) || !preg_match('~^\w+$~', $to)) return array('error' => 'The table prefix is not valid.');
	$new_url = rtrim((string) $cfg['newUrl'], '/');
	$fh = @fopen($cfg['sqlPath'], 'rb');
	if (!$fh) return array('error' => 'The database dump could not be opened.');

	@set_time_limit(0);
	$wpdb->suppress_errors(true);
	$wpdb->show_errors(false);

	$importer = new Noveo_Importer($from, $to);
	$importer->commit(true);
	noveo_split_sql($fh, array($importer, 'statement'));
	$importer->commit(false);
	fclose($fh);
	wp_cache_flush();

	// WordPress keys a few rows by the table prefix: the roles option and users' capabilities.
	if ($from !== '' && $from !== $to) {
		$wpdb->query($wpdb->prepare("UPDATE {$wpdb->options} SET option_name = %s WHERE option_name = %s", $to . 'user_roles', $from . 'user_roles'));
		$rows = $wpdb->get_results($wpdb->prepare("SELECT umeta_id, meta_key FROM {$wpdb->usermeta} WHERE meta_key LIKE %s", $wpdb->esc_like($from) . '%'));
		foreach ((array) $rows as $row) {
			if (strncmp($row->meta_key, $from, strlen($from)) !== 0) continue;
			$wpdb->query($wpdb->prepare("UPDATE {$wpdb->usermeta} SET meta_key = %s WHERE umeta_id = %d", $to . substr($row->meta_key, strlen($from)), $row->umeta_id));
		}
	}

	// The site's addresses: replaced everywhere, then set outright.
	$olds = array();
	foreach (array(isset($cfg['oldUrl']) ? $cfg['oldUrl'] : null, noveo_option_raw('siteurl'), noveo_option_raw('home')) as $u) {
		if (is_string($u) && $u !== '' && rtrim($u, '/') !== $new_url) $olds[rtrim($u, '/')] = true;
	}
	$olds = array_keys($olds);
	$replaced = 0;
	$tables = array_values(array_unique(array_filter($importer->created, function ($t) use ($to) {
		return strncmp($t, $to, strlen($to)) === 0;
	})));
	foreach ($olds as $old) {
		$host = parse_url(preg_match('~^[a-z][a-z0-9+.-]*:~i', $old) ? $old : 'http://' . ltrim($old, '/'), PHP_URL_HOST);
		if ($host) $replaced += noveo_search_replace($tables, noveo_url_map(array($old), $new_url), $host);
	}
	foreach (array('siteurl', 'home') as $name) {
		$wpdb->query($wpdb->prepare("UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = %s", $new_url, $name));
	}

	// Rewrite rules are rebuilt on the next request, with the restored plugins loaded; flushing
	// them here would build them from this request's plugins.
	$wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s", 'rewrite_rules'));
	$wpdb->query($wpdb->prepare(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
		$wpdb->esc_like('_transient_') . '%',
		$wpdb->esc_like('_site_transient_') . '%'
	));
	wp_cache_flush();

	// A dump from an older WordPress needs its database brought up to date.
	if ((int) noveo_option_raw('db_version') < (int) $GLOBALS['wp_db_version']) {
		try {
			require_once ABSPATH . 'wp-admin/includes/upgrade.php';
			wp_upgrade();
		} catch (Throwable $e) {
			// The site still loads; WordPress offers the update on the next admin visit.
		}
		wp_cache_flush();
	}

	// An administrator the visitor can sign in as.
	wp_roles()->for_site();
	if (!wp_roles()->is_role('administrator')) {
		require_once ABSPATH . 'wp-admin/includes/schema.php';
		populate_roles();
		wp_roles()->for_site();
	}
	$user = get_user_by('login', 'noveo');
	if ($user) {
		$user->set_role('administrator');
		$user_id = $user->ID;
	} else {
		$user_id = wp_insert_user(array(
			'user_login' => 'noveo',
			'user_pass' => wp_generate_password(32, true, true),
			'user_email' => 'noveo@localhost.invalid',
			'display_name' => 'Noveo',
			'role' => 'administrator',
		));
		if (is_wp_error($user_id)) {
			$importer->errors[] = 'Creating the noveo user: ' . $user_id->get_error_message();
			$user_id = 0;
		}
	}

	return array(
		'tables' => $importer->tables,
		'failed' => $importer->failed,
		'statements' => $importer->statements,
		'errors' => array_slice($importer->errors, 0, 5),
		'userId' => (int) $user_id,
		'wpVersion' => $GLOBALS['wp_version'],
		'oldUrl' => $olds ? $olds[0] : null,
		'replaced' => $replaced,
	);
}

if (!defined('NOVEO_IMPORT_LIBRARY_ONLY')) {
	ob_start();
	try {
		$noveo_result = noveo_import();
	} catch (Throwable $e) {
		$noveo_result = array('error' => $e->getMessage());
	}
	$noveo_output = trim((string) ob_get_clean());
	if ($noveo_output !== '') $noveo_result['output'] = substr($noveo_output, 0, 2000);
	echo "\n" . json_encode($noveo_result, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE) . "\n";
}
`;
