#!/usr/bin/env node
/* Tests for the shared-hosting backend (php/api.php), the same cases as
   tools/test_server.js plus polling, presence and data migration.
   Run: node tools/test_php.js   (needs php with pdo_sqlite on the PATH)
   Starts `php -S` with php/router.php (which does what .htaccess does). */
'use strict';
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');
const Sounds = require('./sound_tests.js');

const ROOT = path.join(__dirname, '..');
const ROUTER = path.join(ROOT, 'php', 'router.php');
const DOCROOT = fs.existsSync(path.join(ROOT, 'dist-php', 'index.html')) ? path.join(ROOT, 'dist-php') : ROOT;
let passed = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) passed++;
  else failures.push(name + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 300) : ''));
}
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});
const procs = [];
const dirs = [];
// cfg: settings for config.php; seed(dataDir) may put files in the data folder first
async function start(cfg, seed, reuse, before) {
  const port = reuse ? reuse.port : await freePort();
  const data = reuse ? reuse.data : fs.mkdtempSync(path.join(os.tmpdir(), 'tt-php-'));
  if (!reuse) dirs.push(data);
  const conf = path.join(data, 'config.php');
  if (!reuse) {
    const all = Object.assign({ data_dir: path.join(data, 'db') }, cfg);
    fs.writeFileSync(conf, '<?php ' + (before || '') + "return json_decode('" + JSON.stringify(all).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "', true);");
    if (seed) seed(path.join(data, 'db'));
  }
  const proc = spawn('php', ['-S', '127.0.0.1:' + port, '-t', DOCROOT, ROUTER], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '4' }) });
  procs.push(proc);
  proc.stderr.on('data', (d) => /PHP (Fatal|Warning|Notice|Deprecated|Parse)/.test(String(d)) && process.stderr.write('php: ' + d));
  for (let i = 0; i < 100; i++) {
    await wait(100);
    const ok = await request(port, 'GET', '/api/hello').then((r) => r.j && r.j.tavern, () => false);
    if (ok) return { port, data, proc, db: path.join(data, 'db') };
  }
  throw new Error('php -S did not start');
}
// read the SQLite file with PHP
function sql(dbDir, query) {
  const file = fs.readdirSync(dbDir).find((f) => /^table-.*\.sqlite$/.test(f));
  const code = '$p = new PDO("sqlite:" . $argv[1]); echo json_encode($p->query($argv[2])->fetchAll(PDO::FETCH_ASSOC));';
  return JSON.parse(execFileSync('php', ['-r', code, path.join(dbDir, file), query], { encoding: 'utf8' }));
}
function request(port, method, url, opts = {}) {
  return new Promise((res, rej) => {
    const headers = Object.assign({}, opts.headers || {});
    let body = null;
    if (opts.body !== undefined) {
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
      if (!('content-type' in headers)) headers['content-type'] = 'application/json';
    } else if (method === 'POST') {
      body = '{}';
      if (!('content-type' in headers)) headers['content-type'] = 'application/json';
    }
    if (opts.cookie) headers.cookie = opts.cookie;
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (resp) => {
      const parts = [];
      resp.on('data', (c) => parts.push(c));
      resp.on('end', () => {
        const raw = Buffer.concat(parts);
        const text = (resp.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw).toString('utf8');
        let j = null;
        try {
          j = JSON.parse(text);
        } catch (e) { /* not json */ }
        res({ status: resp.statusCode, headers: resp.headers, j, text, bytes: raw.length });
      });
    });
    // say which request it was: “read ECONNRESET” alone helps nobody
    r.on('error', (e) => rej(Object.assign(new Error(`${method} ${url}: ${e.message}`), { code: e.code })));
    if (body !== null) r.write(body);
    r.end();
  });
}
const cookieOf = (r) => {
  const sc = [].concat(r.headers['set-cookie'] || [])[0] || '';
  return sc.split(';')[0];
};
// one poll, the way the page asks for news
const poll = (port, cookie, q, headers) => request(port, 'GET', '/api/poll?' + (q || 'since=0'), { cookie, headers });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function accountsSuite() {
  // the old PIN account comes in through a server.js data folder put into the data folder
  const seed = (db) => {
    fs.mkdirSync(path.join(db, 'table-data'), { recursive: true });
    fs.writeFileSync(path.join(db, 'table-data', 'table.json'), JSON.stringify({ 'accounts/old': { name: 'Old PIN account', salt: 'sss', hash: 'hhh', dm: 0 } }));
  };
  const srv = await start({ accounts: true, trust_proxy: true }, seed);
  const { port } = srv;
  let ipN = 0;
  const ip = () => ({ 'x-forwarded-for': '203.0.113.7, 10.1.0.' + ++ipN });
  const go = (method, url, opts = {}) => request(port, method, url, Object.assign({}, opts, { headers: Object.assign(ip(), opts.headers || {}) }));

  // hello before anyone exists
  let r = await go('GET', '/api/hello');
  check('hello says accounts', r.status === 200 && r.j.accounts === true && r.j.user === null && r.j.fresh === true, r.j);
  check('security header nosniff', r.headers['x-content-type-options'] === 'nosniff');
  check('security header frame', r.headers['x-frame-options'] === 'DENY');
  check('security header referrer', r.headers['referrer-policy'] === 'same-origin');
  r = await go('GET', '/');
  check('page has security headers', r.headers['x-frame-options'] === 'DENY' && r.status === 200);

  // without a session, everything else is closed
  for (const [m, u] of [['GET', '/api/me'], ['GET', '/api/doc?p=chars/x'], ['GET', '/api/campaigns'], ['GET', '/api/backup'], ['POST', '/api/write'], ['POST', '/api/presence'], ['POST', '/api/logout'], ['POST', '/api/admin/set-dm']]) {
    r = await go(m, u, m === 'POST' ? { body: { t: 'set', p: 'chars/x', d: { owner: 'x' } } } : {});
    check('401 without a session: ' + m + ' ' + u, r.status === 401 && r.j.code === 'signed_out', [r.status, r.j]);
  }
  r = await poll(port, '', 'since=0', ip());
  check('401 on polling without a session', r.status === 401 && r.j.code === 'signed_out', r.status);
  for (const u of ['/tt-data/', '/config.php', '/config.sample.php']) {
    r = await go('GET', u);
    check('not served: ' + u, r.status === 404 || r.status === 403, r.status);
  }
  r = await go('GET', '/api.php?r=../config');
  check('odd routes are 404', r.status === 404, r.status);

  // register: rules
  r = await go('POST', '/api/register', { body: { name: 'D', password: 'longenough1' } });
  check('name too short', r.status === 400, r.j);
  r = await go('POST', '/api/register', { body: { name: 'Dana', password: 'short' } });
  check('password too short', r.status === 400, r.j);
  r = await go('POST', '/api/register', { body: 'name=Dana&password=longenough1', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('form posts are refused (415)', r.status === 415, r.status);
  r = await go('POST', '/api/register', { body: { name: 'Dana', password: 'longenough1' }, headers: { 'content-type': 'text/plain' } });
  check('text/plain posts are refused', r.status === 415, r.status);

  r = await go('POST', '/api/register', { body: { name: 'Dana', password: 'dragonfire1' } });
  check('first account registers', r.status === 200 && r.j.user.name === 'Dana', r.j);
  check('first account is admin and DM', r.j.user.admin === true && r.j.user.dm === true, r.j.user);
  const dana = r.j.user.id;
  const sc = [].concat(r.headers['set-cookie'] || [])[0] || '';
  check('cookie is HttpOnly', /;\s*HttpOnly/i.test(sc), sc);
  check('cookie is SameSite=Lax', /;\s*SameSite=Lax/i.test(sc), sc);
  check('cookie Path=/', /;\s*Path=\//.test(sc), sc);
  check('cookie lasts 60 days', /Max-Age=5184000/.test(sc), sc);
  check('cookie not Secure over plain http', !/Secure/i.test(sc), sc);
  check('cookie token is long', /^tt_session=[A-Za-z0-9_-]{40,}$/.test(cookieOf(r)), cookieOf(r));
  let D = cookieOf(r);

  r = await go('POST', '/api/register', { body: { name: ' dANA ', password: 'otherpass99' } });
  check('names are unique, case-insensitive', r.status === 409, r.j);

  r = await go('POST', '/api/register', { body: { name: 'Pip', password: 'halfling-pw' }, headers: { 'x-forwarded-proto': 'https' } });
  check('second account registers as a player', r.status === 200 && r.j.user.dm === false && r.j.user.admin === false, r.j);
  const pip = r.j.user.id;
  check('cookie is Secure behind an https proxy', /;\s*Secure/i.test([].concat(r.headers['set-cookie'])[0]), r.headers['set-cookie']);
  let P = cookieOf(r);

  r = await go('GET', '/api/hello', { cookie: D });
  check('hello knows who is signed in', r.j.user && r.j.user.id === dana && r.j.user.admin === true && r.j.fresh === false, r.j);
  r = await go('GET', '/api/me', { cookie: P });
  check('me', r.status === 200 && r.j.user.id === pip && r.j.user.name === 'Pip', r.j);
  r = await go('GET', '/api/me', { cookie: 'tt_session=' + 'A'.repeat(43) });
  check('made-up session is refused', r.status === 401);

  // accounts: private, in the database
  const users = sql(srv.db, 'SELECT * FROM users ORDER BY n');
  check('users keep bcrypt hashes', users.length === 2 && users.every((u) => /^bc1\$\$2y\$/.test(u.hash)), users.map((u) => u.hash));
  const sessions = sql(srv.db, 'SELECT * FROM sessions');
  check('sessions keep no raw token', sessions.every((x) => /^[0-9a-f]{64}$/.test(x.h)) && !JSON.stringify(sessions).includes(D.split('=')[1]));
  const dbFile = fs.readdirSync(srv.db).find((f) => f.endsWith('.sqlite'));
  check('database file name is not guessable', /^table-[0-9a-f]{16}\.sqlite$/.test(dbFile), dbFile);
  check('database file is not readable by others', (fs.statSync(path.join(srv.db, dbFile)).mode & 0o077) === 0, (fs.statSync(path.join(srv.db, dbFile)).mode & 0o777).toString(8));
  check('data folder has a deny-all .htaccess', /Require all denied/.test(fs.readFileSync(path.join(srv.db, '.htaccess'), 'utf8')));
  check('server.js folder was imported once', fs.existsSync(path.join(srv.db, 'table-data', '.imported')));

  // public profiles
  r = await go('GET', '/api/doc?p=accounts/' + pip, { cookie: D });
  check('profile doc written on register', r.j.d && r.j.d.name === 'Pip' && r.j.d.dm === 0 && r.j.d.color && r.j.d.created, r.j);
  check('profile doc has no hash or salt', r.j.d && !('hash' in r.j.d) && !('salt' in r.j.d), r.j);
  r = await go('GET', '/api/doc?p=accounts/old', { cookie: P });
  check('old PIN account loses hash/salt on the way out', r.j.d && r.j.d.name === 'Old PIN account' && !('hash' in r.j.d) && !('salt' in r.j.d), r.j);
  r = await poll(port, P, 'since=0', ip());
  check('polling works with the cookie', r.status === 200 && r.j.hello && r.j.snap && typeof r.j.seq === 'number', [r.status, r.j && Object.keys(r.j)]);
  check('poll hello: player is not owner', r.j.hello && r.j.hello.owner === false, r.j.hello);
  check('poll hello: the server says what time it is', r.j.hello && Math.abs(r.j.hello.now - Date.now()) < 5000, r.j.hello);
  const snapAcc = r.j.snap ? Object.entries(r.j.snap).filter(([p]) => p.startsWith('accounts/')) : [];
  check('snapshot has the profiles, no hashes', snapAcc.length === 3 && snapAcc.every(([, d]) => !('hash' in d) && !('salt' in d)), snapAcc);
  const pPeer = r.j.hello.peer;
  r = await poll(port, D, 'since=0', ip());
  check('poll hello: admin is owner', r.j.hello && r.j.hello.owner === true, r.j.hello);
  const dPeer = r.j.hello.peer;
  check('peers lists both pages', r.j.peers.length === 2 && r.j.peers.some((x) => x.peer === pPeer), r.j.peers);
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: dPeer, patch: { x: 1 } } });
  check('presence: not someone else’s page', r.status === 400);

  // login / logout
  r = await go('POST', '/api/login', { body: { name: 'Pip', password: 'wrong-password' } });
  check('wrong password: 401 generic', r.status === 401 && r.j.message === 'Wrong name or password.', r.j);
  r = await go('POST', '/api/login', { body: { name: 'Nobody', password: 'wrong-password' } });
  check('unknown name: same message', r.status === 401 && r.j.message === 'Wrong name or password.', r.j);
  r = await go('POST', '/api/login', { body: { name: 'pip', password: 'halfling-pw' } });
  check('login (any letter case)', r.status === 200 && r.j.user.id === pip && cookieOf(r).startsWith('tt_session='), r.j);
  const P2 = cookieOf(r);
  r = await poll(port, P2, 'since=0', ip());
  const p2Peer = r.j.hello.peer;
  r = await go('POST', '/api/logout', { cookie: P2 });
  check('logout', r.status === 200 && /Max-Age=0/.test([].concat(r.headers['set-cookie'])[0]), r.headers['set-cookie']);
  r = await go('GET', '/api/me', { cookie: P2 });
  check('logged-out session no longer works', r.status === 401);
  r = await poll(port, D, 'since=1&peer=' + dPeer, ip());
  check('logout takes that page off the table', !r.j.peers.some((x) => x.peer === p2Peer) && r.j.peers.some((x) => x.peer === pPeer), r.j.peers);
  r = await go('GET', '/api/me', { cookie: P });
  check('other sessions of the same person stay', r.status === 200);

  // rate limit per address
  const fixed = { 'x-forwarded-for': '198.51.100.9' };
  let codes = [];
  for (let i = 0; i < 11; i++) codes.push((await request(port, 'POST', '/api/login', { body: { name: 'Pip', password: 'nope-nope' }, headers: fixed })).status);
  check('10 tries allowed, the 11th is 429', codes.slice(0, 10).every((c) => c === 401) && codes[10] === 429, codes);
  r = await request(port, 'POST', '/api/login', { body: { name: 'Pip', password: 'halfling-pw' }, headers: fixed });
  check('even the right password waits', r.status === 429);
  r = await request(port, 'POST', '/api/register', { body: { name: 'Spammer', password: 'spammer-pw' }, headers: fixed });
  check('register is limited too', r.status === 429);
  r = await go('POST', '/api/login', { body: { name: 'Pip', password: 'halfling-pw' } });
  check('another address is not limited', r.status === 200);

  // ------------------------------------------------ permissions
  const w = (cookie, t, p, d, more) => go('POST', '/api/write', { cookie, body: Object.assign(d === undefined ? { t, p } : { t, p, d }, more) });
  const ok = async (name, pr) => {
    const x = await pr;
    check('allowed: ' + name, x.status === 200, [x.status, x.j]);
  };
  const no = async (name, pr) => {
    const x = await pr;
    check('denied: ' + name, x.status === 403 && x.j.code === 'permission_denied', [x.status, x.j]);
  };
  // chars
  await ok('player creates own hero', w(P, 'set', 'chars/cp', { name: 'Pip hero', owner: pip }));
  await no('player creates hero for someone else', w(P, 'set', 'chars/cx', { name: 'X', owner: dana }));
  await no('player creates hero with no owner', w(P, 'set', 'chars/cy', { name: 'Y' }));
  await ok('DM creates own hero', w(D, 'set', 'chars/cd', { name: 'Dana hero', owner: dana }));
  await ok('DM creates hero for a player', w(D, 'set', 'chars/cq', { name: 'Gift', owner: pip }));
  await no('player edits the DM’s hero', w(P, 'upd', 'chars/cd', { hp: 1 }));
  await no('player replaces the DM’s hero', w(P, 'set', 'chars/cd', { name: 'mine now', owner: pip }));
  await ok('player edits own hero', w(P, 'upd', 'chars/cp', { hp: 7 }));
  await no('player gives own hero away', w(P, 'upd', 'chars/cp', { owner: dana }));
  await ok('DM edits a player’s hero', w(D, 'upd', 'chars/cp', { hp: 9 }));
  await no('player deletes the DM’s hero', w(P, 'del', 'chars/cd'));
  // tokens
  await ok('DM places a monster', w(D, 'set', 'tokens/m1', { kind: 'monster', mon: 'goblin', c: 1, r: 1, owner: dana }));
  await ok('DM places an unowned monster', w(D, 'set', 'tokens/m2', { kind: 'monster', mon: 'orc', c: 2, r: 2 }));
  await no('player moves the DM’s monster', w(P, 'upd', 'tokens/m1', { c: 5 }));
  await no('player moves an unowned monster', w(P, 'upd', 'tokens/m2', { c: 5 }));
  await no('player claims the DM’s monster', w(P, 'upd', 'tokens/m1', { owner: pip }));
  await no('player deletes the DM’s monster', w(P, 'del', 'tokens/m1'));
  await ok('player creates own token', w(P, 'set', 'tokens/tp', { kind: 'npc', c: 3, r: 3, owner: pip }));
  await ok('player moves own token', w(P, 'upd', 'tokens/tp', { c: 4 }));
  await ok('player places own hero (char)', w(P, 'set', 'tokens/th', { kind: 'pc', char: 'cp', c: 0, r: 0 }));
  await ok('player moves own hero token', w(P, 'upd', 'tokens/th', { c: 6 }));
  await no('player places the DM’s hero', w(P, 'set', 'tokens/tx', { kind: 'pc', char: 'cd', c: 0, r: 0 }));
  await no('player creates a token owned by someone else', w(P, 'set', 'tokens/ty', { kind: 'npc', owner: dana }));
  await ok('DM moves a player’s token', w(D, 'upd', 'tokens/tp', { c: 8 }));
  await ok('player deletes own token', w(P, 'del', 'tokens/tp'));
  // templates
  await ok('player draws a template', w(P, 'set', 'templates/a', { shape: 'circle', owner: pip }));
  await ok('DM draws a template', w(D, 'set', 'templates/b', { shape: 'cone', owner: dana }));
  await no('player moves the DM’s template', w(P, 'upd', 'templates/b', { x: 3 }));
  await no('player deletes the DM’s template', w(P, 'del', 'templates/b'));
  await ok('DM deletes a player’s template', w(D, 'del', 'templates/a'));
  // log
  await ok('player rolls (log by self)', w(P, 'set', 'log/l1', { by: pip, kind: 'roll', ts: 1 }));
  await no('player logs as someone else', w(P, 'set', 'log/l2', { by: dana, kind: 'chat' }));
  await no('player deletes a log entry', w(P, 'del', 'log/l1'));
  await ok('DM deletes a log entry', w(D, 'del', 'log/l1'));
  // homebrew
  await ok('player makes homebrew', w(P, 'set', 'homebrew/h1', { kind: 'feat', name: 'Lucky-ish', by: pip }));
  await no('player makes homebrew as someone else', w(P, 'set', 'homebrew/h9', { kind: 'feat', name: 'X', by: dana }));
  await ok('DM makes homebrew', w(D, 'set', 'homebrew/h2', { kind: 'item', name: 'Wand', by: dana }));
  await no('player edits the DM’s homebrew', w(P, 'upd', 'homebrew/h2', { name: 'Mine' }));
  await no('player deletes the DM’s homebrew', w(P, 'del', 'homebrew/h2'));
  await ok('player edits own homebrew', w(P, 'upd', 'homebrew/h1', { name: 'Luckier' }));
  await ok('DM deletes a player’s homebrew', w(D, 'del', 'homebrew/h1'));
  // official book content: only the person who imported it receives it
  r = await poll(port, D, 'since=0', ip());
  const sHp = r.j.seq;
  await ok('player imports a private official entry', w(P, 'set', 'homebrew/hp', { kind: 'feat', name: 'Book feat', by: pip, vis: 'me', origin: 'official' }));
  r = await go('GET', '/api/doc?p=homebrew/hp', { cookie: P });
  check('private entry: the owner reads it', r.j.d && r.j.d.name === 'Book feat', r.j);
  r = await go('GET', '/api/doc?p=homebrew/hp', { cookie: D });
  check('private entry: others get nothing', r.status === 200 && r.j.d === null, r.j);
  r = await poll(port, D, 'since=0', ip());
  check('private entry: not in someone else’s snapshot', r.j.snap && !r.j.snap['homebrew/hp'], r.j.snap && Object.keys(r.j.snap));
  r = await poll(port, D, 'since=' + sHp + '&peer=' + r.j.hello.peer, ip());
  const hpRow = (r.j.docs || []).find((x) => x.p === 'homebrew/hp');
  check('private entry: someone else’s update carries no content', hpRow && hpRow.d === null, r.j);
  r = await poll(port, P, 'since=0', ip());
  check('private entry: in the owner’s snapshot', r.j.snap && r.j.snap['homebrew/hp'], r.j.snap && Object.keys(r.j.snap));
  await ok('player deletes own private entry', w(P, 'del', 'homebrew/hp'));
  // shared homebrew library: only your own homebrew, never official content; the owner (admin) can remove anything
  const lib = (by, name, doc) => ({ kind: 'feat', name, set: 'My book', by, byName: 'X', at: 1, doc: Object.assign({ kind: 'feat', name, desc: 'Mine' }, doc || {}) });
  await ok('player makes homebrew to share', w(P, 'set', 'homebrew/hs', { kind: 'feat', name: 'Shareable', by: pip, src: 'My book' }));
  await ok('player shares own homebrew', w(P, 'set', 'library/hs', lib(pip, 'Shareable')));
  r = await go('GET', '/api/doc?p=library/hs', { cookie: D });
  check('library: everyone reads a shared entry', r.j.d && r.j.d.name === 'Shareable', r.j);
  await ok('player updates own shared entry', w(P, 'upd', 'library/hs', { name: 'Shareable 2', doc: { name: 'Shareable 2' } }));
  await no('player shares as someone else', w(P, 'set', 'library/hs', lib(dana, 'Shareable')));
  await no('player shares something that is not their homebrew', w(P, 'set', 'library/hnone', lib(pip, 'Ghost')));
  await ok('DM makes homebrew', w(D, 'set', 'homebrew/hd', { kind: 'item', name: 'Wand 2', by: dana }));
  await no('player shares the DM’s homebrew under their own name', w(P, 'set', 'library/hd', lib(pip, 'Wand 2', { kind: 'item' })));
  await ok('player imports official content', w(P, 'set', 'homebrew/ho', { kind: 'feat', name: 'Book feat', by: pip, vis: 'me', origin: 'official' }));
  await no('player shares official content', w(P, 'set', 'library/ho', lib(pip, 'Book feat')));
  await no('DM shares a player’s official content', w(D, 'set', 'library/ho', lib(dana, 'Book feat')));
  await no('library entry marked official', w(P, 'set', 'library/hs', lib(pip, 'Shareable', { origin: 'official' })));
  await no('library entry marked private', w(P, 'set', 'library/hs', lib(pip, 'Shareable', { vis: 'me' })));
  await no('player turns own shared entry official', w(P, 'upd', 'library/hs', { doc: { origin: 'official' } }));
  await no('library entry with a kind that does not match', w(P, 'set', 'library/hs', Object.assign(lib(pip, 'Shareable'), { kind: 'spell' })));
  await ok('player makes a copy from the library', w(P, 'set', 'homebrew/hc', { kind: 'item', name: 'Wand 2', by: pip, from: 'hd', camps: ['main'] }));
  await no('player shares a library copy as their own', w(P, 'set', 'library/hc', lib(pip, 'Wand 2', { kind: 'item' })));
  await no('DM (owner) edits someone else’s library entry', w(D, 'upd', 'library/hs', { name: 'Mine now' }));
  await ok('DM shares own homebrew', w(D, 'set', 'library/hd', Object.assign(lib(dana, 'Wand 2', { kind: 'item' }), { kind: 'item' })));
  await no('player takes the DM’s entry off the library', w(P, 'del', 'library/hd'));
  await ok('player takes own entry off the library', w(P, 'del', 'library/hs'));
  await ok('player shares it again', w(P, 'set', 'library/hs', lib(pip, 'Shareable')));
  await ok('table owner removes someone else’s entry', w(D, 'del', 'library/hs'));
  await ok('player deletes own official entry', w(P, 'del', 'homebrew/ho'));
  // party, init
  await ok('player adds a party item', w(P, 'set', 'party/i1', { n: 'Rope', q: 1, by: pip }));
  await ok('player edits a party item', w(P, 'upd', 'party/i1', { q: 2 }));
  await ok('player rolls initiative', w(P, 'set', 'init/e1', { tok: 'th', v: 12 }));
  await ok('player changes initiative', w(P, 'upd', 'init/e1', { v: 13 }));
  // game/state
  await ok('DM sets the scene and combat', w(D, 'set', 'game/state', { scene: 's1', combat: 1, cname: 'Main', turn: 'th', round: 1 }));
  await ok('player ends their turn', w(P, 'upd', 'game/state', { turn: 'm1', round: 2 }));
  await ok('player edits party coins', w(P, 'upd', 'game/state', { coins: { gp: 3 } }));
  await ok('player writes the same scene (no change)', w(P, 'upd', 'game/state', { scene: 's1' }));
  await no('player changes the scene', w(P, 'upd', 'game/state', { scene: 's2' }));
  await no('player ends combat', w(P, 'upd', 'game/state', { combat: 0 }));
  await no('player renames the campaign', w(P, 'upd', 'game/state', { cname: 'Pipland' }));
  await no('player changes the DM’s diagonal rule', w(P, 'upd', 'game/state', { diag: 'alt' }));
  await ok('DM changes the diagonal rule', w(D, 'upd', 'game/state', { diag: 'alt' }));
  await ok('player writes the same diagonal rule (no change)', w(P, 'upd', 'game/state', { diag: 'alt' }));
  await no('player replaces the whole state', w(P, 'set', 'game/state', { turn: 'x' }));
  await no('player deletes the state', w(P, 'del', 'game/state'));
  await no('player writes another game doc', w(P, 'set', 'game/other', { a: 1 }));
  // DM-only collections
  for (const col of ['scenes', 'mapchunks', 'encounters', 'art']) {
    await no('player writes ' + col, w(P, 'set', col + '/z1', { name: 'x', by: pip }));
    await ok('DM writes ' + col, w(D, 'set', col + '/z1', { name: 'x' }));
    await no('player deletes ' + col, w(P, 'del', col + '/z1'));
  }
  // what someone's page is sent when it opens; it leaves again like a real one, since a table holds so many pages and no more
  const opened = async (c, q) => {
    const j = (await poll(port, c, q, ip())).j;
    await go('POST', '/api/leave', { cookie: c, body: { peer: (j.hello || {}).peer } });
    return j.snap;
  };
  await require('./view_tests.js')({
    w, ok, no, check, D, P, dana, pip,
    read: async (c, p) => (await go('GET', '/api/doc?p=' + p, { cookie: c })).j.d,
    snap: (c) => opened(c, 'since=0'),
  });
  await require('./camp_tests.js')({ go, check, D, P, dana, pip, snap: (c, cid) => opened(c, 'since=0&c=' + cid) });
  // someone who has the campaign open hears that it was deleted
  {
    const { id } = (await go('POST', '/api/campaigns', { cookie: P, body: { name: 'Short' } })).j;
    const one = await poll(port, D, 'since=0&c=' + id, ip());
    await go('POST', '/api/campaigns', { cookie: P, body: { id, del: 1 } });
    const two = await poll(port, D, 'since=' + one.j.seq + '&c=' + id, ip());
    check('campaigns: an open page hears it’s gone', one.j.snap && two.status === 404 && two.j.code === 'not_found', two.j);
    const three = await poll(port, D, 'since=' + one.j.seq, ip());
    check('campaigns: and the others hear that too', three.j.docs.some((d) => d.p === 'campaigns/' + id && d.d === null), three.j.docs);
  }
  r = await go('POST', '/api/campaigns', { cookie: D, body: { name: 'Second' } });
  check('allowed: DM makes a campaign', r.status === 200 && r.j.id, r.j);
  const camp2 = r.j.id;
  r = await go('POST', '/api/write?c=' + camp2, { cookie: P, body: { t: 'set', p: 'scenes/q', d: { name: 'x' } } });
  check('denied: player writes scenes in another campaign', r.status === 403);
  // accounts
  await ok('player changes own color', w(P, 'upd', 'accounts/' + pip, { color: '#7cc576' }));
  await no('player sets a color that isn’t a color', w(P, 'upd', 'accounts/' + pip, { color: 'red;background:url(x)' }));
  await ok('player changes own name and hero', w(P, 'upd', 'accounts/' + pip, { name: 'Pip the Bold', playing: { main: 'cp' } }));
  await no('player makes themselves DM', w(P, 'upd', 'accounts/' + pip, { dm: 1 }));
  await no('player writes a hash into their profile', w(P, 'upd', 'accounts/' + pip, { hash: 'x' }));
  await no('player replaces their profile', w(P, 'set', 'accounts/' + pip, { name: 'Pip', dm: 1 }));
  await no('player edits someone else’s profile', w(P, 'upd', 'accounts/' + dana, { color: '#000000' }));
  await no('player deletes a profile', w(P, 'del', 'accounts/' + dana));
  await no('DM sets dm through the doc', w(D, 'upd', 'accounts/' + pip, { dm: 1 }));
  // backup / restore: the owner only
  r = await go('GET', '/api/backup', { cookie: P });
  check('denied: player backup', r.status === 403 && r.j.code === 'permission_denied', r.status);
  r = await go('POST', '/api/restore', { cookie: P, body: { tables: { main: { 'scenes/evil': { name: 'x' } } } } });
  check('denied: player restore', r.status === 403);
  r = await go('GET', '/api/backup', { cookie: D });
  const bAcc = r.j && r.j.tables && Object.entries(r.j.tables.main).filter(([p]) => p.startsWith('accounts/'));
  check('backup says what it is', r.j.type === 'tavern-table-backup' && r.j.v === 1 && r.j.created > 1e12 && Array.isArray(r.j.campaigns), Object.keys(r.j));
  check('owner backup works, profiles without hashes', r.status === 200 && bAcc.length === 3 && bAcc.every(([, d]) => !('hash' in d) && !('salt' in d)), bAcc);
  check('backup holds no account password hashes', !users.some((u) => JSON.stringify(r.j).includes(u.hash.slice(10))));

  // admin endpoints
  r = await go('POST', '/api/admin/set-dm', { cookie: P, body: { userId: pip, dm: true } });
  check('denied: player uses set-dm', r.status === 403);
  r = await go('POST', '/api/admin/reset-password', { cookie: P, body: { userId: dana, password: 'takeover-pw' } });
  check('denied: player resets a password', r.status === 403);
  r = await go('POST', '/api/admin/set-dm', { cookie: D, body: { userId: pip, dm: true } });
  check('admin makes Pip a DM', r.status === 200, r.j);
  r = await go('GET', '/api/me', { cookie: P });
  check('Pip is a DM now', r.j.user.dm === true && r.j.user.admin === false, r.j);
  r = await go('GET', '/api/doc?p=accounts/' + pip, { cookie: P });
  check('profile shows dm, keeps the chosen name', r.j.d.dm === 1 && r.j.d.name === 'Pip the Bold', r.j.d);
  await ok('new DM may edit scenes', w(P, 'set', 'scenes/pz', { name: 'Pip map' }));
  await ok('new DM may move monsters', w(P, 'upd', 'tokens/m1', { c: 9 }));
  r = await go('GET', '/api/backup', { cookie: P });
  check('a DM who is not the owner still can’t back up', r.status === 403);
  r = await go('POST', '/api/admin/set-dm', { cookie: D, body: { userId: pip, dm: false } });
  await no('back to player: monsters are off limits again', w(P, 'upd', 'tokens/m1', { c: 1 }));
  r = await go('POST', '/api/admin/reset-password', { cookie: D, body: { userId: pip, password: 'short' } });
  check('reset needs 8 characters', r.status === 400);
  r = await go('POST', '/api/admin/reset-password', { cookie: D, body: { userId: pip, password: 'brand-new-pw' } });
  check('admin resets Pip’s password', r.status === 200);
  r = await go('GET', '/api/me', { cookie: P });
  check('reset signs Pip out everywhere', r.status === 401);
  r = await go('POST', '/api/login', { body: { name: 'Pip', password: 'halfling-pw' } });
  check('old password is gone', r.status === 401);
  r = await go('POST', '/api/login', { body: { name: 'Pip', password: 'brand-new-pw' } });
  check('new password works', r.status === 200);
  r = await go('GET', '/api/me', { cookie: D });
  check('admin stays signed in', r.status === 200);

  // saved documents: no secrets there
  const docText = JSON.stringify(sql(srv.db, 'SELECT d FROM docs'));
  check('documents hold no account hashes of real users', !users.some((u) => docText.includes(u.hash.slice(10))));

  // a restart keeps accounts and sessions
  srv.proc.kill();
  await wait(300);
  await start(null, null, srv);
  r = await go('GET', '/api/me', { cookie: D });
  check('sessions survive a restart', r.status === 200 && r.j.user.id === dana);
  P = cookieOf(await go('POST', '/api/login', { body: { name: 'Pip', password: 'brand-new-pw' } }));
  await pollSuite(srv, go, D, P, dana, pip, camp2);
}

