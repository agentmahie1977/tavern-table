<?php
/* Router for PHP's built-in web server, for trying the shared-hosting
   version on your own computer and for tools/test_php.js. It does what
   .htaccess does on Apache/LiteSpeed (rewrites, private folders, caching
   and compression of the page and its data files):
     php -S 127.0.0.1:8000 -t dist-php php/router.php            */
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
// TT_NO_REWRITE=1 acts like a host without mod_rewrite (tests the page's api.php?r= fallback)
if (preg_match('#^/api/(.*)$#', $path, $m) && !getenv('TT_NO_REWRITE')) {
  $_GET['r'] = $m[1];
  require __DIR__ . '/api.php';
  return true;
}
if ($path === '/api.php') {
  require __DIR__ . '/api.php';
  return true;
}
// private files and folders (.htaccess denies them on a real host)
if (preg_match('#(^|/)(\.|tt-data|table-data|config(\.sample)?\.php$|router\.php$)#', $path)) {
  http_response_code(404);
  header('Content-Type: text/plain');
  echo 'Not found';
  return true;
}
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
// the page, its program, data/*.json and vendor/*.js: cached and compressed like .htaccess does
function tt_static($file, $type, $cache) {
  $tag = '"' . substr(md5(filemtime($file) . ':' . filesize($file)), 0, 16) . '"';
  header('Content-Type: ' . $type);
  header('Cache-Control: ' . $cache);
  header('ETag: ' . $tag);
  header('Vary: Accept-Encoding');
  if (isset($_SERVER['HTTP_IF_NONE_MATCH']) && trim($_SERVER['HTTP_IF_NONE_MATCH']) === $tag) {
    http_response_code(304);
    return true;
  }
  $body = file_get_contents($file);
  if (isset($_SERVER['HTTP_ACCEPT_ENCODING']) && strpos($_SERVER['HTTP_ACCEPT_ENCODING'], 'gzip') !== false && function_exists('gzencode')) {
    $body = gzencode($body, 6);
    header('Content-Encoding: gzip');
  }
  header('Content-Length: ' . strlen($body));
  echo $body;
  return true;
}
$root = $_SERVER['DOCUMENT_ROOT'];
if ($path === '/' || $path === '/index.html') return tt_static($root . '/index.html', 'text/html; charset=utf-8', 'no-cache');
if (preg_match('#^/(?:(?:data|vendor)/[A-Za-z0-9_.-]+|app/tavern)\.(json|js)$#', $path, $m) && is_file($root . $path)) {
  $versioned = isset($_GET['v']) && preg_match('/^[0-9a-f]+$/', (string) $_GET['v']);
  return tt_static($root . $path, $m[1] === 'json' ? 'application/json; charset=utf-8' : 'text/javascript; charset=utf-8', $versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
}
if (preg_match('#^/app/font-[a-z-]+\.woff2$#', $path) && is_file($root . $path)) return tt_static($root . $path, 'font/woff2', isset($_GET['v']) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
if ($path === '/sw.js') return tt_static($root . $path, 'text/javascript; charset=utf-8', 'no-cache');
if ($path === '/manifest.webmanifest') return tt_static($root . $path, 'application/manifest+json', 'no-cache');
return false; // any other file from the document root
