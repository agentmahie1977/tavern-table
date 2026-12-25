#!/usr/bin/env node
/* Browser check of the ways to play that need no server: solo in one browser on a phone, and three simulated people on
   claude.ai (mock_claude.js), one of them with view-only access. It covers what check.py did before the screens changed.
   Run: node tools/check_modes.js [--shots dir]   (needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript' };
const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shell = () => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style></head><body>' + fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8') + '</body></html>';
(async () => {
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname;
    if (u === '/') return r.writeHead(200, { 'content-type': TYPES['.html'] }).end(shell());
    const m = /^\/data\/([a-z]+\.json)$/.exec(u);
    if (!m) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES['.json'] }).end(fs.readFileSync(path.join(ROOT, 'data', m[1])));
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const BASE = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) } : {});
  const watch = (p, label) => {
    p.setDefaultTimeout(6000);
    p.errs = [];
    p.label = label;
    p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 200)));
    return p;
  };
  const step = async (name, fn) => {
    try {
      const v = await fn();
      results.push(['ok', name, v === undefined ? '' : String(v).slice(0, 140)]);
    } catch (e) {
      results.push(['FAIL', name, String(e.message || e).split('\n').slice(0, 9).join(' ').slice(0, 700)]);
      if (SHOTS) await a.screenshot({ path: path.join(SHOTS, 'modes-fail.png') }).catch(() => {});
    }
  };
  const block = (ctx) => ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  const named = async (p, n) => {
    await p.waitForSelector('#nickFirst', { timeout: 4000 }).catch(() => {});
    if (await p.$('#nickFirst')) {
      await p.fill('#nickFirst', n);
      await p.press('#nickFirst', 'Enter');
    }
    await wait(250);
  };
  const until = (p, f, arg) => p.waitForFunction(f, arg);

  /* ---- a phone, solo */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await block(ctx);
  const a = watch(await ctx.newPage(), 'phone');
  await a.goto(BASE);
  await step('solo: starts with the rules', () => until(a, () => Store.S.mode === 'local' && !!Store.Data.rules && document.querySelectorAll('.rail button').length >= 5));
  await named(a, 'Dana');
  await step('solo: the sample dungeon', async () => {
    await a.click('[data-act=scene-sample]');
    await until(a, () => Store.S.scenes.size === 1 && document.querySelector('.mapimg') && !document.querySelector('.mapimg').hidden);
  });
  await step('solo: a quick hero, on the map, dragged', async () => {
    await a.click('.tab[data-tab=heroes]');
    await a.click('[data-act=new-hero] >> nth=0');
    await a.click('[data-act=quick]');
    await a.selectOption('#qb-cls', 'wizard');
    await a.fill('#qb-lvl', '5');
    await a.click('[data-act=make]');
    await a.click('.step[data-v=finish]');
    await a.click('[data-act=build-save]');
    await until(a, () => Store.S.chars.size === 1);
    if (await a.isVisible('[data-act=open-hero]')) await a.click('[data-act=open-hero]');
    await a.click('[data-act=place-token]');
    await until(a, () => document.querySelectorAll('.tok').length === 1);
    await wait(1300);
    if (SHOTS) await a.screenshot({ path: path.join(SHOTS, 'modes-drag.png') });
    const t0 = await a.evaluate(() => { const t = [...Store.S.tokens.values()][0]; return [t.c, t.r]; });
    const b = await (await a.$('.tok')).boundingBox();
    const [x, y, c] = [b.x + b.width / 2, b.y + b.height / 2, await a.evaluate(() => Board.x.grid.size * Board.x.V.z)];
    await a.mouse.move(x, y);
    await a.mouse.down();
    for (let i = 1; i <= 8; i++) await a.mouse.move(x + (c * i) / 8, y);
    await a.mouse.up();
    await wait(400);
    const t1 = await a.evaluate(() => { const t = [...Store.S.tokens.values()][0]; return [t.c, t.r]; });
    if (t1[0] !== t0[0] + 1) throw new Error(`token went from ${t0} to ${t1}`);
  });
  await step('solo: an area with saves and damage', async () => {
    await a.evaluate(async () => {
      const t = [...Store.S.tokens.values()][0];
      await UI.kit.deployMonsters([{ i: 'goblin', n: 2 }], { hidden: false, hpMode: 'avg' });
      const g = [...Store.S.tokens.values()].filter((x) => x.kind === 'monster');
      const p = Board.x.cellCenter(g[0].c, g[0].r);
      const id = Store.Act.addTemplate({ scene: t.scene, shape: 'circle', size: 20, x: p[0], y: p[1], rot: 0, color: '#ff7a2a', name: 'Fire', roll: '8d6', save: 'dex', dc: 15, half: 1, by: Store.S.me.pk, ts: Date.now() });
      setTimeout(() => UI.openTemplateSheet(id || [...Store.S.tpls.values()][0].id), 300);
    });
    await a.waitForSelector('.sheet [data-act=roll-saves]');
    const hp = () => a.evaluate(() => [...Store.S.tokens.values()].filter((t) => t.kind === 'monster').map((t) => t.hp).join());
    const was = await hp();
    await a.click('.sheet [data-act=roll-saves]');
    await a.click('.sheet [data-act=roll-dmg]');
    await a.click('.sheet [data-act=apply]');
    await wait(300);
    const now = await hp();
    if (now === was) throw new Error('hit points stayed ' + was);
    if (await a.$('.sheet [data-close]')) await a.click('.sheet [data-close]');
    return `${was} to ${now}`;
  });
  await step('solo: printing a hero with tampered numbers runs nothing', async () => {
    const r = await a.evaluate(async () => {
      const bad = (n) => `<img src=x onerror="parent.ran.push('${n}')"><script>parent.ran.push('${n} script')</` + 'script>';
      window.ran = [];
      window.printed = '';
      const c = { name: bad('name'), owner: 'someone-else', race: 'human', cls: 'wizard', level: 3, background: 'acolyte', base: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }, asi: {}, skills: [], feats: ['gone'], inv: [], coins: {}, spells: ['fire-bolt'], notes: bad('notes') };
      // what another player's browser saved for an entry only they can see, with code where numbers belong
      const d = JSON.parse(JSON.stringify(Core.snapDerived(Store.derived(Object.assign({ id: 'x' }, c)))));
      d.level = bad('level');
      d.resources = [{ key: 'c:1', n: bad('tracker'), max: -2, reset: 'long', die: bad('die') }];
      d.casts = [{ n: 'Wizard', dc: bad('dc'), atk: bad('atk'), ab: 'int' }];
      d.cast.slots = [bad('slots'), 2];
      c.snap = JSON.stringify({ v: Core.SNAP_V, by: 'someone-else', k: Core.buildKey(c), h: 'h', priv: ['hb-gone'], d, at: 1 });
      const id = Store.Act.saveChar(null, c);
      await new Promise((ok) => setTimeout(ok, 300));
      const ch = Store.S.chars.get(id);
      const used = !!Store.derived(ch).snapBy;
      const put = document.body.appendChild;
      document.body.appendChild = function (n) {
        if (n.tagName === 'IFRAME') {
          window.printed = n.srcdoc;
          n.addEventListener('load', () => (n.contentWindow.print = () => {}), true);
        }
        return put.call(this, n);
      };
      Hero.printHero(ch);
      await new Promise((ok) => setTimeout(ok, 700));
      document.body.appendChild = put;
      Store.Act.deleteChar(id);
      const doc = new DOMParser().parseFromString(window.printed, 'text/html');
      return { used, ran: window.ran, tags: doc.querySelectorAll('img, script').length, len: window.printed.length };
    });
    if (!r.used) throw new Error('the tampered numbers weren’t used, so this checked nothing');
    if (r.ran.length || r.tags || r.len < 2000) throw new Error(JSON.stringify(r));
  });
  await step('solo: everything is still there after a reload', async () => {
    const n = await a.evaluate(() => [Store.S.scenes.size, Store.S.tokens.size, Store.S.chars.size].join());
    await a.reload();
    await until(a, (x) => !!Store.Data.rules && [Store.S.scenes.size, Store.S.tokens.size, Store.S.chars.size].join() === x, n);
    return n;
  });
  if (SHOTS) await a.screenshot({ path: path.join(SHOTS, 'modes-solo.png') });

  /* ---- three people on claude.ai */
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await block(ctx2);
  await ctx2.addInitScript(fs.readFileSync(path.join(ROOT, 'tools', 'mock_claude.js'), 'utf8'));
  const join = async (uid, name, role, own, ahead) => {
    const p = watch(await ctx2.newPage(), name);
    if (ahead) await p.addInitScript(`{ const right = Date.now.bind(Date); Date.now = () => right() + ${ahead}; }`);
    await p.goto(`${BASE}?mock=1&uid=${uid}&name=${name}&role=${role}${own ? '&owner=1' : ''}`);
    await until(p, () => Store.S.mode === 'remote' && !!Store.Data.rules);
    await named(p, name);
    return p;
  };
  const ann = await join('u_ann', 'Ann', 'editor', true);
  const bob = await join('u_bob', 'Bob', 'editor');
  const cat = await join('u_cat', 'Cat', 'viewer', false, 3600000); // her clock is an hour ahead
  await step('claude.ai: a scene shows up for everyone', async () => {
    await ann.evaluate(() => Store.Act.newBlankScene(24, 16, 'Crossroads'));
    for (const p of [bob, cat]) await until(p, () => Store.activeScene() && Store.activeScene().name === 'Crossroads');
    await until(ann, () => new Set(Store.S.peers.map((p) => p.presence && p.presence.pk).filter(Boolean)).size === 3);
  });
  await step('claude.ai: a hero and a token reach the others, and a drag is seen live', async () => {
    await bob.evaluate(async () => {
      Store.Act.saveChar('mira', { owner: Store.S.me.pk, name: 'Mira', race: 'elf', subrace: 'high-elf', cls: 'rogue', level: 3, background: 'acolyte', method: 'array', base: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 }, skills: ['stealth'], weapons: ['dagger'], spells: [], feats: [], conds: [] });
      Store.Act.addToken({ scene: await Store.Act.ensureScene(), kind: 'pc', char: 'mira', c: 3, r: 3, size: 1, owner: Store.S.me.pk, ts: Date.now() });
    });
    await until(cat, () => document.querySelectorAll('.tok').length === 1);
    await wait(500);
    const b = await (await bob.$('.tok')).boundingBox();
    const [x, y, c] = [b.x + b.width / 2, b.y + b.height / 2, await bob.evaluate(() => Board.x.grid.size * Board.x.V.z)];
    await bob.mouse.move(x, y);
    await bob.mouse.down();
    for (let i = 1; i <= 7; i++) await bob.mouse.move(x + (c * 3 * i) / 7, y);
    await until(ann, () => !!document.querySelector('.tok.remote'));
    await bob.mouse.up();
    await until(ann, () => [...Store.S.tokens.values()][0].c === 6);
  });
  await step('claude.ai: someone with view-only access rolls, draws and writes through another page', async () => {
    await cat.click('.side-tab[data-tab=log]');
    await cat.fill('#diceExpr', '1d20+4');
    await cat.press('#diceExpr', 'Enter');
    await until(ann, () => Store.S.log.some((e) => e.who === 'Cat' && e.rolls));
    await cat.evaluate(() => {
      Store.Act.put('journal', 'jcat', { title: 'Cat’s notes', body: 'Hello', see: 'all' });
      Store.Act.saveChar('brin', { owner: Store.S.me.pk, name: 'Brindle', race: 'halfling', cls: 'bard', level: 2, base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 }, weapons: [], spells: [], feats: [], conds: [] });
    });
    await until(ann, () => Store.S.journal.has('jcat') && Store.S.chars.has('brin'));
  });
  await step('claude.ai: the DM’s ping brings everyone’s view along, a player’s doesn’t', async () => {
    const view = (p) => p.evaluate(() => [Board.x.V.tx, Board.x.V.ty].map(Math.round).join());
    const was = await view(cat);
    await bob.evaluate(() => Store.Act.ping(200, 200, true));
    await until(cat, () => !!document.querySelector('.ping'));
    await wait(300);
    if ((await view(cat)) !== was) throw new Error('a player moved someone’s view');
    await ann.evaluate(() => Store.Act.ping(200, 200, true));
    await until(cat, (x) => [Board.x.V.tx, Board.x.V.ty].map(Math.round).join() !== x, was);
  });
  await step('claude.ai: a second campaign with its own DM, table and page; a view-only friend joins it', async () => {
    const opened = (p, main) => until(p, (m) => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules && !window.old && (Store.S.camp === 'main') === m, !!main);
    const old = (p) => p.evaluate(() => (window.old = 1));
    await bob.click('#campBtn');
    await bob.click('.camps-in.list [data-act=new]');
    await bob.fill('#cpName', 'Under the Ice');
    await bob.fill('#cpDesc', 'Cold and dark.');
    await old(bob);
    await bob.click('.sheet button[type=submit]');
    await opened(bob);
    await bob.waitForSelector('.camps-in.page .camp-title h1:text-is("Under the Ice")');
    if (!(await bob.evaluate(() => Store.S.dm && !Store.S.chars.size && !Store.S.tokens.size))) throw new Error('Bob isn’t its DM, or the other table shows');
    await bob.evaluate(() => Store.Act.saveAbout({ notes: 'Bring a coat' }));
    await cat.click('#campBtn');
    await old(cat);
    await cat.click('.camp-card:has(.camp-name:text-is("Under the Ice")) .btn[data-act=page]');
    await opened(cat);
    await until(cat, () => /You’re a player/.test(document.querySelector('.camps-in.page').textContent) && /Bring a coat/.test(document.querySelector('.camps-in.page').textContent) && /Bob.*here now/.test(document.querySelector('.o-players').textContent));
    if (await cat.evaluate(() => Store.S.dm || !!document.querySelector('.camps-in.page [data-act=edit]'))) throw new Error('Cat is a DM there');
    if (SHOTS) for (const [p, n] of [[bob, 'dm'], [cat, 'player']]) await p.screenshot({ path: path.join(SHOTS, `modes-camp-${n}.png`) });
    if (await ann.evaluate(() => Store.S.peers.some((p) => p.presence && p.presence.nm === 'Bob' && Store.S.camp === p.presence.cp))) throw new Error('Bob still shows at the first table');
    for (const p of [bob, cat]) {
      await p.click('.camps-bar [data-act=list]');
      if (SHOTS && p === bob) await p.screenshot({ path: path.join(SHOTS, 'modes-camps.png') });
      await old(p);
      await p.click('.camp-card:has(.camp-name:text-is("Main campaign")) .btn[data-act=play]');
      await opened(p, true);
    }
    await until(ann, () => new Set(Store.S.peers.map((p) => p.presence && p.presence.pk).filter(Boolean)).size === 3);
  });
  await step('claude.ai: the page’s owner is the DM, whatever a friend’s own device says, and the music is the DM’s', async () => {
    await bob.evaluate(() => {
      Store.LS.set('tt.role', 'dm'); // what he is at his own table
      window.old = 1;
      location.reload();
    });
    await until(bob, () => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules && !window.old);
    const look = (p) => p.evaluate(() => {
      UI.kit.openPeople();
      const role = !!document.querySelector('.sheet [data-act=role]');
      const says = /Its DM can make you a DM too/.test(document.querySelector('.sheet').textContent);
      UI.kit.Sheet.close(true);
      UI.kit.show('tools');
      document.querySelector('.tool-tab[data-t=music]').click();
      return [Store.S.dm, role, says, !!document.querySelector('[data-act=mu-mute]'), !!document.querySelector('[data-act=mu-add], [data-act=mu-play], [data-act=mu-amb]')].map(Number).join('');
    });
    const r = [await look(ann), await look(bob), await look(cat)].join();
    if (r !== '11011,00110,00110') throw new Error('DM, a switch, how to become one, own volume, buttons: ' + r);
  });
  await step('claude.ai: cards, shops and music work there too', async () => {
    await ann.evaluate(() => {
      Store.Act.put('decks', 'd1', { name: 'Cards', cards: [{ id: 'a', n: 'A' }, { id: 'b', n: 'B' }], left: ['a', 'b'], disc: [], open: 1, vis: 'all' });
      Store.Act.put('music', 'm1', { name: 'Rain', syn: 'rain', vol: 0.5, loop: 1, play: { on: 1, at: Date.now(), pos: 0 } });
    });
    await until(bob, () => Store.S.decks.has('d1') && Store.S.music.has('m1'));
    await bob.click('.side-tab[data-tab=tools]');
    await bob.click('.tool-tab[data-t=cards]');
    await bob.click('[data-act=cd-draw]');
    await until(ann, () => Store.S.decks.get('d1').left.length === 1);
  });
  await step('claude.ai: a song from the DM’s device plays at the same spot for the others, also on a clock that’s an hour ahead', async () => {
    await ann.evaluate(async () => {
      const n = 60 * 8000;
      const b = new Uint8Array(44 + n).fill(128);
      const v = new DataView(b.buffer);
      const put = (o, t) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
      put(0, 'RIFF');
      v.setUint32(4, 36 + n, true);
      put(8, 'WAVEfmt ');
      [[16, 16], [24, 8000], [28, 8000], [40, n]].forEach(([o, x]) => v.setUint32(o, x, true));
      [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([o, x]) => v.setUint16(o, x, true));
      put(36, 'data');
      await Music.addFiles([new File([b], 'long_road.wav', { type: 'audio/wav' })], {});
    });
    await until(ann, () => [...Store.S.music.values()].some((m) => m.name === 'long road' && m.dur === 60));
    const id = await ann.evaluate(() => [...Store.S.music.values()].find((m) => m.name === 'long road').id);
    await ann.evaluate((x) => Music.play(x), id);
    for (const p of [ann, bob, cat]) await until(p, (x) => Jukebox.state(x).s === 'play', id);
    await ann.evaluate((x) => Music.play(x, 30, true), id); // the DM moves the bar
    for (const p of [ann, bob, cat]) await until(p, (x) => Jukebox.state(x).t > 30, id);
    const at = await Promise.all([ann, bob, cat].map((p) => p.evaluate((x) => Jukebox.state(x).t, id)));
    if (Math.max(...at) - Math.min(...at) > 1.5) throw new Error('not together: ' + at);
    await ann.evaluate(() => Music.stopList(null));
    await until(cat, () => !Jukebox._live.size);
    return at.map((t) => t.toFixed(1)).join(', ');
  });
  await step('claude.ai: what its frame can’t do isn’t offered, and printing saves a page to print', async () => {
    const seen = await ann.evaluate(async () => {
      const out = [];
      const look = (n) => document.querySelectorAll('[data-act=watch], [data-act=pop], [data-act=mu-url], [data-act=host-start]').forEach((e) => out.push(n + ': ' + e.dataset.act));
      const w = () => new Promise((r) => setTimeout(r, 60));
      UI.kit.openPeople();
      await w();
      look('people');
      UI.kit.Sheet.close(true);
      Chat.settingsSheet();
      await w();
      look('chat');
      UI.kit.Sheet.close(true);
      UI.show('tools');
      await w();
      document.querySelector('.tool-tab[data-t=music]').click();
      await w();
      look('music');
      return out;
    });
    if (seen.length) throw new Error('offered: ' + seen.join(', '));
    if (!(await a.evaluate(() => (UI.kit.openPeople(), !!document.querySelector('[data-act=host-start]') && !!document.querySelector('[data-act=watch]'))))) throw new Error('missing outside claude.ai');
    const page = await ann.evaluate(async () => {
      Hero.printHero([...Store.S.chars.values()][0]);
      await new Promise((r) => setTimeout(r, 200));
      const [n, d] = Object.entries(window.savedFiles)[0] || [];
      return [n, d && (d.text ? await d.text() : String(d)).slice(0, 15)];
    });
    if (!/\.html$/.test(page[0]) || page[1] !== '<!doctype html>') throw new Error('saved: ' + JSON.stringify(page));
    return page[0];
  });
  for (const p of [a, ann, bob, cat]) results.push([p.errs.length ? 'FAIL' : 'ok', p.label + ': no page errors', p.errs.slice(0, 3).join(' | ')]);
  results.forEach((r) => console.log(r.join(' | ')));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`modes check: ${results.length - failed} ok, ${failed} failed`);
  await browser.close();
  srv.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
