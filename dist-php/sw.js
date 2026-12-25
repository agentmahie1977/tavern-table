/* Tavern Table's helper in the browser (a service worker). It keeps the page, the rules and pictures that come with
   it, and its fonts on this device, so the table opens at once and also without internet.
   The table's own data (api/…) never passes through here: store.js keeps what this person may read offline, and
   removes it when they sign out.
   No version is written in this file: the page carries two stamps, its own and that of its data/ and vendor/ files. */
'use strict';
const PAGES = 'tt-page';
const FILES = 'tt-files';
const BASE = new URL('./', self.location.href);
const STAMP = /<meta name="tt-build" content="([0-9a-f]{6,40}) ([0-9a-f]{6,40})"/;

const here = (u) => (u.origin === BASE.origin && u.pathname.startsWith(BASE.pathname) ? u.pathname.slice(BASE.pathname.length) : null);
const isPage = (u) => here(u) === '' || here(u) === 'index.html';
const isFile = (u) => /^(data|vendor)\/[\w.-]+\.(json|js)$/.test(here(u) || '') && /^[0-9a-f]{6,40}$/.test(u.searchParams.get('v') || '');
const isFont = (u) => u.protocol === 'https:' && /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
// a hotel's sign-in page answers "200, fine" to everything: only what says it is the right kind of file is kept
const good = (r, u) => r.ok && (/\.json$/.test(u.pathname) ? /json/ : /javascript/).test(r.headers.get('content-type') || '');

/* ------------------------------------------------------------- the page */
async function newestPage() {
  const r = await fetch(BASE.href, { cache: 'no-cache' });
  if (!r.ok) return;
  const text = await r.text();
  const m = STAMP.exec(text.slice(0, 6000));
  if (!m) return; // not our page: that sign-in page again, or the host's own error page
  if ((await pageHere()) === m[1]) return;
  await moveFiles(m[2]); // without internet the new page is no use without its own rules, so those come first
  const h = new Headers(r.headers);
  ['content-encoding', 'content-length', 'transfer-encoding'].forEach((k) => h.delete(k));
  h.set('content-type', 'text/html; charset=utf-8');
  h.set('x-tt-build', m[1]);
  await (await caches.open(PAGES)).put(BASE.href, new Response(text, { headers: h }));
}
async function pageHere() {
  const r = await (await caches.open(PAGES)).match(BASE.href);
  return r ? r.headers.get('x-tt-build') : null;
}
// one look at the server at a time: every visit starts one, and what the page asks right after that is answered by it
let looking = null;
let busy = false;
let lookedAt = 0;
function look(visit) {
  if (!busy && (visit || Date.now() - lookedAt > 15000)) {
    busy = true;
    lookedAt = Date.now();
    looking = newestPage().catch(() => {}).then(() => (busy = false));
  }
  return looking;
}
async function openPage(e) {
  const have = await (await caches.open(PAGES)).match(BASE.href);
  e.waitUntil(look(true));
  return have || fetch(e.request);
}

/* ------------------------------------------- data/, vendor/ and the fonts */
async function openFile(e, u) {
  const c = await caches.open(FILES);
  const have = await c.match(u.href);
  if (have) return have;
  const r = await fetch(u.href);
  if (good(r, u)) e.waitUntil(c.put(u.href, r.clone()).catch(() => {}));
  return r;
}
async function openFont(e, u) {
  const c = await caches.open(FILES);
  const have = await c.match(u.href);
  if (have) return have;
  const r = await fetch(u.href, { mode: 'cors', credentials: 'omit' });
  if (r.ok) e.waitUntil(c.put(u.href, r.clone()).catch(() => {}));
  return r;
}
// the same files, in the version a new page asks for
async function moveFiles(v) {
  const c = await caches.open(FILES);
  const names = new Set((await c.keys()).map((q) => new URL(q.url)).filter(isFile).map((u) => u.origin + u.pathname));
  for (const n of names) {
    const u = new URL(n + '?v=' + v);
    if (await c.match(u.href)) continue;
    const r = await fetch(u.href);
    if (good(r, u)) await c.put(u.href, r);
    else if (r.status !== 404 && r.status !== 410) throw new Error('not all of the new version is there yet');
  }
}
// the page is open and quiet: have everything it may need, and drop what older versions left
async function keep(files, v) {
  const c = await caches.open(FILES);
  for (const f of files) {
    const u = new URL(f, BASE);
    if (!isFile(u) || (await c.match(u.href))) continue;
    try {
      const r = await fetch(u.href); // most of these are still in the browser's own cache
      if (good(r, u)) await c.put(u.href, r);
    } catch (e) {
      return; // no connection: next time
    }
  }
  for (const q of await c.keys()) {
    const u = new URL(q.url);
    if (isFile(u) && u.searchParams.get('v') !== v) await c.delete(q);
  }
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(look(true));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const q = e.request;
  if (q.method !== 'GET') return;
  const u = new URL(q.url);
  if (q.mode === 'navigate') {
    if (isPage(u)) e.respondWith(openPage(e));
  } else if (isFile(u)) e.respondWith(openFile(e, u));
  else if (isFont(u)) e.respondWith(openFont(e, u));
});
self.addEventListener('message', (e) => {
  const m = e.data || {};
  // the page asks which version is here now; app.js decides what to do with the answer
  if (m.t === 'hi') e.waitUntil(Promise.resolve(look()).then(pageHere).then((build) => e.source && e.source.postMessage({ t: 'page', build })));
  else if (m.t === 'keep' && Array.isArray(m.files)) e.waitUntil(keep(m.files, String(m.v)));
});
