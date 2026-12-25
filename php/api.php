<?php
/* ===================================================================
   api.php — Tavern Table on ordinary shared web hosting (cPanel, Apache
   or LiteSpeed, PHP 7.4 or newer with pdo_sqlite). No Node, no shell,
   nothing that keeps running: every request is short, and the page
   asks for news about once a second (polling) instead of keeping a
   connection open.

   The same HTTP API as server.js (api/hello, write, doc, presence,
   campaigns, backup, restore, register, login, logout, me, admin/*),
   plus api/poll and api/leave, which stand in for server.js's live
   stream. .htaccess sends api/<route> here as api.php?r=<route>;
   without mod_rewrite the page calls api.php?r=<route> itself.

   Settings: copy config.sample.php to config.php and edit it.
   The table is saved in one SQLite file in the data folder.
   =================================================================== */
error_reporting(E_ALL);
ini_set('display_errors', '0');

/* ------------------------------------------------------------ options */
$TT = array(
  'accounts' => true,       // everyone signs in with their own name and password
  'invite_code' => '',      // when set, making an account needs this code
  'password' => '',         // without accounts: one shared table password ('' = anyone)
  'data_dir' => __DIR__ . '/tt-data',
  'trust_proxy' => false,   // only behind a proxy you control that sets X-Forwarded-For/-Proto
  'poll_wait' => 0,         // seconds a poll may wait for news (0 = answer at once; keep 0 on shared hosting)
  'poll_fast' => 600,       // ms between polls while things are happening
  'poll_slow' => 1500,      // ms between polls when it's quiet
  'poll_hidden' => 6000,    // ms between polls while the tab is in the background
  'max_peers' => 40,
);
$cfgFile = getenv('TT_CONFIG') ?: __DIR__ . '/config.php';
if (is_file($cfgFile)) {
  $c = include $cfgFile;
  if (is_array($c)) $TT = array_merge($TT, $c);
}
define('ACCOUNTS', !empty($TT['accounts']));
define('PASSWORD', ACCOUNTS ? '' : (string) $TT['password']);
define('MAX_DOC', 300 * 1024);
define('MAX_BODY', 1024 * 1024);
define('MAX_PRESENCE', 6 * 1024);
define('PEER_TTL', 75000); // a page that stops asking is gone after this many ms
define('PATH_RE', '/^[a-z]{1,20}\/[A-Za-z0-9_~:@+-][A-Za-z0-9_.~:@+-]{0,119}$/D');
define('CAMP_RE', '/^[a-z0-9-]{1,40}$/D');
define('NAME_RE', '/^[^\x{0000}-\x{001f}\x{007f}<>]{2,40}$/uD');
define('SESSION_DAYS', 60);
define('ATTEMPT_MAX', 10);
define('ATTEMPT_MS', 5 * 60 * 1000);
$COLORS = array('#e0a43a', '#5fb2d9', '#d9675f', '#7cc576', '#b98ee0', '#e88fb8', '#62c7b5', '#d9c25f', '#8c9de8', '#e08a4f');

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');

/* ------------------------------------------------------------ helpers */
class Reply extends Exception {
  public $status;
  public $body;
  function __construct($status, $body) {
    parent::__construct('reply');
    $this->status = $status;
    $this->body = $body;
  }
}
function json_out($status, $obj, $cache = 'no-store') {
  $text = is_string($obj) ? $obj : enc($obj);
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: ' . $cache);
  // bigger answers go out compressed (unless the host or PHP compresses already)
  if (strlen($text) > 1400) gzip_out();
  echo $text;
  exit;
}
function gzip_out() {
  static $on = false;
  if ($on || !extension_loaded('zlib') || ini_get('zlib.output_compression') || headers_sent()) return;
  $on = true;
  ob_start('ob_gzhandler');
}
function enc($v) {
  $s = json_encode($v, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PARTIAL_OUTPUT_ON_ERROR);
  return $s === false ? 'null' : $s;
}
function now_ms() {
  return (int) floor(microtime(true) * 1000);
}
function is_obj($v) {
  return $v instanceof stdClass;
}
function deep_merge($a, $b) {
  $out = is_obj($a) ? clone $a : new stdClass();
  foreach (get_object_vars($b) as $k => $v) {
    if (is_obj($v) && isset($out->$k) && is_obj($out->$k)) $out->$k = deep_merge($out->$k, $v);
    else $out->$k = $v;
  }
  return $out;
}
function prop($o, $k) {
  return is_obj($o) && property_exists($o, $k) ? $o->$k : null;
}
function has($o, $k) {
  return is_obj($o) && property_exists($o, $k);
}
function ulen($s) {
  return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : preg_match_all('/./su', $s);
}
function nfkc($s) {
  if (class_exists('Normalizer')) {
    $n = Normalizer::normalize($s, Normalizer::FORM_KC);
    if (is_string($n)) return $n;
  }
  return $s;
}
function lower($s) {
  return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
}
function utrim($s) {
  return preg_replace('/^[\s\x{00a0}\x{feff}\x{2000}-\x{200a}\x{2028}\x{2029}\x{3000}]+|[\s\x{00a0}\x{feff}\x{2000}-\x{200a}\x{2028}\x{2029}\x{3000}]+$/u', '', $s) ?? trim($s);
}
function b64url($bytes) {
  return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}
function is_chunk($p) {
  return strpos($p, 'mapchunks/') === 0;
}
// homebrew belongs to the whole game: it lives in the main table and every campaign sees it
// (the shared homebrew library too: one library for everyone on this site)
function is_global($p) {
  return (bool) preg_match('/^(homebrew|accounts|art|library|campaigns)\//', $p);
}
function read_body($limit = MAX_BODY) {
  $len = isset($_SERVER['CONTENT_LENGTH']) ? (int) $_SERVER['CONTENT_LENGTH'] : 0;
  if ($len > $limit) throw new Reply(413, array('code' => 'quota_exceeded', 'message' => 'too large'));
  $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
  if ($raw === false) $raw = '';
  if (strlen($raw) > $limit) throw new Reply(413, array('code' => 'quota_exceeded', 'message' => 'too large'));
  if ($raw === '') return new stdClass();
  $v = json_decode($raw, false, 512);
  if (json_last_error() !== JSON_ERROR_NONE) throw new Reply(400, array('code' => 'unavailable', 'message' => 'bad json'));
  return is_obj($v) ? $v : new stdClass();
}
function client_ip() {
  global $TT;
  if (!empty($TT['trust_proxy'])) {
    // the right-most address was added by our own proxy; earlier ones can be made up by the client
    $list = array_values(array_filter(array_map('trim', explode(',', isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? $_SERVER['HTTP_X_FORWARDED_FOR'] : ''))));
    if ($list) return $list[count($list) - 1];
  }
  return isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '?';
}
function is_https() {
  global $TT;
  if (!empty($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) !== 'off') return true;
  if (isset($_SERVER['REQUEST_SCHEME']) && strtolower($_SERVER['REQUEST_SCHEME']) === 'https') return true;
  if (!empty($TT['trust_proxy'])) {
    $p = isset($_SERVER['HTTP_X_FORWARDED_PROTO']) ? $_SERVER['HTTP_X_FORWARDED_PROTO'] : '';
    return strtolower(trim(explode(',', $p)[0])) === 'https';
  }
  return false;
}
function is_local() {
  $a = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '';
  return in_array($a, array('127.0.0.1', '::1', '::ffff:127.0.0.1'), true);
}

