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
// replaced, seconds, output } or { error }. `errors` holds the first five failures; `seconds`
// times the dump, the address replacement and the rest; `output` anything else PHP printed, cut
// short.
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
function noveo_split_sql($fh, callable $emit, ?callable $tick = null) {
	$stmt = '';
	$next_tick = 0;
	$quote = '';
	$in_comment = false;
	$delimiter = ';';
	$specials = "'\"\x60;-#/";
	while (($line = fgets($fh)) !== false) {
		if ($tick && ($at = ftell($fh)) >= $next_tick) {
			$tick($at);
			$next_tick = $at + (1 << 20);
		}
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
	/** The driver's own PDO, for the fast path; null when it isn't reachable. */
	private $pdo = null;
	/** Rows waiting in the staging table: table, cols, ignore, stmt, rows. */
	private $stage = null;
	/** Each table's column names, for INSERTs without a column list. */
	private $columns = array();
	private static $esc = array('\\0' => "\0", "\\'" => "'", '\\"' => '"', '\\b' => "\x08", '\\n' => "\n", '\\r' => "\r", '\\t' => "\t", '\\Z' => "\x1a", '\\\\' => '\\', '\\%' => '\\%', '\\_' => '\\_', "''" => "'");

	public function __construct($from, $to) {
		$this->from = $from;
		$this->to = $to;
		$this->head_re = '~^(\s*(?:CREATE\s+(?:TEMPORARY\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?'
			. '|INSERT(?:\s+(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE))*(?:\s+INTO)?'
			. '|REPLACE(?:\s+(?:LOW_PRIORITY|DELAYED))?(?:\s+INTO)?'
			. '|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|ALTER\s+(?:IGNORE\s+)?TABLE|TRUNCATE(?:\s+TABLE)?'
			. '|LOCK\s+TABLES)\s+\x60?)' . preg_quote($from, '~') . '~i';
		global $wpdb;
		if (method_exists($wpdb, 'get_driver')) {
			try {
				$this->pdo = $wpdb->get_driver()->get_connection()->get_pdo();
			} catch (Throwable $e) {
				$this->pdo = null;
			}
		}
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
		if ($this->pdo && $this->fast_insert($sql)) return;
		$this->flush();
		if (preg_match('~^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?\x60?([^\x60\s(]+)~i', $sql, $m)) {
			unset($this->columns[$m[1]]);
			$this->run("DROP TABLE IF EXISTS \x60" . $m[1] . "\x60");
			if ($this->run($sql)) {
				$this->tables++;
				$this->created[] = $m[1];
			}
			return;
		}
		$this->run($sql);
	}

	/**
	 * The fast path for a dump's INSERT ... VALUES: the driver parses every statement with a
	 * MySQL grammar written in PHP, which is slow on megabyte-long INSERTs. Plain rows (quoted
	 * strings, numbers, NULL) go into an untyped staging table through PDO instead, and reach
	 * the real table through one INSERT ... SELECT, which the driver casts per column exactly as
	 * it casts VALUES. Anything else (hex, functions, odd escapes) returns false for the driver.
	 */
	private function fast_insert($sql) {
		if (!preg_match('~^INSERT\s+(IGNORE\s+)?INTO\s+\x60([^\x60]+)\x60\s*(?:\(([^)]*)\)\s*)?VALUES\s*~i', $sql, $m)) return false;
		$table = $m[2];
		$ignore = trim($m[1]) !== '';
		if (isset($m[3]) && trim($m[3]) !== '') {
			$cols = array();
			foreach (explode(',', $m[3]) as $c) $cols[] = trim($c, " \t\r\n\x60");
		} else {
			$cols = $this->columns_of($table);
			if (!$cols) return false;
		}
		$rows = $this->parse_rows($sql, strlen($m[0]), count($cols));
		if ($rows === null) return false;
		try {
			$this->stage_for($table, $cols, $ignore);
			foreach ($rows as $row) $this->stage['stmt']->execute($row);
			$this->stage['rows'] += count($rows);
		} catch (Throwable $e) {
			// Nothing was staged when the table couldn't be made; let the driver try the statement.
			if (!$this->stage || $this->stage['rows'] === 0) {
				$this->stage = null;
				return false;
			}
			$this->fail($sql, $e->getMessage());
			return true;
		}
		if ($this->stage['rows'] >= 20000) $this->flush();
		return true;
	}

	/**
	 * The rows of a VALUES list from $pos, each with $n values, or null when one isn't plain.
	 * Strings are scanned with strcspn: a regex over a multi-megabyte value hits PCRE's limits.
	 */
	private function parse_rows($sql, $pos, $n) {
		$len = strlen($sql);
		$rows = array();
		while (true) {
			$pos += strspn($sql, " \t\r\n", $pos);
			if ($pos >= $len || $sql[$pos] !== '(') return null;
			$pos++;
			$row = array();
			while (true) {
				$pos += strspn($sql, " \t\r\n", $pos);
				if ($pos >= $len) return null;
				if ($sql[$pos] === "'") {
					$j = $pos + 1;
					while (true) {
						$k = $j + strcspn($sql, "'\\", $j);
						if ($k >= $len) return null;
						if ($sql[$k] === '\\' || ($k + 1 < $len && $sql[$k + 1] === "'")) {
							$j = $k + 2;
							continue;
						}
						break;
					}
					$s = $this->unescape(substr($sql, $pos + 1, $k - $pos - 1));
					if ($s === null) return null;
					$row[] = $s;
					$pos = $k + 1;
				} elseif (preg_match('~\G(?:(NULL)|[-+]?(?:\d++(?:\.\d*+)?|\.\d++)(?:[eE][-+]?\d++)?)(?![\w.])~i', $sql, $v, 0, $pos) === 1) {
					$row[] = isset($v[1]) && $v[1] !== '' ? null : $v[0];
					$pos += strlen($v[0]);
				} else {
					return null;
				}
				$pos += strspn($sql, " \t\r\n", $pos);
				if ($pos >= $len) return null;
				$c = $sql[$pos++];
				if ($c === ')') break;
				if ($c !== ',') return null;
			}
			if (count($row) !== $n) return null;
			$rows[] = $row;
			$pos += strspn($sql, " \t\r\n", $pos);
			if ($pos >= $len) return $rows;
			if ($sql[$pos] !== ',') return null;
			$pos++;
		}
	}

	/** A MySQL string literal's body as bytes, or null for an escape this doesn't know. */
	private function unescape($s) {
		if (strpos($s, '\\') === false) return strpos($s, "''") === false ? $s : str_replace("''", "'", $s);
		if (preg_match('~\\\\[^0\x27"bnrtZ\\\\%_]~', $s)) return null;
		return strtr($s, self::$esc);
	}

	private function columns_of($table) {
		global $wpdb;
		if (!isset($this->columns[$table])) {
			$cols = $wpdb->get_col("SHOW COLUMNS FROM \x60" . $table . "\x60", 0);
			$this->columns[$table] = is_array($cols) ? $cols : array();
		}
		return $this->columns[$table];
	}

	private function stage_for($table, array $cols, $ignore) {
		if ($this->stage && $this->stage['table'] === $table && $this->stage['cols'] === $cols && $this->stage['ignore'] === $ignore) return;
		$this->release();
		global $wpdb;
		$defs = array();
		foreach ($cols as $c) $defs[] = "\x60" . $c . "\x60 LONGTEXT NULL";
		$wpdb->query("DROP TABLE IF EXISTS \x60_noveo_stage\x60");
		if ($wpdb->query("CREATE TABLE \x60_noveo_stage\x60 (" . implode(', ', $defs) . ")") === false) {
			throw new RuntimeException('The staging table could not be made: ' . $wpdb->last_error);
		}
		$stmt = $this->pdo->prepare('INSERT INTO "_noveo_stage" VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')');
		$this->stage = array('table' => $table, 'cols' => $cols, 'ignore' => $ignore, 'stmt' => $stmt, 'rows' => 0);
	}

	/** Moves the staged rows into their table; row by row through the driver if that fails. */
	public function flush() {
		$s = $this->stage;
		if (!$s || $s['rows'] === 0) return;
		$this->stage['rows'] = 0;
		$list = "\x60" . implode("\x60, \x60", $s['cols']) . "\x60";
		$insert = 'INSERT ' . ($s['ignore'] ? 'IGNORE ' : '') . "INTO \x60" . $s['table'] . "\x60 ($list)";
		$failed = $this->failed;
		$errors = $this->errors;
		if (!$this->run("$insert SELECT $list FROM \x60_noveo_stage\x60")) {
			// One bad row fails the whole chunk: put the counts back and find it.
			$this->failed = $failed;
			$this->errors = $errors;
			// Read them all first: a failed statement rolls back, which aborts any open cursor.
			foreach ($this->pdo->query('SELECT * FROM "_noveo_stage"')->fetchAll(PDO::FETCH_NUM) as $row) {
				$vals = array();
				foreach ($row as $v) $vals[] = $v === null ? 'NULL' : "'" . strtr((string) $v, array('\\' => '\\\\', "'" => "\\'", "\0" => '\\0')) . "'";
				$this->run("$insert VALUES (" . implode(', ', $vals) . ')');
			}
		}
		$this->pdo->exec('DELETE FROM "_noveo_stage"');
	}

	/** Flushes the stage and lets go of its statement: SQLite won't drop a table one still holds. */
	private function release() {
		if (!$this->stage) return false;
		$this->flush();
		$this->stage['stmt']->closeCursor();
		$this->stage = null;
		return true;
	}

	public function pdo() {
		return $this->pdo;
	}

	/** Drops the staging table once the dump is in. */
	public function finish() {
		global $wpdb;
		if ($this->release()) $wpdb->query("DROP TABLE IF EXISTS \x60_noveo_stage\x60");
	}

	private function fail($sql, $error) {
		$this->failed++;
		if (count($this->errors) < 5) {
			$this->errors[] = substr(preg_replace('~\s+~', ' ', substr($sql, 0, 200)), 0, 100) . ' ... ' . substr((string) $error, 0, 300);
		}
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
		if (!$ok) $this->fail($sql, $error);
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

/**
 * Replaces addresses in the text columns of $tables, row by row. Returns the rows changed.
 * Rows are read and written through the driver's PDO when it's reachable: the tables are plain
 * SQLite tables underneath, and parsing tens of thousands of small UPDATEs as MySQL is slow.
 */
function noveo_search_replace(array $tables, array $map, $needle, $pdo = null) {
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
		foreach ($text as $col) {
			if ($col === $pk) continue;
			if ($pdo) {
				$changed += noveo_search_replace_pdo($pdo, $table, $pk, $col, $map, $needle);
				continue;
			}
			$like = $wpdb->prepare('LIKE %s', '%' . $wpdb->esc_like($needle) . '%');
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

/** One column's addresses, through PDO: instr() is as case-sensitive as the replacement. */
function noveo_search_replace_pdo(PDO $pdo, $table, $pk, $col, array $map, $needle) {
	$q = function ($name) { return '"' . str_replace('"', '""', $name) . '"'; };
	$select = $pdo->prepare('SELECT ' . $q($pk) . ', ' . $q($col) . ' FROM ' . $q($table) . ' WHERE instr(' . $q($col) . ', ?) > 0 AND ' . $q($pk) . ' > ? ORDER BY ' . $q($pk) . ' LIMIT 2000');
	$first = $pdo->prepare('SELECT ' . $q($pk) . ', ' . $q($col) . ' FROM ' . $q($table) . ' WHERE instr(' . $q($col) . ', ?) > 0 ORDER BY ' . $q($pk) . ' LIMIT 2000');
	$update = $pdo->prepare('UPDATE ' . $q($table) . ' SET ' . $q($col) . ' = ? WHERE ' . $q($pk) . ' = ?');
	$changed = 0;
	$last = null;
	do {
		$stmt = $last === null ? $first : $select;
		$stmt->execute($last === null ? array($needle) : array($needle, $last));
		$rows = $stmt->fetchAll(PDO::FETCH_NUM);
		foreach ($rows as $row) {
			$last = $row[0];
			if (!is_string($row[1])) continue;
			$new = noveo_replace_value($row[1], $map);
			if ($new !== $row[1]) {
				$update->execute(array($new, $row[0]));
				$changed++;
			}
		}
	} while (count($rows) === 2000);
	return $changed;
}

/** Tells the page how far the import is, when PHP runs in Playground. */
function noveo_progress($phase, $fraction) {
	if (function_exists('post_message_to_js')) post_message_to_js(json_encode(array('noveoImport' => $phase, 'fraction' => min(1, $fraction))));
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

	$t0 = microtime(true);
	$importer = new Noveo_Importer($from, $to);
	$importer->commit(true);
	$size = max(1, (int) @filesize($cfg['sqlPath']));
	noveo_split_sql($fh, array($importer, 'statement'), function ($at) use ($size) {
		noveo_progress('import', $at / $size);
	});
	$importer->finish();
	$importer->commit(false);
	noveo_progress('addresses', 1);
	$t1 = microtime(true);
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
	$importer->commit(true); // one transaction for the replacement, not one per row
	foreach ($olds as $old) {
		$host = parse_url(preg_match('~^[a-z][a-z0-9+.-]*:~i', $old) ? $old : 'http://' . ltrim($old, '/'), PHP_URL_HOST);
		if ($host) $replaced += noveo_search_replace($tables, noveo_url_map(array($old), $new_url), $host, $importer->pdo());
	}
	$importer->commit(false);
	$t2 = microtime(true);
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
		'seconds' => array('import' => round($t1 - $t0, 2), 'addresses' => round($t2 - $t1, 2), 'rest' => round(microtime(true) - $t2, 2)),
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
