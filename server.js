#!/usr/bin/env node
/* ===================================================================
   server.js — run the table on your own computer, no internet needed.

     node server.js --password SECRET            (port 8080)
     node server.js --password SECRET --port 3000 --data ./my-table
     node server.js --accounts --trust-proxy      (public server behind HTTPS)

   With --accounts everyone makes their own account (name + password);
   the first account is the table owner and a DM. Add --trust-proxy only
   when a reverse proxy (nginx, Caddy) in front sets X-Forwarded-For/-Proto.

   Everyone opens http://<this computer's address>:8080 and types the
   password. Plain Node.js (16 or newer), no packages to install, so it
   works on a local network or on نت ملی without the outside internet.
   The table is saved in the data folder (default: ./table-data).
   =================================================================== */
'use strict';
const http = require('http');
const https = require('https');
const net = require('net');
const dns = require('dns');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

/* ------------------------------------------------------------ options */
const argv = process.argv.slice(2);
const opt = (name, d) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const PORT = parseInt(opt('port', process.env.PORT || '8080'), 10);
const ACCOUNTS = argv.includes('--accounts');
const TRUST_PROXY = argv.includes('--trust-proxy');
// behind a reverse proxy, --host 127.0.0.1 keeps the plain-http port off the internet
const HOST = String(opt('host', '0.0.0.0'));
// with accounts, people sign in with their own name and password instead of the table password
const PASSWORD = ACCOUNTS ? '' : String(opt('password', process.env.TABLE_PASSWORD || ''));
const ROOT = __dirname;
const DATA_DIR = path.resolve(opt('data', path.join(ROOT, 'table-data')));
fs.mkdirSync(DATA_DIR, { recursive: true });

const MAX_DOC = 300 * 1024; // a map piece is ~190 KB
const MAX_BODY = 1024 * 1024;
const MAX_PRESENCE = 6 * 1024;
const MAX_PEERS = 40;