/* ---------------------------------------------------------- database */
// One SQLite file in the data folder. Its name has a random part, so
// even a host that ignores .htaccess won't hand it out to a guess.
function setup_problem() {
  if (!class_exists('PDO') || !in_array('sqlite', PDO::getAvailableDrivers(), true)) {
    return 'This PHP has no SQLite (pdo_sqlite). In cPanel, open "Select PHP Version" → Extensions and tick pdo_sqlite.';
  }
  if (PHP_VERSION_ID < 70400) return 'Tavern Table needs PHP 7.4 or newer. Pick a newer PHP version in cPanel.';
  return null;
}
function data_dir() {
  global $TT;
  return rtrim((string) $TT['data_dir'], '/\\');
}
function protect_dir($dir) {
  if (!is_file($dir . '/.htaccess')) {
    @file_put_contents($dir . '/.htaccess', "# nothing in here is for the web\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
  }
  if (!is_file($dir . '/index.html')) @file_put_contents($dir . '/index.html', '');
}
function db() {
  static $pdo = null;
  if ($pdo) return $pdo;
  $dir = data_dir();
  if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
    throw new Reply(500, array('tavern' => 1, 'code' => 'unavailable', 'error' => 'The data folder can’t be made. Create a folder named ' . basename($dir) . ' next to api.php and make it writable (permissions 755).'));
  }
  if (!is_writable($dir)) {
    throw new Reply(500, array('tavern' => 1, 'code' => 'unavailable', 'error' => 'The data folder ' . basename($dir) . ' isn’t writable. Set its permissions to 755 (or 775) in the File Manager.'));
  }
  protect_dir($dir);
  $found = glob($dir . '/table-*.sqlite');
  $file = $found ? $found[0] : $dir . '/table-' . bin2hex(random_bytes(8)) . '.sqlite';
  $pdo = new PDO('sqlite:' . $file, null, null, array(PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 10));
  $pdo->exec('PRAGMA busy_timeout = 10000');
  if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 1) {
    @chmod($file, 0600);
    try {
      $pdo->exec('PRAGMA journal_mode = WAL'); // fails quietly on file systems that can't share memory
    } catch (Exception $e) { /* keep the default journal */ }
    $pdo->exec('BEGIN IMMEDIATE');
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 1) {
      $pdo->exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)');
      $pdo->exec("INSERT OR IGNORE INTO meta VALUES ('seq', 0), ('pseq', 0), ('floor', 0)");
      // d is NULL for a deleted document (kept a while so pages that poll hear about it)
      $pdo->exec('CREATE TABLE IF NOT EXISTS docs (cid TEXT NOT NULL, p TEXT NOT NULL, d TEXT, seq INTEGER NOT NULL, g INTEGER NOT NULL, PRIMARY KEY (cid, p))');
      $pdo->exec('CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq)');
      $pdo->exec('CREATE TABLE IF NOT EXISTS chunks (cid TEXT NOT NULL, p TEXT NOT NULL, d TEXT NOT NULL, PRIMARY KEY (cid, p))');
      $pdo->exec('CREATE TABLE IF NOT EXISTS campaigns (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created INTEGER)');
      $pdo->exec('CREATE TABLE IF NOT EXISTS users (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, key TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, admin INTEGER NOT NULL, dm INTEGER NOT NULL, created INTEGER)');
      $pdo->exec('CREATE TABLE IF NOT EXISTS sessions (h TEXT PRIMARY KEY, uid TEXT NOT NULL, exp INTEGER NOT NULL, created INTEGER)');
      $pdo->exec('CREATE TABLE IF NOT EXISTS peers (peer TEXT PRIMARY KEY, cid TEXT NOT NULL, uid TEXT, sess TEXT, owner INTEGER NOT NULL, presence TEXT NOT NULL, t INTEGER NOT NULL, seen INTEGER NOT NULL)');
      $pdo->exec('CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, t INTEGER NOT NULL)');
      $pdo->exec('CREATE INDEX IF NOT EXISTS attempts_ip ON attempts (ip)');
      $pdo->exec('PRAGMA user_version = 1');
    }
    $pdo->exec('COMMIT');
  }
  // per connection: WAL makes NORMAL safe (a crash can lose the last write, never corrupt the file)
  $pdo->exec('PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY');
  return $pdo;
}
// prepared statements are kept for the rest of the request: the same few queries run again and again
function q($sql, $args = array()) {
  static $cache = array();
  $st = isset($cache[$sql]) ? $cache[$sql] : ($cache[$sql] = db()->prepare($sql));
  $st->execute($args);
  return $st;
}
// one value or one row; the cursor is closed so no read stays open
function q1($sql, $args = array()) {
  $st = q($sql, $args);
  $v = $st->fetchColumn();
  $st->closeCursor();
  return $v === false ? null : $v;
}
function qrow($sql, $args = array()) {
  $st = q($sql, $args);
  $r = $st->fetch(PDO::FETCH_ASSOC);
  $st->closeCursor();
  return $r ?: null;
}
// one writer at a time (BEGIN IMMEDIATE); nested calls join the outer transaction
function tx($fn) {
  static $depth = 0;
  if ($depth > 0) return $fn();
  db()->exec('BEGIN IMMEDIATE');
  $depth++;
  try {
    $r = $fn();
    $depth--;
    db()->exec('COMMIT');
    return $r;
  } catch (Throwable $e) {
    $depth--;
    try {
      db()->exec('ROLLBACK');
    } catch (Throwable $e2) { /* already closed */ }
    throw $e;
  }
}
function bump($k) {
  q('UPDATE meta SET v = v + 1 WHERE k = ?', array($k));
  return (int) q1('SELECT v FROM meta WHERE k = ?', array($k));
}
function meta($k) {
  return (int) q1('SELECT v FROM meta WHERE k = ?', array($k));
}
// seq, pseq and floor in one query
function meta_all() {
  $m = array('seq' => 0, 'pseq' => 0, 'floor' => 0);
  foreach (q('SELECT k, v FROM meta')->fetchAll(PDO::FETCH_NUM) as $r) $m[$r[0]] = (int) $r[1];
  return $m;
}

/* ---------------------------------------------------------- documents */
function campaign_exists($cid) {
  return $cid === 'main' || q1('SELECT 1 FROM campaigns WHERE id = ?', array($cid)) !== null;
}
// Who runs a campaign: the people it names, or (one that names nobody) whoever has the DM role.
// So someone can be the DM of their own campaign and a player in all the others. Names without an account here don't
// count (a campaign that came in with a backup from another table): it would have no DM at all.
function runs_it($user, $cid) {
  static $seen = array(); // asked for every document of a snapshot
  $k = $cid . '|' . $user['id'];
  if (!isset($seen[$k])) {
    $c = get_doc('main', 'campaigns/' . $cid);
    $l = array_filter(is_obj($c) && is_array(prop($c, 'dm')) ? $c->dm : array(), function ($id) use ($user) {
      return is_string($id) && ($id === $user['id'] || user_by_id($id));
    });
    $seen[$k] = $l ? in_array($user['id'], $l, true) : !empty($user['dm']);
  }
  return $seen[$k];
}
// For the list of campaigns: who plays in each, the dates that are set, when something last happened.
function camp_sum($cid) {
  $heroes = array();
  $dates = array();
  foreach (q("SELECT p, d FROM docs WHERE cid = ? AND p >= 'chars/' AND p < 'chars0' AND d IS NOT NULL ORDER BY p LIMIT 40", array($cid))->fetchAll(PDO::FETCH_NUM) as $r) {
    $d = json_decode($r[1], false, 512);
    if (!is_obj($d)) continue;
    $h = array('id' => substr($r[0], 6));
    foreach (array('name', 'race', 'subrace', 'cls', 'level', 'owner', 'color', 'claim') as $k) if (prop($d, $k) !== null) $h[$k] = $d->$k;
    if (is_string(prop($d, 'portrait')) && strlen($d->portrait) < 30000) $h['portrait'] = $d->portrait;
    $heroes[] = $h;
  }
  foreach (q("SELECT d FROM docs WHERE cid = ? AND p >= 'dates/' AND p < 'dates0' AND d IS NOT NULL ORDER BY p LIMIT 20", array($cid))->fetchAll(PDO::FETCH_NUM) as $r) {
    $d = json_decode($r[0], false, 512);
    if (is_obj($d)) $dates[] = array('at' => prop($d, 'at'), 'tz' => prop($d, 'tz'), 'rep' => prop($d, 'rep'));
  }
  $l = q1("SELECT d FROM docs WHERE cid = ? AND p >= 'log/' AND p < 'log0' AND d IS NOT NULL ORDER BY seq DESC LIMIT 1", array($cid));
  $l = $l === null ? null : json_decode($l, false, 512);
  return array('heroes' => $heroes, 'dates' => $dates, 'last' => is_obj($l) && is_numeric(prop($l, 'ts')) ? (int) $l->ts : 0);
}
function registry() {
  $out = array();
  foreach (q('SELECT id, name, created FROM campaigns ORDER BY n')->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $c = array('id' => $r['id'], 'name' => $r['name']);
    if ($r['created'] !== null) $c['created'] = (int) $r['created'];
    $out[] = $c;
  }
  return $out;
}
function get_doc($cid, $p) {
  if (is_global($p)) $cid = 'main';
  $txt = is_chunk($p)
    ? q1('SELECT d FROM chunks WHERE cid = ? AND p = ?', array($cid, $p))
    : q1('SELECT d FROM docs WHERE cid = ? AND p = ?', array($cid, $p));
  return $txt === null ? null : json_decode($txt, false, 512);
}
function put_doc($cid, $p, $text) {
  $seq = bump('seq');
  q('INSERT OR REPLACE INTO docs (cid, p, d, seq, g) VALUES (?, ?, ?, ?, ?)', array($cid, $p, $text, $seq, is_global($p) ? 1 : 0));
  // now and then forget old deletions; a page that polls from before then gets a fresh snapshot
  if ($seq % 500 === 0) {
    $cut = $seq - 20000;
    if ($cut > 0) {
      q('DELETE FROM docs WHERE d IS NULL AND seq <= ?', array($cut));
      q("UPDATE meta SET v = MAX(v, ?) WHERE k = 'floor'", array($cut));
    }
  }
}
// apply one write; returns null or an error code. $user is the signed-in
// person in accounts mode (their permissions are checked); null means trusted.
function apply_write($cid, $op, $user) {
  $p = prop($op, 'p');
  if (!is_string($p) || !preg_match(PATH_RE, $p)) return 'invalid_argument';
  if (is_global($p)) $cid = 'main';
  $t = prop($op, 't');
  return tx(function () use ($cid, $p, $t, $op, $user) {
    if ($user && $t === 'del' && !allowed($cid, $p, $op, is_chunk($p) ? null : get_doc($cid, $p), null, $user)) return 'permission_denied';
    if ($t === 'del') {
      if (is_chunk($p)) q('DELETE FROM chunks WHERE cid = ? AND p = ?', array($cid, $p));
      else put_doc($cid, $p, null);
      return null;
    }
    $d = prop($op, 'd');
    if (!is_obj($d)) return 'invalid_argument';
    if ($t === 'set') $next = $d;
    elseif ($t === 'upd') {
      $cur = get_doc($cid, $p);
      if (!is_obj($cur)) return 'invalid_argument'; // the page re-sends a set where that is meant
      $next = deep_merge($cur, $d);
    } else return 'invalid_argument';
    if ($user && !allowed($cid, $p, $op, is_chunk($p) ? null : get_doc($cid, $p), $next, $user)) return 'permission_denied';
    // "only if these parts are still what I saw": two people drawing from one deck, or buying the last one.
    // Checked after the permissions, so it can't be used to guess at things a person may not see.
    $was = prop($op, 'was');
    if ($t === 'upd' && $was !== null) {
      $cur = get_doc($cid, $p);
      if (!is_obj($was)) return 'changed';
      foreach (get_object_vars($was) as $k => $v) if (!same(prop($cur, $k), $v)) return 'changed';
    }
    $text = enc($next);
    if (strlen($text) > MAX_DOC) return 'invalid_argument';
    if (is_chunk($p)) {
      // pieces are fetched when needed, not sent to everyone
      q('INSERT OR REPLACE INTO chunks (cid, p, d) VALUES (?, ?, ?)', array($cid, $p, $text));
      return null;
    }
    put_doc($cid, $p, $text);
    return null;
  });
}