// polling: what server.js pushes over its live stream
async function pollSuite(srv, go, D, P, dana, pip, camp2) {
  let r = await poll(srv.port, D, 'since=0');
  const dPeer = r.j.hello.peer;
  const seqD = r.j.seq;
  r = await poll(srv.port, P, 'since=0');
  const pPeer = r.j.hello.peer;
  let seqP = r.j.seq;
  r = await poll(srv.port, D, 'since=' + seqD + '&peer=' + dPeer);
  check('poll with nothing new: no hello, no docs', r.status === 200 && !r.j.hello && !r.j.snap && Array.isArray(r.j.docs) && r.j.docs.length === 0, r.j);
  await go('POST', '/api/write', { cookie: D, body: { t: 'set', p: 'tokens/pz1', d: { c: 1, r: 2, kind: 'monster' } } });
  await go('POST', '/api/write', { cookie: D, body: { t: 'upd', p: 'tokens/pz1', d: { c: 3 } } });
  r = await poll(srv.port, P, 'since=' + seqP + '&peer=' + pPeer);
  const got = r.j.docs.filter((x) => x.p === 'tokens/pz1');
  check('poll brings the change, merged, once', got.length === 1 && got[0].d.c === 3 && got[0].d.r === 2, r.j.docs);
  seqP = r.j.seq;
  await go('POST', '/api/write', { cookie: D, body: { t: 'del', p: 'tokens/pz1' } });
  r = await poll(srv.port, P, 'since=' + seqP + '&peer=' + pPeer);
  check('poll brings deletions', r.j.docs.some((x) => x.p === 'tokens/pz1' && x.d === null), r.j.docs);
  seqP = r.j.seq;
  // map pieces are fetched, not pushed
  await go('POST', '/api/write', { cookie: D, body: { t: 'set', p: 'mapchunks/m1~0', d: { b64: 'x'.repeat(190000) } } });
  r = await poll(srv.port, P, 'since=' + seqP + '&peer=' + pPeer);
  check('map pieces are not in polls', !r.j.docs.some((x) => x.p.startsWith('mapchunks/')), r.j.docs.map((x) => x.p));
  r = await go('GET', '/api/doc?p=mapchunks/m1~0', { cookie: P });
  check('map piece readable', r.status === 200 && r.j.d && r.j.d.b64.length === 190000, r.status);
  r = await go('POST', '/api/write', { cookie: D, body: { t: 'set', p: 'mapchunks/big', d: { b64: 'x'.repeat(310 * 1024) } } });
  check('documents over 300 KB are refused', r.status === 400 && r.j.code === 'invalid_argument', r.status);
  // campaigns: own docs plus the game-wide ones
  await go('POST', '/api/write', { cookie: D, body: { t: 'set', p: 'scenes/c2s', d: { name: 'main only' } } });
  r = await go('POST', '/api/write?c=' + camp2, { cookie: D, body: { t: 'set', p: 'scenes/only2', d: { name: 'second' } } });
  check('write in another campaign', r.status === 200, r.j);
  r = await poll(srv.port, P, 'since=0&c=' + camp2);
  const p2 = r.j.hello.peer;
  const s2 = r.j.seq;
  check('campaign snapshot: its own docs and the game-wide ones only', r.j.snap['scenes/only2'] && !r.j.snap['scenes/c2s'] && Object.keys(r.j.snap).some((p) => p.startsWith('accounts/')), Object.keys(r.j.snap));
  check('campaign peers: only that campaign', r.j.peers.length === 1 && r.j.peers[0].peer === p2, r.j.peers);
  await go('POST', '/api/write', { cookie: P, body: { t: 'set', p: 'homebrew/hbx', d: { kind: 'feat', name: 'Global', by: pip } } });
  await go('POST', '/api/write', { cookie: D, body: { t: 'set', p: 'scenes/mainonly', d: { name: 'x' } } });
  r = await poll(srv.port, P, 'c=' + camp2 + '&since=' + s2 + '&peer=' + p2);
  check('homebrew written in main reaches the other campaign', r.j.docs.some((x) => x.p === 'homebrew/hbx') && !r.j.docs.some((x) => x.p === 'scenes/mainonly'), r.j.docs.map((x) => x.p));
  await go('POST', '/api/write?c=' + camp2, { cookie: P, body: { t: 'upd', p: 'homebrew/hbx', d: { name: 'Global 2' } } });
  r = await go('GET', '/api/doc?p=homebrew/hbx', { cookie: D });
  check('homebrew edited from a campaign lands in the main table', r.j.d && r.j.d.name === 'Global 2', r.j);
  r = await go('POST', '/api/write?c=' + camp2, { cookie: P, body: { t: 'set', p: 'library/hbx', d: { kind: 'feat', name: 'Global 2', set: '', by: pip, at: 1, doc: { kind: 'feat', name: 'Global 2' } } } });
  check('player shares from another campaign', r.status === 200, r.j);
  r = await poll(srv.port, D, 'since=0');
  check('library entry shared from a campaign reaches the main campaign', r.j.snap && r.j.snap['library/hbx'] && r.j.snap['library/hbx'].name === 'Global 2', r.j.snap && Object.keys(r.j.snap));
  r = await poll(srv.port, P, 'since=999999&peer=' + pPeer);
  check('a page from the future gets a fresh snapshot', r.j.snap && !r.j.docs, Object.keys(r.j));
  r = await poll(srv.port, P, 'since=0&c=nope');
  check('poll: unknown campaign is 404', r.status === 404);
  // presence
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: pPeer, patch: { pk: 'someone-else', nick: 'Pip', drag: { id: 't1', c: 4 } } } });
  check('presence accepted', r.status === 200, r.j);
  r = await poll(srv.port, D, 'since=' + seqD + '&peer=' + dPeer);
  const me = r.j.peers.find((x) => x.peer === pPeer);
  check('presence reaches the others', me && me.presence.drag && me.presence.drag.c === 4 && me.presence.nick === 'Pip', r.j.peers);
  check('nobody speaks as someone else (pk)', me && me.presence.pk === pip, me);
  await go('POST', '/api/presence', { cookie: P, body: { peer: pPeer, patch: { drag: null } } });
  r = await poll(srv.port, D, 'since=' + seqD + '&peer=' + dPeer);
  check('presence key removed with null', r.j.peers.find((x) => x.peer === pPeer).presence.drag === undefined);
  // lean polls (pv=2): the list of people only when it changed
  r = await poll(srv.port, D, 'since=' + seqD + '&peer=' + dPeer + '&pv=2');
  const ps0 = r.j.pseq;
  check('lean poll with an old pseq carries the people', Array.isArray(r.j.peers), Object.keys(r.j));
  r = await poll(srv.port, D, 'since=' + r.j.seq + '&ps=' + ps0 + '&peer=' + dPeer + '&pv=2');
  check('lean idle poll: only the numbers and no people', r.status === 200 && r.j.peers === undefined && !r.j.snap && r.j.pseq === ps0 && r.bytes < 80, r.j);
  r = await poll(srv.port, D, 'since=' + r.j.seq + '&ps=' + ps0 + '&peer=' + dPeer);
  check('pages without pv=2 always get the people', Array.isArray(r.j.peers), Object.keys(r.j));
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: pPeer, patch: { nick: 'Pip' } } });
  r = await poll(srv.port, D, 'since=' + seqD + '&ps=' + ps0 + '&peer=' + dPeer + '&pv=2');
  check('presence that changes nothing does not count as news', r.j.pseq === ps0 && r.j.peers === undefined, r.j);
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: pPeer, patch: { nick: 'Pip 2' } } });
  r = await poll(srv.port, D, 'since=' + seqD + '&ps=' + ps0 + '&peer=' + dPeer + '&pv=2');
  check('changed presence: new pseq and the people', r.j.pseq > ps0 && r.j.peers && r.j.peers.find((x) => x.peer === pPeer).presence.nick === 'Pip 2', r.j);
  r = await go('GET', '/api/doc?p=mapchunks/m1~0', { cookie: P, headers: { 'accept-encoding': 'gzip' } });
  check('map pieces may be kept by the browser, and go out compressed', /immutable/.test(r.headers['cache-control'] || '') && r.headers['content-encoding'] === 'gzip', r.headers);
  r = await go('GET', '/api/doc?p=mapchunks/missing', { cookie: P });
  check('a missing map piece is not kept', r.j.d === null && r.headers['cache-control'] === 'no-store', r.headers);
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: pPeer, patch: { big: 'x'.repeat(7000) } } });
  check('presence too large', r.status === 400, r.j);
  r = await go('POST', '/api/presence', { cookie: P, body: { peer: 'pnothere', patch: { a: 1 } } });
  check('presence for an unknown page', r.status === 400);
  await go('POST', '/api/leave', { cookie: P, body: { peer: pPeer } });
  r = await poll(srv.port, D, 'since=' + seqD + '&peer=' + dPeer);
  check('leave takes the page away at once', r.status === 200 && !r.j.peers.some((x) => x.peer === pPeer), r.j.peers);
  r = await poll(srv.port, P, 'since=' + seqP + '&peer=' + pPeer);
  check('a page that left and comes back gets a new hello', r.j.hello && r.j.hello.peer !== pPeer && r.j.docs, r.j.hello);
  // restore: a client backup (Store.backup() shape)
  const backup = {
    type: 'tavern-table-backup', v: 1, created: Date.now(),
    campaigns: [{ id: 'main', name: 'Main campaign' }, { id: 'oldcamp', name: 'From solo' }],
    tables: {
      main: { 'chars/r1': { name: 'Restored', owner: pip }, 'mapchunks/r~0': { b64: 'abc' }, 'homebrew/rh': { kind: 'item', name: 'Restored item', by: dana } },
      oldcamp: { 'scenes/r2': { name: 'Old scene' }, 'homebrew/rh2': { kind: 'feat', name: 'Moved to main', by: dana }, 'bad path': { x: 1 }, 'tokens/notobj': [1, 2] },
    },
  };
  r = await go('POST', '/api/restore', { cookie: D, body: backup });
  check('restore a client backup', r.status === 200, r.j);
  r = await go('GET', '/api/campaigns', { cookie: P });
  check('restore registers its campaigns', r.j.campaigns.some((c) => c.id === 'oldcamp' && c.name === 'From solo'), r.j);
  r = await go('GET', '/api/doc?p=scenes/r2&c=oldcamp', { cookie: P });
  check('restored campaign doc', r.j.d && r.j.d.name === 'Old scene', r.j);
  r = await go('GET', '/api/doc?p=tokens/notobj&c=oldcamp', { cookie: P });
  check('restore skips what isn’t a document', r.j.d === null, r.j);
  r = await go('GET', '/api/doc?p=homebrew/rh2', { cookie: P });
  check('restored homebrew goes to the main table', r.j.d && r.j.d.name === 'Moved to main', r.j);
  r = await go('GET', '/api/doc?p=mapchunks/r~0', { cookie: P });
  check('restored map piece', r.j.d && r.j.d.b64 === 'abc', r.j);
  r = await go('GET', '/api/backup', { cookie: D });
  check('backup has every campaign and map pieces', r.status === 200 && r.j.tables.oldcamp && r.j.tables.oldcamp['scenes/r2'] && r.j.tables.main['mapchunks/m1~0'] && r.j.tables[camp2]['scenes/only2'], Object.keys(r.j.tables || {}));
  check('backup: game-wide docs only in main', !r.j.tables.oldcamp['homebrew/rh2'] && r.j.tables.main['homebrew/rh2']);
  const full = r.j;
  // the whole backup moves into a fresh site and comes back the same
  const fresh = await start({ accounts: true });
  let rr = await request(fresh.port, 'POST', '/api/register', { body: { name: 'Owner', password: 'owner-pass-1' } });
  const O = cookieOf(rr);
  rr = await request(fresh.port, 'POST', '/api/restore', { cookie: O, body: full });
  check('restore into a fresh site', rr.status === 200, rr.j);
  rr = await request(fresh.port, 'GET', '/api/backup', { cookie: O });
  check('backup → restore → backup keeps every campaign and document', rr.status === 200 && Object.keys(full.tables).every((cid) => rr.j.tables[cid] && Object.keys(full.tables[cid]).every((p) => p in rr.j.tables[cid])), Object.keys(rr.j.tables || {}));
  check('restored documents are equal', JSON.stringify(rr.j.tables.oldcamp['scenes/r2']) === JSON.stringify(full.tables.oldcamp['scenes/r2']) && rr.j.tables.main['mapchunks/m1~0'].b64.length === 190000 && JSON.stringify(rr.j.tables.main['chars/cp']) === JSON.stringify(full.tables.main['chars/cp']));
  // a server.js backup (api/backup there has the same shape) restores the same way: covered by the shape above
}

