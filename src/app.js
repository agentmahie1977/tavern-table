/* ===================================================================
   app.js — the table as an app: its own icon on the home screen, a
   service worker that opens it at once and without internet (app/sw.js),
   new versions, and the note that shows while the table can't be reached.
   Not on claude.ai, and only over https (or on this computer itself).
   =================================================================== */
const App = (() => {
  'use strict';
  const { S, LS } = Store;
  const K = UI.kit;
  const { html, setHTML, icon, toast, Sheet } = K;

  const [BUILD, FILES_V] = String((document.querySelector('meta[name="tt-build"]') || {}).content || '').split(' ');
  const FILES = ['rules', 'features', 'gear', 'spells', 'compendium', 'monsters', 'pictures', 'scenery'];
  const UA = navigator.userAgent;
  const IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const PHONE = IOS || /Android/.test(UA);
  const MAC = !IOS && /Macintosh/.test(UA) && /Version\/(1[7-9]|[2-9]\d)[.\d]* Safari\//.test(UA);
  const IN_APP = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  // automated browsers keep nothing, unless the address has ?app (tools/check_app.js)
  const TESTING = navigator.webdriver && !/[?&]app\b/.test(location.search);
  const can = !!FILES_V && window.isSecureContext && 'serviceWorker' in navigator && !K.inClaude() && !Store.WATCH && !TESTING;

  let ask = null; // the browser's own "install" question, kept until someone presses the button
  let fresh = false; // a newer version is on this device, and opens with the next reload
  let touched = false; // someone has done something on this page
  let lastHi = 0;

  /* ------------------------------------------------------ new versions */
  const seen = (() => {
    try {
      return JSON.parse(sessionStorage.getItem('tt.builds') || '[]');
    } catch (e) {
      return null; // can't remember anything: then never reload by itself
    }
  })();
  function hi() {
    const c = navigator.serviceWorker.controller;
    if (!c) return;
    lastHi = Date.now();
    c.postMessage({ t: 'hi' });
  }
  function button(text, label, fn, ms) {
    const node = document.createElement('div');
    node.style.display = 'contents';
    setHTML(node, html`<div class="t-main">${text}</div><button type="button" class="btn btn-sm btn-primary">${label}</button>`);
    node.querySelector('button').addEventListener('click', fn);
    toast('', null, { node, ms });
  }
  function onPage(build) {
    if (!build || build === BUILD || !seen || seen.includes(build)) return;
    // each version reloads the page once at most, whatever the servers in between answer
    seen.push(build);
    try {
      sessionStorage.setItem('tt.builds', JSON.stringify(seen.slice(-20)));
    } catch (e) {
      return;
    }
    if (!touched && performance.now() < 20000) return location.reload();
    fresh = true;
    Store.emit('app');
    button('There’s a new version of Tavern Table.', 'Reload', () => location.reload(), 20000);
  }
  function register() {
    const sw = navigator.serviceWorker;
    sw.addEventListener('message', (e) => e.data && e.data.t === 'page' && onPage(e.data.build));
    hi(); // opened from what this device kept: is there something newer?
    const keep = () => sw.ready.then((r) => {
      const less = navigator.connection && navigator.connection.saveData;
      const files = (less ? FILES.slice(0, 4) : FILES).map((n) => `data/${n}.json?v=${FILES_V}`);
      const program = document.querySelector('script[src^="app/tavern.js?v="]');
      if (program) files.unshift(program.getAttribute('src'));
      const letters = document.querySelector('link[rel="preload"][as="font"]');
      if (letters) ['text', 'title'].forEach((n) => files.unshift(letters.getAttribute('href').replace('text', n)));
      if (S.p2p) files.push('vendor/peerjs.min.js?v=' + FILES_V);
      if (r.active) r.active.postMessage({ t: 'keep', v: FILES_V, files });
    });
    // first the table itself; everything else can wait until it's quiet
    const go = () => sw.register('sw.js', { updateViaCache: 'none' }).then(() => setTimeout(keep, 5000)).catch(() => {});
    if (S.loaded) go();
    else {
      const off = Store.on('loaded', () => {
        off();
        setTimeout(go, 1000);
      });
    }
    document.addEventListener('visibilitychange', () => !document.hidden && Date.now() - lastHi > 30 * 60000 && hi());
    if (IN_APP && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  /* ------------------------------------------------- "put it on your phone" */
  function how() {
    if (IN_APP) return '';
    if (ask) return 'ask';
    return IOS ? 'ios' : PHONE ? 'menu' : MAC ? 'mac' : '';
  }
  const again = () => (S.accountsMode || S.p2p ? html`<li>Open it from there. The first time, sign in once more.</li>` : html`<li>Open it from there.</li>`);
  function card() {
    return html`${fresh ? html`<div class="card"><div class="card-title"><h3>New version</h3></div><p class="prose">There’s a newer Tavern Table. It opens when you reload.</p><div class="btn-row"><button type="button" class="btn btn-primary" data-act="app-reload">Reload</button></div></div>` : ''}${putIt()}`;
  }
  function putIt() {
    const h = can ? how() : '';
    if (!h) return '';
    const at = Store.keptAt();
    return html`<div class="card"><div class="card-title"><h3>${PHONE ? 'Put it on your phone' : 'Put it on this computer'}</h3></div>
      <p class="prose">Tavern Table gets its own icon and opens like any other app. It starts faster, and you can read your heroes without internet.</p>
      ${h === 'ask' ? html`<div class="btn-row"><button type="button" class="btn btn-primary" data-act="app-install">${icon('plus')} Install</button></div>`
        : h === 'ios' ? html`<ol class="app-steps"><li>Tap <b>Share</b>, the square with an arrow. In newer iPhones it’s under the <b>•••</b> button.</li><li>Tap <b>Add to Home Screen</b>.</li>${again()}</ol>`
          : h === 'mac' ? html`<p class="prose">In Safari’s <b>File</b> menu, choose <b>Add to Dock</b>.</p>`
            : html`<ol class="app-steps"><li>Open your browser’s menu (<b>⋮</b>).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li></ol>`}
      ${at ? html`<p class="hint">Saved here to read without internet: ${when(at)}. Signing out removes it.</p>` : ''}</div>`;
  }
  function act(a) {
    if (a === 'app-reload') location.reload();
    else if (a === 'app-install' && ask) {
      const q = ask;
      ask = null;
      q.prompt();
      q.userChoice.then((r) => r && r.outcome === 'accepted' && toast('Done. Look for the red tavern sign on your home screen.')).catch(() => {}).then(() => Store.emit('app'));
    } else return false;
    return true;
  }
  const open = () => Sheet.open({ title: 'The app', live: ['app', 'kept'], render: () => putIt() || html`<p class="prose">Tavern Table is on this device already.</p>`, act });
  // once, on a phone, to someone who came back: a word that this exists
  function tip() {
    if (!PHONE || LS.get('tt.appTip', 0) || (LS.get('tt.visits', 0) || 0) < 2 || !/^(ask|ios)$/.test(how()) || Sheet.cur || document.hidden) return;
    LS.set('tt.appTip', 1);
    button('Want Tavern Table on your home screen, like an app?', 'Show me', open, 12000);
  }

  /* ------------------------------------------- when the table can't be reached */
  function when(at) {
    const d = new Date(at);
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ago = Math.round((day(new Date()) - day(d)) / 864e5);
    return `${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : Dates.longDay(at)} at ${Dates.clock(at)}`;
  }
  const closed = () => !!(S.p2p && S.p2p.trouble === 'peer-unavailable');
  // a slow connection gets some time before it's called none
  const slow = () => !S.offline || (navigator.onLine !== false && !closed() && Date.now() - S.cold.since < 9000);
  const coldPill = () => (slow() ? 'Connecting…' : closed() ? 'Table closed' : 'Offline');
  function note() {
    const el = document.getElementById('coldNote');
    const why = !S.cold ? '' : slow() ? 'Still connecting.' : closed() ? 'The DM’s table isn’t open.' : 'No connection.';
    const t = why && `${why} This is how it was ${when(S.cold.at)}. You can read everything and roll dice.`;
    if (el.textContent !== t) el.textContent = t;
    if (el.hidden !== !t) {
      el.hidden = !t;
      Board.refresh();
      if (t) setTimeout(() => S.cold && Store.emit('me'), 9100); // by then it's known
    }
  }

  function init() {
    Store.on('me', note);
    Store.on('warm', (away) => away > 9000 && toast('You’re back at the table.'));
    if (!can) return;
    // an iPhone opens the address the manifest gives, which has no invite link in it. Without a manifest it takes this page's own.
    const m = IOS && /[#&]join=/.test(location.hash) && document.querySelector('link[rel="manifest"]');
    if (m) m.remove();
    ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => (touched = true), { capture: true, once: true, passive: true }));
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // our own button asks, when someone wants it
      ask = e;
      Store.emit('app');
    });
    addEventListener('appinstalled', () => {
      ask = null;
      Store.emit('app');
    });
    LS.set('tt.visits', Math.min(9, (LS.get('tt.visits', 0) || 0) + 1));
    register();
    if (PHONE && !IN_APP) setTimeout(() => S.loaded && !S.cold && tip(), 20000);
  }
  return { init, card, act, open, coldPill, when };
})();
window.App = App;