/* ------------------------------------------------ permissions (accounts) */
// $cur: the document now (null if missing), $next: after the write (null for a delete)
function same($a, $b) {
  return enc($a) === enc($b);
}
// every part of a document except these is the same before and after
function same_but($cur, $next, $keys) {
  if (!is_obj($cur) || !is_obj($next)) return false;
  foreach (array_keys(get_object_vars($cur) + get_object_vars($next)) as $k) {
    $k = (string) $k;
    if (!in_array($k, $keys, true) && !same(prop($cur, $k), prop($next, $k))) return false;
  }
  return true;
}
// campaigns/<id>: what a campaign is about, and who runs it. Making, renaming and deleting go through api/campaigns.
define('CAMP_PIC', '/^(|pic:[a-z0-9-]{1,60}(\.[0-9a-f]{6})?|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]{1,60000})$/D');
function camp_allowed($id, $cur, $next, $user) {
  if (!$next || !campaign_exists($id) || !(!empty($user['admin']) || runs_it($user, $id))) return false;
  if (!same_but(is_obj($cur) ? $cur : new stdClass(), $next, array('desc', 'pic', 'dm', 'arch', 'updated'))) return false;
  foreach (array('desc' => 2000, 'pic' => 61000) as $k => $max) if (has($next, $k) && (!is_string($next->$k) || ulen($next->$k) > $max)) return false;
  if (!preg_match(CAMP_PIC, (string) prop($next, 'pic'))) return false;
  foreach (array('arch', 'updated') as $k) if (has($next, $k) && !is_int($next->$k) && !is_float($next->$k)) return false;
  $dm = prop($next, 'dm');
  if (same(is_obj($cur) ? prop($cur, 'dm') : null, $dm)) return true;
  if (!is_array($dm) || !$dm || count($dm) > 10) return false;
  foreach ($dm as $x) if (!is_string($x) || !user_by_id($x)) return false;
  return true;
}
function allowed($cid, $p, $op, $cur, $next, $user) {
  $i = strpos($p, '/');
  $col = substr($p, 0, $i);
  $id = substr($p, $i + 1);
  $dm = is_global($p) ? !empty($user['dm']) : runs_it($user, $cid); // what belongs to every campaign isn't up to the DM of one
  $me = $user['id'];
  $d = prop($op, 'd');
  if ($col === 'campaigns') return camp_allowed($id, $cur, $next, $user);
  if ($col === 'accounts') {
    // only your own public profile, only these fields; the DM flag goes through the admin endpoint
    if ($id !== $me || prop($op, 't') !== 'upd' || !$cur || !is_obj($d)) return false;
    foreach (get_object_vars($d) as $k => $v) if (!in_array((string) $k, array('name', 'color', 'playing'), true)) return false;
    if (has($d, 'name') && (!is_string($d->name) || utrim($d->name) === '' || ulen($d->name) > 40)) return false;
    if (has($d, 'color') && (!is_string($d->color) || !preg_match('/^#[0-9a-fA-F]{3,8}$/D', $d->color))) return false;
    if (has($d, 'playing') && !is_obj($d->playing)) return false;
    return true;
  }
  if ($col === 'party' || $col === 'init') return true;
  if ($col === 'game') {
    if ($dm) return true;
    // players end their turn and share party coins; the scene, combat and campaign name are the DM's
    if ($p !== 'game/state' || !$next) return false;
    // the parts players change; everything else is the DM's
    return same_but(is_obj($cur) ? $cur : new stdClass(), $next, array('turn', 'round', 'coins'));
  }
  if ($col === 'library') return library_allowed($cid, $id, $cur, $next, $user);
  if ($dm) return true;
  if ($col === 'art') {
    // the picture of a kind of monster: anyone who runs a campaign
    foreach (array_merge(array(array('id' => 'main')), registry()) as $c) if (runs_it($user, $c['id'])) return true;
    return false;
  }
  $owns = function ($x) use ($me) {
    return is_obj($x) && prop($x, 'owner') === $me;
  };
  $ownsHero = function ($ch) use ($cid, $me) {
    if (!is_string($ch) || $ch === '') return false;
    $doc = get_doc($cid, 'chars/' . $ch);
    return is_obj($doc) && prop($doc, 'owner') === $me;
  };
  // a hero the DM left for someone to take
  if ($col === 'chars' && $cur && $next && prop($cur, 'claim') && !prop($cur, 'owner') && prop($next, 'owner') === $me) return true;
  if ($col === 'chars' || $col === 'templates') return (!$cur || $owns($cur)) && (!$next || $owns($next));
  if ($col === 'tokens') {
    $mine = function ($x) use ($owns, $ownsHero, $me) {
      return $owns($x) || in_list(prop($x, 'ctl'), $me) || $ownsHero(prop($x, 'char'));
    };
    if ($cur && $next && (!same(prop($cur, 'c'), prop($next, 'c')) || !same(prop($cur, 'r'), prop($next, 'r'))) && prop(get_doc($cid, 'game/state'), 'pause')) return false;
    return (!$cur || $mine($cur)) && (!$next || $mine($next));
  }
  if ($col === 'log') {
    if (!$next) return false; // only the DM clears the log
    return (!$cur || prop($cur, 'by') === $me) && prop($next, 'by') === $me;
  }
  if ($col === 'homebrew') return (!$cur || prop($cur, 'by') === $me) && (!$next || prop($next, 'by') === $me);
  $by = function ($x) use ($me) {
    return is_obj($x) && prop($x, 'by') === $me;
  };
  if ($col === 'macros') return (!$cur || $by($cur)) && (!$next || $by($next));
  if ($col === 'journal') {
    if (!$cur || $by($cur)) return !$next || $by($next);
    // someone else's page they may edit: the words, not who sees it
    $can = prop($cur, 'edit') === 'all' || in_list(prop($cur, 'edit'), $me);
    $sees = prop($cur, 'see') === 'all' || in_list(prop($cur, 'see'), $me);
    return $next && $can && $sees && same_but($cur, $next, array('title', 'body', 'updated'));
  }
  if ($col === 'objs') {
    $opts = prop(get_doc($cid, 'game/state'), 'opts');
    if ($next && is_obj($opts) && prop($opts, 'draw') === 0) return false;
    if ($cur && !$by($cur)) return false;
    return !$next || ($by($next) && in_array(prop($next, 'ly'), array('map', 'tok'), true) && in_array(prop($next, 'k'), array('draw', 'text', 'img', 'shape'), true));
  }
  if ($col === 'decks') return $cur && $next && prop($cur, 'vis') !== 'dm' && prop($cur, 'open') && same_but($cur, $next, array('left', 'disc'));
  if ($col === 'hands') {
    if ($id === $me) return !$next || $owns($next);
    // handing a card to someone else: it can only be added
    if (!$next || prop($next, 'owner') !== $id) return false;
    if (!$cur) return same_but((object) array('owner' => $id), $next, array('cards'));
    if (!same_but($cur, $next, array('cards')) || !is_obj(prop($next, 'cards'))) return false;
    foreach (is_obj(prop($cur, 'cards')) ? get_object_vars($cur->cards) : array() as $k => $v) if (!same($v, prop($next->cards, $k))) return false;
    return true;
  }
  if ($col === 'shops') return $cur && $next && prop($cur, 'vis') === 'all' && prop($cur, 'open') && same_but($cur, $next, array('items'));
  if ($col === 'dates') {
    // the DM sets the date; everyone else says whether they can come, and only for themselves
    if (!$cur || !$next || !same_but($cur, $next, array('ans')) || !is_obj(prop($next, 'ans'))) return false;
    $was = is_obj(prop($cur, 'ans')) ? $cur->ans : new stdClass();
    $a = prop($next->ans, $me);
    if ($a !== null) {
      if (!is_obj($a) || !in_array(prop($a, 'v'), array('y', 'm', 'n'), true) || !same_but(new stdClass(), $a, array('v', 'n', 'at'))) return false;
      $n = prop($a, 'n');
      $at = prop($a, 'at');
      if (($n !== null && (!is_string($n) || strlen($n) > 240)) || ($at !== null && !is_int($at) && !is_float($at))) return false;
    }
    return same_but($was, $next->ans, array((string) $me));
  }
  if ($col === 'scenes') {
    // players open and close ordinary doors, nothing else
    if (!$cur || !$next || !same_but($cur, $next, array('open')) || !is_obj(prop($next, 'open'))) return false;
    $doors = array();
    foreach (is_array(prop($cur, 'walls')) ? $cur->walls : array() as $w) if (is_array($w) && isset($w[4]) && $w[4] === 'd') $doors[door_key($w)] = 1;
    $was = is_obj(prop($cur, 'open')) ? $cur->open : new stdClass();
    foreach (get_object_vars($next->open) as $k => $v) if (!same(prop($was, $k), $v) && !(isset($doors[$k]) && ($v === 0 || $v === 1))) return false;
    return true;
  }
  // mapchunks, encounters, art, music, roll tables, DM notes and anything else: the DM's
  return false;
}
// The shared homebrew library (library/<id of the homebrew entry it came from>). Only the person who made the
// entry shares it, and only homebrew: official book content (origin "official" or private, vis "me") can never
// go in, whoever asks, DMs included. The sharer can take it off again; the table owner can remove anything.
function official_doc($d) {
  return is_obj($d) && (prop($d, 'origin') === 'official' || has($d, 'vis'));
}
function library_allowed($cid, $id, $cur, $next, $user) {
  if (!$next) return $cur && (prop($cur, 'by') === $user['id'] || !empty($user['admin']));
  if ($cur && prop($cur, 'by') !== $user['id']) return false;
  if (!is_obj($next) || prop($next, 'by') !== $user['id'] || !is_obj(prop($next, 'doc')) || official_doc($next->doc) || official_doc($next)) return false;
  $kind = prop($next, 'kind');
  if (!in_array($kind, array('feat', 'item', 'spell', 'monster', 'subclass', 'class', 'race', 'background'), true) || prop($next->doc, 'kind') !== $kind) return false;
  $orig = get_doc($cid, 'homebrew/' . $id);
  // a copy taken from the library (from) stays the original maker's to share
  return is_obj($orig) && prop($orig, 'by') === $user['id'] && !official_doc($orig) && !has($orig, 'from');
}
// account profiles never carry a password hash out of the server (old PIN accounts did)
function pub_text($p, $text) {
  if (!ACCOUNTS || strpos($p, 'accounts/') !== 0 || (strpos($text, '"hash"') === false && strpos($text, '"salt"') === false)) return $text;
  $d = json_decode($text, false, 512);
  if (!is_obj($d)) return $text;
  unset($d->hash, $d->salt);
  return enc($d);
}
function pub_doc($p, $d) {
  if (!ACCOUNTS || !is_obj($d) || strpos($p, 'accounts/') !== 0) return $d;
  $o = clone $d;
  unset($o->hash, $o->salt);
  return $o;
}