/* --------------------------------------------------------------- page */
// The built index.html is the page content with the program in it; wrap it in a document, drop what is for claude.ai only
// (the Google Fonts links too: app/head.html brings the letters along) and give the program its own address, so browsers keep it between
// visits (tools/build.py does the same for the two websites).
const sha12 = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
let PROGRAM = '';
const FONTS = fs.readdirSync(path.join(ROOT, 'app')).filter((n) => n.endsWith('.woff2')).sort();
const FONTS_V = sha12(Buffer.concat(FONTS.map((n) => fs.readFileSync(path.join(ROOT, 'app', n)))));
function buildPage() {
  const all = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const [, before, dataV, js] = /^([\s\S]*)\n<script>\n\/\* data ([0-9a-f]{6,40}) \*\/\n([\s\S]*)\n<\/script>\s*$/.exec(all) || [];
  if (!js) throw new Error('index.html isn’t what tools/build.py writes. Run: python3 tools/build.py');
  const [top, body] = before.split('\n').filter((l) => !/fonts\.(googleapis|gstatic)\.com|name="claude:/.test(l)).join('\n').split(/<\/style>\n([\s\S]*)/);
  const jsV = sha12(js);
  PROGRAM = `var TT_V="${jsV}";\n${js}\n`;
  // the same head as tools/build.py writes: the stamps the service worker goes by, and what makes it an app on a phone
  const appHead = fs.readFileSync(path.join(ROOT, 'app', 'head.html'), 'utf8').trim().replace(/%SCRIPT%/g, jsV).replace(/%DATA%/g, dataV).replace(/%FONTS%/g, FONTS_V).replace(/%HOME%/g, '');
  const stamp = sha12(appHead + top + body) + ' ' + dataV;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="tt-build" content="' + stamp + '"><meta name="tt-host" content="node">\n' + appHead +
    '\n<style>:root{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>\n' + top + '</style></head><body>\n' +
    body + '</body></html>';
}
const PAGE = buildPage();
// compressed once at start: the page and rules data are about four times smaller on the wire
const zlib = require('zlib');
const PAGE_GZ = zlib.gzipSync(PAGE);
const PROGRAM_GZ = zlib.gzipSync(PROGRAM);
const PAGE_TAG = '"' + crypto.createHash('sha1').update(PAGE).digest('hex').slice(0, 16) + '"';
const dataGz = new Map();
// the table as an app: its manifest, icons and service worker (browsers use them over https, or on this computer itself)
const APP_FILES = new Map([['/manifest.webmanifest', 'application/manifest+json'], ['/sw.js', 'text/javascript; charset=utf-8']]);
fs.readdirSync(path.join(ROOT, 'app')).filter((n) => /^icon[\w-]*\.(png|svg)$/.test(n)).forEach((n) => APP_FILES.set('/app/' + n, n.endsWith('.svg') ? 'image/svg+xml' : 'image/png'));
FONTS.forEach((n) => APP_FILES.set('/app/' + n, 'font/woff2'));
const wantsGzip = (req) => /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
const DATA_FILES = new Set(['rules', 'spells', 'monsters', 'features', 'gear', 'compendium', 'pictures', 'scenery', 'tunes']);

/* ---------------------------------------------------------- documents */
// paths look like "tokens/t123"; map pieces ("mapchunks/...") are kept as files
const PATH_RE = /^[a-z]{1,20}\/[A-Za-z0-9_~:@+-][A-Za-z0-9_.~:@+-]{0,119}$/;
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
function deepMerge(a, b) {
  const out = isObj(a) ? Object.assign({}, a) : {};
  for (const k in b) {
    if (isObj(b[k]) && isObj(out[k])) out[k] = deepMerge(out[k], b[k]);
    else out[k] = b[k];
  }
  return out;
}
const isChunk = (p) => p.startsWith('mapchunks/');
// homebrew belongs to the whole game: it lives in the main table and every campaign sees it
// (the shared homebrew library too: one library for everyone on this server)
// (and what each campaign is about: campaigns/<id>, see campAllowed)
const isGlobal = (p) => /^(homebrew|accounts|art|library|campaigns)\//.test(p);
// official book content someone imported (homebrew with vis "me") is theirs alone: in accounts mode
// nobody else is sent it (others hear it as missing)
const isPrivate = (p, d) => ACCOUNTS && !!d && d.vis === 'me' && p.startsWith('homebrew/');
// Who runs a campaign: the people it names, or (one that names nobody) whoever has the DM role.
// So someone can be the DM of their own campaign and a player in all the others. Names without an account here don't
// count (a campaign that came in with a backup from another table): it would have no DM at all.
const campDms = (cid) => {
  const c = table('main').docs.get('campaigns/' + cid);
  return c && Array.isArray(c.dm) ? c.dm.filter((id) => userById(id)) : [];
};
const runs = (user, cid) => (campDms(cid).length ? campDms(cid).includes(user.id) : !!user.dm);
// What one signed-in person may see of a document: the document, a cut-down copy, or null (they hear it as
// missing). Without accounts everyone is trusted and sees everything. php/api.php has the same rules in view_doc().
const inList = (l, id) => Array.isArray(l) && l.includes(id);
function viewFor(t, p, d, user) {
  if (!d || !ACCOUNTS || !user) return d;
  const col = p.slice(0, p.indexOf('/'));
  const me = user.id;
  const dm = runs(user, t.cid);
  if (col === 'homebrew') return isPrivate(p, d) && d.by !== me ? null : d;
  if (col === 'macros') return d.vis === 'all' || d.by === me ? d : null;
  // a secret roll (/sr): the one who made it learns only that it happened
  if (col === 'log' && d.sec && d.by === me && !dm) return { kind: d.kind, sec: d.sec, to: d.to, who: d.who, col: d.col, ch: d.ch, label: d.label, ts: d.ts, by: d.by };
  // whispers: the people in it. The DM hears only that there is one, so the log can still be cleared.
  if (col === 'log' && Array.isArray(d.to) && d.by !== me && !d.to.includes(me) && !(dm && d.to.includes('dm'))) return dm ? { kind: 'whisper', ts: d.ts, by: d.by } : null;
  if (dm) return d;
  switch (col) {
    case 'dm':
    case 'encounters':
    case 'files':
      return null;
    case 'log':
      return d.priv && d.by !== me ? null : d;
    case 'tokens': {
      if (!d.hidden || d.owner === me || inList(d.ctl, me)) return d;
      const ch = d.kind === 'pc' && typeof d.char === 'string' ? getDoc(t, 'chars/' + d.char) : null;
      return ch && ch.owner === me ? d : null;
    }
    case 'init':
      return d.hidden ? { name: 'Someone', val: d.val, dex: d.dex, ord: d.ord, ts: d.ts, kind: 'monster', hidden: 1 } : d;
    case 'journal':
      return d.see === 'all' || inList(d.see, me) || d.by === me ? d : null;
    case 'objs':
      return d.by === me || !(d.ly === 'gm' || d.hid) ? d : null;
    case 'rolltables':
    case 'shops':
      return d.vis === 'all' ? d : null;
    case 'decks':
      return d.vis === 'dm' ? null : d;
    case 'music': {
      // what plays now, without the name of its playlist ("Act 3: the betrayal")
      if (!d.play || !d.play.on) return null;
      if (!d.list) return d;
      const o = Object.assign({}, d);
      delete o.list;
      return o;
    }
    case 'hands':
      return d.owner === me ? d : { owner: d.owner, n: Object.values(isObj(d.cards) ? d.cards : {}).filter(Boolean).length };
    case 'scenes': {
      // a secret door looks like any other wall until it's open
      if (!Array.isArray(d.walls) || !d.walls.some((w) => Array.isArray(w) && w[4] === 's')) return d;
      const open = isObj(d.open) ? d.open : {};
      return Object.assign({}, d, { walls: d.walls.map((w) => (Array.isArray(w) && w[4] === 's' ? (open[w.slice(0, 4).join('_')] ? w.slice(0, 4).concat(['d']) : w.slice(0, 4)) : w)) });
    }
    default:
      return d;
  }
}

// One table per campaign: the default campaign ("main") lives in DATA_DIR itself,
// others in DATA_DIR/campaigns/<id>/. The list of campaigns is DATA_DIR/campaigns.json.
const CAMP_RE = /^[a-z0-9-]{1,40}$/;
const REG_FILE = path.join(DATA_DIR, 'campaigns.json');
let registry = [];
try {
  registry = JSON.parse(fs.readFileSync(REG_FILE, 'utf8')).filter((c) => c && CAMP_RE.test(c.id));
} catch (e) { /* none yet */ }
function saveRegistry() {
  const tmp = REG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(registry));
  fs.renameSync(tmp, REG_FILE);
}
const campaignExists = (cid) => cid === 'main' || registry.some((c) => c.id === cid);
const tables = new Map();
function table(cid) {
  if (tables.has(cid)) return tables.get(cid);
  const dir = cid === 'main' ? DATA_DIR : path.join(DATA_DIR, 'campaigns', cid);
  const t = { cid, dir, chunkDir: path.join(dir, 'chunks'), dbFile: path.join(dir, 'table.json'), docs: new Map(), clients: new Map(), saveTimer: null, peersTimer: null };
  fs.mkdirSync(t.chunkDir, { recursive: true });
  try {
    const saved = JSON.parse(fs.readFileSync(t.dbFile, 'utf8'));
    for (const p in saved) if (PATH_RE.test(p) && !isChunk(p)) t.docs.set(p, saved[p]);
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`Could not read the saved table for "${cid}" (${e.message}). Starting it empty; the old file is kept as table.json.bad`);
      try { fs.copyFileSync(t.dbFile, t.dbFile + '.bad'); } catch (e2) { /* ignore */ }
    }
  }
  tables.set(cid, t);
  if (cid !== 'main') {
    // homebrew this campaign kept from before homebrew became game-wide moves to the main table
    const main = table('main');
    let moved = 0;
    [...t.docs.keys()].filter(isGlobal).forEach((p) => {
      if (!main.docs.has(p)) main.docs.set(p, t.docs.get(p));
      t.docs.delete(p);
      moved++;
    });
    if (moved) {
      save(t);
      save(main);
    }
  }
  return t;
}
table('main');