// a server.js data folder (accounts with scrypt hashes, campaigns, map pieces) moves in
async function importSuite() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync('old-password-1', salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  const seed = (db) => {
    const td = path.join(db, 'table-data');
    fs.mkdirSync(path.join(td, 'chunks'), { recursive: true });
    fs.mkdirSync(path.join(td, 'campaigns', 'cabc', 'chunks'), { recursive: true });
    fs.writeFileSync(path.join(td, 'table.json'), JSON.stringify({ 'game/state': { scene: 's1' }, 'scenes/s1': { name: 'Main map' }, 'accounts/uold': { name: 'Olga', color: '#123456', dm: 1, playing: { main: 'c1' } }, 'chars/c1': { name: 'Hero', owner: 'uold' } }));
    fs.writeFileSync(path.join(td, 'chunks', 's1~0.json'), JSON.stringify({ b64: 'piece' }));
    fs.writeFileSync(path.join(td, 'campaigns.json'), JSON.stringify([{ id: 'cabc', name: 'Second', created: 5 }]));
    fs.writeFileSync(path.join(td, 'campaigns', 'cabc', 'table.json'), JSON.stringify({ 'scenes/x': { name: 'Second map' }, 'homebrew/legacy': { kind: 'feat', name: 'Legacy', by: 'uold' } }));
    fs.writeFileSync(path.join(td, 'campaigns', 'cabc', 'chunks', 'x~0.json'), JSON.stringify({ b64: 'p2' }));
    fs.writeFileSync(path.join(td, 'users.json'), JSON.stringify({ users: [{ id: 'uold', name: 'Olga', key: 'olga', admin: true, dm: true, created: 1, salt, hash }], sessions: {} }));
  };
  const srv = await start({ accounts: true }, seed);
  let r = await request(srv.port, 'GET', '/api/hello');
  check('import: not fresh any more', r.j.fresh === false, r.j);
  r = await request(srv.port, 'POST', '/api/login', { body: { name: 'olga', password: 'old-password-1' } });
  check('import: server.js account signs in with its old password', r.status === 200 && r.j.user.id === 'uold' && r.j.user.admin === true, r.j);
  const O = cookieOf(r);
  check('import: the old scrypt hash is replaced on sign-in', /^bc1\$/.test(sql(srv.db, "SELECT hash FROM users WHERE id='uold'")[0].hash));
  await request(srv.port, 'POST', '/api/logout', { cookie: O });
  r = await request(srv.port, 'POST', '/api/login', { body: { name: 'Olga', password: 'old-password-1' } });
  check('import: and still works after', r.status === 200);
  const O2 = cookieOf(r);
  r = await request(srv.port, 'GET', '/api/backup', { cookie: O2 });
  const t = r.j.tables || {};
  check('import: main docs and map piece', t.main && t.main['scenes/s1'] && t.main['chars/c1'] && t.main['mapchunks/s1~0'] && t.main['mapchunks/s1~0'].b64 === 'piece', Object.keys(t.main || {}));
  check('import: second campaign and its piece', t.cabc && t.cabc['scenes/x'] && t.cabc['mapchunks/x~0'], Object.keys(t.cabc || {}));
  check('import: old campaign homebrew moves to main', t.main && t.main['homebrew/legacy'] && t.cabc && !t.cabc['homebrew/legacy']);
  check('import: campaign list', r.j.campaigns.some((c) => c.id === 'cabc' && c.name === 'Second'), r.j.campaigns);
  r = await request(srv.port, 'POST', '/api/register', { body: { name: 'Newbie', password: 'newbie-pass' } });
  check('import: the next account is a player', r.status === 200 && r.j.user.admin === false && r.j.user.dm === false, r.j);
}