/* ----------------------------------------------------------- accounts */
function name_key($n) {
  return lower(utrim(nfkc((string) $n)));
}
function user_row($r) {
  return $r ? array('id' => $r['id'], 'name' => $r['name'], 'key' => $r['key'], 'hash' => $r['hash'], 'admin' => (int) $r['admin'], 'dm' => (int) $r['dm'], 'created' => $r['created'] === null ? null : (int) $r['created'], 'n' => (int) $r['n']) : null;
}
function user_by_id($id) {
  return user_row(qrow('SELECT * FROM users WHERE id = ?', array((string) $id)));
}
function user_by_name($n) {
  return user_row(qrow('SELECT * FROM users WHERE key = ?', array(name_key($n))));
}
function public_user($u) {
  return $u ? array('id' => $u['id'], 'name' => $u['name'], 'dm' => !empty($u['dm']), 'admin' => !empty($u['admin'])) : null;
}
// bcrypt reads at most 72 bytes, so the (normalised) password is hashed first
function pw_hash($password) {
  return 'bc1$' . password_hash(base64_encode(hash('sha384', nfkc($password), true)), PASSWORD_DEFAULT);
}
function check_password($u, $password) {
  static $dummy = null;
  if (!$u) {
    // an unknown name costs the same time as a wrong password
    if (!$dummy) $dummy = password_hash('x', PASSWORD_DEFAULT);
    password_verify('y', $dummy);
    return false;
  }
  $h = $u['hash'];
  if (strpos($h, 'bc1$') === 0) return password_verify(base64_encode(hash('sha384', nfkc($password), true)), substr($h, 4));
  if (strpos($h, 'scrypt$') === 0) {
    // an account brought over from server.js (scrypt N=16384, r=8, p=1, 64 bytes, the hex salt as text)
    $parts = explode('$', $h);
    if (count($parts) !== 3 || strlen($parts[1]) !== 32 || !function_exists('sodium_crypto_pwhash_scryptsalsa208sha256')) return false;
    try {
      // libsodium picks N=16384, r=8, p=1 from these limits
      $key = sodium_crypto_pwhash_scryptsalsa208sha256(64, nfkc($password), $parts[1], 524288, 33554432);
    } catch (Throwable $e) {
      return false;
    }
    if (!hash_equals($parts[2], bin2hex($key))) return false;
    q('UPDATE users SET hash = ? WHERE id = ?', array(pw_hash($password), $u['id'])); // move to this server's hash
    return true;
  }
  return false;
}
// the signed-in person: one query (session joined with its account)
function session_of() {
  $tok = isset($_COOKIE['tt_session']) ? (string) $_COOKIE['tt_session'] : '';
  if ($tok === '' || !preg_match('/^[A-Za-z0-9_-]{20,100}$/D', $tok)) return null;
  $h = hash('sha256', $tok);
  $r = qrow('SELECT s.exp AS s_exp, u.* FROM sessions s LEFT JOIN users u ON u.id = s.uid WHERE s.h = ?', array($h));
  if (!$r) return null;
  if (!((int) $r['s_exp'] > now_ms())) {
    q('DELETE FROM sessions WHERE h = ?', array($h));
    return null;
  }
  return $r['id'] !== null ? array('h' => $h, 'user' => user_row($r)) : null;
}
function session_cookie($value, $maxAge) {
  header('Set-Cookie: tt_session=' . $value . '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' . $maxAge . (is_https() ? '; Secure' : ''), false);
}
function start_session($u) {
  $tok = b64url(random_bytes(32));
  $now = now_ms();
  q('INSERT INTO sessions (h, uid, exp, created) VALUES (?, ?, ?, ?)', array(hash('sha256', $tok), $u['id'], $now + SESSION_DAYS * 86400000, $now));
  if (mt_rand(1, 20) === 1) q('DELETE FROM sessions WHERE exp < ?', array($now));
  session_cookie($tok, SESSION_DAYS * 24 * 3600);
}
// the pages of ended sessions leave the table
function drop_dead_peers() {
  $n = q('DELETE FROM peers WHERE sess IS NOT NULL AND sess NOT IN (SELECT h FROM sessions)')->rowCount();
  if ($n) bump('pseq');
}
// the public profile everyone at the table sees (main table, like every account)
function write_profile($u, $extra = null) {
  global $COLORS;
  $p = 'accounts/' . $u['id'];
  $idx = (int) q1('SELECT COUNT(*) FROM users WHERE n < ?', array($u['n']));
  $doc = (object) array('name' => $u['name'], 'color' => $COLORS[$idx % count($COLORS)], 'playing' => new stdClass(), 'created' => $u['created']);
  $cur = pub_doc($p, get_doc('main', $p));
  if (is_obj($cur)) foreach (get_object_vars($cur) as $k => $v) $doc->$k = $v;
  if (is_obj($extra)) foreach (get_object_vars($extra) as $k => $v) $doc->$k = $v;
  unset($doc->dm);
  $doc->dm = $u['dm'] ? 1 : 0;
  apply_write('main', (object) array('t' => 'set', 'p' => $p, 'd' => $doc), null);
}
// login and register attempts per address: at most 10 in 5 minutes
function too_many($who = null, $max = ATTEMPT_MAX) {
  $ip = $who === null ? client_ip() : $who;
  $now = now_ms();
  return tx(function () use ($ip, $now, $max) {
    q('DELETE FROM attempts WHERE t < ?', array($now - ATTEMPT_MS));
    q('INSERT INTO attempts (ip, t) VALUES (?, ?)', array($ip, $now));
    return (int) q1('SELECT COUNT(*) FROM attempts WHERE ip = ?', array($ip)) > $max;
  });
}
function authorized() {
  if (PASSWORD === '') return true;
  $k = isset($_GET['key']) ? (string) $_GET['key'] : '';
  return hash_equals(hash('sha256', PASSWORD), hash('sha256', $k));
}