function saveNow(t) {
  clearTimeout(t.saveTimer);
  t.saveTimer = null;
  const tmp = t.dbFile + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(t.docs)));
    fs.renameSync(tmp, t.dbFile);
  } catch (e) {
    console.error('Saving the table failed:', e.message);
  }
}
function save(t) {
  if (!t.saveTimer) t.saveTimer = setTimeout(() => saveNow(t), 400);
}
// A deleted campaign leaves the table, but its folder is only moved to DATA_DIR/deleted: whoever has the server can
// still put it back by hand (the folder to campaigns/<id>, and a line in campaigns.json).
function dropCampaign(cid) {
  const t = table(cid);
  saveNow(t);
  registry = registry.filter((c) => c.id !== cid);
  saveRegistry();
  const main = table('main');
  if (main.docs.has('campaigns/' + cid)) applyWrite(main, { t: 'del', p: 'campaigns/' + cid }, null);
  t.clients.forEach((c) => {
    send(c.res, 'gone', {});
    c.res.end();
  });
  tables.delete(cid);
  sums.delete(cid);
  fs.mkdirSync(path.join(DATA_DIR, 'deleted'), { recursive: true });
  fs.renameSync(t.dir, path.join(DATA_DIR, 'deleted', cid + '-' + Date.now()));
}
// For the list of campaigns: who plays in each, the dates that are set, when something last happened. Read from the
// file, so looking at the list doesn't bring every campaign into memory.
const sums = new Map(); // campaign -> { at: when its file was written, sum }
function campSum(cid) {
  let docs = null;
  let at = 0;
  if (tables.has(cid)) docs = [...tables.get(cid).docs];
  else {
    const file = path.join(DATA_DIR, 'campaigns', cid, 'table.json');
    try {
      at = fs.statSync(file).mtimeMs;
      const had = sums.get(cid);
      if (had && had.at === at) return had.sum;
      docs = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      docs = [];
    }
  }
  const sum = { heroes: [], dates: [], last: 0 };
  for (const [p, d] of docs) {
    if (!isObj(d)) continue;
    if (p.startsWith('chars/') && sum.heroes.length < 40) {
      const h = { id: p.slice(6) };
      ['name', 'race', 'subrace', 'cls', 'level', 'owner', 'color', 'claim'].forEach((k) => d[k] !== undefined && (h[k] = d[k]));
      if (typeof d.portrait === 'string' && d.portrait.length < 30000) h.portrait = d.portrait;
      sum.heroes.push(h);
    } else if (p.startsWith('dates/') && sum.dates.length < 20) sum.dates.push({ at: d.at, tz: d.tz, rep: d.rep });
    else if (p.startsWith('log/')) sum.last = Math.max(sum.last, Number(d.ts) || 0);
  }
  if (at) sums.set(cid, { at, sum });
  return sum;
}
const chunkFile = (t, p) => path.join(t.chunkDir, p.slice('mapchunks/'.length) + '.json');
function getDoc(t, p) {
  if (isGlobal(p)) t = table('main');
  if (!isChunk(p)) return t.docs.has(p) ? t.docs.get(p) : null;
  try {
    return JSON.parse(fs.readFileSync(chunkFile(t, p), 'utf8'));
  } catch (e) {
    return null;
  }
}
// apply one write; returns null or an error code. `user` is the signed-in
// person in accounts mode (their permissions are checked); null means trusted.
function applyWrite(t, op, user) {
  const p = op && op.p;
  if (typeof p !== 'string' || !PATH_RE.test(p)) return 'invalid_argument';
  if (isGlobal(p) && t.cid !== 'main') t = table('main');
  if (user && op.t === 'del' && !allowed(t, p, op, isChunk(p) ? null : getDoc(t, p), null, user)) return 'permission_denied';
  if (op.t === 'del') {
    if (isChunk(p)) fs.rm(chunkFile(t, p), { force: true }, () => {});
    else {
      t.docs.delete(p);
      save(t);
    }
    broadcast(t, 'doc', { p, d: null });
    return null;
  }
  if (!isObj(op.d)) return 'invalid_argument';
  let next;
  if (op.t === 'set') next = op.d;
  else if (op.t === 'upd') {
    const cur = getDoc(t, p);
    if (!cur) return 'invalid_argument'; // the page re-sends a set where that is meant
    next = deepMerge(cur, op.d);
  } else return 'invalid_argument';
  if (user && !allowed(t, p, op, isChunk(p) ? null : getDoc(t, p), next, user)) return 'permission_denied';
  // "only if these parts are still what I saw": two people drawing from one deck, or buying the last one.
  // Checked after the permissions, so it can't be used to guess at things a person may not see.
  if (op.t === 'upd' && op.was !== undefined) {
    const cur = getDoc(t, p);
    if (!isObj(op.was) || Object.keys(op.was).some((k) => !same(cur[k], op.was[k]))) return 'changed';
  }
  const text = JSON.stringify(next);
  if (text.length > MAX_DOC) return 'invalid_argument';
  if (isChunk(p)) {
    fs.writeFileSync(chunkFile(t, p), text);
    return null; // pieces are fetched when needed, not pushed to everyone
  }
  t.docs.set(p, next);
  save(t);
  broadcast(t, 'doc', { p, d: pubDoc(p, next) });
  return null;
}

