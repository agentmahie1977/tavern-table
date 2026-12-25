#!/usr/bin/env node
/* Browser check of "Play online" (PeerJS, no server): one host with a map, two friends who open the link, one of them on
   a phone, through a lobby on this computer. They play, two of them reach for the same card and the last potion at once,
   the host reloads in the middle of a move, and in the end the host is gone for good. What can go wrong on the way in is
   made to happen: the host's first words or its answer get lost, the lobby drops out, a friend's phone changes networks.
   Run: npm i peer (anywhere on the module path, or PEER_PATH=/path/to/node_modules/peer), then
        node tools/check_online.js [--shots dir]   (also needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const { PeerServer } = require(process.env.PEER_PATH || 'peer');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'docs');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript' };
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});

(async () => {
  const site = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname;
    fs.readFile(path.join(ROOT, u === '/' ? 'index.html' : path.normalize(u)), (e, b) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TYPES[path.extname(u) || '.html'] || 'text/plain' }).end(b)));
  });
  await new Promise((res) => site.listen(0, '127.0.0.1', res));
  // the lobby, with a door in front of it that can throw everyone out for a moment
  const lobby = await freePort();
  const behind = await freePort();
  PeerServer({ port: behind, path: '/tt', host: '127.0.0.1' });
  const inside = new Set();
  net.createServer((c) => {
    const o = net.connect(behind, '127.0.0.1');
    c.pipe(o);
    o.pipe(c);
    inside.add(c);
    for (const s of [c, o]) {
      s.on('error', () => {});
      s.on('close', () => {
        c.destroy();
        o.destroy();
        inside.delete(c);
      });
    }
  }).listen(lobby, '127.0.0.1');
  const lobbyBlinks = () => inside.forEach((c) => c.destroy());
  // in the page: the first `words` messages over the line to the host get lost, and so do the first `answers` the lobby
  // passes on; after `window.cut = 1` nothing gets through the lines that are open at that moment
  const lossy = ({ words, answers }) => {
    const D = RTCDataChannel.prototype;
    const old = (c) => window.cut && !c.fresh;
    const make = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...a) {
      const c = make.apply(this, a);
      c.fresh = !!window.cut;
      return c;
    };
    const listen = D.addEventListener;
    D.addEventListener = function (type, fn, ...o) {
      return listen.call(this, type, type === 'message' ? (e) => words-- > 0 || old(this) || fn(e) : fn, ...o);
    };
    const send = D.send;
    D.send = function (m) {
      if (!old(this)) send.call(this, m);
    };
    const W = window.WebSocket;
    window.WebSocket = class extends W {
      set onmessage(fn) {
        super.onmessage = fn && ((e) => (/"type":"ANSWER"/.test(e.data) && answers-- > 0) || fn(e));
      }
    };
  };
  const URL_ = `http://127.0.0.1:${site.address().port}/?broker=127.0.0.1:${lobby}/tt&broker_secure=0&ice=none`;
  const args = ['--disable-features=WebRtcHideLocalIpsWithMdns'].concat((process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean));
  const browser = await chromium.launch(Object.assign({ args }, process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}));
  const pages = [];
  const open = async (label, w, h, loses) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
    await ctx.addInitScript(lossy, loses || { words: 0, answers: 0 });
    // every message the page shows, also the ones that are gone again
    await ctx.addInitScript(() => {
      window.told = [];
      document.addEventListener('DOMContentLoaded', () => {
        const box = document.querySelector('#toasts');
        if (box) new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => window.told.push(n.textContent)))).observe(box, { childList: true });
      });
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    p.errs = [];
    p.label = label;
    p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 200)));
    pages.push(p);
    return p;
  };
  const until = (p, f, arg, ms) => p.waitForFunction(f, arg, { timeout: ms || 9000 });
  const live = (p) => until(p, () => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules, null, 15000);
  const named = async (p, n) => {
    if (await p.waitForSelector('#nickFirst', { timeout: 1500 }).catch(() => null)) {
      await p.fill('#nickFirst', n);
      await p.press('#nickFirst', 'Enter');
    }
  };
  let stop = false;
  const step = async (name, fn, needed) => {
    if (stop) return;
    try {
      const v = await fn();
      results.push(['ok', name, v === undefined ? '' : String(v).slice(0, 160)]);
    } catch (e) {
      results.push(['FAIL', name, String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, 400)]);
      stop = !!needed;
      if (SHOTS) for (const p of pages) await p.screenshot({ path: path.join(SHOTS, `online-fail-${results.length}-${p.label}.png`) }).catch(() => {});
    }
  };
  const tokenAt = (p, t) => p.evaluate((x) => (Store.S.tokens.get(x) || {}).c, t);

  const host = await open('host', 1280, 800);
  let ann;
  let bob;
  let tok;
  await step('the host opens the page and puts a picture on the table', async () => {
    await host.goto(URL_);
    await live(host);
    await named(host, 'Dana');
    await host.evaluate(async () => {
      const cv = document.createElement('canvas');
      cv.width = 1400;
      cv.height = 980;
      const g = cv.getContext('2d');
      for (let i = 0; i < 6000; i++) {
        g.fillStyle = `hsl(${(i * 47) % 360} 50% 45%)`;
        g.fillRect((i * 97) % 1400, (i * 61) % 980, 24, 24);
      }
      const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
      await Store.Act.uploadMap(new File([b], 'Keep_20x14.jpg', { type: 'image/jpeg' }));
    });
  });
  await step('the host starts playing online', async () => {
    await host.click('#settingsBtn');
    await Promise.all([host.waitForEvent('load'), host.click('[data-act=host-start]')]);
    await live(host);
    await until(host, () => Store.S.p2p && Store.S.p2p.status === 'online');
  }, true);
  await step('two friends open the link, one on a phone, and see the map', async () => {
    const link = await host.evaluate(() => Store.inviteLink());
    ann = await open('ann', 1280, 800);
    bob = await open('bob', 390, 844);
    const t = Date.now();
    await Promise.all([ann, bob].map((p) => p.goto(link)));
    await Promise.all([ann, bob].map(live));
    const ms = Date.now() - t;
    await Promise.all([ann, bob].map((p) => until(p, () => (Store.S.maps.get(Store.activeScene().mapId) || {}).status === 'ready')));
    await named(ann, 'Ann');
    await named(bob, 'Bob');
    for (const p of [host, ann, bob]) await until(p, () => Store.S.peers.length === 3);
    return `there after ${ms} ms, with the map after ${Date.now() - t} ms at most`;
  }, true);
  await step('heroes and tokens: a friend’s move reaches everyone', async () => {
    for (const [p, name] of [[ann, 'Ash'], [bob, 'Birch']]) {
      await p.evaluate((n) => {
        const me = Store.S.me.pk;
        const id = Store.Act.saveChar(null, { name: n, owner: me, race: 'human', cls: 'fighter', level: 3, background: 'acolyte', base: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 }, asi: {}, skills: ['athletics'], weapons: ['longsword'], armor: 'chain-mail', feats: [], inv: [], coins: { gp: 100 } });
        Store.setMyChar(id);
        Store.Act.addToken({ id: 't' + n, scene: Store.activeScene().id, kind: 'pc', char: id, name: n, c: 2, r: n === 'Ash' ? 2 : 4, size: 1, color: '#93bbff', owner: me });
      }, name);
    }
    tok = 'tAsh';
    for (const p of [host, ann, bob]) await until(p, () => Store.S.tokens.size === 2);
    const t = Date.now();
    await ann.evaluate((x) => Store.Act.patchToken(x, { c: 6, r: 5 }), tok);
    for (const p of [host, bob]) await until(p, (x) => Store.S.tokens.get(x).c === 6, tok);
    return Date.now() - t + ' ms';
  });
  await step('chat, dice, a handout, walls, fog and a drawing arrive', async () => {
    await ann.evaluate(() => Chat.send('/r 1d20+3'));
    await bob.evaluate(() => Chat.send('Hello all'));
    await host.evaluate(() => {
      const s = Store.activeScene().id;
      Store.Act.put('journal', null, { title: 'Handout', body: 'Read me', see: 'all', edit: 'dm' });
      Store.Act.patchScene(s, { walls: [[70, 0, 70, 140, 'd'], [70, 140, 280, 140]], fog: { enabled: true, vision: 60, explored: {}, epoch: 0 } });
      Store.Act.addObj({ scene: s, k: 'draw', sh: 'rect', x: 100, y: 100, w: 200, h: 100, stroke: '#e2654f', sw: 4, ly: 'map' });
    });
    for (const p of [host, ann, bob]) await until(p, () => Store.S.log.some((e) => e.text === 'Hello all') && Store.S.log.some((e) => (e.rolls || []).length) && Store.S.journal.size === 1 && Store.S.objs.size === 1 && (Store.activeScene().walls || []).length === 2 && Board.x.fogOn());
  });
  await step('cards: two friends draw at the same moment, twelve times, and no card is out twice', async () => {
    const n = 40;
    await host.evaluate((k) => {
      const cards = Array.from({ length: k }, (x, i) => ({ id: 'k' + i, n: 'Card ' + i }));
      Store.Act.put('decks', 'dk', { name: 'Loot', cards, left: cards.map((c) => c.id), disc: [], open: 1, inf: 0, vis: 'all' });
    }, n);
    for (const p of [ann, bob]) await until(p, () => Store.S.decks.has('dk'));
    await Promise.all([ann, bob].map((p) => p.evaluate(async () => {
      for (let i = 0; i < 12; i++) await Table.drawByName('Loot');
    })));
    await until(host, () => [...Store.S.hands.values()].reduce((a, h) => a + Object.values(h.cards || {}).filter(Boolean).length, 0) === 24);
    const [out, left] = await host.evaluate(() => [[...Store.S.hands.values()].flatMap((h) => Object.values(h.cards || {}).filter(Boolean).map((c) => c.c)), Store.S.decks.get('dk').left]);
    expect(new Set(out).size === 24, `${24 - new Set(out).size} cards are in two hands`);
    expect(!out.some((c) => left.includes(c)), `${out.filter((c) => left.includes(c)).length} cards that were drawn are still in the deck`);
    expect(left.length === n - 24, `${left.length} cards left instead of ${n - 24}`);
  });
  await step('shop: both reach for the last potion, one gets it and only that one pays', async () => {
    await host.evaluate(() => Store.Act.put('shops', 'sh', { name: 'Apothecary', items: [{ id: 'p1', n: 'Healing potion', q: 1, cp: 5000 }], chest: 0, vis: 'all', open: 1, note: '' }));
    for (const p of [ann, bob]) {
      await until(p, () => Store.S.shops.has('sh'));
      await p.evaluate(() => Table.openShop('sh'));
      await p.waitForSelector('.sheet [data-act=buy]');
    }
    await Promise.all([ann, bob].map((p) => p.evaluate(() => document.querySelector('.sheet [data-act=buy]').click())));
    await until(host, () => [...Store.S.chars.values()].some((c) => (c.inv || []).length));
    await wait(900);
    const r = await host.evaluate(() => [...Store.S.chars.values()].map((c) => [(c.inv || []).length, c.coins.gp]).sort((a, b) => a[0] - b[0]));
    expect(JSON.stringify(r) === '[[0,100],[1,50]]', 'potions and gold: ' + JSON.stringify(r));
    for (const p of [ann, bob]) await p.evaluate(() => UI.kit.Sheet.close(true));
  });
  await step('music: the host’s own file (4 MB) plays for both friends at the same spot, also for one who comes later', async () => {
    await host.evaluate(async () => {
      const n = 4 * 1048576;
      const b = new Uint8Array(44 + n).fill(128);
      const v = new DataView(b.buffer);
      const put = (o, t) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
      put(0, 'RIFF');
      v.setUint32(4, 36 + n, true);
      put(8, 'WAVEfmt ');
      [[16, 16], [24, 44100], [28, 44100], [40, n]].forEach(([o, x]) => v.setUint32(o, x, true));
      [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([o, x]) => v.setUint16(o, x, true));
      put(36, 'data');
      await Music.addFiles([new File([b], 'road_song.wav', { type: 'audio/wav' })], { list: 'Travel' });
    });
    await until(host, () => Store.S.music.size === 1);
    const t = Date.now();
    const id = await host.evaluate(() => {
      window.song = [...Store.S.music.keys()][0];
      Music.play(song);
      return song;
    });
    const heard = (p) => until(p, (x) => Jukebox.state(x).s === 'play', id, 20000);
    await Promise.all([host, ann, bob].map(heard));
    const ms = Date.now() - t;
    await host.evaluate(() => Music.play(song, 60, true));
    for (const p of [host, ann, bob]) await until(p, (x) => Jukebox.state(x).s === 'play' && Jukebox.state(x).t > 59, id);
    const at = await Promise.all([host, ann, bob].map((p) => p.evaluate((x) => Jukebox.state(x).t, id)));
    expect(Math.max(...at) - Math.min(...at) < 1.5, 'not together: ' + at);
    await bob.reload();
    await live(bob);
    await heard(bob);
    const [h, b] = await Promise.all([host, bob].map((p) => p.evaluate((x) => Jukebox.state(x).t, id)));
    expect(Math.abs(h - b) < 1.5, `the one who came back is at ${b}, the host at ${h}`);
    await host.evaluate(() => Music.stopList(null));
    await until(bob, () => !Jukebox._live.size);
    return ms + ' ms until all three heard it';
  });
  await step('a friend gets in even when the host’s first words or its answer get lost on the way', async () => {
    const link = await host.evaluate(() => Store.inviteLink());
    const seen = () => host.evaluate(() => Store.S.peers.map((p) => p.presence.nm || '?').sort().join());
    const was = await seen();
    const both = await Promise.all([open('lost words', 900, 700, { words: 2, answers: 0 }), open('lost answer', 900, 700, { words: 0, answers: 1 })]);
    const ms = await Promise.all(both.map(async (p) => {
      const t0 = Date.now();
      await p.goto(link);
      await until(p, () => typeof Store !== 'undefined' && Store.S.loaded && !Store.S.offline && Store.S.scenes.size > 0 && Store.S.peers.some((x) => !x.isMe), null, 14000);
      return Date.now() - t0;
    }));
    // they leave like people do: a window that is simply gone would be missed only half a minute later
    await Promise.all(both.map((p) => p.goto('about:blank').then(() => p.context().close())));
    await until(host, (n) => Store.S.peers.length <= n, was.split(',').length).catch(async () => expect(false, `before: ${was}, after: ${await seen()}`));
    return ms.map((x) => (x / 1000).toFixed(1) + ' s').join(', ');
  });
  await step('the lobby drops out for a moment: everyone goes on playing, and nobody looks offline', async () => {
    lobbyBlinks();
    await until(host, () => Store.S.p2p.status !== 'online');
    await wait(500);
    await bob.evaluate(() => UI.kit.rollExpr('Bob', 'While it was away', '1d20'));
    for (const p of [host, ann]) await until(p, () => Store.S.log.some((e) => JSON.stringify(e).includes('While it was away')));
    await until(host, () => Store.S.p2p.status === 'online');
    await wait(3500); // by now their pages have found the lobby again
    for (const p of [ann, bob]) expect(await p.evaluate(() => !Store.S.offline && !Store.S.readOnly), p.label + ' looks offline');
  });
  await step('a friend whose phone changed networks is back by themselves', async () => {
    const t0 = Date.now();
    await bob.evaluate(() => (window.cut = 1));
    lobbyBlinks();
    await host.evaluate(() => Store.Act.put('journal', 'jnet', { title: 'New road', body: 'x', see: 'all' }));
    await until(bob, () => Store.S.journal.has('jnet') && !Store.S.offline, null, 16000);
    expect(Date.now() - t0 > 3000, 'the old line still worked, so this checked nothing');
    await bob.evaluate(() => UI.kit.rollExpr('Bob', 'Back again', '1d20'));
    await until(host, () => Store.S.log.some((e) => JSON.stringify(e).includes('Back again')));
    return ((Date.now() - t0) / 1000).toFixed(1) + ' s';
  });
  await step('a friend who reloads is back at the same table', async () => {
    await bob.reload();
    await live(bob);
    await until(bob, (x) => Store.S.tokens.has(x) && Store.S.peers.length === 3, tok);
  });
  await step('the host reloads: what friends do meanwhile is kept and arrives by itself', async () => {
    await ann.evaluate(() => (window.told = []));
    await host.reload({ waitUntil: 'commit' });
    // Ann moves before her page has even noticed, Bob after
    await ann.evaluate((x) => Board.x.moveToken(Store.S.tokens.get(x), 9, 5), tok);
    await until(bob, () => Store.S.offline);
    const t = Date.now();
    await bob.evaluate(() => Chat.send('Still here'));
    await live(host);
    await until(host, (x) => Store.S.tokens.get(x).c === 9 && Store.S.log.some((e) => e.text === 'Still here'), tok, 25000);
    const ms = Date.now() - t;
    for (const p of [ann, bob]) await until(p, (x) => Store.S.tokens.get(x).c === 9 && Store.S.log.some((e) => e.text === 'Still here') && !Store.S.offline, tok);
    const told = await ann.evaluate(() => window.told.join(' | '));
    expect(!/didn’t save/.test(told), 'Ann was told: ' + told);
    return `${ms} ms`;
  });
  await step('the host is gone for good: the friend is told, and the token goes back', async () => {
    await ann.evaluate(() => {
      window.told = [];
      Store.W.holdMs = 1500; // a minute in real life
    });
    await host.goto('about:blank'); // the tab is closed
    await until(ann, () => Store.S.offline, null, 20000);
    await ann.evaluate((x) => Board.x.moveToken(Store.S.tokens.get(x), 12, 5), tok);
    expect((await ann.evaluate((x) => (Board.x.pendingMove(x) || {}).c, tok)) === 12, 'the token doesn’t wait at its new square');
    await until(ann, (x) => window.told.some((m) => /didn’t save/.test(m)) && !Board.x.pendingMove(x), tok);
    expect((await tokenAt(ann, tok)) === 9, 'the token isn’t back where it was');
    expect(await ann.evaluate(() => window.told.some((m) => /kept and sent/.test(m))), 'nothing said that the move was being kept');
  });
  await step('the DM’s table is closed: a friend still reads the heroes, and is back by themselves when it opens', async () => {
    await bob.reload();
    await until(bob, () => typeof Store !== 'undefined' && Store.S.loaded && !!Store.S.cold, null, 12000);
    await until(bob, () => /table isn’t open.*You can read everything/.test(document.getElementById('coldNote').textContent));
    expect(await bob.evaluate(() => Store.S.chars.size > 0 && Store.S.readOnly && Store.S.mode === 'remote'), 'the heroes aren’t there');
    await host.goto(URL_);
    await until(bob, () => !Store.S.cold && !Store.S.offline && !Store.S.readOnly && document.getElementById('coldNote').hidden, null, 30000);
    // and nothing says any more that the table is closed
    await bob.evaluate(() => UI.kit.openPeople());
    const says = await bob.textContent('.sheet');
    expect(/playing at the DM’s table/.test(says) && !/isn’t open right now/.test(says), 'People and settings: ' + says.replace(/\s+/g, ' ').slice(0, 200));
    await bob.evaluate(() => UI.kit.Sheet.close(true));
    // opened from the home screen: the address has no invite link, it goes back to the table they were at
    const app = await bob.context().newPage();
    await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await app.goto(URL_);
    await until(app, () => typeof Store !== 'undefined' && Store.S.loaded && Store.S.p2p && Store.S.p2p.role === 'guest', null, 15000);
    await app.close();
  });
  if (SHOTS) for (const p of [ann, bob]) await p.screenshot({ path: path.join(SHOTS, `online-${p.label}.png`) }).catch(() => {});

  for (const p of pages) results.push([p.errs.length ? 'FAIL' : 'ok', p.label + ': no page errors', p.errs.slice(0, 3).join(' | ')]);
  results.forEach((r) => console.log(r.join(' | ')));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`online check: ${results.length - failed} ok, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