/* ------------------------------------------------------- import / backup */
// A server.js data folder (table.json, chunks/, campaigns.json, campaigns/<id>/,
// users.json) put into the data folder as "table-data" is brought in once.
function import_table_data() {
  $src = data_dir() . '/table-data';
  if (!is_dir($src) || is_file($src . '/.imported')) return;
  $readJson = function ($f) {
    if (!is_file($f)) return null;
    $v = json_decode((string) file_get_contents($f), false, 512);
    return $v;
  };
  tx(function () use ($src, $readJson) {
    $reg = $readJson($src . '/campaigns.json');
    if (is_array($reg)) foreach ($reg as $c) {
      $id = prop($c, 'id');
      if (is_string($id) && preg_match(CAMP_RE, $id) && !campaign_exists($id)) {
        q('INSERT INTO campaigns (id, name, created) VALUES (?, ?, ?)', array($id, mb_substr_safe((string) (prop($c, 'name') ?: 'Campaign'), 60), prop($c, 'created') ?: now_ms()));
      }
    }
    $dirs = array('main' => $src);
    foreach (registry() as $c) if ($c['id'] !== 'main' && is_dir($src . '/campaigns/' . $c['id'])) $dirs[$c['id']] = $src . '/campaigns/' . $c['id'];
    foreach ($dirs as $cid => $dir) {
      $docs = $readJson($dir . '/table.json');
      if (is_obj($docs)) foreach (get_object_vars($docs) as $p => $d) {
        if (preg_match(PATH_RE, (string) $p) && is_obj($d)) apply_write($cid, (object) array('t' => 'set', 'p' => (string) $p, 'd' => $d), null);
      }
      foreach (glob($dir . '/chunks/*.json') ?: array() as $f) {
        $p = 'mapchunks/' . basename($f, '.json');
        $d = $readJson($f);
        if (preg_match(PATH_RE, $p) && is_obj($d)) apply_write($cid, (object) array('t' => 'set', 'p' => $p, 'd' => $d), null);
      }
    }
    $users = $readJson($src . '/users.json');
    $list = is_obj($users) && is_array(prop($users, 'users')) ? $users->users : array();
    foreach ($list as $u) {
      $id = prop($u, 'id');
      $name = prop($u, 'name');
      if (!is_string($id) || !is_string($name) || !is_string(prop($u, 'hash')) || !is_string(prop($u, 'salt'))) continue;
      if (user_by_id($id) || user_by_name($name)) continue;
      q('INSERT INTO users (id, name, key, hash, admin, dm, created) VALUES (?, ?, ?, ?, ?, ?, ?)', array($id, $name, name_key($name), 'scrypt$' . $u->salt . '$' . $u->hash, prop($u, 'admin') ? 1 : 0, prop($u, 'dm') ? 1 : 0, prop($u, 'created') ?: now_ms()));
    }
  });
  @file_put_contents($src . '/.imported', date('c'));
}
function mb_substr_safe($s, $n) {
  return function_exists('mb_substr') ? mb_substr($s, 0, $n, 'UTF-8') : substr($s, 0, $n);
}
function stream_backup() {
  @set_time_limit(300);
  http_response_code(200);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  $camps = array_merge(array(array('id' => 'main', 'name' => 'Main campaign')), registry());
  echo '{"type":"tavern-table-backup","v":1,"created":', now_ms(), ',"campaigns":', enc($camps), ',"tables":{';
  $done = array();
  $first = true;
  foreach ($camps as $c) {
    $cid = $c['id'];
    if (isset($done[$cid])) continue;
    $done[$cid] = 1;
    echo ($first ? '' : ','), enc($cid), ':{';
    $first = false;
    $n = 0;
    foreach (array('SELECT p, d FROM docs WHERE cid = ? AND d IS NOT NULL ORDER BY p', 'SELECT p, d FROM chunks WHERE cid = ? ORDER BY p') as $sql) {
      $st = q($sql, array($cid));
      while ($r = $st->fetch(PDO::FETCH_NUM)) {
        echo ($n++ ? ',' : ''), enc($r[0]), ':', pub_text($r[0], $r[1]);
      }
    }
    echo '}';
  }
  echo '}}';
  exit;
}

/* ---------------------------------------------------- sounds on a page */
// "Add music" with the address of a page: a browser may not read other sites, so the server looks for sound files
// there. Only public addresses (never this server or its network), only text and only a little of it; what goes back
// are the addresses of sounds, never the page. server.js does the same.
define('PAGE_MAX', 1500000);
function public_ip($ip) {
  $n = ip2long($ip);
  if ($n === false) return false;
  foreach (array('0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3') as $r) {
    list($a, $bits) = explode('/', $r);
    $mask = -1 << (32 - (int) $bits);
    if (($n & $mask) === (ip2long($a) & $mask)) return false;
  }
  return true;
}
// The two steps that touch the network. tools/test_php.js brings its own names and sends the requests to a small web
// server of its own (both in its config.php), so it needs no internet.
if (!function_exists('host_ips')) {
  function host_ips($host) {
    $l = @gethostbynamel($host);
    return is_array($l) ? $l : array();
  }
}
// one request to the very address that was checked: array(status, content type, location, text)
function web_once($url, $host, $port, $ip, $secs) {
  $text = '';
  $to = '';
  $ch = curl_init($url);
  curl_setopt_array($ch, array(
    CURLOPT_RESOLVE => array($host . ':' . $port . ':' . $ip), CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4, CURLOPT_PROXY => '',
    CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => min(6, $secs), CURLOPT_TIMEOUT => $secs, CURLOPT_ENCODING => 'gzip',
    CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; link preview)',
    CURLOPT_HTTPHEADER => array('Accept: text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.5'),
    CURLOPT_HEADERFUNCTION => function ($c, $h) use (&$to) {
      if (stripos($h, 'location:') === 0) $to = trim(substr($h, 9));
      return strlen($h);
    },
    CURLOPT_WRITEFUNCTION => function ($c, $s) use (&$text) {
      // a sound itself, or more page than needed: that's enough
      if (!preg_match('~html|xml|json|^text/~i', (string) curl_getinfo($c, CURLINFO_CONTENT_TYPE)) || strlen($text) > PAGE_MAX) return 0;
      $text .= $s;
      return strlen($s);
    },
  ));
  if (defined('TT_TEST_WEB')) curl_setopt($ch, CURLOPT_CONNECT_TO, array('::' . TT_TEST_WEB));
  curl_exec($ch);
  return array((int) curl_getinfo($ch, CURLINFO_HTTP_CODE), strtolower((string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE)), $to, $text);
}
// array(address in the end, 'audio' | 'page', text), or null
function read_page($url) {
  $until = microtime(true) + 12;
  for ($i = 0; $i < 4; $i++) {
    $u = parse_url($url);
    $scheme = strtolower(isset($u['scheme']) ? $u['scheme'] : '');
    $host = strtolower(isset($u['host']) ? $u['host'] : '');
    // a name with an ending: no numbers, no "localhost", no other port
    if (!$u || ($scheme !== 'http' && $scheme !== 'https') || isset($u['port']) || isset($u['user']) || isset($u['pass'])) return null;
    if (!preg_match('/^(?=.{4,253}$)([a-z0-9_-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/D', $host)) return null;
    $ips = host_ips($host);
    if (!$ips || count(array_filter($ips, 'public_ip')) !== count($ips)) return null;
    $path = preg_replace_callback('/[^\x21-\x7e]|["<>\\\\^`{|}]/', function ($m) {
      return rawurlencode($m[0]);
    }, (isset($u['path']) ? $u['path'] : '/') . (isset($u['query']) ? '?' . $u['query'] : ''));
    $url = $scheme . '://' . $host . $path; // put together again from what was checked
    $left = (int) ceil($until - microtime(true));
    if ($left < 1) return null;
    list($status, $type, $to, $text) = web_once($url, $host, $scheme === 'https' ? 443 : 80, $ips[0], $left);
    if ($status >= 300 && $status < 400 && $to !== '') {
      if (preg_match('~^https?://~i', $to)) $url = $to;
      elseif (preg_match('~^[a-z][a-z0-9+.-]*:~i', $to)) return null; // not to a web page
      elseif (substr($to, 0, 2) === '//') $url = $scheme . ':' . $to;
      elseif ($to[0] === '/') $url = $scheme . '://' . $host . $to;
      else $url = $scheme . '://' . $host . preg_replace('~[^/]*$~', '', strtok($path, '?')) . $to;
      continue;
    }
    if ($status !== 200) return null;
    if (preg_match('~^audio/|^application/ogg~', $type)) return array($url, 'audio', '');
    return preg_match('~html|xml|json|^text/~', $type) ? array($url, 'page', $text) : null;
  }
  return null;
}
// addresses in a page's text that end like a sound file: whole ones anywhere, those within the site only in quotes
function sounds_in($text) {
  $t = str_replace(array('\\/', '&amp;', '\\u0026', '&quot;', '&#34;', '\\"'), array('/', '&', '&', '"', '"', '"'), $text);
  $out = array();
  preg_match_all('/\.(?:mp3|ogg|oga|opus|m4a|m4b|aac|wav|flac)(?![a-z0-9])/i', $t, $all, PREG_OFFSET_CAPTURE);
  foreach (array_slice($all[0], 0, 3000) as $m) {
    if (count($out) >= 200) break;
    $end = $m[1] + strlen($m[0]);
    $before = substr($t, max(0, $m[1] - 600), min(600, $m[1]));
    $len = strcspn(strrev($before), "\"'<>\r\n");
    $start = $m[1] - $len;
    $head = substr($t, $start, $len);
    preg_match('/^(\?[^"\'<>\s()\\\\]{0,400})?/', substr($t, $end, 401), $tail);
    $at = max((int) strrpos('.' . $head, 'http://'), (int) strrpos('.' . $head, 'https://')) - 1;
    $quoted = $start > 0 && strpos('"\'', $t[$start - 1]) !== false && $end < strlen($t) && strpos('"\'?#', $t[$end]) !== false;
    $a = '';
    if ($at >= 0 && !preg_match('/\s/', substr($head, $at))) $a = substr($head, $at);
    elseif ($quoted && $at < 0 && (!preg_match('/\s/', $head) || preg_match('/(?:src|href|url|content|data-[\w-]+)\s*=\s*$/i', substr($t, max(0, $start - 41), min(40, $start - 1))))) $a = $head;
    if ($a !== '') $out[$a . $m[0] . (isset($tail[0]) ? $tail[0] : '')] = 1;
  }
  return array_map('strval', array_keys($out));
}
function find_sounds($address, $user) {
  if (!function_exists('curl_init')) json_out(400, array('code' => 'invalid_argument', 'message' => 'This web host can’t look at other sites.'));
  if (too_many('sounds:' . ($user ? $user['id'] : client_ip()), 40)) json_out(429, array('code' => 'resource_exhausted', 'message' => 'That was a lot of pages. Wait a few minutes.'));
  $p = read_page($address);
  if (!$p) json_out(400, array('code' => 'invalid_argument', 'message' => 'That page couldn’t be opened.'));
  $title = preg_match('/<title[^>]*>([^<]{1,300})/i', $p[2], $m) ? trim($m[1]) : '';
  json_out(200, array('base' => $p[0], 'title' => $title, 'sounds' => $p[1] === 'audio' ? array($p[0]) : sounds_in($p[2])));
}