/* ------------------------------------------------ permissions (accounts) */
// cur: the document now (null if missing), next: after the write (null for a delete)
const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
const PROFILE_KEYS = new Set(['name', 'color', 'playing']);
const PLAYER_GAME = ['turn', 'round', 'coins']; // the parts of game/state that players change
// every part of a document except these is the same before and after
const sameBut = (cur, next, keys) => {
  if (!isObj(cur) || !isObj(next)) return false;
  return [...new Set(Object.keys(cur).concat(Object.keys(next)))].every((k) => keys.includes(k) || same(cur[k], next[k]));
};
// campaigns/<id>: what a campaign is about, and who runs it. Making, renaming and deleting go through api/campaigns.
const CAMP_PIC = /^(|pic:[a-z0-9-]{1,60}(\.[0-9a-f]{6})?|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]{1,60000})$/;
function campAllowed(id, cur, next, user) {
  if (!next || !campaignExists(id) || !(user.admin || runs(user, id))) return false;
  const was = cur || {};
  if (![...new Set(Object.keys(was).concat(Object.keys(next)))].every((k) => ['desc', 'pic', 'dm', 'arch', 'updated'].includes(k) || same(was[k], next[k]))) return false;
  const text = (v, max) => v === undefined || (typeof v === 'string' && v.length <= max);
  if (!text(next.desc, 2000) || !text(next.pic, 61000) || !CAMP_PIC.test(next.pic || '')) return false;
  if (!['arch', 'updated'].every((k) => next[k] === undefined || typeof next[k] === 'number')) return false;
  return same(was.dm, next.dm) || (Array.isArray(next.dm) && next.dm.length > 0 && next.dm.length <= 10 && next.dm.every((x) => typeof x === 'string' && !!userById(x)));
}
function allowed(t, p, op, cur, next, user) {
  const col = p.slice(0, p.indexOf('/'));
  const id = p.slice(p.indexOf('/') + 1);
  const dm = isGlobal(p) ? !!user.dm : runs(user, t.cid); // what belongs to every campaign isn't up to the DM of one
  const me = user.id;
  if (col === 'campaigns') return campAllowed(id, cur, next, user);
  if (col === 'accounts') {
    // only your own public profile, only these fields; the DM flag goes through the admin endpoint
    if (id !== me || op.t !== 'upd' || !cur || !isObj(op.d)) return false;
    for (const k in op.d) if (!PROFILE_KEYS.has(k)) return false;
    if ('name' in op.d && (typeof op.d.name !== 'string' || !op.d.name.trim() || op.d.name.length > 40)) return false;
    if ('color' in op.d && (typeof op.d.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(op.d.color))) return false;
    if ('playing' in op.d && !isObj(op.d.playing)) return false;
    return true;
  }
  if (col === 'party' || col === 'init') return true;
  if (col === 'game') {
    if (dm) return true;
    // players end their turn and share party coins; the scene, combat and campaign name are the DM's
    if (p !== 'game/state' || !next) return false;
    const keys = new Set(Object.keys(cur || {}).concat(Object.keys(next)));
    PLAYER_GAME.forEach((k) => keys.delete(k));
    return [...keys].every((k) => same(cur ? cur[k] : undefined, next[k]));
  }
  if (col === 'library') return libraryAllowed(t, id, cur, next, user);
  if (dm) return true;
  if (col === 'art') return ['main'].concat(registry.map((c) => c.id)).some((c) => runs(user, c)); // the picture of a kind of monster: anyone who runs a campaign
  const ownsHero = (cid) => {
    if (typeof cid !== 'string' || !cid) return false;
    const ch = getDoc(t, 'chars/' + cid);
    return !!ch && ch.owner === me;
  };
  if (col === 'chars') {
    // a hero the DM left for someone to take
    if (cur && next && cur.claim && !cur.owner && next.owner === me) return true;
    return (!cur || cur.owner === me) && (!next || next.owner === me);
  }
  const game = () => getDoc(t, 'game/state') || {};
  if (col === 'tokens') {
    const mine = (d) => d.owner === me || inList(d.ctl, me) || ownsHero(d.char);
    if (cur && next && (cur.c !== next.c || cur.r !== next.r) && game().pause) return false;
    return (!cur || mine(cur)) && (!next || mine(next));
  }
  if (col === 'journal') {
    if (!cur || cur.by === me) return !next || next.by === me;
    // someone else's page they may edit: the words, not who sees it
    return !!next && (cur.edit === 'all' || inList(cur.edit, me)) && (cur.see === 'all' || inList(cur.see, me)) && sameBut(cur, next, ['title', 'body', 'updated']);
  }
  if (col === 'objs') {
    const opts = game().opts;
    if (next && isObj(opts) && opts.draw === 0) return false;
    return (!cur || cur.by === me) && (!next || (next.by === me && (next.ly === 'map' || next.ly === 'tok') && ['draw', 'text', 'img', 'shape'].includes(next.k)));
  }
  if (col === 'macros') return (!cur || cur.by === me) && (!next || next.by === me);
  if (col === 'decks') return !!cur && !!next && cur.vis !== 'dm' && !!cur.open && sameBut(cur, next, ['left', 'disc']);
  if (col === 'hands') {
    if (id === me) return !next || next.owner === me;
    // handing a card to someone else: it can only be added
    if (!next || next.owner !== id) return false;
    if (!cur) return sameBut({ owner: id }, next, ['cards']);
    if (!sameBut(cur, next, ['cards'])) return false;
    const was = isObj(cur.cards) ? cur.cards : {};
    return isObj(next.cards) && Object.keys(was).every((k) => same(was[k], next.cards[k]));
  }
  if (col === 'shops') return !!cur && !!next && cur.vis === 'all' && !!cur.open && sameBut(cur, next, ['items']);
  if (col === 'dates') {
    // the DM sets the date; everyone else says whether they can come, and only for themselves
    if (!cur || !next || !sameBut(cur, next, ['ans']) || !isObj(next.ans)) return false;
    const was = isObj(cur.ans) ? cur.ans : {};
    const a = next.ans[me];
    if (a != null && !(isObj(a) && ['y', 'm', 'n'].includes(a.v) && sameBut({}, a, ['v', 'n', 'at']) && String(a.n || '').length <= 60 && typeof (a.at || 0) === 'number')) return false;
    return [...new Set(Object.keys(was).concat(Object.keys(next.ans)))].every((k) => k === me || same(was[k], next.ans[k]));
  }
  if (col === 'scenes') {
    // players open and close ordinary doors, nothing else
    if (!cur || !next || !sameBut(cur, next, ['open'])) return false;
    const was = isObj(cur.open) ? cur.open : {};
    const doors = new Set((Array.isArray(cur.walls) ? cur.walls : []).filter((w) => Array.isArray(w) && w[4] === 'd').map((w) => w.slice(0, 4).join('_')));
    return isObj(next.open) && Object.keys(next.open).every((k) => same(was[k], next.open[k]) || (doors.has(k) && [0, 1].includes(next.open[k])));
  }
  if (col === 'templates') return (!cur || cur.owner === me) && (!next || next.owner === me);
  if (col === 'log') {
    if (!next) return false; // only the DM clears the log
    return (!cur || cur.by === me) && next.by === me;
  }
  if (col === 'homebrew') return (!cur || cur.by === me) && (!next || next.by === me);
  // mapchunks, encounters, art, music, roll tables, DM notes and anything else: the DM's
  return false;
}
// The shared homebrew library (library/<id of the homebrew entry it came from>). Only the person who made the
// entry shares it, and only homebrew: official book content (origin "official" or private, vis "me") can never
// go in, whoever asks, DMs included. The sharer can take it off again; the table owner can remove anything.
const HB_KINDS = new Set(['feat', 'item', 'spell', 'monster', 'subclass', 'class', 'race', 'background']);
const officialDoc = (d) => isObj(d) && (d.origin === 'official' || d.vis === 'me' || 'vis' in d);
function libraryAllowed(t, id, cur, next, user) {
  if (!next) return !!cur && (cur.by === user.id || !!user.admin);
  if (cur && cur.by !== user.id) return false;
  if (!isObj(next) || next.by !== user.id || !isObj(next.doc) || officialDoc(next.doc) || officialDoc(next)) return false;
  if (!HB_KINDS.has(next.kind) || next.doc.kind !== next.kind) return false;
  const orig = getDoc(t, 'homebrew/' + id);
  // a copy taken from the library (from) stays the original maker's to share
  return isObj(orig) && orig.by === user.id && !officialDoc(orig) && !('from' in orig);
}
// account profiles never carry a password hash out of the server (old PIN accounts did)
function pubDoc(p, d) {
  if (!ACCOUNTS || !d || !p.startsWith('accounts/') || !('hash' in d || 'salt' in d)) return d;
  const o = Object.assign({}, d);
  delete o.hash;
  delete o.salt;
  return o;
}

