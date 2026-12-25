/* Looking for sounds on a web page (api/sounds): one list of cases for server.js and php/api.php, called by
   test_server.js and test_php.js. The internet is a small server in here with made-up names (.example). The server
   under test is started with a few lines (forNode, forPhp) that give those names an address and send its requests here. */
'use strict';
const http = require('http');
const zlib = require('zlib');
const Tunes = require('../src/tunes.js');

const OUT = '93.184.215.14'; // a public address; nothing is ever sent to it
const NAMES = {
  'music.example': [OUT],
  'other.example': [OUT],
  'inner.example': ['127.0.0.1'],
  'office.example': ['192.168.1.10'],
  'cloud.example': ['169.254.169.254'],
  'mixed.example': [OUT, '10.0.0.5'],
};
const PAGE = `<!doctype html><html><head><title>
  Songs &amp; sounds</title><meta property="og:audio" content="https://cdn.example/og-song.mp3"></head><body>
<audio src="/a/one.mp3"></audio> <audio><source src='two%20words.ogg?x=1&amp;y=2'><source src='two%20words.mp3?x=1&amp;y=2'></audio>
<a href="three with spaces.mp3">Three</a> <div data-src="five.opus"></div> <a href="//cdn.example/seven.wav">7</a>
<script>var list = [{"url":"https:\\/\\/cdn.example\\/four.m4a?sig=a%2Fb\\u0026t=1"},{"file":"\\/b\\/eight.aac"}];</script>
Plain text https://cdn.example/six.flac and once more: <a href="https://cdn.example/six.flac">six</a>
Not these: "a sentence about .mp3" song.mp3 best.mp3s "x.mp3z" <a href="https://cdn.example/page.html">page</a> <img src="a.png">
</body></html>`;
const FOUND = [
  ['og song', 'https://cdn.example/og-song.mp3'],
  ['one', 'https://music.example/a/one.mp3'],
  ['two words', 'https://music.example/two%20words.mp3?x=1&y=2'],
  ['three with spaces', 'https://music.example/three%20with%20spaces.mp3'],
  ['five', 'https://music.example/five.opus'],
  ['seven', 'https://cdn.example/seven.wav'],
  ['four', 'https://cdn.example/four.m4a?sig=a%2Fb&t=1'],
  ['eight', 'https://music.example/b/eight.aac'],
  ['six', 'https://cdn.example/six.flac'],
];

const asked = []; // what reached the "internet": [host, path, headers]
function web() {
  const go = (r, to) => r.writeHead(302, { location: to }).end();
  const page = (r, text, type) => r.writeHead(200, { 'content-type': type || 'text/html; charset=utf-8' }).end(text);
  const srv = http.createServer((q, r) => {
    asked.push([q.headers.host, q.url, q.headers]);
    switch (q.headers.host + q.url) {
      case 'music.example/page': return page(r, PAGE);
      case 'music.example/zipped':
        r.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
        return r.end(zlib.gzipSync(PAGE));
      case 'music.example/moved': return go(r, '/page');
      case 'music.example/old/list': return go(r, '../page');
      case 'music.example/away': return go(r, 'http://other.example/dir/');
      case 'other.example/dir/': return page(r, '<a href="x.mp3">x</a>');
      case 'music.example/round': return go(r, '/round');
      case 'music.example/to-ip': return go(r, `http://127.0.0.1:${srv.address().port}/secret`);
      case 'music.example/to-ip80': return go(r, 'http://127.0.0.1/secret');
      case 'music.example/to-local': return go(r, 'http://localhost/secret');
      case 'music.example/to-inner': return go(r, 'http://inner.example/secret');
      case 'music.example/to-port': return go(r, 'http://other.example:8080/dir/');
      case 'music.example/to-file': return go(r, 'file:///etc/passwd');
      case 'music.example/missing': return r.writeHead(404, { 'content-type': 'text/html' }).end(PAGE);
      case 'music.example/picture': return page(r, 'PNG "/a/one.mp3"', 'image/png');
      case 'music.example/feed': return page(r, JSON.stringify({ items: [{ enclosure: 'https://cdn.example/ep1.mp3' }] }), 'application/json');
      case 'music.example/many': return page(r, Array.from({ length: 500 }, (_, i) => `<a href="/s${i}.mp3">s</a>`).join('\n'));
      case 'music.example/long': {
        // a page that never ends: enough of it is read, then it's hung up on
        r.writeHead(200, { 'content-type': 'text/html' });
        r.write('<a href="/first.mp3">first</a>');
        const t = setInterval(() => r.write(' '.repeat(200000)), 5);
        return r.on('close', () => clearInterval(t));
      }
      case 'music.example/radio': {
        // a sound itself, without an end
        r.writeHead(200, { 'content-type': 'audio/mpeg' });
        const t = setInterval(() => r.write(Buffer.alloc(1000)), 20);
        return r.on('close', () => clearInterval(t));
      }
      case 'music.example/silent': return undefined; // never answers
      default: return r.writeHead(200, { 'content-type': 'text/html' }).end('<a href="/leak.mp3">leak</a>');
    }
  });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => res({ port: srv.address().port, close: () => (srv.closeAllConnections && srv.closeAllConnections(), srv.close()) })));
}
// for `node -r`: names get their address from the list; what may be connected to (after the server's own check) comes here
const forNode = (port) => `const dns = require('dns'); const net = require('net');
const NAMES = ${JSON.stringify(NAMES)};
const real = dns.lookup;
dns.lookup = (name, o, cb) => (NAMES[name] ? cb(null, NAMES[name].map((address) => ({ address, family: 4 }))) : /\\.example$/.test(name) ? cb(new Error('no such name')) : real(name, o, cb));
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (o && o.lookup) {
    const look = o.lookup;
    o.port = ${port};
    o.lookup = (name, p, cb) => look(name, p, (e) => (e ? cb(e) : p && p.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)));
  }
  return connect.apply(this, args);
};
`;
// for the top of config.php
const forPhp = (port) => `
define('TT_TEST_WEB', '127.0.0.1:${port}');
function host_ips($host) {
  $names = json_decode('${JSON.stringify(NAMES)}', true);
  return isset($names[$host]) ? $names[$host] : array();
}
`;

