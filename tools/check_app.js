#!/usr/bin/env node
/* Browser check of the table as an app: it opens without its server and shows what this device kept, comes back by itself,
   takes new versions, and keeps nothing after signing out.
     node tools/check_app.js          a server.js --accounts server, then the plain website (docs/)
     node tools/check_app.js --php    the shared-hosting version (dist-php/, so run tools/build.py first)
   Needs Playwright for Node; CHROMIUM_PATH / CHROMIUM_ARGS as in the other checks. */
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PHP = process.argv.includes('--php');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const results = [];
const step = async (name, fn) => {
  try {
    const v = await fn();
    results.push(['ok', name, v === undefined ? '' : JSON.stringify(v).slice(0, 160)]);
  } catch (e) {
    results.push(['FAIL', name, String(e.message || e).split('\n')[0].slice(0, 220)]);
  }
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});
const copy = (from, to) => fs.cpSync(path.join(ROOT, from), to, { recursive: true });

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-app-'));
  const SITE = path.join(TMP, 'site');
  const PORT = await freePort();
  const URL0 = `http://localhost:${PORT}/`;
  if (PHP) copy('dist-php', SITE);
  else ['server.js', 'index.html', 'data', 'app'].forEach((n) => copy(n, path.join(SITE, n)));
  let srv = null;
  async function start() {
    if (PHP) {
      const conf = path.join(TMP, 'config.php');
      fs.writeFileSync(conf, `<?php return array('accounts' => true, 'data_dir' => ${JSON.stringify(path.join(TMP, 'db'))}, 'poll_fast' => 300, 'poll_slow' => 600);`);
      srv = spawn('php', ['-S', '127.0.0.1:' + PORT, '-t', SITE, path.join(ROOT, 'php', 'router.php')], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '6' }) });
      srv.stderr.on('data', (d) => /PHP (Fatal|Warning|Notice|Parse)/.test(String(d)) && process.stderr.write('php: ' + d));
    } else {
      srv = spawn(process.execPath, [path.join(SITE, 'server.js'), '--accounts', '--port', String(PORT), '--data', path.join(TMP, 'db')], { stdio: ['ignore', 'pipe', 'pipe'] });
      srv.stderr.on('data', (d) => process.stderr.write('server: ' + d));
    }
    for (let i = 0; i < 60; i++) {
      await wait(100);
      if (await fetch(URL0 + 'api/hello').then((r) => r.ok, () => false)) return;
    }
    throw new Error('the server didn’t start');
  }
  async function stop() {
    const s = srv;
    srv = null;
    if (!s) return;
    const gone = new Promise((r) => s.once('exit', r));
    s.kill('SIGKILL');
    await gone;
    if (PHP) await wait(300); // its workers go with it
  }
  await start();

  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) } : {});
  const errs = [];
  const phone = { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' };
  const person = async (url, o) => {
    const ctx = await browser.newContext(Object.assign({}, phone, o));
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(url, { waitUntil: 'domcontentloaded' });
    return p;
  };
  const loaded = (p) => p.waitForFunction(() => typeof Store !== 'undefined' && Store.S.loaded);
  // asked from here: waitForFunction doesn't wait for a promise
  const kept = async (p, n) => {
    for (let i = 0; i < 100; i++) {
      const [pages, files] = await p.evaluate(async () => (navigator.serviceWorker.controller ? Promise.all(['tt-page', 'tt-files'].map(async (c) => (await (await caches.open(c)).keys()).filter((q) => c === 'tt-page' || q.url.includes('/data/')).length)) : [0, 0]));
      if (pages === 1 && files >= n) return;
      await wait(200);
    }
    throw new Error('the page and its files weren’t kept');
  };
  const note = (p) => p.evaluate(() => (document.getElementById('coldNote').hidden ? '' : document.getElementById('coldNote').textContent));
  const heroName = (p) => p.evaluate(() => { UI.show('heroes'); return new Promise((r) => setTimeout(() => r(document.getElementById('p-heroes').innerText), 120)); });
  const makeHero = (p, name) => p.evaluate(async (n) => {
    const id = await Store.Act.saveChar(null, { name: n, race: 'elf', cls: 'wizard', level: 3, base: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 }, owner: Store.S.me.pk, hp: 17, spells: ['magic-missile', 'shield'], prepared: ['magic-missile'] });
    Store.setMyChar(id);
    return id;
  }, name);

  await step('the app’s files are there', async () => {
    const m = await fetch(URL0 + 'manifest.webmanifest');
    const j = await m.json();
    expect(/manifest\+json/.test(m.headers.get('content-type')), 'type ' + m.headers.get('content-type'));
    for (const i of j.icons.concat([{ src: 'app/icon-180.png' }, { src: 'app/icon-32.png' }])) {
      const r = await fetch(URL0 + i.src);
      expect(r.ok && /image\/png/.test(r.headers.get('content-type')), i.src + ' ' + r.status);
    }
    const w = await fetch(URL0 + 'sw.js');
    expect(w.ok && /javascript/.test(w.headers.get('content-type')) && /no-cache/.test(w.headers.get('cache-control')), 'sw.js ' + w.headers.get('cache-control'));
    expect((await fetch(URL0 + 'app/head.html')).status === 404 || PHP, 'only icons are served from app/');
    return j.icons.length + ' icons';
  });

  let p;
  await step('sign up, make a hero, and the device keeps them', async () => {
    p = await person(URL0 + '?app');
    await p.waitForSelector('#siName');
    await p.fill('#siName', 'Nora');
    await p.fill('#siPass', 'correct horse');
    await p.fill('#siPass2', 'correct horse');
    await p.click('#siGo');
    await loaded(p);
    await makeHero(p, 'Elowen');
    await p.evaluate(() => { Store.Act.put('music', 'rain', { name: 'Rain', syn: 'rain', vol: 0.5, loop: 1, play: { on: 1, at: Store.now(), pos: 0 } }); });
    await p.waitForFunction(() => Jukebox._live.size === 1);
    await kept(p, 8);
    // leaving the page keeps the last changes
    await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
    await wait(300);
  });
  await step('the next visit opens from this device', async () => {
    await p.reload();
    await loaded(p);
    const n = await p.evaluate(() => performance.getEntriesByType('navigation')[0].toJSON());
    expect(n.workerStart > 0, 'the page didn’t come through the service worker');
    expect((await note(p)) === '', 'no note while the table answers');
    return { page_ms: Math.round(n.responseEnd - n.startTime) };
  });

  await stop();
  await step('the server is gone: the hero is still there to read', async () => {
    await p.reload();
    await loaded(p);
    await p.waitForFunction(() => /^No connection\. This is how it was today at/.test(document.getElementById('coldNote').textContent));
    expect(/Elowen/.test(await heroName(p)), 'the hero isn’t in the list');
    expect((await p.textContent('#statusPill')) === 'Offline', 'pill ' + (await p.textContent('#statusPill')));
    expect(await p.evaluate(() => Store.S.mode === 'remote' && Store.S.readOnly && Store.S.tokens.size === 0), 'not the kept table');
    await p.click('#p-heroes [data-act=open], #p-heroes .hero-card, #p-heroes .row');
    await p.waitForFunction(() => /Magic Missile/.test(document.getElementById('p-heroes').innerText) || document.querySelector('#p-heroes [data-act]'));
  });
  await step('music that was on back then stays silent', async () => {
    const r = await p.evaluate(async () => {
      UI.show('tools');
      document.querySelector('.tool-tab[data-t=music]').click();
      await new Promise((x) => setTimeout(x, 200));
      return { kept: Store.S.music.get('rain').play.on, live: Jukebox._live.size, s: Jukebox.state('rain').s, card: document.querySelectorAll('#p-tools .np').length };
    });
    expect(r.kept === 1 && r.live === 0 && r.s === 'off' && r.card === 0, JSON.stringify(r));
  });
  await step('rolling works without a connection, changing doesn’t', async () => {
    const r = await p.evaluate(async () => {
      const before = Store.S.log.length;
      UI.kit.rollExpr('Nora', 'Test', '1d20+3');
      await new Promise((x) => setTimeout(x, 150));
      const toasts = () => document.getElementById('toasts').innerText;
      const rolled = Store.S.log.length - before;
      const id = [...Store.S.chars.keys()][0];
      const ok = await Store.Act.patchChar(id, { hp: 3 });
      await new Promise((x) => setTimeout(x, 100));
      return { rolled, ok, hp: Store.S.chars.get(id).hp, text: toasts() };
    });
    expect(r.rolled === 1, 'the roll isn’t in the log');
    expect(!r.ok && r.hp === 17, 'a change went through: ' + JSON.stringify(r));
    expect(/offline/i.test(r.text), 'no word about why: ' + r.text);
  });
  await step('nothing complains by itself while offline', async () => {
    await p.reload();
    await loaded(p);
    for (const t of ['table', 'heroes', 'combat', 'log', 'journal', 'tools', 'homebrew', 'encounter']) {
      await p.evaluate((x) => UI.show(x), t);
      await wait(120);
    }
    await wait(1500);
    const t = await p.evaluate(() => document.getElementById('toasts').innerText);
    expect(!t.trim(), 'toasts: ' + t);
  });
  await step('the campaign’s page opens too, to read', async () => {
    await p.click('#campBtn');
    await p.waitForSelector('.camps-in.list .camp-card');
    await wait(700);
    const l = await p.evaluate(() => ({ t: document.querySelector('.camps-in.list').innerText, start: !!document.querySelector('.camps-in [data-act=new]') }));
    expect(/Main campaign/.test(l.t) && /1 hero|Elowen/.test(l.t) && !l.start, JSON.stringify(l));
    await p.click('.camp-card .btn[data-act=page]');
    await p.waitForSelector('.camps-in.page .camp-title');
    const r = await p.evaluate(() => ({ hero: /Elowen/.test(document.querySelector('.camps-in.page').innerText), acts: [...document.querySelectorAll('.camps-in.page [data-act]')].map((b) => b.dataset.act), toasts: document.getElementById('toasts').innerText.trim() }));
    expect(r.hero && !r.toasts && !r.acts.some((a) => /^(edit|hero-new|dm-on|dm-off|more|arch|note)/.test(a)), JSON.stringify(r));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'app-camp-cold.png') });
    await p.click('.camps-in.page [data-act=table-open]');
    await p.waitForFunction(() => !Camps.isOpen());
  });
  await step('no internet at all: it opens at once', async () => {
    await p.context().setOffline(true);
    const t0 = Date.now();
    await p.reload();
    await loaded(p);
    const ms = Date.now() - t0;
    await p.context().setOffline(false);
    expect(ms < 3000, 'took ' + ms + ' ms');
    return { ms };
  });
  // a hotel's sign-in page: it answers "200, fine" to everything
  await step('a sign-in page of somebody’s wifi changes nothing', async () => {
    const portal = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<h1>Welcome to the hotel</h1>'); });
    await new Promise((r) => portal.listen(PORT, 'localhost', r));
    try {
      await p.reload();
      await loaded(p);
      expect(/Elowen/.test(await heroName(p)), 'the hero is gone');
      await wait(700);
      await p.reload();
      await loaded(p);
      expect(/This is how it was/.test(await note(p)), 'no note');
    } finally {
      portal.closeAllConnections();
      await new Promise((r) => portal.close(r));
    }
  });
  await step('the server is back: the table is live again by itself', async () => {
    await start();
    await p.waitForFunction(() => !Store.S.cold && !Store.S.offline, null, { timeout: 40000 });
    expect((await note(p)) === '', 'the note is still there');
    await p.waitForFunction(() => Jukebox._live.size === 1); // and so is the music
    await p.evaluate(() => Music.stopList(null));
    const ok = await p.evaluate(async () => { const id = [...Store.S.chars.keys()][0]; const r = await Store.Act.patchChar(id, { hp: 9 }); await new Promise((x) => setTimeout(x, 900)); return [r, Store.S.chars.get(id).hp]; });
    expect(ok[1] === 9, 'the change didn’t arrive: ' + JSON.stringify(ok));
  });

  // a new version of the page
  const newVersion = async (mark) => {
    const f = path.join(SITE, 'index.html');
    const s = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, s.replace(/<title>[^<]*<\/title>/, `<title>Table ${mark}</title>`).replace(/(name="tt-build" content=")[0-9a-f]+/, '$1' + mark.repeat(4)));
    if (!PHP) {
      await stop();
      await start();
    }
  };
  await step('a new version opens by itself when nothing was touched yet', async () => {
    await newVersion('abc1');
    let loads = 0;
    p.on('load', () => loads++);
    await p.reload();
    await p.waitForFunction(() => document.title === 'Table abc1', null, { timeout: 15000 });
    await loaded(p);
    await wait(2500);
    expect(loads === 2, 'the page loaded ' + loads + ' times');
  });
  await step('…and asks when someone is busy', async () => {
    await newVersion('abc2');
    // they press a key as soon as the program is there
    await p.addInitScript(() => {
      const t = setInterval(() => typeof App !== 'undefined' && (clearInterval(t), dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))), 10);
    });
    await p.reload();
    await loaded(p);
    await p.waitForFunction(() => /new version/i.test(document.getElementById('toasts').innerText));
    expect((await p.title()) === 'Table abc1', 'it changed under someone’s hands');
    await p.click('#toasts button');
    await p.waitForFunction(() => document.title === 'Table abc2');
    await loaded(p);
    expect((await p.evaluate(async () => (await (await caches.open('tt-files')).keys()).filter((q) => q.url.includes('/data/')).length)) >= 8, 'its files came along');
  });

  await step('“Put it on your phone” asks the browser, on an iPhone it explains', async () => {
    await p.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => (window.asked = true);
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      dispatchEvent(e);
      document.getElementById('settingsBtn').click();
    });
    await p.click('.sheet [data-act=app-install]');
    expect(await p.evaluate(() => window.asked === true), 'the browser wasn’t asked');
    const q = await person(URL0 + '?app', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    await q.waitForFunction(() => typeof App !== 'undefined');
    const t = await q.evaluate(() => { App.open(); return document.querySelector('.sheet').innerText; });
    expect(/Add to Home Screen/.test(t), t);
    await q.context().close();
  });
  await step('the phone’s back button closes the sheet, then the panel', async () => {
    if (!(await p.evaluate(() => typeof CloseWatcher === 'function'))) return 'this browser has no CloseWatcher';
    await p.evaluate(() => UI.kit.Sheet.close());
    await p.tap('#tabs [data-tab=heroes], #tabs button:nth-child(2)');
    await p.tap('#settingsBtn');
    await p.waitForSelector('.sheet');
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await p.keyboard.press('Escape'); // what a back button is, to a page
    await p.waitForFunction(() => !document.querySelector('.sheet'));
    expect((await p.evaluate(() => UI.kit.currentPanel())) === 'heroes', 'the panel closed too');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !UI.kit.currentPanel());
  });

  await step('signing out without internet leaves nothing behind', async () => {
    await stop();
    await p.reload();
    await loaded(p);
    await p.evaluate(() => Store.signOut());
    const left = await p.evaluate(() => new Promise((res) => { const rq = indexedDB.open('tt.kept'); rq.onsuccess = () => { const a = rq.result.transaction('cols').objectStore('cols').count(); a.onsuccess = () => res(a.result); }; }));
    expect(left === 0, left + ' things are still on the device');
    await p.reload();
    await p.waitForSelector('#waiting', { timeout: 15000 });
    expect(!/Elowen/.test(await p.evaluate(() => document.body.innerText)), 'the hero shows');
    await start();
    await p.waitForSelector('#siName', { timeout: 20000 });
    expect(await p.evaluate(() => fetch('api/hello').then((r) => r.json()).then((j) => !j.user)), 'the server still thinks they are signed in');
  });
  await step('a table that doesn’t answer says so, and opens when it does', async () => {
    const q = await person('about:blank');
    await q.route(/\/api(\.php|\/)/, (r) => r.abort());
    await q.goto(URL0, { waitUntil: 'domcontentloaded' });
    await q.waitForSelector('#waiting', { timeout: 15000 });
    expect(await q.evaluate(() => Store.S.mode === 'loading'), 'it opened an empty table');
    await q.unroute(/\/api(\.php|\/)/);
    await q.click('#waiting [data-w=again]');
    await q.waitForSelector('#siName', { timeout: 15000 });
    await q.context().close();
  });
  await stop();

  if (!PHP) {
    // the plain website (GitHub Pages): solo, everything is on this device
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
    const web = http.createServer((q, r) => {
      const f = path.join(ROOT, 'docs', path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html'));
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
      r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(r);
    });
    const port = await freePort();
    await new Promise((r) => web.listen(port, 'localhost', r));
    await step('the plain website: solo opens without internet, with its hero', async () => {
      const q = await person(`http://localhost:${port}/?app`);
      await loaded(q);
      await makeHero(q, 'Bramble');
      await kept(q, 8);
      web.closeAllConnections();
      await new Promise((r) => web.close(r));
      await q.reload();
      await loaded(q);
      expect(await q.evaluate(() => Store.S.mode === 'local' && !Store.S.cold), 'not solo');
      expect(/Bramble/.test(await heroName(q)), 'the hero is gone');
      expect(await q.evaluate(() => Store.loadData('spells').then(() => Store.Data.spells.length > 300)), 'no spells');
    });
  }

  await browser.close();
  if (srv) srv.kill('SIGKILL');
  fs.rmSync(TMP, { recursive: true, force: true });
  results.forEach((r) => console.log(r[0].padEnd(5), r[1], r[2]));
  if (errs.length) console.log('page errors:', [...new Set(errs)].slice(0, 5));
  const bad = results.filter((r) => r[0] === 'FAIL').length + errs.length;
  console.log(bad ? bad + ' problem(s)' : 'all fine');
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  results.forEach((r) => console.log(r[0].padEnd(5), r[1], r[2]));
  console.error(e);
  process.exit(1);
});
