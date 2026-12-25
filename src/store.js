/* ===================================================================
   store.js — shared table state. Talks to the artifact's db + room
   capabilities when they exist, or to a local stand-in (this device
   only, synced across tabs) when they don't. Every write goes through
   one queue: one write at a time per document, coalesced, and relayed
   through a writer's open page when this viewer can only read.
   =================================================================== */
const Store = (() => {
  'use strict';

  /* ------------------------------------------------------------ state */
  // ?watch=1: this window only watches (for a second screen or stream): a player's view, no controls
  const WATCH = typeof location !== 'undefined' && /[?&]watch\b/.test(String(location.search || ''));
  const S = {
    mode: 'loading', // 'remote' | 'local'
    loaded: false,
    stale: false,
    backend: null,
    room: null,
    user: null,
    me: { pk: '', uid: null, nick: '', color: '#d8a54a', isOwner: false, canEdit: false, profileName: '' },
    dm: false,
    canWrite: null, // true | false | null (unknown)
    server: false, // served by tools/server.js (self-hosted)
    offline: false, // self-hosted: lost the connection, reconnecting
    cold: null, // { at }: the table can't be reached, so this is what this device kept of it (read-only)
    p2p: null, // online play: { role: 'host' | 'guest', code, status } (a guest: host = who the host is)
    camp: 'main', // current campaign id
    campName: '',
    chosen: true, // this device has opened a campaign before (or a link named one); if not, and there are several, it asks
    invite: '', // the code a new account needs at this server (told only to people who may invite)
    conn: null, // self-hosted server connection
    accountsMode: false, // self-hosted server with --accounts: the server signs people in and checks every write
    authUser: null,
    relay: false, // sending writes through a writer's page
    readOnly: false,
    executorPresent: false,
    myPeer: null,
    game: {},
    scenes: new Map(),
    tokens: new Map(),
    tpls: new Map(),
    chars: new Map(),
    init: new Map(),
    encs: new Map(),
    hb: new Map(), // homebrew feats, shared by the table
    lib: new Map(), // the shared homebrew library: entries people chose to share with everyone here
    party: new Map(), // party inventory items
    accounts: new Map(), // name + PIN accounts
    art: new Map(), // pictures for monsters, by monster id
    about: {}, // game/about = { notes }: the campaign's notes for everyone (the DM's own are in dm/about)
    camps: new Map(), // what each campaign is about, and who runs it: campaigns/<id> = { name, desc, pic, by, dm: [ids], created, arch }
    journal: new Map(), // handouts, notes and pages
    dmdocs: new Map(), // the DM's own notes: j-<page>, t-<token>, o-<object>, s-<scene>
    objs: new Map(), // drawings, pictures, text, lights, pins, traps on the maps
    macros: new Map(),
    rolltables: new Map(),
    decks: new Map(),
    hands: new Map(), // cards held, by person
    music: new Map(),
    files: new Map(), // the art library
    shops: new Map(),
    dates: new Map(), // when we play next, and who can come
    view: null, // the scene only this DM is looking at (null: what the table sees)
    log: [],
    peers: [],
    maps: new Map(),
    myChar: null,
    skew: null,
  };

  /* People's own clocks differ, some by a whole hour. What has to happen for everyone at one moment (music) goes by the
     table's clock: the server's, or the host's. S.skew is what to add to this device's; it stays null on claude.ai, which
     tells no time. ago: how old that word about the time is, in ms. */
  const now = () => Date.now() + (S.skew || 0);
  const setClock = (t, ago) => {
    if (typeof t === 'number' && t > 0) S.skew = Math.round(t + (ago || 0) - Date.now());
  };

  /* -------------------------------------------------------------- bus */
  const listeners = new Map();
  function on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  }
  function emit(evt, data) {
    const set = listeners.get(evt);
    if (set) set.forEach((fn) => {
      try { fn(data); } catch (e) { console.error(evt, e); }
    });
    const all = listeners.get('*');
    if (all) all.forEach((fn) => {
      try { fn(evt, data); } catch (e) { console.error(e); }
    });
  }

  /* ---------------------------------------------------------- helpers */
  const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
  function uid(prefix) {
    const b = new Uint8Array(10);
    crypto.getRandomValues(b);
    let s = '';
    b.forEach((x) => (s += ID_CHARS[x % 36]));
    return (prefix || '') + Date.now().toString(36) + s;
  }
  const LS = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        if (v === undefined || v === null) localStorage.removeItem(k);
        else localStorage.setItem(k, JSON.stringify(v));
      } catch (e) { /* storage blocked */ }
    },
  };
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  function deepMerge(a, b) {
    const out = isObj(a) ? Object.assign({}, a) : {};
    for (const k in b) {
      if (isObj(b[k]) && isObj(out[k])) out[k] = deepMerge(out[k], b[k]);
      else out[k] = clone(b[k]);
    }
    return out;
  }
  const sizeOf = (o) => {
    try {
      return JSON.stringify(o).length;
    } catch (e) {
      return 1e9;
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // tools/build.py puts a hash of data/ and vendor/ here: their addresses change when they do, so browsers may keep them
  const BUILD_V = '__TT_BUILD_V__';
  const versioned = (u) => (/^[0-9a-f]{6,40}$/.test(BUILD_V) ? u + '?v=' + BUILD_V : u);
  const PALETTE = ['#e0a43a', '#5fb2d9', '#d9675f', '#7cc576', '#b98ee0', '#e88fb8', '#62c7b5', '#d9c25f', '#8c9de8', '#e08a4f'];
  function colorFor(key) {
    let h = 0;
    for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  /* ------------------------------------------------------- campaigns */
  // Each campaign is its own table. "main" is the original one and keeps the old storage names.
  const CAMP_RE = /^[a-z0-9-]{1,40}$/;
  function pickCampaign() {
    const q = new URLSearchParams(location.search).get('c');
    if (q && CAMP_RE.test(q)) return q;
    const l = LS.get('tt.campaign', null);
    S.chosen = l != null;
    return CAMP_RE.test(l || '') ? l : 'main';
  }
  // an invite link names a campaign (?c=…) and says it is one (#invite, or #invite=<code> where new accounts need a code)
  const inviteInUrl = () => /(?:^|[#&])invite(?:=([^&]{0,200}))?(?:&|$)/.exec(location.hash || '');
  // once it has done its work it leaves the address, so opening another campaign later isn't undone by a reload
  function tidyAddress() {
    const u = new URL(location.href);
    if (!u.searchParams.has('c') && !inviteInUrl()) return;
    if (u.searchParams.has('c')) LS.set('tt.campaign', S.camp);
    u.searchParams.delete('c');
    if (inviteInUrl()) u.hash = '';
    history.replaceState(null, '', u.toString());
  }
  const campSuffix = (cid) => (cid === 'main' ? '' : ':' + cid);
  // Homebrew belongs to the whole game, not one campaign: it always lives with the main campaign.
  // homebrew, accounts and monster pictures belong to the whole game, not one campaign
  // (and the shared homebrew library, one for everyone here, and what each campaign is about)
  const GLOBAL_COLS = ['homebrew', 'accounts', 'art', 'library', 'campaigns'];
  const isGlobalPath = (p) => GLOBAL_COLS.some((c) => p === c || String(p).startsWith(c + '/'));

  /* ------------------------------------------- in-memory doc mirror */
  // Documents plus collection/doc watchers; shared by the solo and self-hosted backends
  function mirror() {
    const docs = new Map();
    const byCol = new Map(); // collection -> Map(id -> doc), so a listing doesn't walk every document
    const watchers = new Set();
    const colOf = (p) => p.slice(0, p.lastIndexOf('/'));
    // every change to docs goes through these three, which keep byCol in step
    function set(p, d) {
      docs.set(p, d);
      const col = colOf(p);
      let m = byCol.get(col);
      if (!m) byCol.set(col, (m = new Map()));
      m.set(p.slice(col.length + 1), d);
    }
    function del(p) {
      docs.delete(p);
      const m = byCol.get(colOf(p));
      if (m) m.delete(p.slice(p.lastIndexOf('/') + 1));
    }
    function clear() {
      docs.clear();
      byCol.clear();
    }
    function notify(path) {
      const col = colOf(path);
      watchers.forEach((w) => {
        if ((w.type === 'doc' && w.path === path) || (w.type === 'col' && w.path === col)) w.fire();
      });
    }
    const notifyAll = () => watchers.forEach((w) => w.fire());
    const ids = (col) => [...(byCol.get(col) || new Map()).keys()];
    function list(col, opts) {
      let arr = [];
      const m = byCol.get(col);
      if (m) m.forEach((d, id) => arr.push({ id, raw: d }));
      if (opts && opts.orderBy) {
        const f = opts.orderBy;
        const dir = opts.dir === 'desc' ? -1 : 1;
        arr.sort((a, b) => ((a.raw[f] > b.raw[f]) - (a.raw[f] < b.raw[f])) * dir);
      } else arr.sort((a, b) => (a.id < b.id ? -1 : 1));
      if (opts && opts.limit) arr = arr.slice(0, opts.limit);
      return arr;
    }
    function watcher(type, path, fire) {
      const w = { type, path, dead: false, pending: false };
      w.fire = () => {
        if (w.pending) return;
        w.pending = true;
        queueMicrotask(() => {
          w.pending = false;
          if (!w.dead) fire();
        });
      };
      watchers.add(w);
      w.fire();
      return () => {
        w.dead = true;
        watchers.delete(w);
      };
    }
    const cols = () => [...byCol.keys()];
    return { docs, set, del, clear, ids, cols, notify, notifyAll, list, watcher };
  }

  /* -------------------------------------------- local stand-in backend */
  const savers = new Set(); // the open tables of this device: each saves what is still waiting
  const saveNow = () => savers.forEach((f) => f());
  addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => document.hidden && saveNow());
  function localBackend(cid) {
    const KEY = 'tt.local.v1' + campSuffix(cid || 'main');
    const M = mirror();
    const docs = M.docs;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) Object.entries(JSON.parse(raw)).forEach(([p, d]) => M.set(p, Object.freeze(d)));
    } catch (e) { /* ignore */ }
    let bc = null;
    try {
      bc = new BroadcastChannel('tt.local.db' + campSuffix(cid || 'main'));
    } catch (e) { /* no channel */ }
    let saveT = 0; // a save is waiting
    let savedAt = 0;
    let saveFailed = false;
    let stopped = false;
    // The browser takes the whole table as one text, so each document's part of it is kept: only what changed is
    // written out again (documents never change, a new one takes their place).
    const texts = new WeakMap();
    function textOf(d) {
      let t = texts.get(d);
      if (t === undefined) texts.set(d, (t = JSON.stringify(d)));
      return t;
    }
    function save() {
      if (!saveT) return;
      clearTimeout(saveT);
      saveT = 0;
      if (stopped) return;
      savedAt = Date.now();
      try {
        let s = '';
        docs.forEach((d, p) => {
          if (!p.startsWith('mapchunks/')) s += (s ? ',' : '') + JSON.stringify(p) + ':' + textOf(d);
        });
        localStorage.setItem(KEY, '{' + s + '}');
        if (saveFailed) toastFn('This device can save the table again.');
        saveFailed = false;
      } catch (e) {
        console.warn('saving the table on this device failed', e);
        // the page keeps working from memory, but a reload would lose every change since: say so once
        if (!saveFailed) toastWarn('This device’s storage is full, so changes aren’t being saved. Download a backup (People and settings) and remove old maps or pictures.');
        saveFailed = true;
      }
    }
    // Save right after the current batch of changes; when they come thick and fast, a few times a second. In a tab in the
    // background always at once: browsers slow its timers down, and a DM's hosting tab often is one.
    function persist() {
      if (saveT || stopped) return;
      const since = Date.now() - savedAt;
      if (document.hidden || since > 300 || since < 0) {
        saveT = -1;
        queueMicrotask(save);
      } else saveT = setTimeout(save, 300 - since);
    }
    savers.add(save);
    // Map pieces are too big for localStorage, so they live in IndexedDB (best effort)
    const idb = (() => {
      let dbp = null;
      const open = () => dbp || (dbp = new Promise((res, rej) => {
        const rq = indexedDB.open('tt.local.maps' + campSuffix(cid || 'main'), 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('chunks');
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => rej(rq.error);
      }));
      const run = (mode, fn) => open().then((db) => new Promise((res, rej) => {
        const tx = db.transaction('chunks', mode);
        const rq = fn(tx.objectStore('chunks'));
        tx.oncomplete = () => res(rq.result);
        tx.onerror = tx.onabort = () => rej(tx.error);
      }));
      return {
        get: (k) => run('readonly', (s) => s.get(k)).catch(() => undefined),
        put: (k, v) => run('readwrite', (s) => s.put(v, k)).then(() => true, () => false),
        del: (k) => run('readwrite', (s) => s.delete(k)).catch(() => {}),
      };
    })();
    function put(path, data) {
      if (data === null) M.del(path);
      else M.set(path, Object.freeze(clone(data)));
      if (!path.startsWith('mapchunks/')) persist();
      else if (data === null) idb.del(path);
      M.notify(path);
    }
    if (bc) bc.onmessage = (ev) => {
      const m = ev.data;
      // a backup was restored in another tab: this tab's copy is old, so stop saving it and load the new one
      if (m && m.t === 'reload') {
        stopped = true;
        try { location.reload(); } catch (e) { /* ignore */ }
        return;
      }
      if (!m || m.t !== 'w') return;
      if (m.d === null) M.del(m.p);
      else M.set(m.p, Object.freeze(m.d));
      M.notify(m.p);
    };
    function write(path, data) {
      put(path, data);
      try {
        if (bc) bc.postMessage({ t: 'w', p: path, d: data === null ? null : docs.get(path) });
      } catch (e) { /* ignore */ }
    }
    return {
      kind: 'local',
      all() {
        const o = {};
        docs.forEach((d, p) => {
          if (!p.startsWith('mapchunks/')) o[p] = d;
        });
        return o;
      },
      peek: (p) => (docs.has(p) ? docs.get(p) : null),
      ids: (col) => M.ids(col),
      watchCol(col, opts, cb) {
        return M.watcher('col', col, () => cb(M.list(col, opts), { fromCache: false }));
      },
      watchDoc(path, cb) {
        return M.watcher('doc', path, () => cb(docs.has(path) ? docs.get(path) : null, { fromCache: false }));
      },
      // a file's pieces go straight to the disk, where the other tabs find them too: an evening's music is far more than
      // a page should hold. In memory only where the browser keeps nothing (a private window, or the disk is full).
      async set(path, data) {
        if (path.startsWith('mapchunks/') && (await idb.put(path, data))) return;
        write(path, data);
      },
      async upd(path, patch) {
        const cur = docs.get(path);
        if (!cur) throw { code: 'invalid_argument', message: 'document does not exist' };
        write(path, deepMerge(cur, patch));
      },
      async del(path) {
        write(path, null);
      },
      async get(path) {
        if (docs.has(path)) return docs.get(path);
        return path.startsWith('mapchunks/') ? (await idb.get(path)) || null : null;
      },
    };
  }

  function splitBackend(own, shared) {
    // homebrew a campaign kept before homebrew became game-wide moves to the shared place
    Object.keys(own.all()).filter(isGlobalPath).forEach((p) => {
      if (!shared.peek(p)) shared.set(p, own.peek(p));
      own.del(p);
    });
    const pick = (p) => (isGlobalPath(p) ? shared : own);
    return {
      kind: 'local',
      all() {
        const o = own.all();
        const sh = shared.all();
        for (const p in sh) if (isGlobalPath(p)) o[p] = sh[p];
        return o;
      },
      peek: (p) => pick(p).peek(p),
      ids: (col) => pick(col).ids(col),
      watchCol: (col, opts, cb, onErr) => pick(col).watchCol(col, opts, cb, onErr),
      watchDoc: (p, cb, onErr) => pick(p).watchDoc(p, cb, onErr),
      set: (p, d) => pick(p).set(p, d),
      upd: (p, d) => pick(p).upd(p, d),
      del: (p) => pick(p).del(p),
      get: (p) => pick(p).get(p),
    };
  }
  const campBackend = (cid) => (!cid || cid === 'main' ? localBackend('main') : splitBackend(localBackend(cid), localBackend('main')));

  /* ------------------- what this device keeps, for when there is no internet */
  // At a server or a friend's online table, the page keeps a copy of what this person may see: heroes, homebrew,
  // journal and so on (not the map pictures). When the table can't be reached, the page opens that copy to read
  // (S.cold). Signing out removes it, and so does a session the server has ended.
  const Kept = (() => {
    let dbp = null;
    let table = ''; // 's|<account>|<campaign>' at a server, 'p|<room>' at a friend's online table
    let M = null; // the page's own mirror of that table
    let dirty = new Set(); // collections that changed since they were kept
    let whole = false; // everything is new
    let timer = 0;
    let at = 0;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('tt.kept', 1);
      rq.onupgradeneeded = () => {
        rq.result.createObjectStore('cols');
        rq.result.createObjectStore('tables');
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = rq.onblocked = () => rej(rq.error);
    }).catch((e) => {
      dbp = null;
      throw e;
    }));
    const run = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction(['cols', 'tables'], mode);
      const out = fn(t.objectStore('cols'), t.objectStore('tables'));
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    }));
    const allOf = (t) => IDBKeyRange.bound(t + '|', t + '|\uffff');
    // a browser that never answers must not keep the table from opening
    const soon = (p) => Promise.race([p.catch(() => null), sleep(1500).then(() => null)]);
    const load = (t) => soon(run('readonly', (cols, tables) => [tables.get(t), cols.getAllKeys(allOf(t)), cols.getAll(allOf(t))]).then(([info, keys, vals]) => {
      if (!info.result) return null;
      const docs = {};
      keys.result.forEach((k, i) => Object.entries(vals.result[i]).forEach(([id, d]) => (docs[k.slice(t.length + 1) + '/' + id] = d)));
      return { at: info.result.at, docs };
    }));
    function pack(col) {
      const o = {};
      M.list(col).forEach(({ id, raw }) => {
        o[id] = raw;
        if (col !== 'accounts') return;
        o[id] = Object.assign({}, raw); // nobody's PIN stays on somebody else's phone
        delete o[id].hash;
        delete o[id].salt;
      });
      return o;
    }
    async function flush() {
      clearTimeout(timer);
      timer = 0;
      if (!table || S.cold || (!whole && !dirty.size && (S.offline || Date.now() - at < 60000))) return;
      const all = whole;
      const list = (all ? M.cols() : [...dirty]).filter((c) => c !== 'mapchunks');
      whole = false;
      dirty.clear();
      try {
        const t = table;
        await run('readwrite', (cols, tables) => {
          if (all) cols.delete(allOf(t));
          list.forEach((c) => cols.put(pack(c), t + '|' + c));
          tables.put({ at: Date.now() }, t);
        });
        at = Date.now();
        if (all) emit('kept');
      } catch (e) { /* storage is full or switched off: no copy then, and nothing else changes */ }
    }
    const later = (ms) => (timer = timer || setTimeout(flush, ms));
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => document.hidden && flush());
      window.addEventListener('pagehide', () => flush());
    }
    return {
      load,
      start(t, mirrored) {
        // a second window (only watching, or one panel) leaves this to the main one
        if (WATCH || /[?&]panel=/.test(location.search) || typeof indexedDB === 'undefined') return;
        table = t;
        M = mirrored;
        // tables nobody opened here for three months
        run('readonly', (cols, tables) => [tables.getAllKeys(), tables.getAll()]).then(([k, v]) => {
          const old = k.result.filter((x, i) => x !== t && v.result[i].at < Date.now() - 90 * 864e5);
          if (old.length) return run('readwrite', (cols, tables) => old.forEach((x) => (cols.delete(allOf(x)), tables.delete(x))));
        }).catch(() => {});
      },
      all() {
        if (!table) return;
        whole = true;
        later(4000);
      },
      doc(p) {
        if (!table || p.startsWith('mapchunks/')) return;
        dirty.add(p.slice(0, p.lastIndexOf('/')));
        later(15000);
      },
      flush,
      wipe() {
        table = '';
        at = 0;
        return soon(run('readwrite', (cols, tables) => (cols.clear(), tables.clear())));
      },
      tables: () => soon(run('readonly', (cols, tables) => tables.getAllKeys()).then((r) => r.result)).then((l) => l || []),
      at: () => at,
    };
  })();
  // wait for the table's first word; when it doesn't come, open what this device kept of it and go on trying
  async function firstWord(conn, backend, table, ms) {
    const copy = await Kept.load(table);
    await Promise.race([conn.firstHello, sleep(!copy ? ms : navigator.onLine === false ? 100 : Math.min(ms, 3500))]);
    if (conn.live || conn.ready || !copy) return;
    S.cold = { at: copy.at, since: Date.now() };
    S.offline = true;
    S.readOnly = true;
    backend.open(copy.docs);
  }
  // the table answered after all: back to normal, with everything as it is now
  function warm() {
    if (!S.cold) return;
    const away = Date.now() - S.cold.since;
    S.cold = null;
    S.readOnly = false;
    logSeen = null; // what was said in the meantime isn't news, one toast and one sound at a time
    emit('me');
    emit('warm', away);
  }

  /* ------------------------------------ self-hosted server (server.js) */
  // One computer runs tools/server.js; everyone opens its address. Live updates
  // arrive over server-sent events, writes and presence go up as small POSTs.
  // Shared web hosting (php/api.php) answers the same API; without mod_rewrite
  // its routes are api.php?r=<route>, which apiUrl() maps api/<route> onto.
  let apiPhp = false;
  const apiUrl = (u) => (apiPhp ? u.replace(/^api\/([a-z][a-z/-]*)(\?)?/, (m, r, qm) => 'api.php?r=' + r + (qm ? '&' : '')) : u);
  const metaOf = (n) => ((typeof document !== 'undefined' && document.querySelector && document.querySelector('meta[name="' + n + '"]')) || {}).content || '';
  const HOST = metaOf('tt-host'); // 'php' or 'node': this page came with a table server; '': a plain website
  const HERE = typeof location !== 'undefined' ? String(location.pathname || '/').replace(/[^/]*$/, '') : '/'; // two tables can share one address
  const lastServer = () => {
    const r = LS.get('tt.srv', null);
    return r && r.here === HERE ? r : null;
  };
  const serverTable = (user, cid) => 's|' + ((user && user.id) || '-') + '|' + (cid || 'main');
  async function findServer() {
    if (!/^https?:$/.test(location.protocol)) return null;
    if (/\.github\.io$/.test(location.hostname) || (!HOST && metaOf('tt-build'))) return null; // the plain website (docs/) has no table server behind it
    const known = lastServer(); // this address answered before
    let key = LS.get('tt.key', '') || '';
    let absent = 0; // answers that say there is no table server at this address
    const get = async (q) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), known || HOST ? 10000 : 4000);
      try {
        const u = apiUrl('api/hello' + q);
        // the page may have asked already, before this program was here (app/head.html)
        const early = window.TT_ASKED && window.TT_ASKED.u === u ? window.TT_ASKED.r : null;
        window.TT_ASKED = null;
        const r = await (early ? Promise.race([early, new Promise((ok, no) => ctl.signal.addEventListener('abort', () => no(new Error('no answer'))))]) : fetch(u, { cache: 'no-store', signal: ctl.signal }));
        const j = await r.json().catch(() => null);
        if (j && j.tavern) return { status: r.status, j };
        if (r.status === 404 || r.status === 405) absent++;
        return null;
      } catch (e) {
        return null;
      } finally {
        clearTimeout(t);
      }
    };
    // a host without mod_rewrite answers at api.php?r=…: remembered, so the next visit asks there first
    const php0 = LS.get('tt.apiPhp', false) === true;
    const ask = async () => {
      absent = 0;
      for (const php of [php0, !php0]) {
        apiPhp = php;
        const r = await get('?key=' + encodeURIComponent(key));
        if (!r) continue;
        if (php !== php0) LS.set('tt.apiPhp', php || null);
        return r;
      }
      apiPhp = php0;
      return null;
    };
    const asking = ask();
    let r = await (known || HOST ? Promise.race([asking, sleep(navigator.onLine === false ? 100 : 3500)]) : asking);
    if (!r) {
      // no answer yet: is there something of this table on this device to open meanwhile?
      if (known && absent < 2 && (await Kept.load(serverTable(known.user, S.camp)))) return { key, accounts: !!known.accounts, hello: known.hello, user: known.user, away: true };
      if (known && !HOST) r = await asking;
      if (!r && HOST && absent < 2) r = await waitScreen(asking, ask);
      if (!r) {
        apiPhp = false;
        if (absent > 1) LS.set('tt.srv', null);
        return null;
      }
    }
    // shared hosting that isn't set up yet (no SQLite, data folder not writable)
    if (r.j.error) r = await waitScreen(Promise.resolve(r), ask);
    if (!r || r.j.error) return null;
    const hello = r.j;
    const remember = (user) => LS.set('tt.srv', { here: HERE, accounts: !!hello.accounts, user: user || null, hello: { tavern: 1, transport: hello.transport, poll: hello.poll }, camps: known && known.camps });
    // a public server with accounts: everyone signs in with their own name and password
    if (hello.accounts) {
      let user = hello.user || null;
      if (user && LS.get('tt.bye', 0)) {
        // they signed out here while there was no internet: the server hears it now
        const out = await fetch(apiUrl('api/logout'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
        if (out && out.ok) LS.set('tt.bye', null);
        user = null;
      }
      if (!user) {
        await Kept.wipe(); // nothing of the last person stays for the next one
        user = await signInScreen(hello);
        LS.set('tt.bye', null);
      }
      remember(user);
      return { key: '', accounts: true, hello, user };
    }
    while (r && r.status === 401) {
      const typed = window.prompt(key ? 'That password didn’t work. Table password:' : 'Table password:');
      if (typed == null) return { refused: true };
      key = typed.trim();
      r = await get('?key=' + encodeURIComponent(key));
    }
    if (!r) return null;
    LS.set('tt.key', key);
    remember(null);
    return { key, hello };
  }
  // a screen over everything, before the table is there
  function cover(id, titleId, inner) {
    const box = document.createElement('div');
    box.id = id;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', titleId);
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;background:var(--felt,#16130f);color:var(--ink,#eee)';
    box.innerHTML = inner;
    document.body.appendChild(box);
    return box;
  }
  // The page is here but its table isn't: say so and keep trying, instead of showing an empty table that looks like the
  // real one. Gives the server's answer, or null when the person would rather play alone.
  function waitScreen(asking, ask) {
    return new Promise((resolve) => {
      let box = null;
      let timer = 0;
      let over = false;
      const end = (r) => {
        over = true;
        clearTimeout(timer);
        removeEventListener('online', again);
        if (box) box.remove();
        resolve(r);
      };
      const draw = (r, busy) => {
        const setup = r && r.j.error;
        if (!box) {
          box = cover('waiting', 'waTitle', `<div class="card" style="width:100%;max-width:400px;margin:auto"><div class="card-title"><h3 id="waTitle"></h3></div>
            <p class="prose" id="waText" role="status" style="margin-top:0"></p>
            <div class="btn-row end"><button type="button" class="btn btn-ghost" data-w="solo">Play alone on this device</button><button type="button" class="btn btn-primary" data-w="again"></button></div></div>`);
          box.addEventListener('click', (e) => {
            const b = e.target.closest('[data-w]');
            if (b) (b.dataset.w === 'again' ? again() : end(null));
          });
        }
        box.querySelector('#waTitle').textContent = setup ? 'The table isn’t ready yet' : 'Can’t reach the table';
        box.querySelector('#waText').textContent = setup ? 'The table server needs attention: ' + r.j.error
          : navigator.onLine === false ? 'There’s no internet right now. The table opens by itself as soon as it’s back.' : 'It doesn’t answer yet. This page keeps trying, and opens the table by itself.';
        const b = box.querySelector('[data-w=again]');
        b.textContent = busy ? 'One moment…' : 'Try again';
        b.disabled = !!busy;
      };
      async function look(p) {
        clearTimeout(timer);
        const r = await p;
        if (over) return;
        if (r && !r.j.error) return end(r);
        draw(r, false);
        timer = setTimeout(() => look(ask()), r ? 15000 : 4000);
      }
      const again = () => {
        if (box) draw(null, true);
        look(ask());
      };
      addEventListener('online', again);
      timer = setTimeout(() => !over && draw(null, false), 2500); // a slow host: say something while it thinks
      look(asking);
    });
  }
  // the sign-in / create-account screen, shown before the table loads (accounts mode only)
  function signInScreen(hello) {
    return new Promise((resolve) => {
      const inv = inviteInUrl();
      let mode = hello.fresh || inv ? 'create' : 'signin';
      let busy = false;
      const box = cover('signin', 'siTitle', `<form class="card" id="siForm" style="width:100%;max-width:380px;margin:auto" novalidate>
        <div class="card-title"><h3 id="siTitle">Tavern Table</h3></div>
        <div class="seg full" style="margin-bottom:12px"><button type="button" data-m="signin">Sign in</button><button type="button" data-m="create">Create account</button></div>
        <p class="hint" id="siHint" style="margin-top:0"></p>
        <label class="field"><span>Name</span><input type="text" id="siName" maxlength="40" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label class="field"><span>Password</span><input type="password" id="siPass" autocomplete="current-password" required></label>
        <label class="field" id="siPass2Row"><span>Password again</span><input type="password" id="siPass2" autocomplete="new-password"></label>
        <label class="field" id="siInviteRow"><span>Invite code</span><input type="text" id="siInvite" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <p class="err" id="siErr" role="alert" style="min-height:1.2em;margin:4px 0"></p>
        <div class="btn-row end"><button type="submit" class="btn btn-primary" id="siGo"></button></div>
      </form>`);
      const $ = (id) => box.querySelector('#' + id);
      const draw = () => {
        const create = mode === 'create';
        box.querySelectorAll('[data-m]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
        $('siPass2Row').hidden = !create;
        $('siInviteRow').hidden = !create || !hello.invite;
        $('siPass').setAttribute('autocomplete', create ? 'new-password' : 'current-password');
        $('siGo').textContent = busy ? 'One moment…' : create ? 'Create account' : 'Sign in';
        $('siGo').disabled = busy;
        $('siHint').textContent = create
          ? hello.fresh ? 'You’re the first one here: your account owns this table and is the DM.' : (inv ? 'You’re invited! Make your account here. If you already have one, choose Sign in. ' : '') + 'Pick a name your friends will recognise and a password of at least 8 characters.'
          : 'Sign in with your name and password. You stay signed in on this device.';
      };
      const err = (m) => ($('siErr').textContent = m || '');
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-m]');
        if (!b || busy) return;
        mode = b.dataset.m;
        err('');
        draw();
      });
      $('siForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        const name = $('siName').value.trim();
        const password = $('siPass').value;
        if (name.length < 2) return err('Type your name (at least 2 characters).');
        if (mode === 'create' && password.length < 8) return err('The password needs at least 8 characters.');
        if (mode === 'create' && password !== $('siPass2').value) return err('The two passwords aren’t the same.');
        if (!password) return err('Type your password.');
        busy = true;
        err('');
        draw();
        let r = null;
        let j = {};
        try {
          const body = mode === 'create' && hello.invite ? { name, password, invite: $('siInvite').value.trim() } : { name, password };
          r = await fetch(apiUrl(mode === 'create' ? 'api/register' : 'api/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
          j = await r.json().catch(() => ({}));
        } catch (er) { /* offline */ }
        busy = false;
        if (r && r.ok && j.user) {
          box.remove();
          return resolve(j.user);
        }
        draw();
        err(!r ? 'The table can’t be reached. Check your connection and try again.' : j.message || 'That didn’t work. Try again.');
      });
      if (inv && inv[1]) {
        try {
          $('siInvite').value = decodeURIComponent(inv[1]);
        } catch (e) { /* a broken link: they can type it */ }
      }
      draw();
      setTimeout(() => $('siName').focus(), 30);
    });
  }
  // the session ended (signed out elsewhere, or the password was reset): back to the sign-in screen
  let signedOutOnce = false;
  function signedOut() {
    if (signedOutOnce) return;
    signedOutOnce = true;
    location.reload();
  }
  // the open campaign isn't there any more (its DM deleted it): on with the first one, which is always there
  let campLeft = false;
  function campGone() {
    if (campLeft || S.camp === 'main' || (S.p2p && S.p2p.role === 'guest')) return;
    campLeft = true;
    toastWarn('This campaign was deleted. Opening the first one…');
    setTimeout(() => Store.switchCampaign('main'), 2500);
  }
  // what a request ends with when there's no connection at all (a server that answers with an error has no `noLine`)
  const noLine = () => ({ code: 'unavailable', noLine: 1, message: 'no connection' });
  // the same question about another campaign ("c" is always the last part of these addresses)
  const inCamp = (u, other) => (other ? u.replace(/([?&]c=)[^&]*$/, '$1' + encodeURIComponent(other)) : u);
  function serverConn(key, cid) {
    const q = '?key=' + encodeURIComponent(key || '') + '&c=' + encodeURIComponent(cid || 'main');
    const conn = { peer: null, owner: false, ready: false, live: false, onSnap: null, onDoc: null, onPeers: null, onHello: null, onState: null };
    let first = null;
    conn.firstHello = new Promise((res) => (first = res));
    let es = null;
    let retryMs = 2000;
    const on = (ev, fn) => es.addEventListener(ev, (e) => {
      let m = null;
      try {
        m = JSON.parse(e.data);
      } catch (er) {
        return;
      }
      fn(m);
    });
    // A stream the browser gives up on (an error page, "table is full", a proxy's 502 while the
    // server restarts) is CLOSED for good; it is opened again here, waiting longer each time.
    const open = () => {
    es = new EventSource('api/events' + q);
    on('hello', (m) => {
      retryMs = 2000;
      conn.peer = m.peer;
      conn.owner = !!m.owner;
      conn.live = true;
      setClock(m.now);
      first(m);
      if (conn.onHello) conn.onHello(m);
      if (conn.onState) conn.onState(true);
    });
    on('snap', (m) => {
      conn.ready = true;
      if (conn.onSnap) conn.onSnap(m.docs || {});
    });
    on('doc', (m) => conn.onDoc && conn.onDoc(m));
    on('peers', (m) => conn.onPeers && conn.onPeers(m.peers || []));
    on('gone', campGone);
    let lastCheck = 0;
    es.onerror = () => {
      // with accounts, a stream that fails may mean the session ended
      if (conn.accounts && Date.now() - lastCheck > 3000) {
        lastCheck = Date.now();
        fetch('api/me', { cache: 'no-store' }).then((r) => r.status === 401 && signedOut()).catch(() => {});
      }
      if (es.readyState === 2) {
        // refused: maybe because this campaign was deleted while the page wasn't listening
        if (cid && cid !== 'main') fetch('api/campaigns' + q, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((r) => r && Array.isArray(r.campaigns) && !r.campaigns.some((c) => c.id === cid) && campGone()).catch(() => {});
        es.close();
        setTimeout(open, retryMs);
        retryMs = Math.min(30000, retryMs * 2);
      }
      if (!conn.live) return;
      conn.live = false;
      if (conn.onState) conn.onState(false);
    };
    };
    open();
    // ask for everything again: what this person may see has changed (they became a DM, or stopped being one)
    conn.resync = () => {
      es.close();
      open();
    };
    conn.post = async (url, body) => {
      let r;
      try {
        r = await fetch(url + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) {
        throw noLine();
      }
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 && conn.accounts) signedOut();
      if (!r.ok) throw { code: j.code || (r.status === 401 ? 'revoked' : r.status === 403 ? 'permission_denied' : r.status === 413 ? 'quota_exceeded' : 'unavailable'), message: j.message || 'HTTP ' + r.status };
      return j;
    };
    conn.getJson = async (url, keep, whole, other) => {
      let r;
      try {
        r = await fetch(url + (url.includes('?') ? '&' : '?') + inCamp(q, other).slice(1), { cache: keep ? 'default' : 'no-store' });
      } catch (e) {
        throw noLine();
      }
      if (r.status === 401 && conn.accounts) signedOut();
      if (!r.ok) throw { code: r.status === 403 ? 'permission_denied' : 'unavailable', message: r.status === 403 ? 'You don’t have permission to do that.' : 'HTTP ' + r.status };
      return whole ? r.blob() : r.json();
    };
    return conn;
  }
  // Shared web hosting (php/api.php) can't keep a live stream open: the page
  // asks for news instead (api/poll), often while things happen and rarely in
  // a background tab. Same shape as serverConn, so serverBackend/serverRoom work unchanged.
  function pollConn(key, cid, opts) {
    const o = Object.assign({ wait: 0, fast: 600, slow: 1500, hidden: 6000 }, opts || {});
    const q = '?key=' + encodeURIComponent(key || '') + '&c=' + encodeURIComponent(cid || 'main');
    const U = (u) => {
      const a = apiUrl(u);
      return a + (a.includes('?') ? '&' : '?') + q.slice(1);
    };
    // presence (drags, rulers) goes up at most every ~200 ms: the others only see it when they poll anyway
    const conn = { peer: null, owner: false, ready: false, live: false, poll: true, presenceMs: Math.max(150, Math.min(400, Math.round(o.fast / 3))), onSnap: null, onDoc: null, onPeers: null, onHello: null, onState: null };
    let first = null;
    conn.firstHello = new Promise((res) => (first = res));
    let seq = 0;
    let pseq = -1;
    let lastPeers = '';
    let busy = false;
    let again = false;
    let timer = 0;
    let due = 0; // when the next poll is planned
    let started = 0; // when the last poll went out
    let fails = 0;
    let active = 0; // last time something changed (here or at the table)
    const setLive = (v) => {
      if (conn.live === v) return;
      conn.live = v;
      if (conn.onState) conn.onState(v);
    };
    const nextDelay = () => {
      if (fails) return Math.min(10000, 1000 * 2 ** Math.min(fails - 1, 4));
      if (document.hidden) return Math.max(o.hidden, 1000);
      if (o.wait > 0) return 60; // the server holds the request until there is news
      // busy: fast; quiet: slow; nothing at all for two minutes: slower still (a touch on this page wakes it at once)
      const quiet = Date.now() - active;
      return quiet < 15000 ? o.fast : quiet < 120000 ? o.slow : Math.max(o.slow, Math.min(2 * o.slow, 4000));
    };
    const schedule = (ms) => {
      clearTimeout(timer);
      due = Date.now() + ms;
      timer = setTimeout(tick, ms);
    };
    async function tick() {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      again = false;
      clearTimeout(timer);
      started = Date.now();
      let ok = false;
      try {
        // pv=2: the server leaves out the list of people when it hasn't changed
        const r = await fetch(U('api/poll') + '&since=' + seq + '&ps=' + pseq + '&pv=2' + (conn.peer ? '&peer=' + encodeURIComponent(conn.peer) : ''), { cache: 'no-store' });
        if (r.status === 401 && conn.accounts) signedOut();
        if (r.status === 404 && ((await r.json().catch(() => null)) || {}).code === 'not_found') campGone();
        const m = r.ok ? await r.json() : null;
        if (m && typeof m.seq === 'number') {
          ok = true;
          if (m.hello) {
            conn.peer = m.hello.peer;
            conn.owner = !!m.hello.owner;
            setClock(m.hello.now, (Date.now() - started) / 2);
            setLive(true);
            first(m.hello);
            if (conn.onHello) conn.onHello(m.hello);
            await sleep(0); // let whoever waited for the hello attach its listeners first
          }
          if (m.snap) {
            conn.ready = true;
            active = Date.now();
            if (conn.onSnap) conn.onSnap(m.snap);
          } else if (m.docs && m.docs.length) {
            active = Date.now();
            m.docs.forEach((d) => conn.onDoc && conn.onDoc(d));
          }
          seq = m.seq;
          pseq = typeof m.pseq === 'number' ? m.pseq : pseq;
          if (Array.isArray(m.peers)) {
            const ps = JSON.stringify(m.peers);
            if (ps !== lastPeers) {
              lastPeers = ps;
              active = Date.now();
              if (conn.onPeers) conn.onPeers(m.peers);
            }
          }
        }
      } catch (e) { /* offline for now */ }
      fails = ok ? 0 : fails + 1;
      // one failed poll (a busy host) isn't worth a "Reconnecting…" flash: two in a row are
      if (ok || fails >= 2 || !conn.ready) setLive(ok);
      busy = false;
      schedule(again ? 0 : nextDelay());
    }
    conn.pollNow = () => schedule(0);
    // ask for everything again: what this person may see has changed (they became a DM, or stopped being one)
    conn.resync = () => {
      seq = 0;
      schedule(0);
    };
    document.addEventListener('visibilitychange', () => !document.hidden && schedule(0));
    // someone touching this page wants it fresh: ask now if the next poll is a while off
    const wake = () => {
      const now = Date.now();
      active = now;
      if (!busy && !fails && due - now > o.fast) schedule(Math.max(0, started + 250 - now));
    };
    ['pointerdown', 'keydown', 'wheel'].forEach((ev) => addEventListener(ev, wake, { capture: true, passive: true }));
    addEventListener('pagehide', () => {
      if (conn.peer) fetch(U('api/leave'), { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ peer: conn.peer }) }).catch(() => {});
    });
    const send = async (url, body) => {
      let r;
      try {
        r = await fetch(U(url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) {
        throw noLine();
      }
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 && conn.accounts) signedOut();
      if (!r.ok) throw { code: j.code || (r.status === 401 ? 'revoked' : r.status === 403 ? 'permission_denied' : r.status === 413 ? 'quota_exceeded' : 'unavailable'), message: j.message || 'HTTP ' + r.status };
      return j;
    };
    // presence (drags, pointers) goes up one request at a time; what piles up meanwhile is merged
    let presBusy = false;
    let presNext = null;
    const sendPresence = async (body) => {
      if (presBusy) {
        presNext = presNext && presNext.peer === body.peer ? { peer: body.peer, patch: Object.assign(presNext.patch, body.patch) } : { peer: body.peer, patch: Object.assign({}, body.patch) };
        return { ok: true };
      }
      presBusy = true;
      try {
        return await send('api/presence', body);
      } finally {
        presBusy = false;
        if (presNext) {
          const nx = presNext;
          presNext = null;
          sendPresence(nx).catch(() => {});
        }
      }
    };
    conn.post = async (url, body) => {
      if (url === 'api/presence') {
        active = Date.now();
        return sendPresence(body);
      }
      const j = await send(url, body);
      if (url === 'api/write') {
        active = Date.now();
        schedule(0); // hear our own change (and anyone else's) right away
      }
      return j;
    };
    conn.getJson = async (url, keep, whole, other) => {
      let r;
      try {
        r = await fetch(inCamp(U(url), other), { cache: keep ? 'default' : 'no-store' });
      } catch (e) {
        throw noLine();
      }
      if (r.status === 401 && conn.accounts) signedOut();
      if (!r.ok) throw { code: r.status === 403 ? 'permission_denied' : 'unavailable', message: r.status === 403 ? 'You don’t have permission to do that.' : 'HTTP ' + r.status };
      return whole ? r.blob() : r.json();
    };
    schedule(0);
    return conn;
  }
  function serverBackend(conn) {
    const M = mirror();
    const docs = M.docs;
    let filled = false; // there is something to show: the table's answer, or what this device kept of it
    const fill = (all) => {
      M.clear();
      for (const p in all) M.set(p, Object.freeze(all[p]));
      filled = true;
      M.notifyAll();
    };
    conn.onSnap = (all) => {
      warm();
      fill(all);
      Kept.all();
    };
    conn.onDoc = (m) => {
      if (!m || typeof m.p !== 'string') return;
      if (m.d === null || m.d === undefined) M.del(m.p);
      else M.set(m.p, Object.freeze(m.d));
      M.notify(m.p);
      Kept.doc(m.p);
    };
    // until the first snapshot arrives, listeners hear nothing (so nothing counts as loaded)
    const when = (fn) => () => filled && fn();
    return {
      kind: 'server',
      open: fill,
      keep: (table) => Kept.start(table, M),
      ids: (col) => M.ids(col),
      peek: (p) => (docs.has(p) ? docs.get(p) : null),
      watchCol(col, opts, cb) {
        return M.watcher('col', col, when(() => cb(M.list(col, opts), { fromCache: false })));
      },
      watchDoc(path, cb) {
        return M.watcher('doc', path, when(() => cb(docs.has(path) ? docs.get(path) : null, { fromCache: false })));
      },
      set: (path, data) => conn.post('api/write', { t: 'set', p: path, d: data }),
      upd: (path, patch) => conn.post('api/write', { t: 'upd', p: path, d: patch }),
      // an update that only goes through while the named parts are still what this page saw
      cas: (path, patch, was) => conn.post('api/write', { t: 'upd', p: path, d: patch, was }),
      del: (path) => conn.post('api/write', { t: 'del', p: path }),
      // straight from the server: this page's own copy may be a moment behind
      fresh: async (path) => ((await conn.getJson('api/doc?p=' + encodeURIComponent(path))) || {}).d || null,
      async get(path) {
        if (docs.has(path)) return docs.get(path);
        // a map piece never changes, so the browser may answer from its cache
        const j = await conn.getJson('api/doc?p=' + encodeURIComponent(path), path.startsWith('mapchunks/'));
        return j && j.d ? j.d : null;
      },
    };
  }
  function serverRoom(conn) {
    const mine = {};
    let peers = Object.freeze([]);
    const fns = new Set();
    conn.onPeers = (list) => {
      peers = Object.freeze(list.map((x) => {
        const me = x.peer === conn.peer;
        return Object.freeze({ peer: x.peer, by: null, isMe: me, sameTab: me, kind: 'viewer', guest: false, presence: Object.freeze(x.presence || {}), updatedAt: x.t || 0 });
      }));
      fns.forEach((fn) => fn({ peers, joined: [], left: [], updated: [] }));
    };
    // drags send many updates: batch them, at most one request per 60 ms (polling: see pollConn)
    const every = conn.presenceMs || 60;
    let pending = null;
    let timer = 0;
    function flush() {
      timer = 0;
      if (!pending || !conn.peer) return;
      const patch = pending;
      pending = null;
      conn.post('api/presence', { peer: conn.peer, patch }).catch(() => {});
    }
    conn.onHello = () => {
      // a reconnect gives a new peer id: send everything again
      pending = Object.assign({}, mine);
      flush();
    };
    return {
      local: false,
      async presence(patch) {
        for (const k in patch) {
          if (patch[k] === null) delete mine[k];
          else mine[k] = patch[k];
        }
        pending = Object.assign(pending || {}, patch);
        if (!timer) timer = setTimeout(flush, every);
      },
      peers: () => peers,
      onPeers(fn) {
        fns.add(fn);
        queueMicrotask(() => fn({ peers, joined: [], left: [], updated: [] }));
        return () => fns.delete(fn);
      },
      async emit() { /* the table uses presence only */ },
      on: () => () => {},
      connected: () => conn.live,
    };
  }

  /* ----------------------------- online play: the DM's browser is the host */
  // The host runs a hub over its own saved table (the same storage as solo mode).
  // Friends connect peer-to-peer (PeerJS) with the room code from the join link.
  // Both sides reuse serverBackend/serverRoom through a "conn" with the same shape.
  const HUB_PATH = /^[a-z]{1,20}\/[A-Za-z0-9_~:@+-][A-Za-z0-9_.~:@+-]{0,119}$/;
  function makeHub(B, camp) {
    const clients = new Map(); // id -> { send, presence, t }
    let peersT = 0;
    const peersSoon = () => {
      if (peersT) return;
      peersT = setTimeout(() => {
        peersT = 0;
        const peers = [...clients].map(([peer, c]) => ({ peer, presence: c.presence, t: c.t }));
        clients.forEach((c) => c.send({ t: 'peers', peers }));
      }, 40);
    };
    const broadcast = (m) => clients.forEach((c) => c.send(m));
    // Who runs this campaign: the host, on any device they're signed in on, and whoever the campaign names.
    // (Friends are who their page says they are, which it does a moment after it opens: the first tap can be faster.)
    const runsIt = async (c) => {
      for (let i = 0; !c.owner && !c.presence.pk && i < 30; i++) await new Promise((r) => setTimeout(r, 100));
      const { dm } = B.peek('campaigns/' + camp) || {};
      const pk = c.presence.pk;
      return c.owner || (!!pk && (pk === S.me.pk || (Array.isArray(dm) && dm.includes(pk))));
    };
    // the first words: who you are here, whose table it is, and everything on it
    const greet = (id, c) => {
      c.send({ t: 'hello', peer: id, owner: c.owner, now: Date.now(), camp, host: S.me.pk || undefined });
      c.send({ t: 'snap', docs: B.all() });
    };
    return {
      size: () => clients.size,
      join(id, send, owner) {
        if (clients.size >= 30 && !owner) return false;
        const c = { send, presence: {}, t: Date.now(), owner: !!owner };
        clients.set(id, c);
        greet(id, c);
        peersSoon();
        return true;
      },
      leave(id) {
        if (clients.delete(id)) peersSoon();
      },
      // everything here comes from other people's browsers: check it all
      async request(id, m) {
        const c = clients.get(id);
        if (!c || !m || typeof m !== 'object') return { code: 'invalid_argument' };
        if (m.op === 'hello') {
          greet(id, c); // they got lost on the way (see peerGuestConn)
          return { ok: true };
        }
        if (m.op === 'write') {
          const p = m.p;
          if (typeof p !== 'string' || !HUB_PATH.test(p) || !['set', 'upd', 'del'].includes(m.t)) return { code: 'invalid_argument' };
          if (m.t !== 'del' && (!isObj(m.d) || sizeOf(m.d) > 300000)) return { code: 'invalid_argument' };
          // friends write only where the app itself writes: no new collections, no replacing or
          // deleting the table's game state, and no deleting or replacing someone's account
          if (!c.owner) {
            const col = p.slice(0, p.indexOf('/'));
            if (!CAMP_COLS.includes(col) && !GLOBAL_COLS.includes(col)) return { code: 'permission_denied' };
            if (col === 'game' && m.t !== 'upd' && !(m.t === 'set' && p === 'game/about')) return { code: 'permission_denied' };
            if (col === 'campaigns' && (m.t === 'del' || p !== 'campaigns/' + camp)) return { code: 'permission_denied' };
            if (col === 'accounts' && (m.t === 'del' || (m.t === 'set' && B.peek(p)))) return { code: 'permission_denied' };
            // the music is the DM's, and so is saying who else is one
            if ((col === 'music' || col === 'campaigns' || (p === 'game/state' && 'pl' in m.d)) && !(await runsIt(c))) return { code: 'permission_denied' };
          }
          // "only if these parts are still what I saw": two people drawing from one deck, or buying the last one
          if (m.t === 'upd' && m.was !== undefined) {
            const cur = B.peek(p) || {};
            if (!isObj(m.was) || Object.keys(m.was).some((k) => !sameJson(cur[k], m.was[k]))) return { code: 'changed' };
          }
          try {
            if (m.t === 'set') await B.set(p, m.d);
            else if (m.t === 'upd') await B.upd(p, m.d);
            else await B.del(p);
          } catch (e) {
            return { code: (e && e.code) || 'unavailable' };
          }
          if (!p.startsWith('mapchunks/')) broadcast({ t: 'doc', p, d: m.t === 'del' ? null : B.peek(p) });
          return { ok: true };
        }
        if (m.op === 'presence') {
          if (!isObj(m.patch)) return { code: 'invalid_argument' };
          const next = Object.assign({}, c.presence);
          for (const k in m.patch) {
            if (m.patch[k] === null) delete next[k];
            else next[k] = m.patch[k];
          }
          if (sizeOf(next) > 6000) return { code: 'invalid_argument' };
          c.presence = next;
          c.t = Date.now();
          peersSoon();
          return { ok: true };
        }
        if (m.op === 'get') {
          if (typeof m.p !== 'string' || !HUB_PATH.test(m.p)) return { code: 'invalid_argument' };
          return { ok: true, d: await B.get(m.p) };
        }
        return { code: 'invalid_argument' };
      },
    };
  }
  // messages from the hub, the same for the host's own screen and a friend's
  function connDispatch(conn, m, first) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      conn.peer = m.peer;
      conn.owner = !!m.owner;
      conn.live = true;
      setClock(m.now);
      if (conn.onHost) conn.onHost(m.host);
      if (conn.onCamp) conn.onCamp(m.camp);
      first();
      if (conn.onHello) conn.onHello(m);
      if (conn.onState) conn.onState(true);
    } else if (m.t === 'snap') {
      conn.ready = true;
      if (conn.onSnap) conn.onSnap(m.docs || {});
    } else if (m.t === 'doc') {
      if (conn.onDoc) conn.onDoc(m);
    } else if (m.t === 'peers') {
      if (conn.onPeers) conn.onPeers(Array.isArray(m.peers) ? m.peers : []);
    }
  }
  function newConn() {
    const conn = { peer: null, owner: false, ready: false, live: false, onSnap: null, onDoc: null, onPeers: null, onHello: null, onState: null };
    let first = null;
    conn.firstHello = new Promise((res) => (first = res));
    return [conn, () => first()];
  }
  const asHubRequest = (url, body) => (url === 'api/write' ? Object.assign({ op: 'write' }, body) : url === 'api/presence' ? { op: 'presence', patch: body && body.patch } : { op: 'none' });
  const docParam = (url) => new URLSearchParams(String(url).split('?')[1] || '').get('p');
  // the host's own screen talks to the hub directly
  function loopbackConn(hub) {
    const [conn, first] = newConn();
    hub.join('host', (m) => queueMicrotask(() => connDispatch(conn, m, first)), true);
    const ask = async (m) => {
      const r = await hub.request('host', m);
      if (r.code) throw { code: r.code };
      return r;
    };
    conn.post = (url, body) => ask(asHubRequest(url, body));
    conn.getJson = async (url) => ({ d: (await ask({ op: 'get', p: docParam(url) })).d });
    return conn;
  }
  // PeerJS ships with the app (vendor/); a custom broker can be named in the address (?broker=host:port/path)
  let peerLib = null;
  function loadPeerJs() {
    if (!peerLib) peerLib = new Promise((res, rej) => {
      if (window.Peer) return res(window.Peer);
      const s = document.createElement('script');
      s.src = versioned('vendor/peerjs.min.js');
      s.onload = () => (window.Peer ? res(window.Peer) : rej(new Error('PeerJS did not load')));
      s.onerror = () => rej(new Error('PeerJS did not load'));
      document.head.appendChild(s);
    });
    return peerLib;
  }
  function peerConfig() {
    const q = new URLSearchParams(location.search);
    const cfg = { debug: 0 };
    const m = /^([A-Za-z0-9.-]+)(?::(\d+))?(\/[A-Za-z0-9_\/-]*)?$/.exec(q.get('broker') || '');
    if (m) {
      cfg.host = m[1];
      cfg.port = Number(m[2] || 443);
      cfg.path = m[3] || '/';
      cfg.secure = q.get('broker_secure') !== '0';
    }
    if (q.get('ice') === 'none') cfg.config = { iceServers: [] };
    return cfg;
  }
  const ROOM_RE = /^tt-[a-z0-9]{8,40}$/;
  function joinCodeFromUrl() {
    const m = /(?:^|[#&])join=([a-z0-9-]{8,48})/.exec(location.hash || '');
    return m && ROOM_RE.test(m[1]) ? m[1] : null;
  }
  async function peerGuestConn(code, onTrouble) {
    const [conn, first] = newConn();
    const Peer = await loadPeerJs();
    let peer = null;
    let dc = null;
    let seq = 0;
    let retry = 0;
    let watch = 0;
    let stuck = 0; // attempts in a row that got nowhere
    const waiting = new Map();
    const lost = (soon) => {
      clearTimeout(watch);
      waiting.forEach((w) => w.reject(noLine()));
      waiting.clear();
      if (conn.live) {
        conn.live = false;
        if (conn.onState) conn.onState(false);
      }
      clearTimeout(retry);
      retry = setTimeout(connect, soon === true ? 200 : 3000);
    };
    // Two things nobody is told about: an attempt can get stuck on the way, and the host's first words can get lost in the
    // moment the line opens (then it's open, but the table never comes). So each attempt is looked after until it's through.
    const quit = () => {
      const c = dc;
      dc = null;
      try {
        if (c) c.close();
      } catch (e) { /* it never got that far */ }
    };
    const drop = (c) => {
      if (c !== dc || conn.live) return;
      stuck++;
      quit();
      lost(true);
    };
    const lookAfter = (c) => {
      const since = Date.now();
      const look = () => {
        if (c !== dc || conn.live) return;
        // the host has answered: finding the way to it may take a while. No answer yet: that takes a moment, or it got lost
        const most = c.peerConnection && c.peerConnection.signalingState === 'stable' ? 25000 : stuck ? 15000 : 6000;
        if (Date.now() - since > most) drop(c);
        else watch = setTimeout(look, 1000);
      };
      watch = setTimeout(look, 1000);
      c.on('open', () => {
        if (c !== dc) return;
        clearTimeout(watch);
        watch = setTimeout(() => {
          if (c !== dc || conn.live) return;
          watch = setTimeout(drop, 8000, c);
          ask({ op: 'hello' }).catch(() => drop(c));
        }, 1000);
      });
    };
    // the lobby that brings people together doesn't answer: begin again (which would also end an open line to the host)
    const lobby = (p) => (watch = setTimeout(() => {
      if (p !== peer || p.open || (dc && dc.open)) return;
      p.destroy();
      start();
    }, 20000));
    // The lobby was away for a moment. The line to the host doesn't need it, but maybe this device changed networks:
    // is anyone still at the other end? Whatever comes from there counts, a big picture can be in front of the answer.
    let heard = 0;
    const stillThere = (c) => {
      const asked = Date.now();
      ask({ op: 'get', p: 'game/state' }).catch(() => {});
      watch = setTimeout(() => {
        if (c !== dc || (conn.live && heard >= asked)) return;
        quit();
        lost(true);
      }, 8000);
    };
    function connect() {
      clearTimeout(watch);
      if (peer.destroyed) return start();
      if (peer.disconnected) {
        peer.reconnect();
        lobby(peer);
        return;
      }
      if (dc && dc.open) return stillThere(dc);
      quit(); // an older attempt that may still be on its way
      const c = (dc = peer.connect(code, { reliable: true }));
      lookAfter(c);
      c.on('data', (m) => {
        if (c !== dc) return;
        heard = Date.now();
        if (m && m.t === 'hello') stuck = 0;
        if (m && m.t === 'res' && waiting.has(m.id)) {
          const w = waiting.get(m.id);
          waiting.delete(m.id);
          if (m.code) w.reject({ code: m.code });
          else w.resolve(m);
        } else connDispatch(conn, m, first);
      });
      c.on('close', () => c === dc && lost());
      c.on('error', () => c === dc && lost());
    }
    // opened without internet, a Peer gives up for good: connect() makes a new one then
    function start() {
      const p = (peer = new Peer(undefined, peerConfig()));
      clearTimeout(watch);
      lobby(p);
      p.on('open', connect);
      p.on('disconnected', () => setTimeout(() => p === peer && !p.destroyed && p.reconnect(), 2000));
      p.on('error', (e) => {
        if (p !== peer || (dc && dc.open)) return; // trouble with the lobby doesn't touch an open line
        if (onTrouble) onTrouble(e && e.type);
        if (e && (e.type === 'peer-unavailable' || e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error')) lost();
      });
    }
    start();
    const ask = (m) => new Promise((resolve, reject) => {
      if (!dc || !dc.open) return reject(noLine());
      const id = ++seq;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(noLine());
      }, 20000);
      waiting.set(id, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (v) => (clearTimeout(timer), reject(v)) });
      try {
        dc.send({ t: 'req', id, q: m }); // the request rides in q: a write has its own t (set/upd/del)
      } catch (e) {
        waiting.delete(id);
        clearTimeout(timer);
        reject(noLine());
      }
    });
    conn.post = (url, body) => ask(asHubRequest(url, body));
    conn.getJson = async (url) => ({ d: (await ask({ op: 'get', p: docParam(url) })).d });
    return conn;
  }
  // the host listens for friends; the room code stays the same across reloads
  async function peerHost(hub, code, onStatus) {
    const Peer = await loadPeerJs();
    let peer = null;
    let tries = 0;
    const open = () => {
      peer = new Peer(code, peerConfig());
      peer.on('open', () => {
        tries = 0;
        onStatus('online');
      });
      peer.on('connection', (dc) => {
        const cid = 'g' + uid('').slice(-10);
        const send = (m) => {
          try {
            if (dc.open) dc.send(m);
          } catch (e) { /* gone */ }
        };
        dc.on('open', () => {
          if (!hub.join(cid, send, false)) dc.close();
        });
        dc.on('data', async (m) => {
          if (!m || m.t !== 'req' || !m.q) return;
          const r = await hub.request(cid, m.q);
          send(Object.assign({ t: 'res', id: m.id }, r));
        });
        dc.on('close', () => hub.leave(cid));
        dc.on('error', () => hub.leave(cid));
      });
      peer.on('disconnected', () => {
        onStatus('reconnecting');
        setTimeout(() => !peer.destroyed && peer.reconnect(), 2000);
      });
      peer.on('error', (e) => {
        const t = e && e.type;
        if (t === 'unavailable-id') {
          // after a reload the broker can hold the old code for a few seconds
          peer.destroy();
          onStatus(tries > 6 ? 'taken' : 'starting');
          if (tries++ <= 6) setTimeout(open, 2500);
          else setTimeout(open, 15000);
        } else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'browser-incompatible') onStatus(t === 'browser-incompatible' ? 'unsupported' : 'offline');
      });
    };
    open();
  }

  /* ------------------------------------------------- db-backed backend */
  function remoteBackend(db, cid) {
    // other campaigns live under camp/<id>/… in the same shared database
    const P = (p) => (!cid || cid === 'main' || isGlobalPath(p) ? p : 'camp/' + cid + '/' + p);
    const wrap = (snapDocs) => snapDocs.filter((d) => d.exists !== false).map((d) => ({ id: d.id, raw: d.data() }));
    return {
      kind: 'remote',
      watchCol(col, opts, cb, onErr) {
        let q = db.collection(P(col));
        if (opts && opts.orderBy) q = q.orderBy(opts.orderBy, opts.dir || 'asc');
        if (opts && opts.limit) q = q.limit(opts.limit);
        return q.onSnapshot((snap) => cb(wrap(snap.docs), snap.metadata || {}), (e) => onErr && onErr(e));
      },
      watchDoc(path, cb, onErr) {
        return db.doc(P(path)).onSnapshot((snap) => cb(snap.exists ? snap.data() : null, snap.metadata || {}), (e) => onErr && onErr(e));
      },
      set: (path, data) => db.doc(P(path)).set(data),
      upd: (path, patch) => db.doc(P(path)).update(patch),
      del: (path) => db.doc(P(path)).delete(),
      col: (col) => db.collection(P(col)),
      async get(path) {
        const s = await db.doc(P(path)).get();
        return s.exists ? s.data() : null;
      },
    };
  }

  /* --------------------------------------------- local stand-in room */
  function localRoom() {
    let bc;
    try {
      bc = new BroadcastChannel('tt.local.room' + campSuffix(S.camp));
    } catch (e) {
      return null;
    }
    const peer = uid('l');
    let mine = {};
    const others = new Map();
    const peerFns = new Set();
    const topicFns = new Map();
    let frozen = [];
    function rebuild() {
      const list = [{ peer, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze(Object.assign({}, mine)), updatedAt: Date.now() }];
      others.forEach((o, p) => list.push({ peer: p, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.t }));
      frozen = Object.freeze(list);
      peerFns.forEach((fn) => fn({ peers: frozen, joined: [], left: [], updated: [] }));
    }
    function post(m) {
      try {
        bc.postMessage(m);
      } catch (e) { /* ignore */ }
    }
    bc.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.t === 'p') {
        others.set(m.peer, { presence: Object.freeze(m.presence || {}), t: Date.now() });
        rebuild();
      } else if (m.t === 'hello') {
        post({ t: 'p', peer, presence: mine });
      } else if (m.t === 'bye') {
        others.delete(m.peer);
        rebuild();
      } else if (m.t === 'e') {
        const fns = topicFns.get(m.topic);
        if (fns) fns.forEach((fn) => fn({ topic: m.topic, data: m.data, peer: m.peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false }));
      }
    };
    setInterval(() => {
      post({ t: 'p', peer, presence: mine });
      const now = Date.now();
      let changed = false;
      others.forEach((o, p) => {
        if (now - o.t > 7000) {
          others.delete(p);
          changed = true;
        }
      });
      if (changed) rebuild();
    }, 2500);
    addEventListener('pagehide', () => post({ t: 'bye', peer }));
    post({ t: 'hello' });
    return {
      local: true,
      async presence(patch) {
        for (const k in patch) {
          if (patch[k] === null) delete mine[k];
          else mine[k] = patch[k];
        }
        post({ t: 'p', peer, presence: mine });
        rebuild();
      },
      peers: () => frozen,
      onPeers(fn) {
        peerFns.add(fn);
        queueMicrotask(rebuild);
        return () => peerFns.delete(fn);
      },
      async emit(topic, data) {
        post({ t: 'e', topic, data, peer });
        const fns = topicFns.get(topic);
        if (fns) fns.forEach((fn) => fn({ topic, data, peer, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false }));
      },
      on(topic, fn) {
        if (!topicFns.has(topic)) topicFns.set(topic, new Set());
        topicFns.get(topic).add(fn);
        return () => topicFns.get(topic).delete(fn);
      },
      connected: () => true,
    };
  }

  /* ------------------------------------------------------ write queue */
  const Q = new Map();
  function mergeOp(prev, next) {
    if (!prev || next.t === 'del' || next.t === 'set') return next;
    if (prev.t === 'set') return { t: 'set', d: deepMerge(prev.d, next.d) };
    if (prev.t === 'upd') return { t: 'upd', d: deepMerge(prev.d, next.d) };
    return prev; // a patch after a delete must not bring back a half-empty document
  }
  // Only these documents may be created by a patch (game/state starts out missing)
  const UPSERT_PATH = /^game\//;
  function enqueue(path, op) {
    if (S.readOnly) {
      if (S.cold && op.t === 'set' && path.startsWith('log/')) {
        // rolled without a connection: only this page shows it
        S.log = S.log.concat(Object.assign({}, op.d, { id: path.slice(4) })).slice(-80);
        emit('log', []);
        return Promise.resolve(true);
      }
      toastWarn(S.cold ? 'You’re offline, so this can’t be changed now. It works again once the table is back.' : 'This view is read-only.');
      return Promise.resolve(false);
    }
    if (S.relay) return Promise.resolve(relaySend(path, op));
    let q = Q.get(path);
    if (!q) Q.set(path, (q = { busy: false, next: null, waiters: [] }));
    q.next = mergeOp(q.next, op);
    const p = new Promise((res) => q.waiters.push(res));
    if (!q.busy) pump(path, q);
    return p;
  }
  async function pump(path, q) {
    q.busy = true;
    while (q.next) {
      const op = q.next;
      const waiters = q.waiters;
      q.next = null;
      q.waiters = [];
      let ok = false;
      if (S.relay) ok = relaySend(path, op);
      else ok = await execWithRecovery(path, op);
      waiters.forEach((w) => w(ok));
    }
    q.busy = false;
  }
  function exec(path, op) {
    const B = S.backend;
    if (op.t === 'set') return B.set(path, op.d);
    if (op.t === 'upd') return B.upd(path, op.d);
    return B.del(path);
  }
  // The connection dropped (the host reloads their page, a phone moves between two masts): changes wait for it to come
  // back and go out then, so nobody has to do them twice. Only after W.holdMs is the person told it didn't save.
  // A server that does answer, but with an error, gets a few more tries (about 15 seconds).
  const held = new Set(); // what is waiting, as the functions that wake it
  let heldTold = false;
  const isAway = (e) => S.offline || !!(e && e.noLine);
  const worthWaiting = (e, n, t0) => !!e && e.code === 'unavailable' && (isAway(e) || n < 5) && Date.now() - t0 < W.holdMs;
  function connBack() {
    heldTold = false;
    [...held].forEach((wake) => wake());
  }
  function holdOn(e, n) {
    // the first wait is short and says nothing: most hiccups are over by then
    if (n > 0 && isAway(e) && !heldTold) {
      heldTold = true;
      toastWarn('The connection dropped. What you do now is kept and sent as soon as it’s back.');
    }
    return new Promise((res) => {
      const wake = () => {
        clearTimeout(t);
        held.delete(wake);
        res();
      };
      const t = setTimeout(wake, Math.min(5000, 1000 * n) + 400 + Math.random() * 700);
      held.add(wake);
    });
  }
  async function execWithRecovery(path, op) {
    const t0 = Date.now();
    for (let n = 0; ; n++) {
      try {
        await exec(path, op);
        writeOk();
        return true;
      } catch (e) {
        const code = (e && e.code) || 'unavailable';
        if (worthWaiting(e, n, t0) || (n < 1 && (code === 'unavailable' || code === 'resource_exhausted'))) {
          await holdOn(e, n);
          continue;
        }
        if (code === 'invalid_argument' && op.t === 'upd') {
          let exists = null;
          try {
            exists = !!(await S.backend.get(path));
          } catch (e3) { /* unknown */ }
          if (exists === false && !UPSERT_PATH.test(path)) {
            // patching something that was deleted (a drop landing after someone removed the token): nothing to do
            return false;
          }
          if (exists === false) {
            try {
              await exec(path, { t: 'set', d: op.d });
              writeOk();
              return true;
            } catch (e4) {
              return writeFailed(e4, path, { t: 'set', d: op.d });
            }
          }
        }
        return writeFailed(e, path, op);
      }
    }
  }
  function writeOk() {
    heldTold = false;
    if (S.canWrite !== true) {
      S.canWrite = true;
      pushPresence({ w: 1 });
      emit('me');
    }
  }
  function writeFailed(e, path, op) {
    const code = e && e.code;
    console.warn('write failed', path, e);
    if (code === 'permission_denied') {
      // the server said no (accounts mode): never relay this, just tell them and undo any local preview
      toastWarn('You don’t have permission to do that.');
      emit('denied', path);
      return false;
    }
    if (code === 'signed_out') return false;
    if ((code === 'invalid_argument' || code === 'not_granted') && S.canWrite !== true && sizeOf(op) < 200000) {
      enterRelay();
      return relaySend(path, op);
    }
    if (code === 'quota_exceeded') toastWarn('The table’s storage is full. Delete an old scene or clear the log, then try again.');
    else if (code === 'revoked') {
      S.readOnly = true;
      emit('me');
    } else toastWarn(NOT_SAVED);
    emit('denied', path); // a token shown at its new square goes back
    return false;
  }
  let toastFn = (m) => console.warn(m);
  const toastWarn = (m) => toastFn(m, 'warn');
  const NOT_SAVED = 'That change didn’t save. Check your connection and try again.';
  const sameJson = (a, b) => Core.stableJson(a) === Core.stableJson(b);

  // JSON round-trip drops undefined values before anything reaches the store
  const W = {
    holdMs: 60000, // how long a change waits for a lost connection
    set: (path, data) => enqueue(path, { t: 'set', d: clone(data) }),
    upd: (path, patch) => enqueue(path, { t: 'upd', d: clone(patch) }),
    del: (path) => enqueue(path, { t: 'del' }),
    // change a document two people may be changing at once (a deck, a shop's stock): make(now) gives the change or
    // null to leave it, and is asked again with the newest version when someone else was first. True when it's saved,
    // false when make left it, null when it couldn't be saved (the person has been told).
    async swap(path, make) {
      const [col, id] = path.split('/');
      const plain = async (d) => (await enqueue(path, { t: 'upd', d: clone(d) })) || null;
      const t0 = Date.now();
      let cur = col === 'game' ? S.game : S[col] && S[col].get(id);
      let sent = null; // our change, when its answer got lost on the way
      let tries = 0;
      for (let i = 0; ; i++) {
        if (sent && cur && Object.keys(sent).every((k) => sameJson(cur[k], sent[k]))) return true; // it did arrive
        sent = null;
        const d = cur ? make(cur) : null;
        if (!d) return false;
        if (S.readOnly || S.relay || !S.backend || !S.backend.cas || i > 11) return plain(d);
        const was = {};
        Object.keys(d).forEach((k) => (was[k] = cur[k] === undefined ? null : clone(cur[k])));
        let err = null;
        try {
          await S.backend.cas(path, clone(d), was);
          writeOk();
          return true;
        } catch (e) {
          if (e && e.code === 'unavailable') {
            err = e;
            sent = clone(d);
          } else if (!e || e.code !== 'changed') return plain(d);
        }
        // the newest version, as soon as there is a connection
        for (;;) {
          if (err) {
            if (!worthWaiting(err, tries, t0)) {
              if (err.code === 'permission_denied') return false; // put away in the meantime
              toastWarn(NOT_SAVED);
              return null;
            }
            await holdOn(err, tries++);
          }
          try {
            cur = await S.backend.fresh(path);
            break;
          } catch (e) {
            err = e || {};
          }
        }
      }
    },
  };

  /* ------------------------------------------------------------ relay */
  const RELAY_PATH = /^(tokens|templates|log|init|chars|game|homebrew|party|accounts|art|library|journal|objs|macros|decks|hands|shops|dates)\/[A-Za-z0-9_.~:@+-]{1,80}$/;
  const RELAY_MAX = 2300;
  const relay = { seq: 0, ops: [], wait: [] };
  const RELAY_QUEUE = 3000;
  // move waiting pieces into the shared queue, oldest first, while there is room;
  // a piece never jumps ahead of an older one and nothing is thrown away
  function relayPump() {
    let moved = false;
    while (relay.wait.length && (!relay.ops.length || sizeOf(relay.ops.concat([relay.wait[0]])) <= RELAY_QUEUE)) {
      relay.ops.push(relay.wait.shift());
      moved = true;
    }
    return moved;
  }
  const execState = { applied: new Map(), lastAck: '' };
  let myPresence = {};

  function enterRelay() {
    if (S.relay) return;
    S.relay = true;
    S.canWrite = false;
    emit('me');
  }
  function splitOp(op) {
    if (op.t === 'del' || sizeOf(op) <= RELAY_MAX) return [op];
    const parts = [];
    let cur = {};
    let first = op.t === 'set';
    let dropped = false;
    const flush = () => {
      if (!Object.keys(cur).length) return;
      parts.push({ t: first ? 'set' : 'upd', d: cur });
      first = false;
      cur = {};
    };
    for (const k in op.d) {
      const one = { [k]: op.d[k] };
      if (sizeOf(one) > RELAY_MAX - 60) {
        dropped = true;
        continue;
      }
      if (sizeOf(Object.assign({}, cur, one)) > RELAY_MAX - 60) flush();
      cur[k] = op.d[k];
    }
    flush();
    if (dropped) toastWarn('Some details were too large to send from this view (like a portrait photo).');
    return parts;
  }
  function relaySend(path, op) {
    if (!S.room) {
      toastWarn('This view is read-only.');
      return false;
    }
    if (!RELAY_PATH.test(path) || (path.startsWith('game/') && op.t !== 'upd')) {
      toastWarn('Only someone with edit access can do that.');
      return false;
    }
    // each piece is its own step: merging into a step the editor may already have applied
    // could undo someone else's change in between
    for (const part of splitOp(op)) relay.wait.push({ s: ++relay.seq, p: path, t: part.t, d: part.d });
    relayPump();
    pushPresence({ ops: relay.ops });
    emit('relay');
    return true;
  }
  function validRelayOp(o) {
    if (!o || typeof o.p !== 'string' || !RELAY_PATH.test(o.p)) return false;
    if (!['set', 'upd', 'del'].includes(o.t)) return false;
    if (o.p.startsWith('game/') && (o.t !== 'upd' || o.p !== 'game/state')) return false;
    if (o.t !== 'del' && !isObj(o.d)) return false;
    if (o.p === 'game/state' && 'pl' in o.d) return false; // the music is the DM's
    return true;
  }
  function relayTick(peers) {
    const me = peers.find((p) => p.sameTab);
    S.myPeer = me ? me.peer : null;
    const writers = peers.filter((p) => p.kind === 'viewer' && p.presence && p.presence.w === 1).sort((a, b) => (a.peer < b.peer ? -1 : 1));
    const ex = writers[0] || null;
    const hadExec = S.executorPresent;
    S.executorPresent = !!ex;
    if (S.relay && me) {
      const ack = ex && ex.presence.ack && ex.presence.ack[me.peer];
      if (ack) {
        const n = relay.ops.length;
        relay.ops = relay.ops.filter((o) => o.s > ack);
        const moved = relayPump();
        if (relay.ops.length !== n || moved) {
          pushPresence({ ops: relay.ops.length ? relay.ops : null });
          emit('relay');
        }
      }
    }
    if (hadExec !== S.executorPresent) emit('relay');
    if (!ex || !me || ex.peer !== me.peer || S.relay) return;
    const acks = {};
    for (const p of peers) {
      if (p.sameTab) continue;
      const ops = p.presence && Array.isArray(p.presence.ops) ? p.presence.ops : null;
      if (!ops || !ops.length) continue;
      let last = execState.applied.get(p.peer) || 0;
      ops.slice().sort((a, b) => a.s - b.s).forEach((o) => {
        if (!(o.s > last)) return;
        if (validRelayOp(o)) {
          if (o.t === 'set') W.set(o.p, o.d);
          else if (o.t === 'upd') W.upd(o.p, o.d);
          else W.del(o.p);
        }
        last = o.s;
      });
      execState.applied.set(p.peer, last);
      acks[p.peer] = last;
    }
    const sig = JSON.stringify(acks);
    if (sig !== execState.lastAck) {
      execState.lastAck = sig;
      pushPresence({ ack: Object.keys(acks).length ? acks : null });
    }
  }

  /* --------------------------------------------------------- presence */
  function pushPresence(patch) {
    for (const k in patch) {
      if (patch[k] === null) delete myPresence[k];
      else myPresence[k] = patch[k];
    }
    if (S.room) {
      try {
        const p = S.room.presence(patch);
        if (p && p.catch) p.catch((e) => console.warn('presence', e && e.code));
      } catch (e) { /* ignore */ }
    }
  }
  function basePresence() {
    pushPresence({ pk: S.me.pk, nm: (S.me.nick || '').slice(0, 40), col: S.me.color, ch: S.myChar || null, dm: S.dm ? 1 : 0, w: S.canWrite === true ? 1 : 0, sc: S.game.scene || null, cp: S.camp });
  }

  /* ---------------------------------------------------- subscriptions */
  const loadedSet = new Set();
  const NEEDED = ['game', 'scenes', 'tokens', 'tpls', 'chars', 'init', 'encs', 'hb', 'party', 'accounts', 'art', 'log'];
  let loadTimer = 0;
  function markLoaded(name, meta) {
    if (meta && meta.fromCache) return;
    loadedSet.add(name);
    if (!S.loaded && NEEDED.every((n) => loadedSet.has(n))) {
      S.loaded = true;
      S.stale = false;
      clearTimeout(loadTimer);
      emit('loaded');
    }
  }
  function mapFrom(rows, prev) {
    const m = new Map();
    rows.forEach((r) => {
      const old = prev && prev.get(r.id);
      if (old && old.__raw === r.raw) m.set(r.id, old);
      else {
        const o = Object.assign({}, r.raw, { id: r.id });
        Object.defineProperty(o, '__raw', { value: r.raw, enumerable: false });
        m.set(r.id, o);
      }
    });
    return m;
  }
  let logSeen = null;
  // added after the first version: nothing waits for these before the table opens. [collection, key and event]
  const EXTRA_COLS = [['journal', 'journal'], ['dm', 'dmdocs'], ['objs', 'objs'], ['macros', 'macros'], ['rolltables', 'rolltables'], ['decks', 'decks'], ['hands', 'hands'], ['music', 'music'], ['files', 'files'], ['shops', 'shops'], ['dates', 'dates']];
  function subscribeAll() {
    const B = S.backend;
    const err = (name) => (e) => {
      console.warn('listener ended', name, e);
      if (e && e.code === 'revoked') {
        S.readOnly = true;
        emit('me');
      }
    };
    loadTimer = setTimeout(() => {
      if (!S.loaded) {
        S.stale = true;
        emit('loaded');
      }
    }, 10000);
    B.watchDoc('game/state', (d, meta) => {
      S.game = d ? Object.assign({}, d) : {};
      markLoaded('game', meta);
      emit('game');
      if (myPresence.sc !== (S.game.scene || null)) pushPresence({ sc: S.game.scene || null });
    }, err('game'));
    B.watchDoc('game/about', (d) => {
      S.about = d ? Object.assign({}, d) : {};
      emit('about');
    }, err('about'));
    const col = (path, key, evt, opts) => B.watchCol(path, opts || null, (rows, meta) => {
      S[key] = mapFrom(rows, S[key]);
      markLoaded(key, meta);
      emit(evt);
    }, err(path));
    col('campaigns', 'camps', 'camps'); // first: who runs this campaign decides what the rest of the page shows
    col('scenes', 'scenes', 'scenes');
    col('tokens', 'tokens', 'tokens');
    col('templates', 'tpls', 'tpls');
    col('chars', 'chars', 'chars');
    col('init', 'init', 'init');
    col('encounters', 'encs', 'encs');
    // official book content someone imported is theirs alone (vis "me"); the server leaves it out for
    // others in accounts mode, and elsewhere it's at least kept out of their lists
    B.watchCol('homebrew', null, (rows, meta) => {
      S.hb = mapFrom(rows.filter((r) => !(r.raw && r.raw.vis === 'me' && r.raw.by !== (S.me && S.me.pk))), S.hb);
      markLoaded('hb', meta);
      emit('homebrew');
    }, err('homebrew'));
    col('party', 'party', 'party');
    col('library', 'lib', 'library');
    col('accounts', 'accounts', 'accounts');
    col('art', 'art', 'art');
    EXTRA_COLS.forEach(([path, key]) => col(path, key, key));
    B.watchCol('log', { orderBy: 'ts', dir: 'desc', limit: 80 }, (rows, meta) => {
      const list = rows.map((r) => Object.assign({}, r.raw, { id: r.id })).reverse();
      const fresh = [];
      if (logSeen) list.forEach((e) => !logSeen.has(e.id) && fresh.push(e));
      logSeen = new Set(list.map((e) => e.id));
      S.log = list;
      markLoaded('log', meta);
      emit('log', fresh);
    }, err('log'));
  }

  /* ----------------------------------------------------- room wiring */
  const lastPing = new Map();
  function wireRoom() {
    const room = S.room;
    if (!room) return;
    room.onPeers((ch) => {
      // an online table is one campaign: everyone in the room is at it, whatever their own device had open before
      S.peers = (ch.peers || room.peers()).filter((p) => p.sameTab || S.p2p || ((p.presence && p.presence.cp) || 'main') === S.camp);
      try {
        relayTick(S.peers);
      } catch (e) {
        console.error(e);
      }
      // pings from other people: a new pg value in their presence
      S.peers.forEach((p) => {
        if (p.sameTab || !p.presence) return;
        const pg = p.presence.pg;
        const key = p.peer;
        const seen = lastPing.get(key);
        const t = pg && pg.t;
        if (seen === undefined) {
          lastPing.set(key, t || 0);
          return;
        }
        if (pg && t && t !== seen) {
          lastPing.set(key, t);
          emit('ping', { x: pg.x, y: pg.y, sc: pg.sc, col: p.presence.col || '#d8a54a', pull: !!(pg.pull && p.presence.dm === 1) });
        }
      });
      emit('peers', ch);
    }, (e) => console.warn('room', e && e.code));
    basePresence();
  }

  /* ------------------------------------------------------------- data */
  const DATA = {};
  // plain: only hand it over (pictures have nothing to do with the rules)
  function loadData(name, plain) {
    if (!DATA[name]) {
      DATA[name] = fetch(versioned('data/' + name + '.json')).then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then((d) => {
        if (plain) return d;
        Data.srd[name] = d;
        if (name === 'gear' || name === 'compendium') Data[name] = d;
        mergeHomebrew();
        emit('data', name);
        return d;
      });
      DATA[name].catch(() => {
        delete DATA[name];
      });
    }
    return DATA[name];
  }
  // Is a homebrew entry used in this campaign? No camps list = every campaign (all older homebrew, and what
  // people write by hand); book imports and library copies name the campaigns they belong to.
  function hbIn(f, cid) {
    return !!f && (!Array.isArray(f.camps) || f.camps.includes(cid || 'main'));
  }
  // what never goes into the library: who keeps the entry where, and the private flag
  const LIB_PRIVATE = ['id', 'by', 'byName', 'vis', 'camps', 'from', 'updated'];
  // only your own homebrew can be shared: never official book content, and never a copy you took from the library
  const libOfficial = (e) => !e || e.origin === 'official' || 'vis' in e || (isObj(e.doc) && (e.doc.origin === 'official' || 'vis' in e.doc));
  const libShareable = (f) => !!f && !libOfficial(f) && !f.from;
  // is this library entry already used in a campaign: the original, a copy of it, or an entry with the same name?
  function libStatus(e, cid) {
    const camp = cid || S.camp;
    const orig = S.hb.get(e.id);
    if (orig && hbIn(orig, camp)) return { here: true, id: orig.id };
    const hb = [...S.hb.values()];
    const copy = hb.find((f) => f.from === e.id && hbIn(f, camp));
    if (copy) return { here: true, id: copy.id };
    const key = (e.kind || 'feat') + '|' + String(e.name || '').toLowerCase().trim();
    const same = hb.find((f) => hbIn(f, camp) && (f.kind || 'feat') + '|' + String(f.name || '').toLowerCase().trim() === key);
    if (same) return { here: true, id: null, sameName: true };
    return { here: false };
  }
  // links between homebrew entries ("hb-<id>": a subclass's class, a spell's class lists) pointed elsewhere
  function relink(v, to) {
    if (typeof v === 'string') {
      if (!/^hb-[A-Za-z0-9_-]{1,80}$/.test(v)) return v;
      const id = to(v.slice(3));
      return id ? 'hb-' + id : v;
    }
    if (Array.isArray(v)) return v.map((x) => relink(x, to));
    if (isObj(v)) {
      const o = {};
      for (const k in v) o[k] = relink(v[k], to);
      return o;
    }
    return v;
  }
  const Data = { gear: null, compendium: null, rules: null, spells: null, monsters: null, features: null, spellsById: null, monstersById: null, srd: {} };
  // The rules, spell list, bestiary and feature texts everyone sees: the SRD plus this table's homebrew.
  function mergeHomebrew() {
    // entries kept for some campaigns only (camps) count in those campaigns
    const hb = [...S.hb.values()].filter((f) => hbIn(f, S.camp));
    const srd = Data.srd;
    const of = (k) => hb.filter((f) => f && f.kind === k && f.id);
    const traits = {};
    [...of('race'), ...of('background')].forEach((f) => (Array.isArray(f.features) ? f.features : []).slice(0, 60).forEach((ft, k) => {
      traits['hb-' + f.id + '-' + k] = { n: String((ft && ft.name) || 'Trait').slice(0, 60), d: String((ft && ft.desc) || '').slice(0, 8000), hb: true };
    }));
    if (srd.rules) {
      const R = Object.assign({}, srd.rules, { classes: {}, races: {}, subraces: Object.assign({}, srd.rules.subraces), backgrounds: Object.assign({}, srd.rules.backgrounds), traits: Object.assign({}, srd.rules.traits, traits) });
      for (const k in srd.rules.classes) R.classes[k] = Object.assign({}, srd.rules.classes[k], { subs: srd.rules.classes[k].subs.slice() });
      for (const k in srd.rules.races) R.races[k] = Object.assign({}, srd.rules.races[k], { subs: srd.rules.races[k].subs.slice() });
      // what gear.json adds: tools, languages, starting equipment, what a second class brings
      if (srd.gear) R.extra = Object.assign({}, srd.gear, { backgrounds: Object.assign({}, srd.gear.backgrounds) });
      of('class').forEach((f) => {
        const C = Core.homebrewClass(f, srd.rules);
        if (C) R.classes['hb-' + f.id] = C;
      });
      of('subclass').forEach((f) => {
        const C = R.classes[f.cls];
        if (!C) return;
        const start = C.hb ? C.subStart : (C.subs[0] && C.subs[0].start) || 3;
        C.subs.push({ i: 'hb-' + f.id, n: String(f.name || 'Homebrew subclass').slice(0, 60), flavor: C.hb ? C.subFlavor : (C.subs[0] && C.subs[0].flavor) || 'Subclass', start, levels: Core.featureLevels(f.features, 'hb-' + f.id), d: String(f.desc || '').slice(0, 12000), hb: true, casting: Core.subCasting(f), table: Core.cleanTable(f.table) });
      });
      of('race').filter((f) => !f.parent).forEach((f) => (R.races['hb-' + f.id] = Core.raceFromHomebrew(f)));
      of('race').filter((f) => f.parent).forEach((f) => {
        const top = R.races[f.parent];
        if (!top) return;
        R.subraces['hb-' + f.id] = Core.raceFromHomebrew(f);
        top.subs.push('hb-' + f.id);
      });
      of('background').forEach((f) => {
        const b = Core.backgroundFromHomebrew(f, srd.rules);
        R.backgrounds['hb-' + f.id] = b.base;
        if (R.extra) R.extra.backgrounds['hb-' + f.id] = b.more;
      });
      Data.rules = R;
    }
    if (srd.features || S.hb.size) {
      const F = Object.assign({}, srd.features || {});
      [...of('class'), ...of('subclass')].forEach((f) => (Array.isArray(f.features) ? f.features : []).slice(0, 60).forEach((ft, k) => {
        F['hb-' + f.id + '-' + k] = { n: String((ft && ft.name) || 'Feature').slice(0, 60), lvl: Core.clamp(Number(ft && ft.lvl) || 1, 1, 20), d: String((ft && ft.desc) || '').slice(0, 8000), hb: true, fx: (Array.isArray(ft && ft.effects) ? ft.effects : []).map(Core.describeEffect).filter(Boolean) };
      }));
      Data.features = F;
    }
    for (const [name, k, conv] of [['spells', 'spell', Core.spellFromHomebrew], ['monsters', 'monster', Core.monsterFromHomebrew]]) {
      if (!srd[name]) continue;
      const list = srd[name].concat(of(k).map(conv));
      const idx = new Map();
      list.forEach((x) => idx.set(x.i, x));
      Data[name] = list;
      Data[name + 'ById'] = idx;
    }
  }
  on('homebrew', () => {
    mergeHomebrew();
    derivedCache = new WeakMap(); // before anything redraws with the new rules
    emit('data', 'homebrew');
  });

  /* ------------------------------------------------------- map images */
  const CHUNK = 190000;
  async function fetchMap(scene) {
    if (!scene || !scene.mapId || Pics.is(scene.mapId)) return null;
    const have = S.maps.get(scene.mapId);
    if (have && have.status !== 'error') return have;
    // carry the retry flag over, or the board's one automatic retry repeats forever
    const entry = { status: 'loading', url: null, progress: 0, retried: !!(have && have.retried) };
    S.maps.set(scene.mapId, entry);
    emit('maps');
    try {
      const n = scene.chunks || 0;
      const parts = new Array(n);
      const bytes = new Array(n); // each piece decoded as it arrives (pieces are whole base64 quads)
      const decode = (b64) => {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      };
      let next = 0;
      let done = 0;
      let said = 0;
      const worker = async () => {
        while (next < n) {
          const i = next++;
          let d = null;
          for (let attempt = 0; attempt < 3 && !d; attempt++) {
            try {
              d = await S.backend.get('mapchunks/' + scene.mapId + '_' + i);
            } catch (e) {
              await sleep(500 * (attempt + 1));
            }
          }
          if (!d || typeof d.d !== 'string') throw new Error('missing map piece ' + i);
          if (n < 40) parts[i] = d.d; // for the way out below; a long track's text isn't kept
          if (d.d.length % 4 === 0) {
            try {
              bytes[i] = decode(d.d);
            } catch (e) { /* decoded with the rest below */ }
          }
          done++;
          entry.progress = done / n;
          if (Date.now() - said < 150) continue;
          said = Date.now();
          emit('maps');
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      // pieces that couldn't be decoded on their own (not whole quads): the joined text in one go
      const blobParts = bytes.every(Boolean) ? bytes : [decode(parts.join(''))];
      entry.url = URL.createObjectURL(new Blob(blobParts, { type: scene.mime || 'image/jpeg' }));
      entry.status = 'ready';
    } catch (e) {
      console.warn('map load failed', e);
      entry.status = 'error';
    }
    emit('maps');
    return entry;
  }

  function blobToBase64(blob) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).replace(/^data:[^,]*,/, ''));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(blob);
    });
  }
  function canvasBlob(canvas, type, q) {
    return new Promise((res) => canvas.toBlob((b) => res(b), type, q));
  }
  async function loadImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = () => rej(new Error('That file isn’t an image this browser can open.'));
        img.src = url;
      });
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  // Shrink to fit the table's storage: ≤ 3000 px on the long side, ≤ 2.6 MB
  async function prepareMapImage(file) {
    const img = await loadImage(file);
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (!w0 || !h0) throw new Error('That image has no size.');
    const LIMIT = 2.6 * 1024 * 1024;
    if (file.type === 'image/jpeg' && file.size <= LIMIT && Math.max(w0, h0) <= 3000) return { blob: file, w: w0, h: h0, mime: 'image/jpeg' };
    const tries = [[3000, 0.86], [3000, 0.74], [2400, 0.78], [2000, 0.72], [1600, 0.7]];
    for (const [maxSide, q] of tries) {
      const s = Math.min(1, maxSide / Math.max(w0, h0));
      const w = Math.round(w0 * s);
      const h = Math.round(h0 * s);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#1b1a17';
      cx.fillRect(0, 0, w, h);
      cx.drawImage(img, 0, 0, w, h);
      const blob = await canvasBlob(cv, 'image/jpeg', q);
      if (blob && blob.size <= LIMIT) return { blob, w, h, mime: 'image/jpeg' };
    }
    throw new Error('That map is too large even after shrinking it. Try a smaller file.');
  }
  function guessGrid(name, w, h) {
    const m = /(\d{1,3})\s*[x×]\s*(\d{1,3})/i.exec(name || '');
    if (m) {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      // pick the pairing that makes square cells
      const s1 = w / a;
      const s2 = w / b;
      const sq1 = Math.abs(s1 - h / b);
      const sq2 = Math.abs(s2 - h / a);
      const size = sq1 <= sq2 ? s1 : s2;
      if (size >= 12 && size <= 400) return Math.round(size * 100) / 100;
    }
    if (w / 70 >= 8 && w / 70 <= 60) return 70;
    return Math.max(20, Math.round(w / 25));
  }
  // read from the file piece by piece, a few on their way at once; what was saved of a file that didn't make it is removed
  async function storeMapImage(prepared, onProgress) {
    const blob = prepared.blob;
    const mapId = uid('m');
    const bite = (CHUNK / 4) * 3; // that many bytes make CHUNK characters
    const n = Math.max(1, Math.ceil(blob.size / bite));
    let next = 0;
    let done = 0;
    let bad = false;
    const worker = async () => {
      while (next < n && !bad) {
        const i = next++;
        let ok = false;
        try {
          const d = await blobToBase64(blob.slice(i * bite, (i + 1) * bite));
          ok = !bad && (await W.set('mapchunks/' + mapId + '_' + i, { m: mapId, i, n, d }));
        } catch (e) { /* the file went away while it was read */ }
        if (!ok) bad = true;
        else if (onProgress && !bad) onProgress(++done / n);
      }
    };
    await Promise.all(Array.from({ length: S.mode === 'remote' && !S.server && !S.p2p ? 1 : 3 }, worker));
    if (bad) {
      dropBlob({ mapId, chunks: next });
      throw new Error('It didn’t finish saving. Try again.');
    }
    S.maps.set(mapId, { status: 'ready', url: URL.createObjectURL(blob), progress: 1 });
    return { mapId, chunks: n };
  }

  // Any file (pictures, sounds) is kept in pieces like a map: returns { mapId, chunks, mime, size }
  async function storeBlob(blob, onProgress, mime) {
    const r = await storeMapImage({ blob }, onProgress);
    return { mapId: r.mapId, chunks: r.chunks, mime: mime || blob.type || 'application/octet-stream', size: blob.size };
  }
  function dropBlob(ref) {
    if (ref && ref.mapId) for (let i = 0; i < (ref.chunks || 0); i++) W.del('mapchunks/' + ref.mapId + '_' + i);
  }
  // a picture for a sticker, handout or token: small enough to load fast, see-through parts kept
  async function preparePicture(file, maxSide, limit) {
    const img = await loadImage(file);
    const w0 = img.naturalWidth || 512;
    const h0 = img.naturalHeight || 512;
    if (file.size <= limit && Math.max(w0, h0) <= maxSide && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) return { blob: file, w: w0, h: h0, mime: file.type };
    for (const [k, q] of [[1, 0.88], [0.8, 0.8], [0.6, 0.75], [0.45, 0.7], [0.3, 0.65]]) {
      const sc = Math.min(1, (maxSide * k) / Math.max(w0, h0));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w0 * sc));
      cv.height = Math.max(1, Math.round(h0 * sc));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      let blob = await canvasBlob(cv, 'image/webp', q);
      // browsers that can't write WebP hand back a PNG
      if (blob && blob.type !== 'image/webp' && blob.size > limit) blob = await canvasBlob(cv, 'image/jpeg', q);
      if (blob && blob.size <= limit) return { blob, w: cv.width, h: cv.height, mime: blob.type };
    }
    throw new Error('That picture is too large even after shrinking it. Try a smaller file.');
  }

  /* --------------------------------------------------------- actions */
  const VIRTUAL_SCENE = { id: 'main', name: 'Blank grid', cols: 30, rows: 20, grid: { size: 70, ox: 0, oy: 0, show: true, color: '#e9e2cf', alpha: 0.16 }, virtual: true };
  function activeScene() {
    // a DM may look at another scene on their own; a player may be sent to a different one than the rest (split party)
    if (S.dm && S.view && S.scenes.has(S.view)) return S.scenes.get(S.view);
    const apart = !S.dm && isObj(S.game.split) ? S.game.split[S.me.pk] : null;
    if (apart && S.scenes.has(apart)) return S.scenes.get(apart);
    const id = S.game.scene;
    if (id && S.scenes.has(id)) return S.scenes.get(id);
    if (S.scenes.size) {
      return [...S.scenes.values()].sort((a, b) => (a.created || 0) - (b.created || 0))[0];
    }
    return VIRTUAL_SCENE;
  }
  async function ensureScene() {
    const sc = activeScene();
    if (sc.virtual) {
      const doc = Object.assign({}, VIRTUAL_SCENE, { created: Date.now() });
      delete doc.virtual;
      delete doc.id;
      await W.set('scenes/main', doc);
      if (S.game.scene !== 'main') await setGame({ scene: 'main' });
      return 'main';
    }
    if (!S.game.scene) setGame({ scene: sc.id });
    return sc.id;
  }
  function setView(id) {
    S.view = id && id !== S.game.scene ? id : null;
    emit('game');
  }
  function setGame(patch) {
    S.game = Object.assign({}, S.game, patch);
    emit('game');
    return W.upd('game/state', patch);
  }
  const Act = {
    ensureScene,
    setGame,
    async uploadMap(file, onProgress) {
      const prepared = await prepareMapImage(file);
      const { mapId, chunks } = await storeMapImage(prepared, onProgress);
      const id = uid('s');
      const name = (file.name || 'Map').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Map';
      const size = guessGrid(file.name, prepared.w, prepared.h);
      await W.set('scenes/' + id, { name, mapId, chunks, mime: prepared.mime, w: prepared.w, h: prepared.h, grid: { size, ox: 0, oy: 0, show: true, color: '#000000', alpha: 0.3 }, created: Date.now() });
      await setGame({ scene: id });
      return id;
    },
    async storeGeneratedMap(blob, w, h, name, gridSize) {
      const { mapId, chunks } = await storeMapImage({ blob, w, h, mime: 'image/jpeg' });
      const id = uid('s');
      await W.set('scenes/' + id, { name, mapId, chunks, mime: 'image/jpeg', w, h, grid: { size: gridSize, ox: 0, oy: 0, show: true, color: '#000000', alpha: 0.22 }, created: Date.now() });
      await setGame({ scene: id });
      return id;
    },
    async newBlankScene(cols, rows, name) {
      const id = uid('s');
      await W.set('scenes/' + id, { name: name || 'Blank grid', cols, rows, grid: { size: 70, ox: 0, oy: 0, show: true, color: '#e9e2cf', alpha: 0.16 }, created: Date.now() });
      await setGame({ scene: id });
      return id;
    },
    patchScene(id, patch) {
      if (id === 'main' && !S.scenes.has('main')) {
        const doc = deepMerge(Object.assign({}, VIRTUAL_SCENE, { created: Date.now() }), patch);
        delete doc.virtual;
        delete doc.id;
        return W.set('scenes/main', doc);
      }
      return W.upd('scenes/' + id, patch);
    },
    async deleteScene(id) {
      const sc = S.scenes.get(id);
      if (!sc) return;
      for (const t of S.tokens.values()) if (t.scene === id) Act.removeToken(t.id); // also drops their initiative entries
      for (const t of S.tpls.values()) if (t.scene === id) W.del('templates/' + t.id);
      for (const o of S.objs.values()) if (o.scene === id) Act.removeObj(o.id);
      if (S.dmdocs.has('s-' + id)) W.del('dm/s-' + id);
      if (S.view === id) S.view = null;
      // a copied scene, or one made from the art library, shares its picture: keep it while anything else uses it
      const inUse = [...S.scenes.values()].some((x) => x.id !== id && x.mapId === sc.mapId) || [...S.files.values()].some((x) => x.mapId === sc.mapId);
      if (sc.mapId && !inUse) dropBlob(sc);
      await W.del('scenes/' + id);
      if (S.game.scene === id) {
        const rest = [...S.scenes.values()].filter((s) => s.id !== id);
        setGame({ scene: rest.length ? rest[0].id : null });
      }
    },
    addToken(doc) {
      const id = doc.id || uid('t');
      const d = Object.assign({}, doc);
      delete d.id;
      W.set('tokens/' + id, d);
      return id;
    },
    patchToken: (id, patch) => W.upd('tokens/' + id, patch),
    removeToken(id) {
      W.del('tokens/' + id);
      if (S.dm && S.dmdocs.has('t-' + id)) W.del('dm/t-' + id);
      for (const e of S.init.values()) if (e.tok === id) W.del('init/' + e.id);
    },
    addTemplate(doc) {
      const id = uid('a');
      W.set('templates/' + id, doc);
      return id;
    },
    // things on the map that aren't tokens
    addObj(doc) {
      const id = uid('o');
      W.set('objs/' + id, Object.assign({ by: S.me.pk, ts: Date.now() }, doc));
      return id;
    },
    patchObj: (id, patch) => W.upd('objs/' + id, patch),
    removeObj(id) {
      W.del('objs/' + id);
      if (S.dm && S.dmdocs.has('o-' + id)) W.del('dm/o-' + id);
    },
    // hiding or showing a token takes its place in the turn order along
    hideToken(id, on) {
      W.upd('tokens/' + id, { hidden: on ? 1 : 0 });
      for (const e of S.init.values()) if (e.tok === id && !!e.hidden !== !!on) W.upd('init/' + e.id, { hidden: on ? 1 : 0 });
    },
    // one document in one of the newer collections; id null makes a new one
    put(col, id, doc) {
      const did = id || uid(col[0]);
      W.set(col + '/' + did, Object.assign({ by: S.me.pk, ts: Date.now() }, doc, { updated: Date.now() }));
      return did;
    },
    patch: (col, id, patch) => W.upd(col + '/' + id, patch),
    swap: (col, id, make) => W.swap(col + '/' + id, make),
    remove: (col, id) => W.del(col + '/' + id),
    // the campaign's notes for everyone
    saveAbout: (patch) => (Object.keys(S.about).length ? W.upd('game/about', patch) : W.set('game/about', patch)),
    // the DM's note about something ('' removes it)
    dmNote(key, patch) {
      if (S.dmdocs.has(key)) return W.upd('dm/' + key, patch);
      return W.set('dm/' + key, Object.assign({ by: S.me.pk }, patch));
    },
    patchTemplate: (id, patch) => W.upd('templates/' + id, patch),
    removeTemplate: (id) => W.del('templates/' + id),
    saveChar(id, doc) {
      const cid = id || uid('c');
      W.set('chars/' + cid, Object.assign({}, doc, { updated: Date.now() }));
      return cid;
    },
    patchChar: (id, patch) => W.upd('chars/' + id, patch),
    deleteChar(id) {
      W.del('chars/' + id);
      for (const t of S.tokens.values()) if (t.char === id) Act.removeToken(t.id);
      if (S.myChar === id) Store.setMyChar(null);
    },
    log(entry) {
      const id = uid('l');
      const doc = Object.assign({ ts: Date.now(), by: S.me.pk, col: S.me.color }, entry);
      // show it right away; the store echo replaces it
      W.set('log/' + id, doc);
      return id;
    },
    initSet(id, doc) {
      const iid = id || uid('i');
      W.set('init/' + iid, doc);
      return iid;
    },
    initPatch: (id, patch) => W.upd('init/' + id, patch),
    initRemove: (id) => W.del('init/' + id),
    saveEncounter(id, doc) {
      const eid = id || uid('e');
      W.set('encounters/' + eid, Object.assign({}, doc, { updated: Date.now() }));
      return eid;
    },
    deleteEncounter: (id) => W.del('encounters/' + id),
    saveHomebrew(id, doc) {
      const hid = id || uid('h');
      W.set('homebrew/' + hid, Object.assign({}, doc, { updated: Date.now() }));
      return hid;
    },
    deleteHomebrew: (id) => W.del('homebrew/' + id),
    // the shared homebrew library: copies of entries their makers shared with everyone here
    libShare(ids) {
      let n = 0;
      let refused = 0;
      const writes = [];
      ids.forEach((id) => {
        const f = S.hb.get(id);
        if (!f || f.by !== S.me.pk || !libShareable(f)) return refused++;
        const kind = f.kind || 'feat';
        const doc = Object.assign(clone(f), { kind });
        LIB_PRIVATE.forEach((k) => delete doc[k]);
        const prev = S.lib.get(id);
        writes.push(W.set('library/' + id, { kind, name: String(f.name || 'Untitled').slice(0, 60), set: String(f.src || '').slice(0, 80), by: S.me.pk, byName: S.me.nick || '', at: (prev && prev.at) || Date.now(), upd: Date.now(), doc }));
        n++;
      });
      return { n, refused, done: Promise.all(writes) };
    },
    libUnshare: (ids) => ids.forEach((id) => W.del('library/' + id)),
    // add library entries to a campaign: each becomes this person's own homebrew copy, used in that campaign only.
    // A class and its subclasses or spells keep pointing at each other: links to an entry from the library go to
    // the copy in that campaign (or the original, if it's here already).
    libAdd(ids, cid) {
      const camp = cid || S.camp;
      const res = { added: 0, already: 0, missing: 0, big: 0 };
      const entries = ids.map((id) => S.lib.get(id)).filter((e) => e && isObj(e.doc) && !libOfficial(e));
      const hb = [...S.hb.values()];
      const target = {}; // library id -> homebrew id in this campaign
      const writes = [];
      const linkFor = (x) => {
        if (target[x]) return target[x];
        const copy = hb.find((f) => f.from === x && hbIn(f, camp));
        if (copy) return copy.id;
        // the original is here (people at the sharer's own table), otherwise the link waits for its copy
        return S.hb.has(x) && hbIn(S.hb.get(x), camp) ? x : null;
      };
      entries.forEach((e) => {
        const st = libStatus(e, camp);
        if (st.here) {
          res.already++;
          if (st.id) target[e.id] = st.id;
          // my own earlier copy may point at a class that only arrives now: fix its links afterwards
          const mineHere = st.id && S.hb.get(st.id);
          if (mineHere && mineHere.from === e.id && mineHere.by === S.me.pk) {
            writes.push(() => {
              const cur = clone(mineHere);
              delete cur.id;
              const fixed = relink(cur, linkFor);
              return JSON.stringify(fixed) === JSON.stringify(cur) ? null : W.set('homebrew/' + st.id, Object.assign(fixed, { updated: Date.now() }));
            });
          }
          return;
        }
        const mine = hb.find((f) => f.from === e.id && f.by === S.me.pk);
        if (mine) {
          target[e.id] = mine.id;
          writes.push(() => W.upd('homebrew/' + mine.id, { camps: (Array.isArray(mine.camps) ? mine.camps : []).filter((c) => c !== camp).concat([camp]) }));
          res.added++;
          return;
        }
        target[e.id] = uid('h');
        writes.push(() => {
          const doc = Object.assign(clone(e.doc), { kind: e.kind, origin: 'homebrew', src: String(e.doc.src || e.set || '').slice(0, 80), by: S.me.pk, byName: S.me.nick || '', from: e.id, camps: [camp] });
          LIB_PRIVATE.filter((k) => !['by', 'byName', 'from', 'camps'].includes(k)).forEach((k) => delete doc[k]);
          let gone = false;
          const fixed = relink(doc, (x) => {
            const to = linkFor(x);
            if (!to) gone = true;
            return to;
          });
          if (gone) res.missing++;
          if (JSON.stringify(fixed).length >= 250000) {
            res.big++;
            res.added--;
            return null;
          }
          return W.set('homebrew/' + target[e.id], Object.assign(fixed, { updated: Date.now() }));
        });
        res.added++;
      });
      res.done = Promise.all(writes.map((w) => w()));
      return res;
    },
    partyAdd(doc) {
      const id = uid('i');
      W.set('party/' + id, Object.assign({ ts: Date.now() }, doc));
      return id;
    },
    partyPatch: (id, patch) => W.upd('party/' + id, patch),
    partyDel: (id) => W.del('party/' + id),
    // the whole log, not just the entries on screen (the log listens to the newest 80 only)
    async clearLog() {
      const ids = new Set(S.log.map((e) => e.id));
      try {
        if (S.backend.ids) S.backend.ids('log').forEach((id) => ids.add(id));
        else if (S.backend.col) (await S.backend.col('log').get()).docs.forEach((d) => d.exists !== false && ids.add(d.id));
      } catch (e) { /* the ones on screen at least */ }
      for (const id of ids) W.del('log/' + id);
    },
    async pruneLog() {
      // keep the log from growing without bound: drop entries older than 10 days
      if (S.mode !== 'remote' || !S.dm || !Store.db) return;
      try {
        const cutoff = Date.now() - 10 * 864e5;
        const snap = await S.backend.col('log').where('ts', '<', cutoff).limit(100).get();
        snap.docs.forEach((d) => W.del('log/' + d.id));
      } catch (e) { /* not important */ }
    },
    // Pings ride on presence so every viewer can send them, edit access or not
    // a DM can also bring everyone's view to the spot (pull)
    ping(x, y, pull) {
      const pg = { x: Math.round(x), y: Math.round(y), t: Date.now(), sc: activeScene().id };
      if (pull && S.dm) pg.pull = 1;
      emit('ping', { x: pg.x, y: pg.y, col: S.me.color, sc: pg.sc, mine: true });
      if (S.room) pushPresence({ pg });
    },
  };

  // every document of a collection, not only the ones on screen
  async function allDocs(col) {
    if (S.backend.ids) return S.backend.ids(col).map((id) => Object.assign({}, S.backend.peek(col + '/' + id), { id })).filter((d) => Object.keys(d).length > 1);
    return (await S.backend.col(col).get()).docs.filter((d) => d.exists !== false).map((d) => Object.assign({}, d.data(), { id: d.id }));
  }

  /* ------------------------------------------------------------- boot */
  // opened from the home screen: that address has no invite link in it, so go back to the table they last joined
  const APP = typeof window !== 'undefined' && ((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || (typeof navigator !== 'undefined' && navigator.standalone === true));
  function lastTable() {
    const l = LS.get('tt.lastJoin', null);
    if (!APP || !l || !ROOM_RE.test(l.code) || joinCodeFromUrl() || LS.get('tt.hosting', false)) return;
    history.replaceState(null, '', location.pathname + (/^\?[^#]*$/.test(l.q || '') ? l.q : '') + '#join=' + l.code);
  }
  // This device's own campaigns: one that was deleted while it was open goes now, and a link to one that isn't here
  // must not quietly make an empty table.
  function hereOnly() {
    const gone = LS.get('tt.campdel', null);
    if (typeof gone === 'string' && CAMP_RE.test(gone) && gone !== 'main') dropHere(gone);
    LS.set('tt.campdel', null);
    if (S.camp !== 'main' && !(LS.get('tt.campaigns', []) || []).some((c) => c && c.id === S.camp)) S.camp = 'main';
  }
  function dropHere(id) {
    saveNow();
    LS.set('tt.campaigns', (LS.get('tt.campaigns', []) || []).filter((c) => c && c.id !== id));
    ['tt.local.v1', 'tt.room'].forEach((k) => LS.set(k + campSuffix(id), null));
    const main = LS.get('tt.local.v1', {}) || {};
    if (main['campaigns/' + id]) {
      delete main['campaigns/' + id];
      LS.set('tt.local.v1', main);
    }
    try {
      indexedDB.deleteDatabase('tt.local.maps' + campSuffix(id));
    } catch (e) { /* no storage */ }
  }
  // online tables of friends this device has been at: their campaigns are in the list too
  const joinedTables = () => (LS.get('tt.joined', []) || []).filter((x) => x && ROOM_RE.test(x.code));
  function rememberTable() {
    if (!S.p2p || S.p2p.role !== 'guest' || !S.loaded || S.cold) return;
    const c = S.camps.get(S.camp) || {};
    const t = {
      code: S.p2p.code, camp: S.camp, q: location.search, at: Date.now(), name: Store.campaignName(), desc: String(c.desc || '').slice(0, 300),
      pic: String(c.pic || '').length < 100 ? c.pic || '' : '', dm: S.peers.filter((p) => p.presence && p.presence.dm === 1 && !p.isMe).map((p) => p.presence.nm).filter(Boolean).join(', '), hero: (S.chars.get(S.myChar) || {}).name || '', role: S.dm ? 'dm' : '', host: S.p2p.host || '',
    };
    const old = joinedTables().find((x) => x.code === t.code);
    if (old && !t.dm) t.dm = old.dm || '';
    LS.set('tt.joined', [t].concat(joinedTables().filter((x) => x.code !== t.code)).slice(0, 20));
  }
  async function boot(opts) {
    toastFn = opts.toast || toastFn;
    lastTable();
    S.camp = pickCampaign();
    const cl = window.claude && typeof window.claude.use === 'function' ? window.claude : null;
    let db = null;
    let room = null;
    let user = null;
    if (cl && !opts.forceLocal) {
      [db, room, user] = await Promise.all([
        cl.use('db').catch(() => null),
        cl.use('room').catch(() => null),
        cl.use('user').catch(() => null),
      ]);
    }
    S.user = user;
    Store.db = db;
    let me = null;
    try {
      me = user ? await user.me() : null;
    } catch (e) { /* none */ }
    // outside claude.ai: is this page served by a Tavern Table server (tools/server.js)?
    const found = !cl && !opts.forceLocal ? await findServer() : null;
    if (found && found.refused) toastWarn('No password, so this is solo mode on this device only. Reload to try again.');
    if (found && !found.refused) {
      // a campaign that no longer exists on this server: back to the main one (main always exists)
      if (S.camp !== 'main' && !found.away) {
        try {
          const r = await fetch(apiUrl('api/campaigns?key=' + encodeURIComponent(found.key)), { cache: 'no-store' }).then((x) => x.json());
          if (!(r.campaigns || []).some((c) => c.id === S.camp)) S.camp = 'main';
        } catch (e) { /* keep the choice */ }
      }
      // shared web hosting asks for news (polling); server.js pushes it over a live stream
      const conn = found.hello && found.hello.transport === 'poll' ? pollConn(found.key, S.camp, found.hello.poll) : serverConn(found.key, S.camp);
      conn.accounts = !!found.accounts;
      S.conn = conn;
      S.backend = serverBackend(conn);
      const table = serverTable(found.user, S.camp);
      S.backend.keep(table);
      await firstWord(conn, S.backend, table, 6000);
      conn.onState = (live) => {
        S.offline = !live;
        if (live) connBack();
        emit('me');
      };
      S.mode = 'remote';
      S.server = true;
      S.room = serverRoom(conn);
      // the computer running the server is the table's owner (DM by default)
      me = { id: null, isOwner: conn.owner, canEdit: true, name: '' };
      if (found.accounts) {
        // accounts mode: the server knows who this is, what they may do, and who owns the table
        S.accountsMode = true;
        S.authUser = found.user;
        // opened without the server: once it answers, is this person still who they were (a DM, the owner)?
        const off = on('warm', async () => {
          off();
          const h = await fetch(apiUrl('api/hello'), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
          const u = h && h.user;
          if (!u || !!u.dm === !!found.user.dm && !!u.admin === !!found.user.admin && u.name === found.user.name) return;
          LS.set('tt.srv', Object.assign(lastServer() || {}, { user: u }));
          location.reload();
        });
        me = { id: found.user.id, isOwner: !!found.user.admin, canEdit: true, name: found.user.name };
      }
    } else if (!cl && !opts.forceLocal && joinCodeFromUrl()) {
      // a friend opened a join link: play at the host's table
      const code = joinCodeFromUrl();
      const before = joinedTables().find((x) => x.code === code) || {};
      S.p2p = { role: 'guest', code, trouble: null, host: before.host || '' };
      S.camp = before.camp || 'main';
      let conn = null;
      try {
        conn = await peerGuestConn(code, (t) => {
          S.p2p.trouble = t;
          emit('me');
        });
        // the host says who they are, and which of their campaigns this is
        conn.onHost = (pk) => {
          if (typeof pk !== 'string' || pk === S.p2p.host) return;
          S.p2p.host = pk;
          if (!applyRole()) return;
          basePresence();
          emit('me');
        };
        conn.onCamp = (cid) => {
          if (typeof cid !== 'string' || !CAMP_RE.test(cid) || cid === S.camp) return;
          S.camp = cid;
          if (!S.me.pk) return;
          basePresence();
          mergeHomebrew();
          emit('homebrew');
          emit('me');
        };
      } catch (e) {
        toastWarn('Online play couldn’t start in this browser. Try another browser, or reload.');
      }
      if (conn) {
        S.mode = 'remote';
        S.backend = serverBackend(conn);
        S.backend.keep('p|' + code);
        S.room = serverRoom(conn);
        conn.onState = (live) => {
          S.offline = !live;
          if (live) {
            S.p2p.trouble = null;
            connBack();
          }
          emit('me');
        };
        conn.firstHello.then(() => LS.set('tt.lastJoin', { code, q: location.search }));
        await firstWord(conn, S.backend, 'p|' + code, 12000);
        S.offline = !conn.live;
        me = { id: null, isOwner: false, canEdit: true, name: '' };
      } else {
        S.p2p = null;
        S.mode = 'local';
        S.camp = pickCampaign();
        hereOnly();
        S.backend = campBackend(S.camp);
        S.room = localRoom();
      }
    } else if (!cl && !opts.forceLocal && LS.get('tt.hosting', false)) {
      hereOnly();
      // this browser hosts the table online: its saved table is the one everyone plays on
      const hub = makeHub(campBackend(S.camp), S.camp);
      const conn = loopbackConn(hub);
      S.mode = 'remote';
      S.backend = serverBackend(conn);
      S.room = serverRoom(conn);
      let code = LS.get('tt.room' + campSuffix(S.camp), null);
      if (!code || !ROOM_RE.test(code)) {
        code = 'tt-' + uid('').toLowerCase();
        LS.set('tt.room' + campSuffix(S.camp), code);
      }
      S.p2p = { role: 'host', code, status: 'starting' };
      peerHost(hub, code, (st) => {
        S.p2p.status = st;
        emit('me');
      }).catch(() => {
        S.p2p.status = 'unsupported';
        emit('me');
      });
      await conn.firstHello;
      me = { id: null, isOwner: true, canEdit: true, name: '' };
    } else if (db) {
      S.mode = 'remote';
      S.backend = remoteBackend(db, S.camp);
      S.room = room;
    } else {
      hereOnly();
      S.mode = 'local';
      S.backend = campBackend(S.camp);
      S.room = localRoom();
    }
    tidyAddress();
    let pk = me && me.id;
    if (!pk) {
      pk = LS.get('tt.pk', null);
      if (!pk) {
        pk = uid('p');
        LS.set('tt.pk', pk);
      }
    }
    // signed in: the account id is who this person is, on every device
    const acct = S.accountsMode ? pk : LS.get('tt.acct', null);
    if (typeof acct === 'string' && /^[A-Za-z0-9_.:@+-]{1,80}$/.test(acct)) pk = acct;
    S.me = {
      acct: typeof acct === 'string' ? acct : null,
      pk,
      uid: (me && me.id) || null,
      isOwner: !!(me && me.isOwner),
      canEdit: !!(me && me.canEdit),
      profileName: (me && me.name) || '',
      color: LS.get('tt.color', null) || colorFor(pk),
      nick: LS.get('tt.nick', null) || (me && me.name) || '',
    };
    S.myChar = LS.get('tt.char', null);
    if (S.accountsMode) {
      // nothing from whoever used this device before: the account decides (its profile follows once loaded)
      S.me.nick = S.authUser.name;
      S.me.color = colorFor(pk);
      S.myChar = null;
    }
    // what it was last time in this campaign, until the campaign itself is here
    const was = (LS.get('tt.runs', null) || {})[pk + '|' + S.camp];
    S.dm = WATCH || was == null ? roleHere() : !!was;
    if (S.server || S.p2p) S.canWrite = true; // everyone at a self-hosted or online table can play
    else if (S.mode === 'remote') {
      let cw = null;
      try {
        cw = user ? await user.can('data.write') : null;
      } catch (e) { /* unknown */ }
      S.canWrite = cw === true || S.me.isOwner ? true : cw === false ? false : null;
      if (S.canWrite === false) S.relay = true;
    } else S.canWrite = true;
    subscribeAll();
    wireRoom();
    emit('me');
    window.addEventListener('online', () => {
      const c = S.conn;
      if (c && !c.live) (c.pollNow || c.resync || Object)();
    });
    setTimeout(() => S.dm && Act.pruneLog(), 8000);
    if (S.mode === 'remote' && Store.db && S.camp !== 'main' && !S.server && !S.p2p) setTimeout(migrateCampaignHomebrew, 3000);
  }

  async function migrateCampaignHomebrew() {
    if (S.canWrite !== true) return;
    try {
      const snap = await Store.db.collection('camp/' + S.camp + '/homebrew').get();
      for (const d of snap.docs) {
        if (d.exists === false) continue;
        if (!S.hb.has(d.id)) await Store.db.doc('homebrew/' + d.id).set(d.data());
        await Store.db.doc('camp/' + S.camp + '/homebrew/' + d.id).delete();
      }
    } catch (e) { /* try again next time */ }
  }

  /* ------------------------------------------------------- accounts */
  // SHA-256 in plain JS: crypto.subtle is missing on plain-http LAN servers (our own server during filtering)
  function sha256(str) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = new TextEncoder().encode(str);
    const len = bytes.length;
    const words = new Uint32Array(((len + 9 + 63) >> 6) << 4);
    for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
    words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
    words[words.length - 1] = len * 8;
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < words.length; o += 16) {
      for (let i = 0; i < 16; i++) w[i] = words[o + i];
      for (let i = 16; i < 64; i++) w[i] = (w[i - 16] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  // salted, stretched hash of a PIN (the PIN itself is never stored)
  function hashPin(pin, salt) {
    let h = salt + ':' + pin;
    for (let i = 0; i < 2000; i++) h = sha256(h + salt);
    return h;
  }
  const PIN_RE = /^\d{4,6}$/;
  async function createAccount(name, pin) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) throw new Error('Pick a name.');
    if (!PIN_RE.test(String(pin))) throw new Error('The PIN must be 4 to 6 digits.');
    if ([...S.accounts.values()].some((a) => String(a.name).toLowerCase() === name.toLowerCase())) throw new Error('That name is taken. Sign in instead, or pick another name.');
    // the first account on this device takes over its heroes: it gets the id they already belong to
    const id = !S.accounts.has(S.me.pk) && !S.me.acct ? S.me.pk : uid('u');
    const salt = uid('s');
    const ok = await W.set('accounts/' + id, { name, salt, hash: hashPin(pin, salt), color: S.me.color, dm: S.dm && !visiting() ? 1 : 0, playing: S.myChar ? { [S.camp]: S.myChar } : {}, created: Date.now() });
    if (ok === false) throw new Error('The account couldn’t be saved. Check your connection.');
    LS.set('tt.acct', id);
    LS.set('tt.nick', name);
    return id;
  }
  function signIn(id, pin) {
    const a = S.accounts.get(id);
    if (!a || a.hash !== hashPin(String(pin), a.salt)) return false;
    LS.set('tt.acct', id);
    // the account's own settings win over whatever this device had
    LS.set('tt.nick', a.name || '');
    if (a.color && /^#[0-9a-f]{3,8}$/i.test(String(a.color))) LS.set('tt.color', a.color);
    if (!visiting()) LS.set('tt.role', a.dm ? 'dm' : 'player');
    LS.set('tt.char', (a.playing && a.playing[S.camp]) || null);
    return true;
  }
  function signOut() {
    const wiped = Kept.wipe();
    if (S.accountsMode && S.conn) {
      ['tt.nick', 'tt.char', 'tt.role', 'tt.color', 'tt.srv', 'tt.runs'].forEach((k) => LS.set(k, null));
      LS.set('tt.bye', 1); // until the server has heard it
      return Promise.all([wiped, S.conn.post('api/logout', {}).then(() => LS.set('tt.bye', null)).catch(() => {})]);
    }
    LS.set('tt.acct', null);
    LS.set('tt.pk', uid('p')); // signed out: not the owner of anyone's heroes
    ['tt.nick', 'tt.char', 'tt.role', 'tt.runs'].forEach((k) => LS.set(k, null));
    return wiped;
  }
  function resetPin(id, pin) {
    if (!PIN_RE.test(String(pin))) return Promise.reject(new Error('The PIN must be 4 to 6 digits.'));
    const salt = uid('s');
    return W.upd('accounts/' + id, { salt, hash: hashPin(String(pin), salt) });
  }
  // accounts mode: the table owner resets passwords and decides who is a DM (the server checks)
  function adminResetPassword(id, password) {
    if (String(password || '').length < 8) return Promise.reject(new Error('The password needs at least 8 characters.'));
    return S.conn.post('api/admin/reset-password', { userId: id, password: String(password) }).catch((e) => {
      throw new Error(e.message || 'That didn’t work.');
    });
  }
  function adminSetDm(id, dm) {
    return S.conn.post('api/admin/set-dm', { userId: id, dm: !!dm }).catch((e) => {
      throw new Error(e.message || 'That didn’t work.');
    });
  }
  function saveToAccount(patch) {
    if (!S.me.acct || !S.accounts.has(S.me.acct) || S.readOnly) return;
    const clean = {};
    for (const k in patch) if (patch[k] !== undefined) clean[k] = patch[k];
    if (Object.keys(clean).length) W.upd('accounts/' + S.me.acct, clean);
  }
  // after loading (and whenever the account changes elsewhere): this device follows the account
  function applyAccount() {
    const a = S.me.acct && S.accounts.get(S.me.acct);
    if (!a) return;
    let changed = false;
    if (a.name && a.name !== S.me.nick) {
      S.me.nick = a.name;
      LS.set('tt.nick', a.name);
      changed = true;
    }
    // the color goes into the page's styles: take only a plain #hex color from an account document
    if (a.color && /^#[0-9a-f]{3,8}$/i.test(String(a.color)) && a.color !== S.me.color) {
      S.me.color = a.color;
      LS.set('tt.color', a.color);
      changed = true;
    }
    if (a.dm != null && !WATCH && !visiting()) LS.set('tt.role', a.dm ? 'dm' : 'player');
    if (applyRole()) changed = true;
    const pl = a.playing && a.playing[S.camp];
    if (pl && pl !== S.myChar && S.chars.has(pl)) {
      S.myChar = pl;
      LS.set('tt.char', pl);
      changed = true;
    }
    if (changed) {
      basePresence();
      emit('me');
    }
  }
  on('accounts', applyAccount);
  on('loaded', applyAccount);

  /* ---------------------------------------------- who runs a campaign */
  const campDms = (cid) => {
    const c = S.camps.get(cid || S.camp);
    // (a campaign that came from another table can name people who have no account here: as at the server, they don't count)
    const here = (x) => typeof x === 'string' && (!S.accountsMode || !S.accounts.size || S.accounts.has(x));
    return c && Array.isArray(c.dm) ? c.dm.filter(here) : [];
  };
  // At somebody else's table: a friend's online table, or a page on claude.ai that isn't yours. There its owner is the DM,
  // and whoever the campaign names. What you are at your own table doesn't count, and nobody takes the role by themselves:
  // a DM gives it to them, on the campaign's page. (The host's other devices, signed in to the same account, aren't visitors.)
  const visiting = () => !S.me.isOwner && (S.p2p ? S.p2p.role === 'guest' && !(S.p2p.host && S.p2p.host === S.me.pk) : S.mode === 'remote' && !S.server && !!S.me.uid);
  // Has this person the DM role at this table, whatever the campaign? (Everyone's homebrew is theirs to tidy, and
  // campaigns that name nobody are theirs to run.)
  function tableDm() {
    if (WATCH || visiting()) return false;
    const a = S.me.acct && S.accounts.get(S.me.acct);
    if (a && a.dm != null) return !!a.dm;
    if (S.accountsMode) return !!S.authUser.dm;
    const role = LS.get('tt.role', null);
    return role ? role === 'dm' : S.me.isOwner || S.mode === 'local';
  }
  // The DM of the open campaign: one of the people it names; if it names nobody, whoever has the DM role.
  function roleHere() {
    if (WATCH) return false;
    const dms = campDms();
    if (S.accountsMode) return dms.length ? dms.includes(S.me.pk) : tableDm();
    // Where only a password keeps the table, everyone is trusted and can take the role in People and settings. On this device
    // alone there's nobody else, and a host may have become somebody else since (signed out, a new account): the names don't bind them.
    if (S.mode !== 'local' && dms.length && (!S.me.isOwner || dms.some((id) => id === S.me.pk || S.accounts.has(id)))) return dms.includes(S.me.pk);
    return tableDm();
  }
  function applyRole() {
    if (!S.me.pk) return false;
    const runs = LS.get('tt.runs', null) || {};
    const key = S.me.pk + '|' + S.camp;
    const dm = roleHere();
    if (campDms().length ? runs[key] !== (dm ? 1 : 0) : key in runs) {
      if (campDms().length) runs[key] = dm ? 1 : 0;
      else delete runs[key];
      LS.set('tt.runs', runs);
    }
    if (dm === S.dm) return false;
    S.dm = dm;
    // the server sends a DM more than a player: ask for everything again
    if (S.accountsMode && S.loaded && S.conn && S.conn.resync) S.conn.resync();
    return true;
  }
  let campHere = false; // the open campaign has been in the list
  on('camps', () => {
    if (S.camps.has(S.camp)) campHere = true;
    else if (campHere && !S.server) campGone();
    if (applyRole()) basePresence();
    emit('me'); // its name, too
  });
  ['loaded', 'game', 'peers', 'camps'].forEach((k) => on(k, () => {
    clearTimeout(rememberTable.t);
    rememberTable.t = setTimeout(rememberTable, 1500);
  }));
  // the fields of a campaign, whatever they came from
  const campOf = (c) => {
    const d = S.camps.get(c.id) || {};
    return {
      id: c.id, name: String(d.name || c.name || (c.id === 'main' ? 'Main campaign' : 'Untitled campaign')).slice(0, 60), created: Number(d.created || c.created) || 0,
      desc: String(d.desc || ''), pic: String(d.pic || ''), by: d.by || '', dm: campDms(c.id), arch: Number(d.arch) || 0,
    };
  };
  // Who plays in a campaign, the dates that are set, and when something last happened there: the same shape the
  // servers send (campSum in server.js, camp_sum in php/api.php)
  function sumOf(all) {
    const sum = { heroes: [], dates: [], last: 0 };
    all.forEach(([p, d]) => {
      if (!isObj(d)) return;
      if (p.startsWith('chars/')) sum.heroes.push({ id: p.slice(6), name: d.name, race: d.race, subrace: d.subrace, cls: d.cls, level: d.level, owner: d.owner, color: d.color, claim: d.claim, portrait: d.portrait });
      else if (p.startsWith('dates/')) sum.dates.push({ at: d.at, tz: d.tz, rep: d.rep });
      else if (p.startsWith('log/')) sum.last = Math.max(sum.last, Number(d.ts) || 0);
    });
    return sum;
  }

  /* ------------------------------------------------- backup / restore */
  // One file with the whole table: every campaign's documents (map pieces too) plus accounts and homebrew.
  const CAMP_COLS = ['game', 'scenes', 'tokens', 'templates', 'chars', 'init', 'encounters', 'log', 'party', 'mapchunks'].concat(EXTRA_COLS.map((x) => x[0]));
  function idbAll(name, write) {
    return new Promise((res) => {
      let rq;
      try {
        rq = indexedDB.open(name, 1);
      } catch (e) {
        return res({});
      }
      rq.onupgradeneeded = () => rq.result.createObjectStore('chunks');
      rq.onerror = () => res({});
      rq.onsuccess = () => {
        const db = rq.result;
        const tx = db.transaction('chunks', write ? 'readwrite' : 'readonly');
        const st = tx.objectStore('chunks');
        const out = {};
        if (write) {
          Object.keys(write).forEach((k) => st.put(write[k], k));
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
          return;
        }
        const keys = st.getAllKeys();
        const vals = st.getAll();
        tx.oncomplete = () => {
          (keys.result || []).forEach((k, i) => (out[k] = vals.result[i]));
          res(out);
        };
        tx.onerror = () => res({});
      };
    });
  }
  async function campaignList() {
    try {
      return (await Store.campaigns()).map((c) => ({ id: c.id, name: c.name }));
    } catch (e) {
      return [{ id: 'main', name: 'Main campaign' }];
    }
  }
  async function backup() {
    if (S.p2p && S.p2p.role === 'guest') throw new Error('Only the person hosting the table can back it up.');
    const out = { type: 'tavern-table-backup', v: 1, created: Date.now(), campaigns: await campaignList(), tables: {} };
    if (S.server && S.conn) {
      const r = await S.conn.getJson('api/backup');
      out.campaigns = r.campaigns || out.campaigns;
      out.tables = r.tables || {};
      return out;
    }
    if (S.mode === 'remote' && Store.db && !S.p2p) {
      const read = async (col) => (await Store.db.collection(col).get()).docs.filter((d) => d.exists !== false).map((d) => [d.id, d.data()]);
      for (const c of out.campaigns) {
        const t = (out.tables[c.id] = {});
        const pre = c.id === 'main' ? '' : 'camp/' + c.id + '/';
        for (const col of CAMP_COLS) (await read(pre + col)).forEach(([id, d]) => (t[col + '/' + id] = d));
      }
      const t = (out.tables.main = out.tables.main || {});
      for (const col of GLOBAL_COLS) (await read(col)).forEach(([id, d]) => (t[col + '/' + id] = d));
      return out;
    }
    // this device's storage (solo, or hosting from the GitHub link)
    saveNow();
    for (const c of out.campaigns) {
      const sfx = campSuffix(c.id);
      out.tables[c.id] = Object.assign({}, LS.get('tt.local.v1' + sfx, {}) || {}, await idbAll('tt.local.maps' + sfx));
    }
    return out;
  }
  // the same as a file. A server sends it ready to save, so hours of music don't have to fit in this page's memory; here
  // it's put together from parts, because one text of everything could be longer than a browser allows.
  async function backupFile() {
    if (S.server && S.conn) return S.conn.getJson('api/backup', false, true);
    const b = await backup();
    const parts = [JSON.stringify(Object.assign({}, b, { tables: 0 })).replace(/0}$/, '{')];
    Object.keys(b.tables).forEach((cid, i) => {
      parts.push((i ? ',' : '') + JSON.stringify(cid) + ':{');
      Object.entries(b.tables[cid]).forEach(([p, d], j) => parts.push((j ? ',' : '') + JSON.stringify(p) + ':' + JSON.stringify(d)));
      parts.push('}');
    });
    parts.push('}}');
    return new Blob(parts, { type: 'application/json' });
  }
  async function restore(b) {
    if (!b || b.type !== 'tavern-table-backup' || !b.tables || typeof b.tables !== 'object') throw new Error('That file isn’t a Tavern Table backup.');
    if (S.p2p && S.p2p.role === 'guest') throw new Error('Only the person hosting the table can restore it.');
    const camps = (Array.isArray(b.campaigns) ? b.campaigns : []).filter((c) => c && CAMP_RE.test(c.id));
    const okPath = (p) => /^[a-z]{1,20}\/[A-Za-z0-9_~:@+-][A-Za-z0-9_.~:@+-]{0,119}$/.test(p);
    if (S.server && S.conn) {
      // shared hosting limits how much one request may carry, and music makes it big: send the backup in parts
      let part = {};
      let size = 0;
      const flush = async () => {
        await S.conn.post('api/restore', { campaigns: camps, tables: part });
        part = {};
        size = 0;
      };
      for (const cid of Object.keys(b.tables)) {
        for (const [p, d] of Object.entries(b.tables[cid] || {})) {
          const n = p.length + JSON.stringify(d === undefined ? null : d).length + 8;
          if (size && size + n > 1500000) await flush();
          (part[cid] = part[cid] || {})[p] = d;
          size += n;
        }
      }
      await flush();
      return true;
    }
    if (S.mode === 'remote' && Store.db && !S.p2p) {
      for (const cid of Object.keys(b.tables)) {
        if (!CAMP_RE.test(cid)) continue;
        const pre = cid === 'main' ? '' : 'camp/' + cid + '/';
        const docs = Object.entries(b.tables[cid] || {}).filter(([p, d]) => okPath(p) && isObj(d));
        for (let i = 0; i < docs.length; i += 20) await Promise.all(docs.slice(i, i + 20).map(([p, d]) => Store.db.doc((isGlobalPath(p) ? '' : pre) + p).set(d)));
      }
      for (const c of camps) if (c.id !== 'main' && !(b.tables.main || {})['campaigns/' + c.id]) await Store.db.doc('campaigns/' + c.id).set({ name: String(c.name || 'Campaign').slice(0, 60), created: Date.now() });
      return true;
    }
    saveNow();
    const reg = LS.get('tt.campaigns', []) || [];
    camps.forEach((c) => c.id !== 'main' && !reg.some((x) => x.id === c.id) && reg.push({ id: c.id, name: String(c.name || 'Campaign').slice(0, 60), created: Date.now() }));
    LS.set('tt.campaigns', reg);
    for (const cid of Object.keys(b.tables)) {
      if (!CAMP_RE.test(cid)) continue;
      const sfx = campSuffix(cid);
      const docs = Object.entries(b.tables[cid] || {}).filter(([p, d]) => okPath(p) && isObj(d));
      // global things (accounts, homebrew, pictures) always go with the main campaign
      const main = LS.get('tt.local.v1', {}) || {};
      const here = cid === 'main' ? main : LS.get('tt.local.v1' + sfx, {}) || {};
      const chunks = {};
      docs.forEach(([p, d]) => {
        if (p.startsWith('mapchunks/')) chunks[p] = d;
        else if (isGlobalPath(p)) main[p] = d;
        else here[p] = d;
      });
      try {
        localStorage.setItem('tt.local.v1', JSON.stringify(main));
        if (cid !== 'main') localStorage.setItem('tt.local.v1' + sfx, JSON.stringify(here));
      } catch (e) {
        throw new Error('This browser’s storage is full; the backup couldn’t be restored.');
      }
      if (Object.keys(chunks).length) await idbAll('tt.local.maps' + sfx, chunks);
    }
    // other open tabs would otherwise save their old copy over the restored one
    ['main'].concat(Object.keys(b.tables).filter((cid) => CAMP_RE.test(cid) && cid !== 'main')).forEach((cid) => {
      try {
        const ch = new BroadcastChannel('tt.local.db' + campSuffix(cid));
        ch.postMessage({ t: 'reload' });
        ch.close();
      } catch (e) { /* no channel */ }
    });
    return true;
  }

  /* --------------------------------------------- derived hero stats */
  // cached per hero object; a change to any homebrew feat starts a new cache
  let derivedCache = new WeakMap();
  // a feat by id: homebrew, or one from the SRD ("srd-grappler")
  function featDoc(id) {
    if (S.hb.has(id)) return S.hb.get(id);
    const f = /^srd-/.test(id) && Data.gear && Data.gear.feats.find((x) => 'srd-' + x.i === id);
    return f ? { id, kind: 'feat', name: f.n, desc: f.d, req: f.req.map(([a, n]) => Core.ABIL_NAME[a] + ' ' + n).join(', '), needs: f.req, effects: [], srd: true } : null;
  }
  const allFeats = () => (Data.gear ? Data.gear.feats.map((f) => featDoc('srd-' + f.i)) : []).concat([...S.hb.values()].filter((f) => (f.kind || 'feat') === 'feat')).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  function featsFor(ch) {
    if (!ch) return [];
    const out = [];
    const seen = new Set();
    const add = (f) => {
      if (f && !seen.has(f.id)) {
        seen.add(f.id);
        out.push(f);
      }
    };
    (Array.isArray(ch.feats) ? ch.feats : []).forEach((id) => {
      const f = featDoc(id);
      if (f && (f.kind || 'feat') === 'feat') add(f);
    });
    // a magic item counts while it's equipped, and attuned if it needs attunement
    (Array.isArray(ch.inv) ? ch.inv : []).forEach((it) => {
      const f = it && it.hb && S.hb.get(it.hb);
      if (f && f.kind === 'item' && it.eq && (!f.attune || it.at)) add(f);
      // a magic item from the SRD carries what it does with it
      if (it && !it.hb && Array.isArray(it.fx) && it.id && it.eq && (!it.ma || it.at)) {
        const g = Data.rules && it.g;
        add({ id: 'v' + it.id, kind: 'item', name: it.n || 'Item', effects: it.fx, weapon: g && Data.rules.weapons[g] ? g : '', armor: g && Data.rules.armor[g] ? g : '' });
      }
    });
    const level = Core.clamp(parseInt(ch.level, 10) || 1, 1, 20);
    const fromSource = (f, kind, lvl, cl) => {
      if (!f || f.kind !== kind) return;
      (Array.isArray(f.features) ? f.features : []).slice(0, 60).forEach((ft, k) => {
        // a feature counts when it does something: effects, or a way to use it (action, cost, roll)
        if (!ft || Core.clamp(Number(ft.lvl) || 1, 1, 20) > lvl || !((Array.isArray(ft.effects) && ft.effects.length) || ft.act)) return;
        const o = { id: f.id + 'f' + k, kind: 'feature', name: ft.name || 'Feature', desc: ft.desc || '', act: ft.act, costRes: ft.costRes, costN: ft.costN, roll: ft.roll, heal: ft.heal, save: ft.save, saveOn: ft.saveOn, dc: ft.dc, dcAb: ft.dcAb, note: ft.note, effects: Array.isArray(ft.effects) ? ft.effects : [] };
        if (cl) o.cl = cl;
        add(o);
      });
    };
    const hbOf = (ref) => (/^hb-/.test(ref || '') ? S.hb.get(String(ref).slice(3)) : null);
    const parts = Data.rules ? Core.classParts(ch, Data.rules) : [{ key: ch.cls, level, subclass: ch.subclass }];
    parts.forEach((p) => {
      fromSource(hbOf(p.key), 'class', p.level, p.key);
      fromSource(hbOf(p.subclass), 'subclass', p.level, p.key);
    });
    fromSource(hbOf(ch.race), 'race', level);
    fromSource(hbOf(ch.subrace), 'race', level);
    fromSource(hbOf(ch.background), 'background', level);
    return out;
  }
  // Heroes that use someone's private entries (vis "me"): the device that can see the entries saves the
  // finished numbers in the hero (ch.snap); devices that can't see them show those numbers.
  const SNAP_V = 3;
  // every homebrew entry a hero's numbers depend on, as "hb-<id>"
  function hbRefs(ch) {
    const multi = (Array.isArray(ch.multi) ? ch.multi : []).filter(Boolean);
    const out = [ch.cls, ch.subclass, ch.race, ch.subrace, ch.background].concat(...multi.map((m) => [m.cls, m.subclass])).filter((x) => typeof x === 'string' && /^hb-/.test(x));
    (Array.isArray(ch.feats) ? ch.feats : []).forEach((id) => /^srd-/.test(id) || out.push('hb-' + id));
    (Array.isArray(ch.inv) ? ch.inv : []).forEach((it) => it && it.hb && it.eq && out.push('hb-' + it.hb));
    return [...new Set(out)];
  }
  // the ids of all the homebrew a hero has, things in the bag too
  const hbOf = (ch) => [...new Set(hbRefs(ch).map((r) => r.slice(3)).concat((Array.isArray(ch.inv) ? ch.inv : []).map((it) => it && it.hb).filter((x) => typeof x === 'string')))];
  const missingHb = (ch) => hbRefs(ch).filter((r) => !S.hb.has(r.slice(3)));
  function readSnap(ch) {
    if (typeof ch.snap !== 'string' || !ch.snap) return null;
    try {
      const s = JSON.parse(ch.snap);
      return isObj(s) && isObj(s.d) && Array.isArray(s.priv) ? s : null;
    } catch (e) {
      return null;
    }
  }
  function snapFor(ch, gone) {
    const s = readSnap(ch);
    if (!s || s.by === S.me.pk || !gone.some((r) => s.priv.includes(r))) return null;
    // without the class nothing here could be right, so even older numbers are better; for a feat or an item,
    // numbers from before the hero last changed are not
    return gone.some(isClassRef(ch)) || s.k === Core.buildKey(ch) ? s : null;
  }
  // can this device open the hero in the builder? A class it can't see would be replaced by another one.
  // null = yes; { known } = no, and known says whether it's certain that the class is someone's private entry
  // is this reference one of the hero's classes or subclasses?
  const isClassRef = (ch) => (r) => r === ch.cls || r === ch.subclass || (Array.isArray(ch.multi) ? ch.multi : []).some((m) => m && (m.cls === r || m.subclass === r));
  function hiddenClass(ch) {
    const gone = missingHb(ch).filter(isClassRef(ch));
    if (!gone.length) return null;
    const s = readSnap(ch);
    const known = !!s && s.by !== S.me.pk && gone.some((r) => s.priv.includes(r));
    return { known, by: known ? s.by : null };
  }
  let snapT = 0;
  function snapSoon() {
    clearTimeout(snapT);
    snapT = setTimeout(writeSnaps, 400);
  }
  function writeSnaps() {
    if (!S.loaded || !loadedSet.has('hb') || !Data.rules || !Data.features || S.readOnly || !S.me.pk) return;
    S.chars.forEach((ch) => {
      if (!S.dm && ch.owner !== S.me.pk) return;
      const refs = hbRefs(ch);
      const priv = refs.filter((r) => (S.hb.get(r.slice(3)) || {}).vis === 'me');
      const old = readSnap(ch);
      const own = !!old && old.by === S.me.pk;
      const clsGone = refs.filter(isClassRef(ch)).some((r) => !S.hb.has(r.slice(3)));
      // nothing private any more (or the entry was deleted): drop the numbers this person saved
      if (!priv.length || clsGone) {
        if (own) W.upd('chars/' + ch.id, { snap: '' });
        return;
      }
      if (!own && missingHb(ch).length) return; // someone else's private entries too: this device can't work it out
      const k = Core.buildKey(ch);
      const h = Core.hashText(SNAP_V + Core.stableJson(refs.map((r) => {
        const f = S.hb.get(r.slice(3));
        return f ? [r, f.updated, f.kind, f.vis, f.name, f.effects, f.features, f.casting, f.table, f.weaponDef, f.armorDef] : [r];
      })));
      if (own && old.k === k && old.h === h) return;
      const d = derived(ch);
      if (!d) return;
      W.upd('chars/' + ch.id, { snap: JSON.stringify({ v: SNAP_V, by: S.me.pk, k, h, priv, d: Core.snapDerived(d, (id) => (Data.features[id] || {}).n || '') }) });
    });
  }
  ['chars', 'homebrew', 'data', 'loaded', 'me'].forEach((e) => on(e, snapSoon));
  function derived(ch) {
    if (!ch || !Data.rules) return null;
    let d = derivedCache.get(ch);
    if (!d) {
      try {
        d = Core.derive(ch, Data.rules, featsFor(ch));
        const gone = missingHb(ch);
        if (gone.length) {
          const snap = snapFor(ch, gone);
          if (snap) d = Object.assign(Core.applySnap(d, snap.d), { snapBy: snap.by });
          else if (gone.includes(ch.cls)) d.noClass = true;
        }
      } catch (e) {
        console.error('derive', e);
        return null;
      }
      derivedCache.set(ch, d);
    }
    return d;
  }
  function heroHp(ch) {
    const d = derived(ch);
    if (!d) return { hp: null, max: null, tmp: 0 };
    const hp = ch.hp == null ? d.hpMax : Math.min(ch.hp, d.hpMax);
    return { hp, max: d.hpMax, tmp: ch.tmp || 0 };
  }

  return {
    S, WATCH, allDocs, on, emit, uid, now, LS, W, Act, Data, hbIn, libStatus, libShareable, loadData, fetchMap, activeScene, setView, boot, clone, deepMerge, colorFor, PALETTE,
    storeBlob, dropBlob, preparePicture, blobToBase64, canvasBlob, loadImage, sleep, sizeOf,
    derived, heroHp, featsFor, featDoc, allFeats, missingHb, hiddenClass,
    pushPresence,
    presence: () => myPresence,
    saving: (path) => !!(Q.get(path) || {}).busy, // is a change to this document still on its way?
    relayPending: () => relay.ops.length + relay.wait.length,
    setNick(n) {
      S.me.nick = n;
      LS.set('tt.nick', n);
      saveToAccount({ name: n.slice(0, 40) || undefined });
      pushPresence({ nm: n.slice(0, 40) });
      emit('me');
    },
    setColor(c) {
      S.me.color = c;
      LS.set('tt.color', c);
      saveToAccount({ color: c });
      pushPresence({ col: c });
      emit('me');
    },
    hbOf,
    // campaigns: kept on this device (solo / hosting), on the self-hosted server, or in the shared claude.ai db.
    // What each is about is in campaigns/<id>, which every page hears live; this is the list of the ones that exist.
    async campaigns() {
      if (S.p2p && S.p2p.role === 'guest') return [campOf({ id: S.camp, name: Store.campaignName() })];
      let list = [];
      try {
        if (S.server && S.conn) {
          const known = lastServer();
          try {
            list = (await S.conn.getJson('api/campaigns')).campaigns || [];
            if (known) LS.set('tt.srv', Object.assign(known, { camps: list }));
          } catch (e) {
            // no internet: the ones this device kept something of can still be opened
            const here = await Kept.tables();
            list = ((known && known.camps) || []).filter((c) => c && here.includes(serverTable(S.authUser, c.id)));
          }
        } else if (S.mode === 'remote' && Store.db) {
          list = [...S.camps.values()];
          if (!list.length) list = (await Store.db.collection('campaigns').get()).docs.filter((d) => d.exists !== false).map((d) => Object.assign({ id: d.id }, d.data()));
        } else list = LS.get('tt.campaigns', []);
      } catch (e) {
        list = [];
      }
      list = (Array.isArray(list) ? list : []).filter((c) => c && CAMP_RE.test(c.id)).map(campOf).sort((a, b) => a.created - b.created);
      const main = list.find((c) => c.id === 'main') || campOf({ id: 'main' });
      list = [main].concat(list.filter((c) => c !== main));
      const cur = list.find((c) => c.id === S.camp);
      if (cur) S.campName = cur.name;
      return list;
    },
    // who plays in the other campaigns, their dates and when something last happened: { <id>: { heroes, dates, last } }
    async campaignSums() {
      if (S.p2p && S.p2p.role === 'guest') return {};
      if (S.server && S.conn) {
        if (S.cold) return {};
        const r = await S.conn.getJson('api/campaigns?sum=1');
        S.invite = typeof r.invite === 'string' ? r.invite : '';
        return r.sums || {};
      }
      const out = {};
      const ids = (await Store.campaigns()).map((c) => c.id).filter((id) => id !== S.camp);
      if (S.mode === 'remote' && Store.db && !S.p2p) {
        await Promise.all(ids.map(async (id) => {
          const pre = id === 'main' ? '' : 'camp/' + id + '/';
          const read = (q, col) => q.get().then((s) => s.docs.filter((d) => d.exists !== false).map((d) => [col + '/' + d.id, d.data()]));
          const parts = await Promise.all([read(Store.db.collection(pre + 'chars'), 'chars'), read(Store.db.collection(pre + 'dates'), 'dates'), read(Store.db.collection(pre + 'log').orderBy('ts', 'desc').limit(1), 'log')]).catch(() => []);
          out[id] = sumOf([].concat(...parts));
        }));
      } else ids.forEach((id) => (out[id] = sumOf(Object.entries(LS.get('tt.local.v1' + campSuffix(id), {}) || {}))));
      return out;
    },
    // the same for the open one, as it is right now
    campaignSumHere: () => sumOf([].concat(...[['chars', S.chars], ['dates', S.dates]].map(([c, m]) => [...m.values()].map((d) => [c + '/' + d.id, d]))).concat(S.log.map((d) => ['log/' + d.id, d]))),
    // while a friend's online table is open: the campaigns kept on this device, if there is anything in them
    deviceCampaigns() {
      if (!S.p2p || S.p2p.role !== 'guest') return [];
      const main = LS.get('tt.local.v1', {}) || {};
      const reg = (LS.get('tt.campaigns', []) || []).filter((c) => c && CAMP_RE.test(c.id));
      return (reg.some((c) => c.id === 'main') ? reg : [{ id: 'main', name: 'Main campaign' }].concat(reg)).map((c) => {
        const docs = c.id === 'main' ? main : LS.get('tt.local.v1' + campSuffix(c.id), {}) || {};
        const d = main['campaigns/' + c.id] || {};
        const text = (v, max) => String(v || '').slice(0, max);
        return Object.assign({ id: c.id, name: text(d.name || c.name || 'Campaign', 60), created: Number(d.created || c.created) || 0, desc: text(d.desc, 2000), pic: text(d.pic, 61000), dm: [], arch: Number(d.arch) || 0 },
          { sum: sumOf(Object.entries(docs)), used: c.id !== 'main' || Object.keys(docs).some((k) => /^(chars|scenes|encounters|journal)\//.test(k)) });
      }).filter((c) => c.used);
    },
    campOf, // one of that list, with whatever changed since
    campaignInfo: (id) => campOf({ id: id || S.camp, name: !id || id === S.camp ? S.game.cname || S.campName : '' }),
    tableDm, visiting,
    // someone's hero, as it is in another campaign
    async heroIn(cid, id) {
      const p = 'chars/' + id;
      if (cid === S.camp) return S.chars.get(id) || null;
      if (S.server && S.conn) return ((await S.conn.getJson('api/doc?p=' + encodeURIComponent(p), false, false, cid)) || {}).d || null;
      if (S.mode === 'remote' && Store.db && !S.p2p) {
        const s = await Store.db.doc((cid === 'main' ? '' : 'camp/' + cid + '/') + p).get();
        return s.exists ? s.data() : null;
      }
      return (LS.get('tt.local.v1' + campSuffix(cid), {}) || {})[p] || null;
    },
    // info: { name, desc, pic }. Whoever starts a campaign runs it.
    async createCampaign(info) {
      const name = String((info && info.name) || '').trim().slice(0, 60);
      if (!name) return null;
      const doc = { name, desc: String(info.desc || '').trim().slice(0, 2000), pic: String(info.pic || ''), by: S.me.pk, dm: [S.me.pk], created: Date.now() };
      if (S.server && S.conn) return (await S.conn.post('api/campaigns', doc)).id;
      const id = 'c' + uid('').slice(-10).toLowerCase();
      if ((await W.set('campaigns/' + id, doc)) === false) throw new Error('not saved');
      if (S.mode === 'remote' && !S.p2p) return id;
      LS.set('tt.campaigns', (LS.get('tt.campaigns', []) || []).concat([{ id, name, created: doc.created }]));
      return id;
    },
    async renameCampaign(id, name) {
      name = String(name || '').trim().slice(0, 60);
      if (!name) return;
      if (S.server && S.conn) await S.conn.post('api/campaigns', { id, name });
      else {
        const c = S.camps.get(id);
        if ((await (c ? W.upd('campaigns/' + id, { name }) : W.set('campaigns/' + id, { name, created: Date.now() }))) === false) throw new Error('not saved');
        if (S.mode !== 'remote' || S.p2p) {
          const list = LS.get('tt.campaigns', []) || [];
          const old = list.find((x) => x && x.id === id);
          if (old) old.name = name;
          else list.push({ id, name, created: Date.now() });
          LS.set('tt.campaigns', list);
        }
      }
      if (id === S.camp) {
        S.campName = name;
        if (S.dm && S.canWrite && S.game.cname !== name) setGame({ cname: name }); // so everyone at the table sees it
        emit('me');
      }
    },
    // what it's about: desc, pic, dm (who runs it), arch (put away)
    async saveCampaign(id, patch) {
      const ok = await (S.camps.has(id) ? W.upd('campaigns/' + id, patch) : W.set('campaigns/' + id, S.server ? patch : Object.assign({ name: campOf({ id, name: id === S.camp ? S.campName : '' }).name, created: Date.now() }, patch)));
      if (ok === false) throw new Error('not saved');
    },
    async deleteCampaign(id) {
      if (id === 'main' || !CAMP_RE.test(id)) return;
      const open = id === S.camp;
      if (open) campLeft = true; // no "it was deleted" to the one who does it
      LS.set('tt.enc:' + id, null);
      try {
        if (S.server && S.conn) await S.conn.post('api/campaigns', { id, del: 1 });
        else if (S.mode === 'remote' && Store.db && !S.p2p) {
          for (const col of CAMP_COLS) {
            const docs = (await Store.db.collection('camp/' + id + '/' + col).get()).docs;
            for (let i = 0; i < docs.length; i += 20) await Promise.all(docs.slice(i, i + 20).map((d) => Store.db.doc('camp/' + id + '/' + col + '/' + d.id).delete()));
          }
          await W.del('campaigns/' + id);
        } else if (open) LS.set('tt.campdel', id); // while it's open its page would write it again: it goes when the next one opens
        else {
          await W.del('campaigns/' + id);
          dropHere(id);
          // another tab that has it open moves on
          const bc = new BroadcastChannel('tt.local.db' + campSuffix(id));
          bc.postMessage({ t: 'reload' });
          bc.close();
        }
      } catch (e) {
        campLeft = false;
        throw e;
      }
      if (open) Store.switchCampaign('main');
    },
    // online tables of friends (this device remembers the links)
    joinedTables,
    forgetTable: (code) => LS.set('tt.joined', joinedTables().filter((x) => x.code !== code)),
    openTable(code, q) {
      LS.set('tt.lastJoin', { code, q: q || '' });
      location.href = location.pathname + (/^\?[^#]*$/.test(q || '') ? q : '') + '#join=' + code;
      setTimeout(() => location.reload(), 50);
    },
    // this person is in the open campaign (it's in their own list from now on), or leaves it
    enterCampaign(on) {
      const a = S.me.acct && S.accounts.get(S.me.acct);
      if (!a || S.readOnly || !S.loaded) return;
      const had = isObj(a.playing) ? a.playing[S.camp] : undefined;
      if (on ? had == null : had !== null) saveToAccount({ playing: { [S.camp]: on ? S.myChar || '' : null } });
    },
    switchCampaign(id) {
      if (!CAMP_RE.test(id)) return;
      LS.set('tt.campaign', id);
      const u = new URL(location.href);
      u.searchParams.delete('c');
      u.hash = '';
      LS.set('tt.lastJoin', null); // from a friend's online table to one of your own
      location.href = u.toString();
      setTimeout(() => location.reload(), 50);
    },
    campaignName: () => (S.camps.get(S.camp) || {}).name || S.game.cname || S.campName || (S.camp === 'main' ? 'Main campaign' : 'Campaign'),
    // online play (GitHub Pages and other plain hosting): start or stop hosting this table
    startHosting() {
      LS.set('tt.hosting', true);
      location.reload();
    },
    stopHosting() {
      LS.set('tt.hosting', false);
      location.reload();
    },
    // accounts
    createAccount, signIn, signOut, resetPin, adminResetPassword, adminSetDm, accountName: (id) => ((S.accounts.get(id) || {}).name || ''),
    monImg: (id) => {
      const a = id && S.art.get(id);
      if (a && a.img) return a.img;
      const m = id && Data.monstersById && Data.monstersById.get(id);
      return (m && m.img) || null;
    },
    // for lists and stat blocks: that picture, or the ready-made one its name gets
    monPic: (m) => (m && ((S.art.get(m.i) || {}).img || m.img || Pics.auto(m.n))) || null,
    backup, backupFile, restore,
    keptAt: () => (S.cold ? S.cold.at : Kept.at()),
    async leaveOnline() {
      LS.set('tt.lastJoin', null);
      await Kept.wipe();
      location.hash = '';
      location.reload();
    },
    // The one link to send: an online table's own (it keeps ?broker=… so friends use the same lobby as the host), or at a
    // server the address with this campaign in it. With accounts it also says "invited", so making an account comes first.
    inviteLink: () => (S.p2p ? location.origin + location.pathname + location.search + '#join=' + S.p2p.code
      : S.server ? location.origin + location.pathname + '?c=' + S.camp + (S.accountsMode ? '#invite' + (S.invite ? '=' + encodeURIComponent(S.invite) : '') : '') : ''),
    setRole(dm) {
      if (S.accountsMode || visiting()) return; // the table owner and the campaign decide who is a DM
      S.dm = !!dm;
      LS.set('tt.role', dm ? 'dm' : 'player');
      saveToAccount({ dm: dm ? 1 : 0 });
      // a campaign that names who runs it hears it too
      const dms = campDms();
      if (dms.length && !S.readOnly && !!dm !== dms.includes(S.me.pk)) W.upd('campaigns/' + S.camp, { dm: dm ? dms.concat([S.me.pk]) : dms.filter((x) => x !== S.me.pk) });
      pushPresence({ dm: dm ? 1 : 0 });
      emit('me');
    },
    setMyChar(id) {
      S.myChar = id;
      LS.set('tt.char', id);
      saveToAccount({ playing: { [S.camp]: id || '' } });
      pushPresence({ ch: id });
      emit('me');
    },
    db: null,
  };
})();