/* ----------------------------------------------------------- accounts */
// DATA_DIR/users.json: { users: [...], sessions: { sha256(token): {uid, exp} } }.
// Never sent to anyone; the public part of each account is the accounts/<id> document.
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSION_DAYS = 60;
const SESSION_MS = SESSION_DAYS * 24 * 3600 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const COLORS = ['#e0a43a', '#5fb2d9', '#d9675f', '#7cc576', '#b98ee0', '#e88fb8', '#62c7b5', '#d9c25f', '#8c9de8', '#e08a4f'];
let auth = { users: [], sessions: {} };
if (ACCOUNTS) {
  try {
    const saved = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    auth.users = Array.isArray(saved.users) ? saved.users : [];
    auth.sessions = isObj(saved.sessions) ? saved.sessions : {};
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`Could not read ${USERS_FILE} (${e.message}). Fix or remove it, then start again.`);
      process.exit(1);
    }
  }
  const now = Date.now();
  for (const k in auth.sessions) if (!(auth.sessions[k].exp > now)) delete auth.sessions[k];
}
function saveUsers() {
  const tmp = USERS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(auth), { mode: 0o600 });
  fs.renameSync(tmp, USERS_FILE);
}
const nameKey = (n) => String(n).normalize('NFKC').trim().toLowerCase();
const userById = (id) => auth.users.find((u) => u.id === id) || null;
const userByName = (n) => auth.users.find((u) => u.key === nameKey(n)) || null;
const publicUser = (u) => (u ? { id: u.id, name: u.name, dm: !!u.dm, admin: !!u.admin } : null);
function scrypt(password, salt) {
  return new Promise((res, rej) => crypto.scrypt(String(password).normalize('NFKC'), salt, 64, SCRYPT, (e, k) => (e ? rej(e) : res(k))));
}
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
async function checkPassword(u, password) {
  // an unknown name costs the same time as a wrong password
  const key = await scrypt(password, u ? u.salt : DUMMY_SALT);
  const want = u ? Buffer.from(u.hash, 'hex') : Buffer.alloc(64);
  return !!u && want.length === key.length && crypto.timingSafeEqual(want, key);
}
async function setPassword(u, password) {
  u.salt = crypto.randomBytes(16).toString('hex');
  u.hash = (await scrypt(password, u.salt)).toString('hex');
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}
function sessionOf(req) {
  const tok = cookies(req).tt_session;
  if (!tok || !/^[A-Za-z0-9_-]{20,100}$/.test(tok)) return null;
  const h = sha(tok);
  const s = auth.sessions[h];
  if (!s) return null;
  if (!(s.exp > Date.now())) {
    delete auth.sessions[h];
    return null;
  }
  const u = userById(s.uid);
  return u ? { h, user: u } : null;
}
const isHttps = (req) => !!req.socket.encrypted || (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https');
function sessionCookie(req, value, maxAge) {
  return `tt_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` + (isHttps(req) ? '; Secure' : '');
}
function startSession(req, res, u) {
  const tok = crypto.randomBytes(32).toString('base64url');
  auth.sessions[sha(tok)] = { uid: u.id, exp: Date.now() + SESSION_MS, created: Date.now() };
  saveUsers();
  res.setHeader('set-cookie', sessionCookie(req, tok, SESSION_DAYS * 24 * 3600));
}
// close the live connections that belong to ended sessions
function dropSessions(pred) {
  for (const k in auth.sessions) if (pred(k, auth.sessions[k])) delete auth.sessions[k];
  tables.forEach((t) => t.clients.forEach((c) => {
    if (c.sess && !auth.sessions[c.sess]) c.res.end();
  }));
}
// the public profile everyone at the table sees (main table, like every account)
function writeProfile(u, extra) {
  const main = table('main');
  const p = 'accounts/' + u.id;
  const cur = main.docs.get(p);
  const doc = Object.assign({ name: u.name, color: COLORS[auth.users.indexOf(u) % COLORS.length], playing: {}, created: u.created }, pubDoc(p, cur) || {}, extra || {}, { dm: u.dm ? 1 : 0 });
  applyWrite(main, { t: 'set', p, d: doc }, null);
}
// login and register attempts per address: at most 10 in 5 minutes
const ATTEMPTS = new Map();
const ATTEMPT_MAX = 10;
const ATTEMPT_MS = 5 * 60 * 1000;
function clientIp(req) {
  if (TRUST_PROXY) {
    // the right-most address was added by our own proxy; earlier ones can be made up by the client
    const list = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (list.length) return list[list.length - 1];
  }
  return req.socket.remoteAddress || '?';
}
function tooMany(req) {
  const ip = clientIp(req);
  const now = Date.now();
  const list = (ATTEMPTS.get(ip) || []).filter((x) => now - x < ATTEMPT_MS);
  list.push(now);
  ATTEMPTS.set(ip, list);
  return list.length > ATTEMPT_MAX;
}
setInterval(() => {
  const now = Date.now();
  ATTEMPTS.forEach((list, ip) => {
    if (!list.some((x) => now - x < ATTEMPT_MS)) ATTEMPTS.delete(ip);
  });
}, 60000).unref();

/* ------------------------------------------------- people + live push */
// What goes down one person's line. The first message is the whole table: packed, a phone has it in a quarter of the
// time. Everything said in one go is packed together and sent right away.
function openLine(req, res) {
  const head = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' };
  if (!wantsGzip(req)) {
    res.writeHead(200, head);
    return res;
  }
  res.writeHead(200, Object.assign(head, { 'content-encoding': 'gzip', vary: 'accept-encoding' }));
  const z = zlib.createGzip({ level: 5, windowBits: 14, memLevel: 7 });
  let due = false;
  z.on('error', () => {}); // the line is gone already
  z.pipe(res);
  res.on('close', () => z.destroy());
  return {
    write(s) {
      if (z.destroyed || z.writableEnded) return;
      z.write(s);
      if (due) return;
      due = true;
      setImmediate(() => {
        due = false;
        if (!z.destroyed && !z.writableEnded) z.flush(zlib.constants.Z_SYNC_FLUSH);
      });
    },
    end() {
      if (!z.destroyed) z.end();
    },
  };
}
function send(res, event, data) {
  res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
}
function broadcast(t, event, data) {
  const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  // a homebrew change reaches everyone, whatever campaign they're in
  const to = event === 'doc' && data && isGlobal(data.p) ? [...tables.values()] : [t];
  const cut = event === 'doc' && data && data.d && ACCOUNTS; // each person hears what they may see
  to.forEach((x) => x.clients.forEach((c) => {
    if (!cut) return c.res.write(msg);
    const d = viewFor(t, data.p, data.d, auth.users.find((u) => u.id === c.uid) || { id: c.uid });
    c.res.write(d === data.d ? msg : 'event: doc\ndata: ' + JSON.stringify({ p: data.p, d }) + '\n\n');
  }));
}
function peersSoon(t) {
  if (t.peersTimer) return;
  t.peersTimer = setTimeout(() => {
    t.peersTimer = null;
    broadcast(t, 'peers', { peers: [...t.clients].map(([peer, c]) => ({ peer, presence: c.presence, t: c.t })) });
  }, 40);
}
setInterval(() => tables.forEach((t) => t.clients.forEach((c) => c.res.write(': keep-alive\n\n'))), 20000);
const totalClients = () => [...tables.values()].reduce((n, t) => n + t.clients.size, 0);

/* ------------------------------------------------------------ helpers */
function authorized(url) {
  if (!PASSWORD) return true;
  const k = url.searchParams.get('key') || '';
  const a = crypto.createHash('sha256').update(k).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
function json(res, status, obj, cache) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache || 'no-store' });
  res.end(body);
}
function readBody(req, limit) {
  const max = limit || MAX_BODY;
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
      } else parts.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
        resolve(isObj(v) ? v : {});
      } catch (e) {
        reject(Object.assign(new Error('bad json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/* ---------------------------------------------------- sounds on a page */
// "Add music" with the address of a page: a browser may not read other sites, so the server looks for sound files
// there. Only public addresses (never this computer or its network), only text and only a little of it; what goes back
// are the addresses of sounds, never the page. php/api.php does the same.
const INNER4 = new net.BlockList();
['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']
  .forEach((r) => INNER4.addSubnet(r.split('/')[0], Number(r.split('/')[1]), 'ipv4'));
const OUTER6 = new net.BlockList();
OUTER6.addSubnet('2000::', 3, 'ipv6');
const INNER6 = new net.BlockList(); // these carry an IPv4 address inside, or are only examples
[['2001::', 32], ['2002::', 16], ['2001:db8::', 32]].forEach(([a, n]) => INNER6.addSubnet(a, n, 'ipv6'));
const publicIp = (ip) => (net.isIP(ip) === 4 ? !INNER4.check(ip, 'ipv4') : net.isIP(ip) === 6 && OUTER6.check(ip, 'ipv6') && !INNER6.check(ip, 'ipv6'));
// the connection goes to the very address that was checked
function publicLookup(name, o, cb) {
  dns.lookup(name, { all: true }, (e, list) => {
    if (e) return cb(e);
    if (!list.length || !list.every((x) => publicIp(x.address))) return cb(new Error('not a public address'));
    return o && o.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}
const WEB_HOST = /^(?=.{4,253}$)([a-z0-9_-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/; // a name with an ending: no numbers, no "localhost"
const PAGE_MAX = 1500000;
function readPage(address, hops, until) {
  return new Promise((resolve, reject) => {
    const u = new URL(address);
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || !WEB_HOST.test(u.hostname)) return reject(new Error('not a public address'));
    const parts = [];
    let size = 0;
    const done = (type) => {
      clearTimeout(timer);
      resolve({ url: u.href, type, text: Buffer.concat(parts).toString('utf8') });
      req.destroy();
    };
    const fail = (why) => {
      clearTimeout(timer);
      reject(new Error(why));
      req.destroy();
    };
    const timer = setTimeout(() => fail('too slow'), Math.max(1, until - Date.now()));
    const req = (u.protocol === 'https:' ? https : http).get(u, { agent: false, lookup: publicLookup, headers: { 'user-agent': 'Mozilla/5.0 (compatible; link preview)', accept: 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.5', 'accept-encoding': 'gzip' } }, (r) => {
      const type = String(r.headers['content-type'] || '').toLowerCase();
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        clearTimeout(timer);
        req.destroy();
        if (!hops) return reject(new Error('too many redirects'));
        try {
          return resolve(readPage(new URL(r.headers.location, u).href, hops - 1, until));
        } catch (e) {
          return reject(e);
        }
      }
      if (r.statusCode !== 200) return fail('HTTP ' + r.statusCode);
      if (/^audio\/|^application\/ogg/.test(type)) return done('audio');
      if (!/html|xml|json|^text\//.test(type)) return fail('not a page');
      const body = r.headers['content-encoding'] === 'gzip' ? r.pipe(zlib.createGunzip()) : r;
      body.on('data', (c) => {
        parts.push(c);
        size += c.length;
        if (size > PAGE_MAX) done('page');
      });
      body.on('end', () => done('page'));
      body.on('error', () => (size ? done('page') : fail('broken answer')));
      return undefined;
    });
    req.on('error', (e) => fail(e.message));
    return undefined;
  });
}
// addresses in a page's text that end like a sound file: whole ones anywhere, those within the site only in quotes
function soundsIn(text) {
  const t = text.replace(/\\\//g, '/').replace(/&amp;|\\u0026/g, '&').replace(/&quot;|&#34;|\\"/g, '"');
  const out = new Set();
  let n = 0;
  for (const m of t.matchAll(/\.(?:mp3|ogg|oga|opus|m4a|m4b|aac|wav|flac)(?![a-z0-9])/gi)) {
    if (++n > 3000 || out.size >= 200) break;
    const end = m.index + m[0].length;
    let start = m.index;
    while (start > 0 && m.index - start < 600 && !'"\'<>\r\n'.includes(t[start - 1])) start--;
    const head = t.slice(start, m.index);
    const tail = /^(\?[^"'<>\s()\\]{0,400})?/.exec(t.slice(end, end + 401))[0];
    const at = Math.max(head.lastIndexOf('http://'), head.lastIndexOf('https://'));
    const quoted = /["']/.test(t.charAt(start - 1)) && /["'?#]/.test(t.charAt(end));
    let a = '';
    if (at >= 0 && !/\s/.test(head.slice(at))) a = head.slice(at);
    else if (quoted && at < 0 && (!/\s/.test(head) || /(?:src|href|url|content|data-[\w-]+)\s*=\s*$/i.test(t.slice(Math.max(0, start - 41), start - 1)))) a = head;
    if (a) out.add(a + m[0] + tail);
  }
  return [...out];
}
const LOOKS = [];
async function findSounds(address) {
  const now = Date.now();
  while (LOOKS.length && now - LOOKS[0] > ATTEMPT_MS) LOOKS.shift();
  if (LOOKS.length >= 40) return { status: 429, body: { code: 'resource_exhausted', message: 'That was a lot of pages. Wait a few minutes.' } };
  LOOKS.push(now);
  try {
    const p = await readPage(address, 3, now + 12000);
    const title = (/<title[^>]*>([^<]{1,300})/i.exec(p.text) || ['', ''])[1].trim();
    return { status: 200, body: { base: p.url, title, sounds: p.type === 'audio' ? [p.url] : soundsIn(p.text) } };
  } catch (e) {
    return { status: 400, body: { code: 'invalid_argument', message: 'That page couldn’t be opened.' } };
  }
}

/* ------------------------------------------------------------- routes */
const NAME_RE = /^[^\u0000-\u001f\u007f<>]{2,40}$/;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = url.pathname;
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'same-origin');
  try {
    if (req.method === 'GET' && (route === '/' || route === '/index.html')) {
      const head = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', etag: PAGE_TAG, vary: 'accept-encoding' };
      if (req.headers['if-none-match'] === PAGE_TAG) {
        res.writeHead(304, head);
        return res.end();
      }
      if (wantsGzip(req)) {
        res.writeHead(200, Object.assign(head, { 'content-encoding': 'gzip' }));
        return res.end(PAGE_GZ);
      }
      res.writeHead(200, head);
      return res.end(PAGE);
    }
    if (req.method === 'GET' && route === '/app/tavern.js') {
      const head = { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': /^[0-9a-f]+$/.test(url.searchParams.get('v') || '') ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding' };
      if (wantsGzip(req)) head['content-encoding'] = 'gzip';
      res.writeHead(200, head);
      return res.end(wantsGzip(req) ? PROGRAM_GZ : PROGRAM);
    }
    const dm = /^\/data\/([a-z]+)\.json$/.exec(route);
    if (req.method === 'GET' && dm && DATA_FILES.has(dm[1])) {
      // the page asks for data/<name>.json?v=<hash of the data>: that answer never changes
      const head = { 'content-type': 'application/json; charset=utf-8', 'cache-control': /^[0-9a-f]+$/.test(url.searchParams.get('v') || '') ? 'public, max-age=31536000, immutable' : 'max-age=3600', vary: 'accept-encoding' };
      if (wantsGzip(req)) {
        if (!dataGz.has(dm[1])) dataGz.set(dm[1], zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'data', dm[1] + '.json'))));
        res.writeHead(200, Object.assign(head, { 'content-encoding': 'gzip' }));
        return res.end(dataGz.get(dm[1]));
      }
      res.writeHead(200, head);
      return fs.createReadStream(path.join(ROOT, 'data', dm[1] + '.json')).pipe(res);
    }
    if (req.method === 'GET' && APP_FILES.has(route)) {
      const kept = route.endsWith('.woff2') && url.searchParams.get('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';
      res.writeHead(200, { 'content-type': APP_FILES.get(route), 'cache-control': route.startsWith('/app/') ? kept : 'no-cache' });
      return fs.createReadStream(path.join(ROOT, 'app', path.basename(route))).pipe(res);
    }
    if (route === '/api/hello') {
      if (ACCOUNTS) {
        const s = sessionOf(req);
        return json(res, 200, { tavern: 1, accounts: true, user: publicUser(s && s.user), fresh: !auth.users.length });
      }
      return json(res, authorized(url) ? 200 : 401, { tavern: 1, locked: !!PASSWORD });
    }
    if (!route.startsWith('/api/')) return json(res, 404, { code: 'not_found' });
    // everything posted is JSON (a plain cross-site form can't send that)
    if (req.method === 'POST' && !/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] || ''))) return json(res, 415, { code: 'invalid_argument', message: 'send JSON' });
    let user = null;
    let sess = null;
    if (ACCOUNTS) {
      if (req.method === 'POST' && (route === '/api/register' || route === '/api/login')) {
        if (tooMany(req)) return json(res, 429, { code: 'resource_exhausted', message: 'Too many tries. Wait a few minutes and try again.' });
        const body = await readBody(req, 4096);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (route === '/api/login') {
          const u = userByName(name);
          const ok = password.length <= 1024 && (await checkPassword(u, password.slice(0, 1024)));
          if (!ok) return json(res, 401, { code: 'wrong_login', message: 'Wrong name or password.' });
          startSession(req, res, u);
          return json(res, 200, { user: publicUser(u) });
        }
        if (!NAME_RE.test(name)) return json(res, 400, { code: 'invalid_argument', message: 'Pick a name of 2 to 40 characters.' });
        if (password.length < 8) return json(res, 400, { code: 'invalid_argument', message: 'The password needs at least 8 characters.' });
        if (password.length > 1024) return json(res, 400, { code: 'invalid_argument', message: 'That password is too long.' });
        if (userByName(name)) return json(res, 409, { code: 'already_exists', message: 'That name is taken. Sign in, or pick another name.' });
        const first = !auth.users.length;
        const u = { id: 'u' + crypto.randomBytes(8).toString('hex'), name, key: nameKey(name), admin: first, dm: first, created: Date.now() };
        await setPassword(u, password);
        if (userByName(name)) return json(res, 409, { code: 'already_exists', message: 'That name is taken. Sign in, or pick another name.' });
        // decide "first account" after the slow password step: two sign-ups at once must not both become owner
        u.admin = u.dm = !auth.users.length;
        auth.users.push(u);
        saveUsers();
        writeProfile(u);
        startSession(req, res, u);
        return json(res, 200, { user: publicUser(u) });
      }
      sess = sessionOf(req);
      if (!sess) return json(res, 401, { code: 'signed_out', message: 'Sign in again.' });
      user = sess.user;
      if (route === '/api/me') return json(res, 200, { user: publicUser(user) });
      if (req.method === 'POST' && route === '/api/logout') {
        dropSessions((k) => k === sess.h);
        saveUsers();
        res.setHeader('set-cookie', sessionCookie(req, '', 0));
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && route.startsWith('/api/admin/')) {
        if (!user.admin) return json(res, 403, { code: 'permission_denied' });
        const body = await readBody(req, 4096);
        const target = userById(String(body.userId || ''));
        if (!target) return json(res, 404, { code: 'not_found' });
        if (route === '/api/admin/reset-password') {
          const pw = typeof body.password === 'string' ? body.password : '';
          if (pw.length < 8 || pw.length > 1024) return json(res, 400, { code: 'invalid_argument', message: 'The password needs at least 8 characters.' });
          await setPassword(target, pw);
          // signed out everywhere: whoever had the old password is out
          dropSessions((k, s) => s.uid === target.id && !(target === user && k === sess.h));
          saveUsers();
          return json(res, 200, { ok: true });
        }
        if (route === '/api/admin/set-dm') {
          target.dm = !!body.dm;
          saveUsers();
          writeProfile(target);
          return json(res, 200, { ok: true });
        }
        return json(res, 404, { code: 'not_found' });
      }
    } else if (!authorized(url)) return json(res, 401, { code: 'revoked', message: 'wrong password' });
    const denied = () => json(res, 403, { code: 'permission_denied', message: 'You don’t have permission to do that.' });

    // whole-table backup and restore (all campaigns, map pieces, accounts, homebrew)
    if (user && !user.admin && (route === '/api/backup' || route === '/api/restore')) return denied();
    if (req.method === 'GET' && route === '/api/backup') {
      // piece by piece: with a few evenings of music it's far too much for one text
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      const out = async (s) => {
        if (res.destroyed) throw new Error('gone');
        if (!res.write(s)) await new Promise((ok) => ['drain', 'close'].forEach((ev) => res.once(ev, ok)));
      };
      const camps = [{ id: 'main', name: 'Main campaign' }].concat(registry);
      await out(`{"type":"tavern-table-backup","v":1,"created":${Date.now()},"campaigns":${JSON.stringify(camps)},"tables":{`);
      let i = 0;
      for (const cid of new Set(camps.map((c) => c.id))) {
        const t = table(cid);
        let j = 0;
        await out(`${i++ ? ',' : ''}${JSON.stringify(cid)}:{`);
        const put = (p, text) => out(`${j++ ? ',' : ''}${JSON.stringify(p)}:${text}`);
        for (const [p, d] of [...t.docs]) await put(p, JSON.stringify(pubDoc(p, d)));
        let names = [];
        try {
          names = fs.readdirSync(t.chunkDir).filter((f) => f.endsWith('.json'));
        } catch (e) { /* no pieces */ }
        for (const f of names) {
          let d = null;
          try {
            d = JSON.parse(await fs.promises.readFile(path.join(t.chunkDir, f), 'utf8'));
          } catch (e) { /* deleted meanwhile, or only half written */ }
          if (d) await put('mapchunks/' + f.slice(0, -5), JSON.stringify(d));
        }
        await out('}');
      }
      return res.end('}}');
    }
    if (req.method === 'POST' && route === '/api/restore') {
      const body = await readBody(req, 300 * 1024 * 1024);
      if (!isObj(body.tables)) return json(res, 400, { code: 'invalid_argument' });
      (Array.isArray(body.campaigns) ? body.campaigns : []).forEach((c) => {
        if (c && CAMP_RE.test(c.id) && c.id !== 'main' && !campaignExists(c.id)) registry.push({ id: c.id, name: String(c.name || 'Campaign').slice(0, 60), created: Date.now() });
      });
      saveRegistry();
      for (const cid of Object.keys(body.tables)) {
        if (!CAMP_RE.test(cid) || !campaignExists(cid)) continue;
        for (const [p, d] of Object.entries(body.tables[cid] || {})) {
          if (!PATH_RE.test(p) || !isObj(d)) continue;
          applyWrite(table(isGlobal(p) ? 'main' : cid), { t: 'set', p, d });
        }
      }
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && route === '/api/sounds') {
      if (user && !runs(user, url.searchParams.get('c') || 'main')) return denied();
      const r = await findSounds(String((await readBody(req, 4096)).url || ''));
      return json(res, r.status, r.body);
    }
    if (route === '/api/campaigns') {
      // sum=1: also who plays in each, the dates and when something last happened
      if (req.method === 'GET') return json(res, 200, Object.assign({ campaigns: registry }, url.searchParams.get('sum') ? { sums: Object.fromEntries(['main'].concat(registry.map((c) => c.id)).map((id) => [id, campSum(id)])) } : {}));
      if (req.method === 'POST') {
        const body = await readBody(req, 200 * 1024);
        const main = table('main');
        const name = String(body.name || '').trim().slice(0, 60);
        if (body.id !== undefined) {
          const id = String(body.id);
          if (!CAMP_RE.test(id) || !campaignExists(id)) return json(res, 404, { code: 'not_found' });
          if (user && !user.admin && !runs(user, id)) return denied();
          if (body.del) {
            if (id === 'main') return json(res, 400, { code: 'invalid_argument', message: 'The first campaign can’t be deleted.' });
            dropCampaign(id);
            return json(res, 200, { ok: true });
          }
          if (!name) return json(res, 400, { code: 'invalid_argument', message: 'name needed' });
          // rename (the main campaign's name is kept in the list too)
          const c = registry.find((x) => x.id === id);
          if (c) c.name = name;
          else registry.push({ id, name, created: Date.now() });
          saveRegistry();
          applyWrite(main, { t: main.docs.has('campaigns/' + id) ? 'upd' : 'set', p: 'campaigns/' + id, d: { name } }, null);
          return json(res, 200, { id });
        }
        if (!name) return json(res, 400, { code: 'invalid_argument', message: 'name needed' });
        // everyone may start a campaign, and is the DM of it. Someone who isn't a DM here can't fill the server with them.
        const theirs = user ? registry.filter((c) => (main.docs.get('campaigns/' + c.id) || {}).by === user.id).length : 0;
        if (registry.length >= 50 || (user && !user.dm && theirs >= 10)) return json(res, 400, { code: 'quota_exceeded', message: 'There are too many campaigns. Delete one first.' });
        const id = 'c' + crypto.randomBytes(5).toString('hex');
        const by = user ? user.id : typeof body.by === 'string' && /^[\w.:@+-]{1,80}$/.test(body.by) ? body.by : '';
        const doc = { name, desc: String(body.desc || '').slice(0, 2000), pic: CAMP_PIC.test(String(body.pic || '')) ? String(body.pic || '') : '', by, dm: by ? [by] : [], created: Date.now() };
        registry.push({ id, name, created: doc.created });
        saveRegistry();
        table(id);
        applyWrite(main, { t: 'set', p: 'campaigns/' + id, d: doc }, null);
        return json(res, 200, { id });
      }
    }
    const cid = url.searchParams.get('c') || 'main';
    if (!CAMP_RE.test(cid) || !campaignExists(cid)) return json(res, 404, { code: 'not_found', message: 'no such campaign' });
    const t = table(cid);

    if (req.method === 'GET' && route === '/api/events') {
      if (totalClients() >= MAX_PEERS) return json(res, 503, { code: 'unavailable', message: 'table is full' });
      const line = openLine(req, res);
      line.write('retry: 2000\n\n');
      const peer = 'p' + crypto.randomBytes(8).toString('hex');
      const owner = user ? !!user.admin : isLocal(req);
      t.clients.set(peer, { res: line, presence: {}, t: Date.now(), owner, uid: user && user.id, sess: sess && sess.h });
      send(line, 'hello', { peer, owner, now: Date.now() }); // now: the clock everyone's music goes by
      const snap = {};
      const put = (d, p) => {
        const v = viewFor(t, p, d, user);
        if (v) snap[p] = pubDoc(p, v);
      };
      t.docs.forEach((d, p) => !isGlobal(p) && put(d, p));
      table('main').docs.forEach((d, p) => isGlobal(p) && put(d, p));
      send(line, 'snap', { docs: snap });
      peersSoon(t);
      req.on('close', () => {
        t.clients.delete(peer);
        peersSoon(t);
      });
      return;
    }
    if (req.method === 'GET' && route === '/api/doc') {
      const p = url.searchParams.get('p') || '';
      if (!PATH_RE.test(p)) return json(res, 400, { code: 'invalid_argument' });
      const raw = getDoc(t, p);
      const d = pubDoc(p, viewFor(t, p, raw, user));
      // a map piece never changes (a new upload gets a new id): the browser may keep it
      return json(res, 200, { d }, d && p.startsWith('mapchunks/') ? 'private, max-age=31536000, immutable' : 'no-store');
    }
    if (req.method === 'POST' && route === '/api/write') {
      const op = await readBody(req);
      const err = applyWrite(t, op, user);
      if (err === 'permission_denied') return denied();
      if (err === 'changed') return json(res, 409, { code: 'changed' });
      return err ? json(res, 400, { code: err }) : json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && route === '/api/presence') {
      const body = await readBody(req);
      const c = t.clients.get(body.peer);
      if (!c || !isObj(body.patch) || (user && c.uid !== user.id)) return json(res, 400, { code: 'invalid_argument' });
      const next = Object.assign({}, c.presence);
      for (const k in body.patch) {
        if (body.patch[k] === null) delete next[k];
        else next[k] = body.patch[k];
      }
      if (user && next.pk !== undefined) next.pk = user.id; // nobody speaks as someone else
      if (JSON.stringify(next).length > MAX_PRESENCE) return json(res, 400, { code: 'invalid_argument', message: 'presence too large' });
      c.presence = next;
      c.t = Date.now();
      peersSoon(t);
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { code: 'not_found' });
  } catch (e) {
    if (!res.headersSent) json(res, e.status || 500, { code: e.status === 413 ? 'quota_exceeded' : 'unavailable', message: e.message });
    else res.destroy(); // half an answer must not look like a whole one
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try: node server.js --port 8081` : e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const addrs = [];
  Object.values(os.networkInterfaces()).forEach((list) => (list || []).forEach((a) => {
    if (a.family === 'IPv4' || a.family === 4) addrs.push(a.address);
  }));
  console.log('\n  Tavern Table is running.\n');
  console.log(`  On this computer:   http://localhost:${PORT}`);
  addrs.filter((a) => a !== '127.0.0.1').forEach((a) => console.log(`  For friends:        http://${a}:${PORT}`));
  if (ACCOUNTS) console.log(auth.users.length ? `\n  Accounts: ${auth.users.length}. Everyone signs in with their own name and password.` : '\n  Accounts are on. The first account made becomes the table owner and DM: make yours now.');
  else console.log(PASSWORD ? '\n  Password is set. Share it with your friends.' : '\n  WARNING: no password. Anyone who can reach this address can join. Start with --password SECRET');
  console.log(`  The table is saved in ${DATA_DIR}`);
  console.log('  Keep this window open while you play. Press Ctrl+C to stop.\n');
});
