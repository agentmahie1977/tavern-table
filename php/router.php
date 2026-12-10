<?php
/* Router for PHP's built-in web server, for trying the shared-hosting
   version on your own computer and for tools/test_php.js. It does what
   .htaccess does on Apache/LiteSpeed:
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
if ($path === '/' || $path === '/index.html') {
  header('Content-Type: text/html; charset=utf-8');
  header('Cache-Control: no-cache');
  header('X-Content-Type-Options: nosniff');
  header('X-Frame-Options: DENY');
  header('Referrer-Policy: same-origin');
  readfile($_SERVER['DOCUMENT_ROOT'] . '/index.html');
  return true;
}
return false; // a file from the document root (index.html, data/, vendor/)