async function otherModes() {
  // accounts without trust_proxy: forwarded headers mean nothing
  const a = await start({ accounts: true });
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await request(a.port, 'POST', '/api/login', { body: { name: 'x', password: 'nope-nope' }, headers: { 'x-forwarded-for': '10.0.0.' + i } })).status);
  check('without trust_proxy, X-Forwarded-For can’t dodge the limit', codes[10] === 429, codes);
  const b = await start({ accounts: true, invite_code: 'open-sesame' });
  let r = await request(b.port, 'GET', '/api/hello');
  check('hello says an invite code is needed', r.j.invite === true && r.j.transport === 'poll' && r.j.poll && r.j.poll.fast > 0, r.j);
  r = await request(b.port, 'POST', '/api/register', { body: { name: 'Ann', password: 'password-1' } });
  check('invite code: missing is refused', r.status === 403, r.j);
  r = await request(b.port, 'POST', '/api/register', { body: { name: 'Ann', password: 'password-1', invite: 'wrong' } });
  check('invite code: wrong is refused', r.status === 403, r.j);
  r = await request(b.port, 'POST', '/api/register', { body: { name: 'Ann', password: 'password-1', invite: 'open-sesame' }, headers: { 'x-forwarded-proto': 'https' } });
  check('invite code: right one works', r.status === 200 && r.j.user.admin === true, r.j);
  check('without trust_proxy, X-Forwarded-Proto doesn’t set Secure', r.status === 200 && !/Secure/i.test([].concat(r.headers['set-cookie'])[0]), r.headers['set-cookie']);
  r = await request(b.port, 'POST', '/api/register', { body: { name: 'Bo', password: 'y'.repeat(80) + 'a', invite: 'open-sesame' } });
  r = await request(b.port, 'POST', '/api/login', { body: { name: 'Bo', password: 'y'.repeat(80) + 'b' } });
  check('long passwords are not cut short', r.status === 401, r.status);

  // password mode
  const c = await start({ accounts: false, password: 'dragon42' });
  r = await request(c.port, 'GET', '/api/hello');
  check('password mode: hello without key is 401', r.status === 401 && r.j.locked === true && !r.j.accounts, r.j);
  r = await request(c.port, 'GET', '/api/hello?key=dragon42');
  check('password mode: right key', r.status === 200);
  r = await request(c.port, 'POST', '/api/write?key=dragon42', { body: { t: 'set', p: 'scenes/s1', d: { name: 'x' } } });
  check('password mode: anyone with the key writes anything', r.status === 200, r.j);
  r = await request(c.port, 'POST', '/api/register', { body: { name: 'Ann', password: 'password-1' } });
  check('password mode: no accounts endpoints', r.status === 401);
  r = await request(c.port, 'GET', '/api/poll?since=0&key=dragon42');
  check('password mode: poll works, this computer owns the table', r.status === 200 && r.j.hello.owner === true && r.j.snap['scenes/s1'], r.j);
  r = await request(c.port, 'GET', '/api/poll?since=0&key=nope');
  check('password mode: poll needs the key', r.status === 401);
  r = await request(c.port, 'GET', '/api.php?r=hello&key=dragon42');
  check('without mod_rewrite: api.php?r=hello', r.status === 200 && r.j.tavern === 1, r.status);
  r = await request(c.port, 'POST', '/api.php?r=write&key=dragon42', { body: { t: 'upd', p: 'scenes/s1', d: { n: { a: 1 }, e: {} } } });
  r = await request(c.port, 'GET', '/api.php?r=doc&p=scenes/s1&key=dragon42');
  check('without mod_rewrite: write + doc; {} stays an object', r.j.d && r.j.d.n.a === 1 && r.text.includes('"e":{}'), r.text);
  r = await request(c.port, 'POST', '/api/write?key=dragon42', { body: '{bad json', headers: { 'content-type': 'application/json' } });
  check('bad JSON is a 400', r.status === 400, r.status);
  r = await request(c.port, 'GET', '/api/hello?key=dragon42');
  check('password mode: security headers', r.headers['x-content-type-options'] === 'nosniff' && r.headers['x-frame-options'] === 'DENY');
  r = await request(c.port, 'GET', '/');
  check('the page is served', r.status === 200 && r.text.includes('<title>Tavern Table</title>'), r.status);

  // the data folder can't be made: hello says so clearly
  const d = await start({ accounts: true, data_dir: '/proc/tt-not-writable/x' });
  r = await request(d.port, 'GET', '/api/hello');
  check('setup problem shows in hello', r.status === 500 && r.j.tavern === 1 && /data folder/.test(r.j.error), r.j);
}

// "Add music" looks for sounds on a page: the cases are in sound_tests.js, the other sites are made up
async function soundSuite() {
  const net = await Sounds.web();
  const one = () => start({ accounts: true }, null, null, Sounds.forPhp(net.port));
  const asks = await Promise.all([one(), one()].map(async (s) => {
    const { port } = await s;
    const cookies = {};
    for (const [who, name] of [['dm', 'Ann'], ['player', 'Bea']]) cookies[who] = cookieOf(await request(port, 'POST', '/api/register', { body: { name, password: 'password-1' } }));
    return (url, who) => request(port, 'POST', '/api/sounds', { body: { url }, cookie: who ? cookies[who] : '' });
  }));
  await Sounds.run(asks[0], asks[1], check);
  net.close();
}

(async () => {
  try {
    const sounds = soundSuite();
    sounds.catch(() => {}); // reported by the await below; when another suite stops first, this one mustn't hide why
    await accountsSuite();
    await importSuite();
    await otherModes();
    await sounds;
  } catch (e) {
    failures.push('crashed: ' + (e.stack || e));
  }
  procs.forEach((p) => p.kill());
  await wait(200);
  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  failures.forEach((f) => console.log('FAIL ' + f));
  console.log(`php tests: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
