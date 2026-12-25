#!/usr/bin/env node
/* Browser check of the music: tunes.js, jukebox.js, music.js.
     node tools/check_music.js              the website (docs/, so run python3 tools/build.py first) on a computer
     node tools/check_music.js --phone      the same website on a phone
     node tools/check_music.js --server     a DM and a player with accounts at server.js
     node tools/check_music.js --php        the same at php/api.php (dist-php/)
   No internet needed: YouTube, SoundCloud, the Internet Archive and sound files are stand-ins that speak like the real
   ones. --shots dir keeps pictures. (Playwright for Node; CHROMIUM_PATH / CHROMIUM_ARGS as in the other checks.) */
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
const SERVER = PHP || process.argv.includes('--server');
const PHONE = process.argv.includes('--phone');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

/* -------------------------------------------------------- stand-ins */
function wav(secs, hz, rate) {
  const r = rate || 8000;
  const n = Math.round(secs * r);
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  [[16, 16], [24, r], [28, r], [40, n]].forEach(([o, v]) => b.writeUInt32LE(v, o));
  [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([o, v]) => b.writeUInt16LE(v, o));
  b.write('data', 36);
  for (let i = 0; hz && i < n; i++) b[44 + i] = 128 + Math.round(30 * Math.sin((2 * Math.PI * hz * i) / r));
  return b;
}
const TITLES = { aaaaaaaaaa1: 'Tavern song', aaaaaaaaaa2: 'Battle <img src=x onerror=hacked=1> drums', aaaaaaaaaa3: 'Forest night' };
const YOUTUBE = `<!doctype html><body style="margin:0;background:#124;color:#fff;font:14px sans-serif"><div id="t"></div><script>
  const q = new URLSearchParams(location.search), LEN = 40, TT = ${JSON.stringify(TITLES).replace(/</g, '\\u003c')}, list = q.get('list');
  const ids = list ? ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3', 'blockedvid1'] : [];
  let id = list ? ids[0] : location.pathname.split('/').pop(), st = -1, base = Number(q.get('start')) || 0, t0 = 0, vol = 100, muted = q.get('mute') === '1', heard = false;
  window.log = [];
  const now = () => (st === 1 ? base + (performance.now() - t0) / 1000 : base);
  window.state = () => ({ id, st, t: now(), vol, muted });
  const info = () => ({ playerState: st, currentTime: now(), duration: st === -1 ? 0 : LEN, videoData: { video_id: id, title: TT[id] || 'x', isLive: false }, playlist: list ? ids : null });
  const say = (event, i) => heard && parent.postMessage(JSON.stringify({ event, info: i, id: 1, channel: 'widget' }), '*');
  const set = (s) => { base = now(); t0 = performance.now(); if (s !== st) { st = s; say('onStateChange', s); say('infoDelivery', info()); } };
  const play = () => { if (id.startsWith('blocked')) return say('onError', 150); if (window.shy) return say('onAutoplayBlocked'); if (st === 0) base = 0; set(1); };
  const F = { playVideo: play, pauseVideo: () => set(2), seekTo: (s) => { base = s; t0 = performance.now(); say('infoDelivery', info()); }, setVolume: (v) => (vol = v), mute: () => (muted = true), unMute: () => (muted = false),
    loadVideoById: (o) => { st = -1; id = o.videoId; base = o.startSeconds || 0; say('infoDelivery', info()); setTimeout(play, 100); } };
  addEventListener('message', (e) => { if (e.source !== parent) return; const m = JSON.parse(e.data); log.push(m.func || m.event);
    if (m.event === 'listening' && !heard) { heard = true; say('initialDelivery', info()); setTimeout(() => { say('onReady', null); if (q.get('autoplay') === '1') play(); else if (list) { st = 5; say('infoDelivery', info()); } }, 120); }
    if (m.event === 'command' && F[m.func]) F[m.func](...(m.args || [])); });
  setInterval(() => { if (st === 1 && now() >= LEN) { base = LEN; st = 0; say('onStateChange', 0); say('infoDelivery', info()); } else if (st === 1) say('infoDelivery', { currentTime: now(), playerState: 1 }); document.getElementById('t').textContent = JSON.stringify(state()); }, 200);
</script>`;
const SOUNDCLOUD = `<!doctype html><body style="margin:0;background:#f50"><script>
  let on = false, base = 0, t0 = 0, vol = 100; const want = new Set(), LEN = 30;
  const now = () => (on ? base + (performance.now() - t0) / 1000 : base);
  window.state = () => ({ on, t: now(), vol });
  const say = (method, value) => parent.postMessage(JSON.stringify({ method, value, widgetId: null }), '*');
  setTimeout(() => say('ready'), 150);
  addEventListener('message', (e) => { if (e.source !== parent) return; const m = JSON.parse(e.data);
    if (m.method === 'addEventListener') { want.add(m.value); if (m.value === 'ready') say('ready'); }
    if (m.method === 'play' && !on) { on = true; t0 = performance.now(); if (want.has('play')) say('play', {}); }
    if (m.method === 'pause') { base = now(); if (on && want.has('pause')) say('pause', {}); on = false; }
    if (m.method === 'seekTo') { base = m.value / 1000; t0 = performance.now(); }
    if (m.method === 'setVolume') vol = m.value;
    if (m.method === 'getDuration') say('getDuration', LEN * 1000); });
  setInterval(() => { if (!on) return; if (now() >= LEN) { base = 0; on = false; say('finish', {}); } else if (want.has('playProgress')) say('playProgress', { currentPosition: now() * 1000 }); }, 200);
</script>`;
const asked = []; // every address outside that was asked for
async function outside(ctx) {
  await ctx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), (r) => {
    const u = new URL(r.request().url());
    asked.push(u.href);
    const headers = { 'access-control-allow-origin': '*' };
    const json = (o) => r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify(o) });
    // like most sites it can send a part of a file, so that a browser can jump; "norange" is one of those that can't
    const sound = (secs) => {
      const body = wav(secs, 330);
      const m = !u.pathname.includes('norange') && /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || '');
      if (!m) return r.fulfill({ contentType: 'audio/wav', body });
      const a = Number(m[1]);
      const b = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
      return r.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${body.length}` }, body: body.subarray(a, b + 1) });
    };
    if (u.hostname === 'www.youtube.com' && u.pathname === '/oembed') {
      const id = new URL(u.searchParams.get('url')).searchParams.get('v');
      return TITLES[id] ? json({ title: TITLES[id], author_name: 'Someone' }) : r.fulfill({ status: id.startsWith('blocked') ? 401 : 400, headers, body: 'no' });
    }
    if (u.hostname === 'www.youtube.com' && u.pathname.startsWith('/embed/')) return r.fulfill({ contentType: 'text/html', body: YOUTUBE });
    if (u.hostname === 'w.soundcloud.com') return r.fulfill({ contentType: 'text/html', body: SOUNDCLOUD });
    if (u.hostname === 'archive.org' && u.pathname === '/advancedsearch.php') return json({ response: { docs: ['Rain on a roof', 'Rain storm', 'Rain three', 'Rain four', 'Rain five'].map((title, i) => ({ identifier: 'rain' + i, title, creator: 'Ann', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' })) } });
    if (u.hostname === 'archive.org' && u.pathname.startsWith('/metadata/')) return json({ metadata: { identifier: 'rain0', title: 'Rain on a roof', creator: 'Ann', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' }, files: [{ name: '01 Soft.mp3', title: 'Soft rain', length: '12', track: '1' }, { name: '02 Hard.mp3', title: 'Hard rain', length: '13', track: '2' }] });
    if (u.hostname === 'archive.org' && u.pathname.startsWith('/download/')) return sound(12);
    const secs = u.hostname === 'files.example.com' && /-(\d+)s\.mp3$/.exec(u.pathname);
    return secs ? sound(Number(secs[1])) : r.abort(); // Tabletop Audio says no here, as it does to many pages
  });
}
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});

/* ------------------------------------------------------------ helpers */
const until = (p, f, arg, ms) => p.waitForFunction(f, arg, { timeout: ms || 7000 });
const by = (name) => [...Store.S.music.values()].find((m) => m.name === name);
const inPage = async (p) => p.evaluate(`window.trk = ${by}; window.st = (n) => trk(n) ? Jukebox.state(trk(n).id) : { s: 'none' }; window.plays = (n) => st(n).s === 'play'; window.onNow = () => [...Store.S.music.values()].filter((m) => m.play && m.play.on).map((m) => m.name).sort().join('|')`);
const frame = (p, re) => p.frames().find((f) => re.test(f.url()) && !f.isDetached());
const yt = async (p) => {
  const f = frame(p, /youtube\.com\/embed/);
  return f ? f.evaluate(() => window.state()) : null;
};
// a message to the player takes a moment
const ytIs = async (p, f, what) => {
  let s = null;
  for (let i = 0; i < 40; i++) {
    s = await yt(p);
    if (s && f(s)) return;
    await wait(50);
  }
  throw new Error(what + ': ' + JSON.stringify(s));
};
const musicTab = async (p) => {
  await p.click('[data-tab=tools] >> visible=true');
  await p.click('.tool-tab[data-t=music]');
};
const paste = async (p, text) => {
  if (!(await p.$('#maU'))) {
    if (!(await p.$('.sheet .ma-tabs'))) await p.click('[data-act=mu-add]');
    await p.click('.sheet [data-act=tab][data-v=link]');
  }
  await p.fill('#maU', text);
};

(async () => {
  let site = null;
  let srv = null;
  let URL0 = '';
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-music-'));
  if (SERVER) {
    const port = await freePort();
    URL0 = `http://localhost:${port}/`;
    if (PHP) {
      const conf = path.join(DATA, 'config.php');
      fs.writeFileSync(conf, `<?php return array('accounts' => true, 'data_dir' => ${JSON.stringify(path.join(DATA, 'db'))}, 'poll_fast' => 250, 'poll_slow' => 500);`);
      srv = spawn('php', ['-S', '127.0.0.1:' + port, '-t', path.join(ROOT, 'dist-php'), path.join(ROOT, 'php', 'router.php')], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '6' }) });
      srv.stderr.on('data', (d) => /PHP (Fatal|Warning|Notice|Parse|Deprecated)/.test(String(d)) && process.stderr.write('php: ' + d));
      await wait(800);
    } else {
      srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--accounts', '--port', String(port), '--data', DATA], { stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise((res) => srv.stdout.on('data', (d) => String(d).includes('running') && res()));
    }
  } else {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
    site = http.createServer((q, r) => {
      const f = path.join(ROOT, 'docs', path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      fs.readFile(f, (e, b) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }).end(b)));
    });
    await new Promise((r) => site.listen(0, '127.0.0.1', r));
    URL0 = `http://127.0.0.1:${site.address().port}/`;
  }
  const launch = (extra) => chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean).concat(extra || []) });
  const browser = await launch();
  const errs = [];
  // steps after one another; two lanes can run at the same time, each with its own pages
  const lane = () => {
    const pages = [];
    const open = async (o, b, query, clock) => {
      const ctx = o.newPage ? o : await (b || browser).newContext(o);
      if (ctx !== o) await outside(ctx);
      if (clock) await ctx.addInitScript(`{ const right = Date.now.bind(Date); Date.now = () => right() + ${clock}; }`);
      const p = await ctx.newPage();
      pages.push(p);
      p.setDefaultTimeout(6000);
      p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
      p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load|Content Security/.test(m.text()) && errs.push(m.text().slice(0, 200)));
      await p.goto(URL0 + (query || ''), { waitUntil: 'domcontentloaded' });
      if (!SERVER) {
        await until(p, () => typeof Store !== 'undefined' && Store.S.loaded, null, 15000);
        await inPage(p);
      }
      return p;
    };
    const step = async (name, fn) => {
      const t = Date.now();
      try {
        const v = await fn();
        results.push(['ok', name, (v === undefined ? '' : JSON.stringify(v).slice(0, 160)) + ` ${((Date.now() - t) / 1000).toFixed(1)}s`]);
      } catch (e) {
        const line = (String(e.stack).match(/check_music\.js:(\d+)/g) || []).map((x) => x.split(':')[1]).slice(0, 2).join(', called from ');
        results.push(['FAIL', name, `line ${line}: ` + String(e.message || e).split('\n').slice(0, 7).join(' ').slice(0, 900)]);
        if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(SHOTS, `fail-${results.length}-${i}.png`) }).catch(() => {});
        for (const p of pages) await p.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close()).catch(() => {});
      }
    };
    return { launch, open, step, shot, file };
  };
  const shot = (p, n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, n + '.png') }) : null);
  const file = (name, secs, rate) => ({ name, mimeType: 'audio/wav', buffer: wav(secs, rate ? 0 : 300, rate) });

  await Promise.all((SERVER ? [twoPeople] : PHONE ? [phone] : [website, evening]).map((f) => f(lane())));

  if (errs.length) results.push(['FAIL', 'no errors in the pages', [...new Set(errs)].slice(0, 5).join(' | ')]);
  await browser.close();
  if (srv) srv.kill();
  if (site) site.close();
  fs.rmSync(DATA, { recursive: true, force: true });
  results.forEach((r) => console.log(r.join('  ')));
  const bad = results.filter((r) => r[0] === 'FAIL').length;
  console.log(bad ? `${bad} of ${results.length} FAILED` : `${results.length} steps passed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/* ================================================= the website: alone */
async function website({ open, step, shot, file }) {
  const p = await open({ viewport: { width: 1360, height: 860 } });
  await musicTab(p);

  await step('a YouTube link gets its name and plays in the small window, at the time in the link', async () => {
    await paste(p, 'look at this https://youtu.be/aaaaaaaaaa1?t=5 !');
    await until(p, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'Tavern song');
    await p.fill('.sheet #maL', 'Evening');
    await p.click('.sheet [data-act=addplay]');
    await until(p, () => plays('Tavern song'));
    const s = await yt(p);
    expect(s.st === 1 && s.t >= 5 && s.t < 9 && !s.muted, 'the video: ' + JSON.stringify(s));
    expect(s.vol === 42, 'not at the table’s volume times one’s own: ' + s.vol);
    await until(p, () => trk('Tavern song').dur === 40);
    const box = await (await p.$('#tune iframe')).boundingBox();
    expect(box.width >= 200 && box.height >= 200, 'smaller than YouTube allows: ' + JSON.stringify(box));
    await shot(p, 'window');
  });
  await step('a second video takes its place, in the same player; a name with code in it stays text', async () => {
    await paste(p, 'https://www.youtube.com/watch?v=aaaaaaaaaa2');
    await until(p, () => document.querySelector('#maN') && /drums/.test(document.querySelector('#maN').value));
    await p.fill('.sheet #maL', 'Evening');
    await p.click('.sheet [data-act=add]');
    await p.keyboard.press('Escape');
    await until(p, () => [...Store.S.music.values()].length === 2);
    await p.click('[data-act=mu-next]');
    await until(p, () => /drums/.test(onNow()) && !/Tavern/.test(onNow()));
    await until(p, () => [...Store.S.music.values()].some((m) => /drums/.test(m.name) && Jukebox.state(m.id).s === 'play'));
    const f = await p.evaluate(() => [document.querySelectorAll('#tune iframe').length, document.querySelector('#tune iframe').src.includes('aaaaaaaaaa1'), typeof hacked]);
    expect(f[0] === 1 && f[1] && f[2] === 'undefined', 'frames, same player, code: ' + f);
    expect((await yt(p)).id === 'aaaaaaaaaa2', 'the wrong video plays');
  });
  await step('pause keeps the place, the bar moves it, and from the start again', async () => {
    const name = await p.evaluate(() => onNow());
    await p.click('.np [data-act=mu-play]');
    await until(p, () => !onNow());
    await until(p, () => document.querySelector('#tune').hidden, null, 4000);
    await p.evaluate((n) => Store.Act.patch('music', trk(n).id, { play: { on: 0, at: 0, pos: 20 } }), name);
    await p.click('.mu-list summary');
    await until(p, () => /from 0:20/.test(document.querySelector('#p-tools').textContent));
    await p.click(`.row [data-act=mu-play][aria-label^="Play Battle"]`);
    await until(p, (n) => plays(n) && st(n).t > 19, name);
    await p.$eval('.np-bar', (e) => {
      e.value = 750;
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await until(p, (n) => plays(n) && st(n).t > 29.5 && st(n).t < 33, name);
    await ytIs(p, (s) => s.t > 29 && s.t < 33, 'the player is somewhere else');
    await p.click('[data-act=mu-prev]');
    await until(p, (n) => plays(n) && st(n).t < 3, name);
  });
  await step('sound off is only for this person, and a closed window opens again', async () => {
    await p.click('#tune [data-t=mute]');
    await until(p, () => Sound.set.mute === 1 && /Off on this device/i.test(document.querySelector('#p-tools').textContent));
    await ytIs(p, (s) => s.muted, 'the video still sounds');
    expect(await p.evaluate(() => !!onNow()), 'it stopped for the table');
    await p.click('[data-act=mu-mute]');
    await until(p, () => !Sound.set.mute);
    await ytIs(p, (s) => !s.muted && s.vol === 42, 'still quiet');
    await p.click('#tune [data-t=close]');
    await until(p, () => document.querySelector('#tune').hidden && document.querySelector('[data-act=mu-show]'), null, 4000);
    await p.click('[data-act=mu-show]');
    await until(p, () => !document.querySelector('#tune').hidden);
    await p.click('[data-act=mu-end]');
    await until(p, () => !onNow());
  });
  await step('a playlist comes in whole, without the video that isn’t allowed here', async () => {
    await paste(p, 'https://www.youtube.com/playlist?list=PLabcdefgh123');
    await until(p, () => /1 video can’t be played/.test(document.querySelector('.sheet').textContent) && document.querySelector('[data-act=addmany]').textContent.includes('Add 3'));
    await shot(p, 'playlist');
    await p.click('.sheet [data-act=skip][data-i="1"]');
    await p.fill('.sheet #maL', 'From YouTube');
    await p.click('.sheet [data-act=addmany]');
    await until(p, () => [...Store.S.music.values()].filter((m) => m.list === 'From YouTube').length === 2);
    const l = await p.evaluate(() => Music.inList('From YouTube').map((m) => m.name));
    expect(l.join() === 'Tavern song,Forest night', 'the order: ' + l);
    await p.keyboard.press('Escape');
  });
  await step('links that can’t work say why', async () => {
    for (const [u, re] of [['https://open.spotify.com/track/1', /Spotify doesn’t work here/], ['https://example.com/a-page', /found no sound/], ['https://files.example.com/none.mp3', /My files/], ['https://www.youtube.com/watch?v=blockedvid1', /doesn’t let other sites/]]) {
      await paste(p, u);
      await until(p, (s) => new RegExp(s).test(document.querySelector('.sheet').textContent), re.source);
    }
    await paste(p, 'goblin party');
    await until(p, () => /Look for “goblin party”/.test(document.querySelector('.sheet').textContent));
    expect((await p.getAttribute('.sheet a[href*=results]', 'href')).endsWith('search_query=goblin%20party'), 'the YouTube search');
    await p.click('.sheet [data-act=find][data-v=free]');
    await p.waitForSelector('#maQ');
    expect((await p.inputValue('#maQ')) === 'goblin party', 'the words didn’t come along');
  });
  await step('free music: listen first, add one, add a mood, search the Internet Archive', async () => {
    await p.fill('#maQ', 'goblin');
    await until(p, () => /Goblin King/.test(document.querySelector('.sheet').textContent));
    await p.click('.sheet [data-act=hearS]');
    await until(p, () => document.querySelector('.sheet [data-act=hearS] use').getAttribute('href') === '#i-stop' && !/Loading/.test(document.querySelector('.sheet').textContent));
    expect(await p.evaluate(() => !onNow()), 'listening first played it for everyone');
    await p.click('.sheet [data-act=add1]');
    await until(p, () => [...Store.S.music.values()].some((m) => m.who === 'Kevin MacLeod' && m.lic === 'CC BY 4.0' && m.dur > 20));
    await until(p, () => /Added/.test(document.querySelector('.sheet [data-act=add1]').textContent));
    await p.click('.sheet [data-act=ia]');
    await until(p, () => /Rain on a roof/.test(document.querySelector('.sheet').textContent));
    await p.click('.sheet [data-act=iaopen]');
    await until(p, () => /Soft rain/.test(document.querySelector('.sheet').textContent));
    await p.click('.sheet .row:has-text("Hard rain") [data-act=add1]');
    await until(p, () => trk('Hard rain') && trk('Hard rain').who === 'Ann' && /archive\.org\/details/.test(trk('Hard rain').page));
    await p.fill('#maQ', '');
    await p.click('.sheet [data-act=mood][data-k=boss]');
    await p.click('.sheet [data-act=addmood]');
    await until(p, () => Music.inList('Boss fight').length > 11);
    await p.click('.sheet [data-act=mood][data-k=horror]');
    await shot(p, 'free');
  });
  await step('Tabletop Audio says no: three steps, and the saved file knows its name and maker', async () => {
    await p.click('.sheet [data-act=tab][data-v=tta]');
    await p.fill('#maT', 'forest camp');
    await until(p, () => document.querySelectorAll('.sheet .row').length < 40 && /Wildwood Clan/.test(document.querySelector('.sheet').textContent));
    await p.click('.sheet .row:has-text("Wildwood Clan") [data-act=add1]');
    await until(p, () => /Three steps/.test(document.querySelector('.sheet').textContent));
    await shot(p, 'tabletop');
    const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sheet [data-act=pick]')]);
    await ch.setFiles(file('538_Wildwood_Clan (1).mp3', 25));
    await until(p, () => trk('Wildwood Clan') && trk('Wildwood Clan').ref && trk('Wildwood Clan').loop === 1 && trk('Wildwood Clan').who === 'Tabletop Audio');
    await until(p, () => !/Three steps/.test(document.querySelector('.sheet').textContent));
  });
  await step('own files: several at once, a short one becomes an effect, too big says so', async () => {
    await p.click('.sheet [data-act=tab][data-v=files]');
    await p.setInputFiles('#maF', [file('my_song.wav', 30), file('Door-slam.wav', 2), { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
    await until(p, () => trk('my song') && trk('Door slam'));
    const [a, b] = await p.evaluate(() => ['my song', 'Door slam'].map((n) => [trk(n).mix, trk(n).dur, trk(n).ref.size]));
    expect(!a[0] && a[1] === 30 && b[0] === 1 && b[1] === 2, JSON.stringify([a, b]));
    await p.evaluate(() => Music.addFiles([Object.defineProperty(new File(['x'], 'huge.mp3', { type: 'audio/mpeg' }), 'size', { value: 41 * 1048576 })], { draw: UI.kit.Sheet.cur.draw }));
    await until(p, () => /Too big: 41 MB/.test(document.querySelector('.sheet').textContent));
    await p.keyboard.press('Escape');
    await until(p, () => document.querySelector('[data-act=mu-fx]'));
  });
  await step('an effect plays over the song; a new song takes the old one’s place', async () => {
    await p.click('.row [data-act=mu-play][aria-label="Play my song"]');
    await until(p, () => plays('my song'));
    await p.click('[data-act=mu-fx]');
    await until(p, () => plays('Door slam') && plays('my song'));
    await until(p, () => !trk('Door slam').play.on && trk('my song').play.on, null, 6000);
    await p.evaluate(() => Music.play(trk('Wildwood Clan').id));
    await until(p, () => onNow() === 'Wildwood Clan' && plays('Wildwood Clan'));
    await p.click('[data-act=mu-amb][data-k=rain]');
    await until(p, () => onNow() === 'Rain|Wildwood Clan');
    await p.click('[data-act=mu-stop]');
    await until(p, () => !onNow());
  });
  await step('a site that only sends a file from its beginning: the song plays on instead of starting again', async () => {
    await p.evaluate(() => Store.Act.put('music', 'nr', { name: 'No jumps', url: 'https://files.example.com/norange-30s.mp3', vol: 0.5, play: { on: 1, at: Date.now() - 9000, pos: 0 } }));
    await until(p, () => plays('No jumps') && st('No jumps').t > 0.8);
    await until(p, () => /only plays it from the start/.test(document.querySelector('#npBox').textContent) && document.querySelector('.np-bar').disabled);
    const t = await p.evaluate(() => st('No jumps').t);
    await p.evaluate(() => Music.play('nr', 20, true));
    await until(p, () => plays('No jumps'));
    const s = await p.evaluate(() => st('No jumps'));
    expect(s.t > t, 'it started again: ' + JSON.stringify([t, s]));
    await p.evaluate(() => Store.Act.remove('music', 'nr'));
  });
  await step('SoundCloud plays in the window too and says when it’s over', async () => {
    await paste(p, 'https://soundcloud.com/some-one/a-song?utm=x');
    await until(p, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'A song');
    await p.click('.sheet [data-act=addplay]');
    await until(p, () => plays('A song') && trk('A song').dur === 30);
    await frame(p, /soundcloud/).waitForFunction(() => state().vol === 42 && state().on);
    await p.evaluate(() => Store.Act.patch('music', trk('A song').id, { play: { on: 1, at: Date.now(), pos: 28 } }));
    await until(p, () => !onNow(), null, 6000);
  });
  await step('a track’s sheet: name, order in the playlist, delete', async () => {
    await p.evaluate(() => Store.LS.set('x', 1));
    await p.click('details[data-fold="mu-From YouTube"] summary');
    await p.click('details[data-fold="mu-From YouTube"] .row:has-text("Forest night") [data-act=mu-edit]');
    await p.click('.sheet [data-act=up]');
    await until(p, () => Music.inList('From YouTube').map((m) => m.name).join() === 'Forest night,Tavern song');
    await p.fill('#tk-name', 'Woods');
    await p.fill('#tk-url', 'not a link');
    await p.click('.sheet [data-act=save]');
    await wait(150);
    expect(await p.$('#tk-url'), 'a bad link was saved');
    await p.fill('#tk-url', 'https://youtu.be/aaaaaaaaaa3');
    await p.click('.sheet [data-act=save]');
    await until(p, () => trk('Woods') && !document.querySelector('.sheet'));
    await p.click('[data-act=mu-ldel][data-n="From YouTube"]');
    await p.click('.sheet [data-act=ok]');
    await until(p, () => !Music.inList('From YouTube').length);
  });
  await step('drop a sound on the map, paste a link in the tab', async () => {
    await p.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'dropped_horn.wav', { type: 'audio/wav' }));
      document.querySelector('#board').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, wav(3, 200).toString('base64'));
    await until(p, () => trk('dropped horn') && trk('dropped horn').mix === 1);
    await p.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'https://youtu.be/aaaaaaaaaa1');
      document.querySelector('#p-tools h2').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: dt }));
    });
    await until(p, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'Tavern song');
    await p.keyboard.press('Escape');
  });
}

/* ============================ the website: a whole evening, the slow steps */
async function evening({ open, step, file }) {
  const p = await open({ viewport: { width: 1360, height: 860 } });
  await musicTab(p);

  await step('a playlist goes on by itself, skips what is broken and shuffles without repeating', async () => {
    await p.evaluate(() => [['One', 'https://files.example.com/one-2s.mp3'], ['Broken', 'https://files.example.com/broken.mp3'], ['Two', 'https://files.example.com/two-2s.mp3']].forEach(([name, url], o) => Store.Act.put('music', 'q' + o, { name, url, list: 'Short', o, vol: 0.5, loop: 0, play: { on: 0, at: 0, pos: 0 } })));
    await until(p, () => Music.inList('Short').length === 3);
    await p.evaluate(() => {
      window.heard = [];
      Store.on('music', () => onNow() && heard[heard.length - 1] !== onNow() && heard.push(onNow()));
    });
    await p.click('[data-act=mu-list][data-n=Short][data-m=order]');
    await until(p, () => heard.join().startsWith('One,Broken,Two,One'), null, 14000);
    await p.click('[data-act=mu-lstop][data-n=Short]');
    await until(p, () => !onNow());
    await p.evaluate(() => (heard.length = 0, Store.Act.remove('music', 'q1')));
    await p.click('[data-act=mu-list][data-n=Short][data-m=shuffle]');
    await until(p, () => heard.length > 2, null, 9000);
    const h = await p.evaluate(() => heard);
    expect(h[0] !== h[1] && h[1] !== h[2], 'the same one twice: ' + h);
    await p.evaluate(() => Music.stopList(null));
  });
  await step('a big file (16 MB) is kept in pieces and plays after a reload', async () => {
    await p.evaluate(async () => {
      const head = await (await fetch('data:audio/wav;base64,' + btoa('RIFF'))).arrayBuffer();
      const n = 16 * 1048576;
      const b = new Uint8Array(44 + n).fill(128);
      const v = new DataView(b.buffer);
      b.set(new Uint8Array(head), 0);
      v.setUint32(4, 36 + n, true);
      [...'WAVEfmt '].forEach((c, i) => (b[8 + i] = c.charCodeAt(0)));
      [[16, 16], [24, 44100], [28, 44100], [40, n]].forEach(([o, x]) => v.setUint32(o, x, true));
      [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([o, x]) => v.setUint16(o, x, true));
      [...'data'].forEach((c, i) => (b[36 + i] = c.charCodeAt(0)));
      await Music.addFiles([new File([b], 'long_ride.wav', { type: 'audio/wav' })], { list: 'Long' });
    });
    await until(p, () => trk('long ride') && trk('long ride').ref.chunks === 118, null, 20000);
    await p.reload();
    await until(p, () => typeof Store !== 'undefined' && Store.S.loaded);
    await inPage(p);
    await p.mouse.click(700, 30);
    await musicTab(p);
    await p.evaluate(() => Music.play(trk('long ride').id));
    await until(p, () => plays('long ride'), null, 15000);
    expect(await p.evaluate(() => Math.abs(st('long ride').d - 380) < 2), 'its length');
    const same = await p.evaluate(async () => {
      const a = JSON.parse(await (await Store.backupFile()).text());
      const b = await Store.backup();
      a.created = b.created = 0;
      return [JSON.stringify(a) === JSON.stringify(b), Object.keys(a.tables.main).filter((k) => k.startsWith('mapchunks/')).length];
    });
    expect(same[0] && same[1] >= 118, 'the backup as a file: ' + same);
  });
  await step('a second window of the same browser stays quiet, and takes over when the first closes', async () => {
    const w = await open(p.context(), null, '?watch=1');
    await until(w, () => st('long ride').s === 'other');
    expect(await p.evaluate(() => plays('long ride')), 'the first one stopped');
    const q = await open(p.context());
    await until(q, () => plays('long ride'), null, 15000);
    await until(p, () => st('long ride').s === 'other');
    await q.close();
    await Promise.any([p, w].map((x) => until(x, () => plays('long ride'), null, 12000)));
    await w.close();
    await until(p, () => plays('long ride'), null, 12000);
    await p.evaluate(() => Music.stopList(null));
  });
  await step('a scene brings its music: one track, or a whole playlist', async () => {
    const id = await p.evaluate(async () => {
      const id = Store.Act.put('scenes', null, { name: 'Inn', cols: 10, rows: 10, grid: { size: 70 }, track: 'l:Short' });
      return id;
    });
    await until(p, (x) => Store.S.scenes.has(x), id);
    await p.evaluate((x) => Scenes.bring(x), id);
    await until(p, () => /^(One|Two)$/.test(onNow()));
    await p.evaluate(() => Music.arrive(trk('long ride').id));
    await until(p, () => onNow() === 'long ride');
    await p.evaluate(() => Music.stopList(null));
  });
}

/* ============================================= the website, on a phone */
async function phone({ launch, open, step, shot }) {
  const b2 = await launch(['--autoplay-policy=document-user-activation-required']);
  let m = await open({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }, b2);
  await step('phone: music that already plays waits for the first tap', async () => {
    await m.evaluate(() => Store.Act.put('music', 'f1', { name: 'Waiting', url: 'https://files.example.com/wait-60s.mp3', vol: 1, loop: 1, play: { on: 1, at: Date.now(), pos: 0 } }));
    await until(m, () => plays('Waiting'));
    // Asking a page something through Playwright counts as a touch, so the next page has to tell by itself
    const said = [];
    const n = await m.context().newPage();
    n.setDefaultTimeout(6000);
    await m.close();
    n.on('console', (x) => x.text().startsWith('now ') && said.push(x.text().slice(4)));
    await n.addInitScript(() => setInterval(() => window.Jukebox && console.log('now ' + Jukebox.state('f1').s + ' ' + document.querySelector('#toasts').textContent), 100));
    await n.goto(m.url());
    const hear = async (re) => {
      for (let i = 0; i < 80 && !said.some((x) => re.test(x)); i++) await wait(100);
      expect(said.some((x) => re.test(x)), `not ${re}: ${said.slice(-1)}`);
    };
    await hear(/^tap .*Tap anywhere/);
    expect(!said.some((x) => /^play/.test(x)), 'it played before the tap');
    await n.touchscreen.tap(150, 150);
    await hear(/^play/);
    m = n;
    await inPage(m);
    await m.evaluate(() => Music.stopList(null));
  });
  // nothing may lie over the video, and it may not lie over what someone wants to use
  const free = () => m.evaluate(() => {
    const r = document.querySelector('#tune iframe').getBoundingClientRect();
    const f = document.querySelector('#tune iframe');
    const over = [];
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
      const e = document.elementFromPoint(r.left + (r.width * i) / 8, r.top + (r.height * j) / 8);
      if (e !== f) over.push(e ? e.className || e.id || e.tagName : 'outside the screen');
    }
    const w = document.querySelector('#tune').getBoundingClientRect();
    const s = document.querySelector('.sheet');
    const q = s && s.getBoundingClientRect();
    return { size: [Math.round(r.width), Math.round(r.height)], over: [...new Set(over)], sheet: q ? !(q.left >= w.right - 1 || q.right <= w.left + 1 || q.top >= w.bottom - 1 || q.bottom <= w.top + 1) : null, room: q ? Math.round(q.height) : 0 };
  });
  const clear = async (what) => {
    await wait(120);
    const x = await free();
    expect(x.size[0] >= 198 && x.size[1] >= 199 && !x.over.length && !x.sheet, `${what}: ${JSON.stringify(x)}`);
    return x.room;
  };
  await step('phone: the video window is big enough, with nothing over it, beside panels and sheets', async () => {
    await musicTab(m);
    await paste(m, 'https://youtu.be/aaaaaaaaaa3');
    await until(m, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'Forest night');
    await shot(m, 'phone-add');
    await m.click('.sheet [data-act=addplay]');
    await until(m, () => plays('Forest night'));
    await clear('music tab');
    await shot(m, 'phone-tab');
    const top = await m.evaluate(() => document.querySelector('#p-tools h2').getBoundingClientRect().top >= document.querySelector('#tune').getBoundingClientRect().bottom);
    expect(top, 'the window covers the top of the panel');
    await m.click('[data-act=mu-add]');
    const room = [await clear('sheet')];
    await shot(m, 'phone-sheet');
    for (let i = 0; i < 3; i++) {
      await m.click('#tune [data-t=move]');
      room.push(await clear('sheet, corner ' + (i + 2)));
    }
    await shot(m, 'phone-sheet-bottom');
    await m.keyboard.press('Escape');
    for (const t of ['log', 'table']) {
      await m.click(`[data-tab=${t}] >> visible=true`);
      await clear(t + ' at the bottom');
      await shot(m, 'phone-' + t);
    }
    await m.setViewportSize({ width: 800, height: 390 });
    await clear('sideways, the map');
    await musicTab(m);
    await clear('sideways, a panel');
    await m.click('[data-act=mu-add]');
    room.push(await clear('sideways, a sheet'));
    await shot(m, 'phone-sideways');
    await m.keyboard.press('Escape');
    await m.setViewportSize({ width: 390, height: 800 });
    expect(room.every((x) => x > 270), 'little room for the sheet: ' + room);
    return room;
  });
  await step('phone: the title bar drags the window to another corner, and it stays there', async () => {
    const c = await m.evaluate(() => document.querySelector('#tune').dataset.c);
    const h = await (await m.$('.tune-name')).boundingBox();
    await m.mouse.move(h.x + 20, h.y + 15);
    await m.mouse.down();
    await m.mouse.move(c[1] === 'l' ? 360 : 20, c[0] === 't' ? 700 : 80, { steps: 5 });
    await m.mouse.up();
    const d = await m.evaluate(() => [document.querySelector('#tune').dataset.c, Store.LS.get('tt.tune', '')]);
    expect(d[0] !== c && d[0] === d[1], c + ' → ' + d);
    return d;
  });
  await step('phone: a video the phone paused while the page was away goes on by itself, one that the person paused doesn’t', async () => {
    const f = frame(m, /youtube/);
    const seen = (v) => m.evaluate((x) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
    await seen('hidden');
    await f.evaluate(() => dispatchEvent(new MessageEvent('message', { source: parent, data: JSON.stringify({ event: 'command', func: 'pauseVideo' }) })));
    await until(m, () => st('Forest night').s === 'paused');
    await wait(3500);
    await seen('visible');
    await until(m, () => plays('Forest night'));
    const t = await m.evaluate(() => [st('Forest night').t, Tunes.at(trk('Forest night').play) % 40]);
    await until(m, () => Math.abs(st('Forest night').t - (Tunes.at(trk('Forest night').play) % 40)) < 3);
    await wait(2100);
    await f.evaluate(() => dispatchEvent(new MessageEvent('message', { source: parent, data: JSON.stringify({ event: 'command', func: 'pauseVideo' }) })));
    await until(m, () => st('Forest night').s === 'paused' && /only for you/.test(document.querySelector('#tune').textContent));
    await wait(400);
    expect(await m.evaluate(() => st('Forest night').s === 'paused'), 'it went on against the person’s will');
    return t;
  });
  await step('phone: a video that may not start by itself asks for a tap', async () => {
    await frame(m, /youtube/).evaluate(() => (window.shy = 1));
    await m.evaluate(() => Store.Act.put('music', 'y9', { name: 'Shy', url: 'https://www.youtube.com/watch?v=aaaaaaaaaa1', vol: 1, play: { on: 1, at: Date.now(), pos: 0 } }).then);
    await until(m, () => st('Shy').s === 'tap' && /Tap the video/.test(document.querySelector('#tune').textContent));
    await clear('with the note');
  });
  await b2.close();
}

/* ============================================ a DM and a player, at a server */
async function twoPeople({ open, step, shot, file }) {
  const dm = await open({ viewport: { width: 1360, height: 900 } });
  // the player's phone has the wrong time: an hour ahead, or a minute and a half behind
  const pl = await open({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }, null, '', PHP ? -90000 : 3600000);
  for (const [p, name] of [[dm, 'Dana'], [pl, 'Pip']]) {
    await p.waitForSelector('#signin #siName', { timeout: 15000 });
    if (!(await p.isVisible('#siPass2'))) await p.click('#signin [data-m=create]');
    await p.fill('#siName', name);
    await p.fill('#siPass', 'lanternlight');
    await p.fill('#siPass2', 'lanternlight');
    await p.click('#siGo');
    await until(p, 'typeof Store !== "undefined" && Store.S.loaded && Store.S.server && Store.S.accountsMode', null, 15000);
    await inPage(p);
    await musicTab(p);
  }
  const spots = async (n) => {
    const [a, b] = await Promise.all([dm, pl].map((p) => p.evaluate((x) => st(x), n)));
    return { a: a.t, b: b.t, apart: Math.abs(a.t - b.t), s: a.s + ' ' + b.s };
  };
  await wait(3000);
  await step('a file link plays for both, at the same spot, and the player learns only about that one', async () => {
    await dm.evaluate(() => Store.Act.put('music', 'x1', { name: 'SECRET FINALE', url: 'https://files.example.com/final-20s.mp3', play: { on: 0, at: 0, pos: 0 } }));
    await paste(dm, 'https://files.example.com/march-60s.mp3');
    await until(dm, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'march 60s');
    await dm.fill('#maN', 'March');
    await dm.click('.sheet [data-act=addplay]');
    await until(pl, () => plays('March'));
    const s = await spots('March');
    expect(s.apart < 1.5, JSON.stringify(s));
    expect(!(await pl.evaluate(() => JSON.stringify([...Store.S.music.values()]))).includes('SECRET'), 'the player was sent music that isn’t playing');
    return s;
  });
  await step('the DM moves the bar: the player follows without loading it again', async () => {
    const n = asked.filter((u) => u.includes('march-60s')).length;
    await dm.evaluate(() => Music.play(trk('March').id, 40, true));
    await until(pl, () => st('March').t > 39);
    const s = await spots('March');
    expect(s.apart < 1.5 && asked.filter((u) => u.includes('march-60s')).length === n, JSON.stringify(s));
    await dm.click('.np [data-act=mu-play]');
    await until(pl, () => !Store.S.music.size);
    await dm.click('.row [data-act=mu-play][aria-label="Play March"]');
    await until(pl, () => plays('March') && st('March').t > 39);
  });
  await step('the player turns it off for themselves: nothing is loaded, the others go on', async () => {
    await pl.click('[data-act=mu-mute]');
    await until(pl, () => st('March').s === 'mute' && !Jukebox._live.size);
    expect(await dm.evaluate(() => plays('March')), 'it stopped for the DM');
    await pl.click('[data-act=mu-mute]');
    await until(pl, () => plays('March'));
    expect(!(await pl.$('[data-act=mu-add], [data-act=mu-stop], .np-btns')), 'a player sees the DM’s buttons');
  });
  await step('a video plays for both, near the same spot', async () => {
    await paste(dm, 'https://youtu.be/aaaaaaaaaa1?t=10');
    await until(dm, () => document.querySelector('#maN') && document.querySelector('#maN').value === 'Tavern song');
    await dm.click('.sheet [data-act=addplay]');
    await until(pl, () => plays('Tavern song') && !trk('March'));
    const [a, b] = [await yt(dm), await yt(pl)];
    expect(a.st === 1 && b.st === 1 && Math.abs(a.t - b.t) < 3, JSON.stringify([a, b]));
    await shot(pl, 'player-video');
  });
  // a finger on the video or on a player's own button, not a message from our page
  const press = (p, re, what) => frame(p, re).evaluate((w) => dispatchEvent(new MessageEvent('message', { source: parent, data: JSON.stringify(/youtube/.test(location.href) ? { event: 'command', func: w + 'Video' } : { method: w }) })), what);
  const note = (p) => p.evaluate(() => document.querySelector('#tune .tune-note').textContent);
  const opts = (p) => {
    const q = new URL(frame(p, /youtube/).url()).searchParams;
    return [q.get('controls'), q.get('disablekb')].join();
  };
  await step('only the DM’s window has YouTube’s buttons; a player who taps the video doesn’t stop the music', async () => {
    expect(opts(pl) === '0,1' && opts(dm) === ',', opts(pl) + ' and ' + opts(dm));
    await press(pl, /youtube/, 'pause');
    await until(pl, () => st('Tavern song').s === 'paused');
    expect(/Only the DM can stop it/.test(await note(pl)), await note(pl));
    await shot(pl, 'player-tap');
    await until(pl, () => plays('Tavern song'), null, 2500);
    const s = await spots('Tavern song');
    expect(s.apart < 3.2 && (await dm.evaluate(() => plays('Tavern song') && trk('Tavern song').play.on === 1)), JSON.stringify(s));
    // over and over: something on this phone wants it off (a call, another app). It isn't fought, and a tap brings it back
    for (let i = 0; i < 2; i++) {
      await press(pl, /youtube/, 'pause');
      await until(pl, () => st('Tavern song').s === 'paused');
      await until(pl, () => plays('Tavern song'), null, 2500);
    }
    await press(pl, /youtube/, 'pause');
    await wait(1700);
    expect(await pl.evaluate(() => st('Tavern song').s === 'paused'), 'it is fought');
    await wait(4600);
    expect(/^Paused, only for you/.test(await note(pl)), await note(pl));
    await press(pl, /youtube/, 'play');
    await until(pl, () => plays('Tavern song'));
    // the DM's own button stops it for the DM, and it stays
    await press(dm, /youtube/, 'pause');
    await wait(1700);
    expect(await dm.evaluate(() => st('Tavern song').s === 'paused'), 'the DM’s own pause didn’t hold');
    await press(dm, /youtube/, 'play');
    await until(dm, () => plays('Tavern song'));
  });
  await step('SoundCloud: the same for its buttons, and someone who jumps ahead is brought back', async () => {
    await dm.evaluate(() => Store.Act.put('music', 'sc1', { name: 'Harp', url: 'https://soundcloud.com/some-one/harp', vol: 0.6, loop: 1, play: { on: 0, at: 0, pos: 0 } }));
    await until(dm, () => !!trk('Harp'));
    await dm.evaluate(() => Music.play('sc1', 0));
    await until(pl, () => plays('Harp') && Store.S.music.size === 1);
    await press(pl, /soundcloud/, 'pause');
    await until(pl, () => st('Harp').s === 'paused');
    await until(pl, () => plays('Harp'), null, 2500);
    await frame(pl, /soundcloud/).evaluate(() => dispatchEvent(new MessageEvent('message', { source: parent, data: JSON.stringify({ method: 'seekTo', value: 20000 }) })));
    expect(await frame(pl, /soundcloud/).evaluate(() => state().t > 19), 'the jump didn’t happen');
    await frame(pl, /soundcloud/).waitForFunction(() => state().t < 17, null, { timeout: 9000 });
    const s = await spots('Harp');
    expect(s.apart < 3.2, JSON.stringify(s));
    await dm.evaluate(() => Store.Act.remove('music', 'sc1'));
    return s;
  });
  await step('a player who is made a DM gets the buttons, and loses them again', async () => {
    await dm.evaluate(() => Music.play(trk('Tavern song').id, 5));
    await until(pl, () => plays('Tavern song'));
    const ids = await Promise.all([dm, pl].map((p) => p.evaluate(() => Store.S.me.pk)));
    const run = (l) => dm.evaluate((x) => Store.saveCampaign('main', { dm: x }), l);
    await run(ids);
    await until(pl, () => Store.S.dm && !!document.querySelector('[data-act=mu-add]') && plays('Tavern song'), null, 12000);
    expect(opts(pl) === ',', 'as a DM: ' + opts(pl));
    await pl.click('.np [data-act=mu-play]');
    await until(dm, () => !trk('Tavern song').play.on);
    await pl.evaluate(() => Music.play(trk('Tavern song').id, 5));
    await until(dm, () => plays('Tavern song'));
    await run([ids[0]]);
    await until(pl, () => !Store.S.dm && !document.querySelector('[data-act=mu-add]') && plays('Tavern song'), null, 12000);
    expect(opts(pl) === '0,1', 'as a player again: ' + opts(pl));
    expect((await pl.evaluate(() => Store.Act.patch('music', trk('Tavern song').id, { play: { on: 0, at: 0, pos: 0 } }))) === false && (await dm.evaluate(() => trk('Tavern song').play.on === 1)), 'the server let a player stop it');
  });
  await step('an uploaded file reaches the player, and only once', async () => {
    const got = [];
    pl.on('request', (r) => /mapchunks/.test(decodeURIComponent(r.url())) && got.push(r.url()));
    await dm.click('[data-act=mu-add]');
    await dm.click('.sheet [data-act=tab][data-v=files]');
    await dm.setInputFiles('#maF', [file('campfire_tale.wav', 60, 22050)]);
    await until(dm, () => trk('campfire tale'), null, 12000);
    await dm.keyboard.press('Escape');
    const n = await dm.evaluate(() => trk('campfire tale').ref.chunks);
    expect(n === 10, 'pieces: ' + n);
    await dm.evaluate(() => Music.play(trk('campfire tale').id));
    await until(pl, () => plays('campfire tale'), null, 15000);
    expect(got.length === n, `${got.length} requests for ${n} pieces`);
    const s = await spots('campfire tale');
    expect(s.apart < 1.5, JSON.stringify(s));
    return s;
  });
  await step('a backup has the music in it and can be read whole', async () => {
    const x = await dm.evaluate(async () => {
      const b = JSON.parse(await (await Store.backupFile()).text());
      return [b.type, b.v, Object.keys(b.tables.main).filter((k) => k.startsWith('mapchunks/')).length, Object.keys(b.tables.main).filter((k) => k.startsWith('music/')).length];
    });
    expect(x[0] === 'tavern-table-backup' && x[1] === 1 && x[2] === 10 && x[3] === 4, JSON.stringify(x));
    await dm.evaluate(async () => {
      const b = JSON.parse(await (await Store.backupFile()).text());
      Store.Act.remove('music', trk('March').id);
      await Store.restore(b);
    });
    await until(dm, () => !!trk('March'));
  });
  await step('a page with sounds: the server doesn’t look at addresses inside its own network', async () => {
    for (const u of ['http://localhost/x', 'http://127.0.0.1/x', 'http://10.0.0.1/', 'http://[::1]/', 'https://user@example.com/', 'https://example.com:8080/', 'file:///etc/passwd', 'http://0x7f000001/', '']) {
      const r = await dm.evaluate((url) => Store.S.conn.post('api/sounds', { url }).then((j) => 'answered ' + JSON.stringify(j), (e) => e.code), u);
      expect(r === 'invalid_argument', u + ': ' + r);
    }
    const r = await pl.evaluate(() => Store.S.conn.post('api/sounds', { url: 'https://example.com/' }).then(() => 'answered', (e) => e.code));
    expect(r === 'permission_denied', 'a player: ' + r);
  });
}