/* --------------------------------------------------------------- poll */
// What server.js pushes over its live stream, asked for instead:
// changed documents since `since` (or everything), and who is here.
// What one signed-in person may see of a document: its text, a cut-down copy, or null (they hear it as missing).
// Without accounts everyone is trusted and sees everything. server.js has the same rules in viewFor().
function in_list($l, $id) {
  return is_array($l) && in_array($id, $l, true);
}
function view_text($cid, $p, $text, $user) {
  if (!ACCOUNTS || !$user || $text === null) return $text;
  $col = substr($p, 0, strpos($p, '/'));
  $me = $user['id'];
  $dm = runs_it($user, $cid);
  // most documents are for everyone: decide that without reading them
  if ($col === 'homebrew') {
    if (strpos($text, '"vis":"me"') === false) return $text;
  } elseif ($col === 'log') {
    if (strpos($text, '"to":[') === false && ($dm || strpos($text, '"priv":') === false)) return $text;
  } elseif ($col !== 'macros') {
    if ($dm) return $text;
    if ($col === 'dm' || $col === 'encounters' || $col === 'files') return null;
    if ($col === 'tokens' || $col === 'init') {
      if (strpos($text, '"hidden":') === false) return $text;
    } elseif ($col === 'scenes') {
      if (strpos($text, '"s"]') === false) return $text;
    } elseif (!in_array($col, array('journal', 'objs', 'rolltables', 'shops', 'decks', 'music', 'hands'), true)) return $text;
  }
  $d = json_decode($text, false, 512);
  if (!is_obj($d)) return $text;
  $mine = prop($d, 'by') === $me;
  switch ($col) {
    case 'homebrew':
      return prop($d, 'vis') === 'me' && !$mine ? null : $text;
    case 'macros':
      return prop($d, 'vis') === 'all' || $mine ? $text : null;
    case 'log':
      $to = prop($d, 'to');
      // a secret roll (/sr): the one who made it learns only that it happened
      if (prop($d, 'sec') && $mine && !$dm) {
        $o = array();
        foreach (array('kind', 'sec', 'to', 'who', 'col', 'ch', 'label', 'ts', 'by') as $k) if (prop($d, $k) !== null) $o[$k] = prop($d, $k);
        return enc($o);
      }
      // whispers: the people in it. The DM hears only that there is one, so the log can still be cleared.
      if (is_array($to) && !$mine && !in_list($to, $me) && !($dm && in_list($to, 'dm'))) {
        return $dm ? enc(array('kind' => 'whisper', 'ts' => prop($d, 'ts'), 'by' => prop($d, 'by'))) : null;
      }
      return !$dm && prop($d, 'priv') && !$mine ? null : $text;
    case 'tokens':
      if (!prop($d, 'hidden') || prop($d, 'owner') === $me || in_list(prop($d, 'ctl'), $me)) return $text;
      $ch = prop($d, 'kind') === 'pc' && is_string(prop($d, 'char')) ? get_doc($cid, 'chars/' . $d->char) : null;
      return is_obj($ch) && prop($ch, 'owner') === $me ? $text : null;
    case 'init':
      if (!prop($d, 'hidden')) return $text;
      $o = array('name' => 'Someone');
      foreach (array('val', 'dex', 'ord', 'ts') as $k) if (has($d, $k)) $o[$k] = $d->$k;
      $o['kind'] = 'monster';
      $o['hidden'] = 1;
      return enc($o);
    case 'journal':
      return prop($d, 'see') === 'all' || in_list(prop($d, 'see'), $me) || $mine ? $text : null;
    case 'objs':
      return $mine || !(prop($d, 'ly') === 'gm' || prop($d, 'hid')) ? $text : null;
    case 'rolltables':
    case 'shops':
      return prop($d, 'vis') === 'all' ? $text : null;
    case 'decks':
      return prop($d, 'vis') === 'dm' ? null : $text;
    case 'music':
      // what plays now, without the name of its playlist ("Act 3: the betrayal")
      if (!is_obj(prop($d, 'play')) || !prop($d->play, 'on')) return null;
      if (!prop($d, 'list')) return $text;
      unset($d->list);
      return enc($d);
    case 'hands':
      if (prop($d, 'owner') === $me) return $text;
      $n = 0;
      foreach (is_obj(prop($d, 'cards')) ? get_object_vars($d->cards) : array() as $c) if ($c) $n++;
      return enc(array('owner' => prop($d, 'owner'), 'n' => $n));
    case 'scenes':
      // a secret door looks like any other wall until it's open
      if (!is_array(prop($d, 'walls'))) return $text;
      foreach ($d->walls as $i => $w) {
        if (!is_array($w) || !isset($w[4]) || $w[4] !== 's') continue;
        $k = door_key($w);
        $d->walls[$i] = array_slice($w, 0, 4);
        if (is_obj(prop($d, 'open')) && prop($d->open, $k)) $d->walls[$i][] = 'd';
      }
      return enc($d);
  }
  return $text;
}
// the name of a door in scene.open: its ends, written as the page writes numbers
function door_key($w) {
  return implode('_', array_map(function ($v) {
    return is_string($v) ? $v : json_encode(is_float($v) && $v == floor($v) && abs($v) < 1e15 ? (int) $v : $v);
  }, array_slice($w, 0, 4)));
}
function snapshot_json($cid, $user = null) {
  $parts = array();
  $st = q('SELECT p, d FROM docs WHERE d IS NOT NULL AND ((cid = ? AND g = 0) OR (cid = ? AND g = 1))', array($cid, 'main'));
  while ($r = $st->fetch(PDO::FETCH_NUM)) {
    $v = view_text($cid, $r[0], $r[1], $user);
    if ($v !== null) $parts[] = enc($r[0]) . ':' . pub_text($r[0], $v);
  }
  return '{' . implode(',', $parts) . '}';
}
function peers_json($cid, $now) {
  $parts = array();
  $st = q('SELECT peer, presence, t FROM peers WHERE cid = ? AND seen >= ? ORDER BY rowid', array($cid, $now - PEER_TTL));
  while ($r = $st->fetch(PDO::FETCH_NUM)) $parts[] = '{"peer":' . enc($r[0]) . ',"presence":' . $r[1] . ',"t":' . (int) $r[2] . '}';
  return '[' . implode(',', $parts) . ']';
}
function poll($cid, $user, $sess) {
  global $TT;
  $now = now_ms();
  // pages that stopped asking leave the table (a cheap check; deleting needs the write lock)
  if (q1('SELECT 1 FROM peers WHERE seen < ? LIMIT 1', array($now - PEER_TTL)) !== null) {
    tx(function () use ($now) {
      if (q('DELETE FROM peers WHERE seen < ?', array($now - PEER_TTL))->rowCount()) bump('pseq');
    });
  }
  $peer = isset($_GET['peer']) ? (string) $_GET['peer'] : '';
  $row = $peer !== '' ? qrow('SELECT uid, seen FROM peers WHERE peer = ? AND cid = ?', array($peer, $cid)) : null;
  if ($row && $user && $row['uid'] !== $user['id']) $row = null;
  $hello = null;
  if (!$row) {
    if ((int) q1('SELECT COUNT(*) FROM peers') >= (int) $TT['max_peers']) throw new Reply(503, array('code' => 'unavailable', 'message' => 'table is full'));
    $peer = 'p' . bin2hex(random_bytes(8));
    $owner = $user ? !empty($user['admin']) : is_local();
    tx(function () use ($peer, $cid, $user, $sess, $owner, $now) {
      q('INSERT INTO peers (peer, cid, uid, sess, owner, presence, t, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', array($peer, $cid, $user ? $user['id'] : null, $sess ? $sess['h'] : null, $owner ? 1 : 0, '{}', $now, $now));
      bump('pseq');
    });
    $hello = array('peer' => $peer, 'owner' => $owner);
  } elseif ($now - (int) $row['seen'] > 15000) {
    q('UPDATE peers SET seen = ? WHERE peer = ?', array($now, $peer));
  }
  $since = isset($_GET['since']) ? (int) $_GET['since'] : 0;
  $psince = isset($_GET['ps']) ? (int) $_GET['ps'] : -1;
  // pages that send pv=2 keep the last list of people when it is left out (nothing changed)
  $lean = isset($_GET['pv']) && (int) $_GET['pv'] >= 2;
  // optionally wait a little for news (only where the host allows longer requests)
  $wait = max(0, min(25, (float) $TT['poll_wait']));
  if ($wait > 0 && !$hello && $since > 0) {
    if (function_exists('session_write_close')) @session_write_close();
    $until = microtime(true) + $wait;
    while (microtime(true) < $until) {
      $m = meta_all();
      if ($m['seq'] > $since || $m['pseq'] > $psince) break;
      usleep(250000);
      if (connection_aborted()) exit;
    }
  }
  db()->exec('BEGIN'); // one consistent view for what follows
  $m = meta_all();
  $seq = $m['seq'];
  $pseq = $m['pseq'];
  $out = '{"seq":' . $seq . ',"pseq":' . $pseq;
  if ($hello) $out .= ',"hello":' . enc($hello + array('now' => now_ms())); // now: the clock everyone's music goes by
  if ($since <= 0 || $since < $m['floor'] || $since > $seq) {
    $out .= ',"snap":' . snapshot_json($cid, $user);
  } elseif ($since < $seq) {
    $parts = array();
    $st = q('SELECT p, d FROM docs WHERE seq > ? AND (cid = ? OR (cid = ? AND g = 1)) ORDER BY seq', array($since, $cid, 'main'));
    while ($r = $st->fetch(PDO::FETCH_NUM)) {
      $v = view_text($cid, $r[0], $r[1], $user);
      $parts[] = '{"p":' . enc($r[0]) . ',"d":' . ($v === null ? 'null' : pub_text($r[0], $v)) . '}';
    }
    $out .= ',"docs":[' . implode(',', $parts) . ']';
  } else $out .= ',"docs":[]';
  // nothing new: the answer is just the two numbers (an idle poll costs next to nothing)
  if (!$lean || $hello || $psince !== $pseq) $out .= ',"peers":' . peers_json($cid, now_ms());
  $out .= '}';
  db()->exec('COMMIT');
  json_out(200, $out);
}