/* ask(address, who): POST /api/sounds as 'dm', 'player' or null (not signed in) → { status, j }.
   ask2: the same at a second server, because one of them looks at 40 pages and then says that's enough. */
async function run(ask, ask2, check) {
  const slow = Date.now();
  const silent = ask('http://music.example/silent', 'dm').then((r) => [r, Date.now() - slow]);
  let r = await ask('http://music.example/page', null);
  check('sounds: only for people who are signed in', r.status === 401, r.status);
  r = await ask('http://music.example/page', 'player');
  check('sounds: only for the DM', r.status === 403 && r.j.code === 'permission_denied', r.j);
  check('sounds: nothing was asked for them', !asked.some((a) => a[1] === '/page'), asked);
  r = await ask('http://music.example/page', 'dm');
  check('sounds: a page is read', r.status === 200 && r.j.base === 'http://music.example/page' && /^Songs (&amp;|&) sounds$/.test(r.j.title), r.j);
  const list = Tunes.found(r.j.sounds, r.j.base).map((x) => [x.name, x.url]);
  FOUND.forEach(([name, url]) => check('sounds: finds ' + name, list.some((x) => x[1] === url && x[0].toLowerCase() === name), list));
  check('sounds: and nothing else', list.length === FOUND.length, list);
  const h = (asked.find((a) => a[1] === '/page') || [0, 0, {}])[2];
  check('sounds: tells the other site nothing about the table', !h.cookie && !h.referer && !h.origin && !h.authorization && /compatible/.test(h['user-agent']), h);
  const want = JSON.stringify(r.j.sounds);
  for (const u of ['zipped', 'moved', 'old/list']) {
    r = await ask('http://music.example/' + u, 'dm');
    check('sounds: the same from /' + u, r.status === 200 && JSON.stringify(r.j.sounds) === want, r.j);
  }
  check('sounds: the address in the end counts', new URL(r.j.base).href === 'http://music.example/page', r.j.base);
  r = await ask('http://music.example/away', 'dm');
  check('sounds: moved to another site', r.status === 200 && r.j.base === 'http://other.example/dir/' && r.j.sounds.join() === 'x.mp3', r.j);
  r = await ask('http://music.example/feed', 'dm');
  check('sounds: a list as data', r.status === 200 && r.j.sounds.join() === 'https://cdn.example/ep1.mp3', r.j);
  r = await ask('http://music.example/many', 'dm');
  check('sounds: 200 at most', r.status === 200 && r.j.sounds.length === 200, r.j.sounds && r.j.sounds.length);
  let t = Date.now();
  r = await ask('http://music.example/long', 'dm');
  check('sounds: a page without an end', r.status === 200 && r.j.sounds.join() === '/first.mp3' && Date.now() - t < 5000, [r.j, Date.now() - t]);
  t = Date.now();
  r = await ask('http://music.example/radio', 'dm');
  check('sounds: an address that is a sound itself', r.status === 200 && r.j.sounds.join() === 'http://music.example/radio' && Date.now() - t < 5000, [r.j, Date.now() - t]);
  // nothing inside the server's own network, however it is written or reached
  const bad = ['http://inner.example/', 'http://office.example/', 'http://cloud.example/latest/meta-data/', 'http://mixed.example/', 'http://nowhere.example/',
    'http://localhost/', 'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://10.0.0.1/',
    'http://music.example:8080/page', 'http://user@music.example/page', 'http://a:b@music.example/page', 'file:///etc/passwd', 'ftp://music.example/page', 'gopher://music.example/', 'music.example/page', '', 'x'.repeat(3000)];
  for (const u of bad) {
    r = await ask2(u, 'dm');
    check('sounds: refuses ' + u.slice(0, 50), r.status === 400 && r.j.code === 'invalid_argument', [r.status, r.j]);
  }
  for (const u of ['round', 'to-ip', 'to-ip80', 'to-local', 'to-inner', 'to-port', 'to-file', 'missing', 'picture']) {
    r = await ask2('http://music.example/' + u, 'dm');
    check('sounds: refuses /' + u, r.status === 400 && r.j.code === 'invalid_argument', [r.status, r.j]);
  }
  check('sounds: no request went inside', asked.every((a) => /^(music|other)\.example$/.test(a[0])), asked.map((a) => a[0] + a[1]).filter((a) => !/^(music|other)\.example\//.test(a)));
  const [s, ms] = await silent;
  check('sounds: a site that never answers is given up on', s.status === 400 && ms > 10000 && ms < 14000, [s.status, ms]);
  let n = 0;
  do r = await ask('http://music.example/feed', 'dm');
  while (r.status === 200 && ++n < 60);
  check('sounds: not without a limit', r.status === 429 && r.j.code === 'resource_exhausted', [r.status, n]);
}

module.exports = { web, forNode, forPhp, run };