/* ------------------------------------------------------------- routes */
function route() {
  global $TT;
  $route = isset($_GET['r']) ? (string) $_GET['r'] : '';
  $method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
  $poll = array('wait' => (float) $TT['poll_wait'], 'fast' => (int) $TT['poll_fast'], 'slow' => (int) $TT['poll_slow'], 'hidden' => (int) $TT['poll_hidden']);
  $problem = setup_problem();
  if ($problem) json_out(500, array('tavern' => 1, 'code' => 'unavailable', 'error' => $problem));
  db();
  import_table_data();
  if ($route === 'hello') {
    if (ACCOUNTS) {
      $s = session_of();
      return json_out(200, array('tavern' => 1, 'accounts' => true, 'user' => public_user($s ? $s['user'] : null), 'fresh' => q1('SELECT 1 FROM users LIMIT 1') === null, 'invite' => (string) $TT['invite_code'] !== '', 'transport' => 'poll', 'poll' => $poll));
    }
    return json_out(authorized() ? 200 : 401, array('tavern' => 1, 'locked' => PASSWORD !== '', 'transport' => 'poll', 'poll' => $poll));
  }
  if (!preg_match('/^[a-z][a-z\/-]{0,39}$/D', $route)) json_out(404, array('code' => 'not_found'));
  // everything posted is JSON (a plain cross-site form can't send that)
  if ($method === 'POST' && !preg_match('/^application\/json\s*(;|$)/i', isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '')) {
    json_out(415, array('code' => 'invalid_argument', 'message' => 'send JSON'));
  }
  $user = null;
  $sess = null;
  if (ACCOUNTS) {
    if ($method === 'POST' && ($route === 'register' || $route === 'login')) {
      if (too_many()) json_out(429, array('code' => 'resource_exhausted', 'message' => 'Too many tries. Wait a few minutes and try again.'));
      $body = read_body(4096);
      $name = is_string(prop($body, 'name')) ? utrim($body->name) : '';
      $password = is_string(prop($body, 'password')) ? $body->password : '';
      if ($route === 'login') {
        $u = user_by_name($name);
        $ok = ulen($password) <= 1024 && check_password($u, $password);
        if (!$ok) json_out(401, array('code' => 'wrong_login', 'message' => 'Wrong name or password.'));
        start_session($u);
        json_out(200, array('user' => public_user($u)));
      }
      $invite = (string) $TT['invite_code'];
      if ($invite !== '' && !hash_equals(hash('sha256', $invite), hash('sha256', is_string(prop($body, 'invite')) ? trim($body->invite) : ''))) {
        json_out(403, array('code' => 'permission_denied', 'message' => 'That invite code isn’t right. Ask the table owner for it.'));
      }
      if (!preg_match(NAME_RE, $name)) json_out(400, array('code' => 'invalid_argument', 'message' => 'Pick a name of 2 to 40 characters.'));
      if (ulen($password) < 8) json_out(400, array('code' => 'invalid_argument', 'message' => 'The password needs at least 8 characters.'));
      if (ulen($password) > 1024) json_out(400, array('code' => 'invalid_argument', 'message' => 'That password is too long.'));
      $taken = array('code' => 'already_exists', 'message' => 'That name is taken. Sign in, or pick another name.');
      if (user_by_name($name)) json_out(409, $taken);
      $hash = pw_hash($password);
      $u = tx(function () use ($name, $hash) {
        if (user_by_name($name)) return null;
        $first = q1('SELECT 1 FROM users LIMIT 1') === null;
        q('INSERT INTO users (id, name, key, hash, admin, dm, created) VALUES (?, ?, ?, ?, ?, ?, ?)', array('u' . bin2hex(random_bytes(8)), $name, name_key($name), $hash, $first ? 1 : 0, $first ? 1 : 0, now_ms()));
        $u = user_by_name($name);
        write_profile($u);
        return $u;
      });
      if (!$u) json_out(409, $taken);
      start_session($u);
      json_out(200, array('user' => public_user($u)));
    }
    $sess = session_of();
    if (!$sess) json_out(401, array('code' => 'signed_out', 'message' => 'Sign in again.'));
    $user = $sess['user'];
    if ($route === 'me') json_out(200, array('user' => public_user($user)));
    if ($method === 'POST' && $route === 'logout') {
      $h = $sess['h'];
      tx(function () use ($h) {
        q('DELETE FROM sessions WHERE h = ?', array($h));
        drop_dead_peers();
      });
      session_cookie('', 0);
      json_out(200, array('ok' => true));
    }
    if ($method === 'POST' && strpos($route, 'admin/') === 0) {
      if (empty($user['admin'])) json_out(403, array('code' => 'permission_denied'));
      $body = read_body(4096);
      $uid = prop($body, 'userId');
      $target = user_by_id(is_scalar($uid) ? (string) $uid : '');
      if (!$target) json_out(404, array('code' => 'not_found'));
      if ($route === 'admin/reset-password') {
        $pw = is_string(prop($body, 'password')) ? $body->password : '';
        if (ulen($pw) < 8 || ulen($pw) > 1024) json_out(400, array('code' => 'invalid_argument', 'message' => 'The password needs at least 8 characters.'));
        $hash = pw_hash($pw);
        $keep = $target['id'] === $user['id'] ? $sess['h'] : '';
        tx(function () use ($target, $hash, $keep) {
          q('UPDATE users SET hash = ? WHERE id = ?', array($hash, $target['id']));
          // signed out everywhere: whoever had the old password is out
          q('DELETE FROM sessions WHERE uid = ? AND h != ?', array($target['id'], $keep));
          drop_dead_peers();
        });
        json_out(200, array('ok' => true));
      }
      if ($route === 'admin/set-dm') {
        $dmv = prop($body, 'dm');
        tx(function () use ($target, $dmv) {
          q('UPDATE users SET dm = ? WHERE id = ?', array($dmv ? 1 : 0, $target['id']));
          write_profile(user_by_id($target['id']));
        });
        json_out(200, array('ok' => true));
      }
      json_out(404, array('code' => 'not_found'));
    }
  } elseif (!authorized()) json_out(401, array('code' => 'revoked', 'message' => 'wrong password'));
  $denied = array('code' => 'permission_denied', 'message' => 'You don’t have permission to do that.');

  // whole-table backup and restore (all campaigns, map pieces, accounts, homebrew)
  if ($user && empty($user['admin']) && ($route === 'backup' || $route === 'restore')) json_out(403, $denied);
  if ($method === 'GET' && $route === 'backup') stream_backup();
  if ($method === 'POST' && $route === 'restore') {
    @set_time_limit(300);
    $body = read_body(300 * 1024 * 1024);
    if (!is_obj(prop($body, 'tables'))) json_out(400, array('code' => 'invalid_argument'));
    tx(function () use ($body) {
      $camps = prop($body, 'campaigns');
      foreach (is_array($camps) ? $camps : array() as $c) {
        $id = prop($c, 'id');
        if (is_string($id) && preg_match(CAMP_RE, $id) && $id !== 'main' && !campaign_exists($id)) {
          $nm = prop($c, 'name');
          q('INSERT INTO campaigns (id, name, created) VALUES (?, ?, ?)', array($id, mb_substr_safe((string) ($nm ? (is_scalar($nm) ? $nm : 'Campaign') : 'Campaign'), 60), now_ms()));
        }
      }
      foreach (get_object_vars($body->tables) as $cid => $docs) {
        $cid = (string) $cid;
        if (!preg_match(CAMP_RE, $cid) || !campaign_exists($cid) || !is_obj($docs)) continue;
        foreach (get_object_vars($docs) as $p => $d) {
          $p = (string) $p;
          if (!preg_match(PATH_RE, $p) || !is_obj($d)) continue;
          apply_write(is_global($p) ? 'main' : $cid, (object) array('t' => 'set', 'p' => $p, 'd' => $d), null);
        }
      }
    });
    json_out(200, array('ok' => true));
  }
  if ($method === 'POST' && $route === 'sounds') {
    if ($user && !runs_it($user, isset($_GET['c']) && $_GET['c'] !== '' ? (string) $_GET['c'] : 'main')) json_out(403, $denied);
    $body = read_body(4096);
    find_sounds(is_string(prop($body, 'url')) ? $body->url : '', $user);
  }
  if ($route === 'campaigns') {
    if ($method === 'GET') {
      $out = array('campaigns' => registry());
      // sum=1: also who plays in each, the dates and when something last happened
      if (!empty($_GET['sum'])) {
        $out['sums'] = array('main' => camp_sum('main'));
        foreach ($out['campaigns'] as $c) $out['sums'][$c['id']] = camp_sum($c['id']);
        // the code a new account needs, for whoever invites people here
        if ($user && (!empty($user['admin']) || !empty($user['dm'])) && (string) $TT['invite_code'] !== '') $out['invite'] = (string) $TT['invite_code'];
      }
      json_out(200, $out);
    }
    if ($method === 'POST') {
      $body = read_body(200 * 1024);
      $nm = prop($body, 'name');
      $name = mb_substr_safe(utrim(is_scalar($nm) ? (string) $nm : ''), 60);
      if (has($body, 'id')) {
        $id = is_scalar($body->id) ? (string) $body->id : '';
        if (!preg_match(CAMP_RE, $id) || !campaign_exists($id)) json_out(404, array('code' => 'not_found'));
        if ($user && empty($user['admin']) && !runs_it($user, $id)) json_out(403, $denied);
        if (prop($body, 'del')) {
          if ($id === 'main') json_out(400, array('code' => 'invalid_argument', 'message' => 'The first campaign can’t be deleted.'));
          tx(function () use ($id) {
            foreach (array('docs', 'chunks', 'peers') as $t) q('DELETE FROM ' . $t . ' WHERE cid = ?', array($id));
            q('DELETE FROM campaigns WHERE id = ?', array($id));
            if (get_doc('main', 'campaigns/' . $id)) put_doc('main', 'campaigns/' . $id, null);
            bump('pseq');
          });
          json_out(200, array('ok' => true));
        }
        if ($name === '') json_out(400, array('code' => 'invalid_argument', 'message' => 'name needed'));
        // rename (the main campaign's name is kept in the list too)
        tx(function () use ($id, $name) {
          if (q1('SELECT 1 FROM campaigns WHERE id = ?', array($id)) !== null) q('UPDATE campaigns SET name = ? WHERE id = ?', array($name, $id));
          else q('INSERT INTO campaigns (id, name, created) VALUES (?, ?, ?)', array($id, $name, now_ms()));
          apply_write('main', (object) array('t' => get_doc('main', 'campaigns/' . $id) ? 'upd' : 'set', 'p' => 'campaigns/' . $id, 'd' => (object) array('name' => $name)), null);
        });
        json_out(200, array('id' => $id));
      }
      if ($name === '') json_out(400, array('code' => 'invalid_argument', 'message' => 'name needed'));
      // everyone may start a campaign, and is the DM of it. Someone who isn't a DM here can't fill the server with them.
      $theirs = 0;
      if ($user) foreach (registry() as $c) {
        $d = get_doc('main', 'campaigns/' . $c['id']);
        if (is_obj($d) && prop($d, 'by') === $user['id']) $theirs++;
      }
      if ((int) q1('SELECT COUNT(*) FROM campaigns') >= 50 || ($user && empty($user['dm']) && $theirs >= 10)) json_out(400, array('code' => 'quota_exceeded', 'message' => 'There are too many campaigns. Delete one first.'));
      $id = 'c' . bin2hex(random_bytes(5));
      $by = $user ? $user['id'] : (is_string(prop($body, 'by')) && preg_match('/^[\w.:@+-]{1,80}$/D', $body->by) ? $body->by : '');
      $desc = is_scalar(prop($body, 'desc')) ? mb_substr_safe((string) $body->desc, 2000) : '';
      $pic = is_string(prop($body, 'pic')) && preg_match(CAMP_PIC, $body->pic) ? $body->pic : '';
      $doc = (object) array('name' => $name, 'desc' => $desc, 'pic' => $pic, 'by' => $by, 'dm' => $by !== '' ? array($by) : array(), 'created' => now_ms());
      tx(function () use ($id, $name, $doc) {
        q('INSERT INTO campaigns (id, name, created) VALUES (?, ?, ?)', array($id, $name, $doc->created));
        apply_write('main', (object) array('t' => 'set', 'p' => 'campaigns/' . $id, 'd' => $doc), null);
      });
      json_out(200, array('id' => $id));
    }
  }
  $cid = isset($_GET['c']) && $_GET['c'] !== '' ? (string) $_GET['c'] : 'main';
  if (!preg_match(CAMP_RE, $cid) || !campaign_exists($cid)) json_out(404, array('code' => 'not_found', 'message' => 'no such campaign'));

  if ($method === 'GET' && $route === 'poll') poll($cid, $user, $sess);
  if ($method === 'GET' && $route === 'doc') {
    $p = isset($_GET['p']) ? (string) $_GET['p'] : '';
    if (!preg_match(PATH_RE, $p)) json_out(400, array('code' => 'invalid_argument'));
    $txt = is_chunk($p)
      ? q1('SELECT d FROM chunks WHERE cid = ? AND p = ?', array(is_global($p) ? 'main' : $cid, $p))
      : q1('SELECT d FROM docs WHERE cid = ? AND p = ?', array(is_global($p) ? 'main' : $cid, $p));
    // a map piece never changes (a new upload gets a new id): the browser may keep it
    $txt = view_text($cid, $p, $txt, $user);
    json_out(200, '{"d":' . ($txt === null ? 'null' : pub_text($p, $txt)) . '}', $txt !== null && is_chunk($p) ? 'private, max-age=31536000, immutable' : 'no-store');
  }
  if ($method === 'POST' && $route === 'write') {
    $op = read_body();
    $err = apply_write($cid, $op, $user);
    if ($err === 'permission_denied') json_out(403, $denied);
    if ($err === 'changed') json_out(409, array('code' => 'changed'));
    json_out($err ? 400 : 200, $err ? array('code' => $err) : array('ok' => true));
  }
  if ($method === 'POST' && $route === 'presence') {
    $body = read_body();
    $peer = prop($body, 'peer');
    $patch = prop($body, 'patch');
    $bad = array('code' => 'invalid_argument');
    $res = tx(function () use ($peer, $patch, $cid, $user) {
      $row = is_string($peer) ? qrow('SELECT uid, presence FROM peers WHERE peer = ? AND cid = ?', array($peer, $cid)) : null;
      if (!$row || !is_obj($patch) || ($user && $row['uid'] !== $user['id'])) return 'bad';
      $next = json_decode($row['presence'], false);
      if (!is_obj($next)) $next = new stdClass();
      foreach (get_object_vars($patch) as $k => $v) {
        if ($v === null) unset($next->$k);
        else $next->$k = $v;
      }
      if ($user && has($next, 'pk')) $next->pk = $user['id']; // nobody speaks as someone else
      $text = enc($next);
      if (strlen($text) > MAX_PRESENCE) return 'big';
      $now = now_ms();
      if ($text === $row['presence']) {
        // the same as before: nobody needs to hear it again
        q('UPDATE peers SET seen = ? WHERE peer = ?', array($now, $peer));
        return 'ok';
      }
      q('UPDATE peers SET presence = ?, t = ?, seen = ? WHERE peer = ?', array($text, $now, $now, $peer));
      q("UPDATE meta SET v = v + 1 WHERE k = 'pseq'");
      return 'ok';
    });
    if ($res === 'bad') json_out(400, $bad);
    if ($res === 'big') json_out(400, array('code' => 'invalid_argument', 'message' => 'presence too large'));
    json_out(200, array('ok' => true));
  }
  if ($method === 'POST' && $route === 'leave') {
    $body = read_body(4096);
    $peer = prop($body, 'peer');
    if (is_string($peer)) {
      tx(function () use ($peer, $user) {
        $n = $user
          ? q('DELETE FROM peers WHERE peer = ? AND uid = ?', array($peer, $user['id']))->rowCount()
          : q('DELETE FROM peers WHERE peer = ?', array($peer))->rowCount();
        if ($n) bump('pseq');
      });
    }
    json_out(200, array('ok' => true));
  }
  json_out(404, array('code' => 'not_found'));
}

try {
  route();
} catch (Reply $r) {
  json_out($r->status, $r->body);
} catch (Throwable $e) {
  error_log('Tavern Table: ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine());
  $busy = $e instanceof PDOException && stripos($e->getMessage(), 'locked') !== false;
  json_out($busy ? 503 : 500, array('code' => 'unavailable', 'message' => $busy ? 'The table is busy. Try again.' : 'Something went wrong on the server.'));
}
