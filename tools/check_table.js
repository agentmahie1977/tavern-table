#!/usr/bin/env node
/* Browser check for everything around the map, with two real accounts: a DM on a wide screen and a player on a
   phone. Chat, whispers and secret rolls, the journal, a book imported whole (all invented), cards, shops,
   offered heroes, a split party, music, and what each of them must never be sent.
   Run: node tools/check_table.js [--php] [--shots dir]   (needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Core = require('../src/core.js');

const ROOT = path.join(__dirname, '..');
const PHP = process.argv.includes('--php');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const results = [];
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

(async () => {
  const PORT = await freePort();
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-table-'));
  let srv;
  if (PHP) {
    const conf = path.join(DATA, 'config.php');
    fs.writeFileSync(conf, `<?php return array('accounts' => true, 'data_dir' => ${JSON.stringify(path.join(DATA, 'db'))}, 'poll_fast' => 250, 'poll_slow' => 500);`);
    srv = spawn('php', ['-S', '127.0.0.1:' + PORT, '-t', path.join(ROOT, 'dist-php'), path.join(ROOT, 'php', 'router.php')], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '6' }) });
    srv.stderr.on('data', (d) => /PHP (Fatal|Warning|Notice|Parse)/.test(String(d)) && process.stderr.write('php: ' + d));
    await wait(800);
  } else {
    srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--accounts', '--port', String(PORT), '--data', DATA], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((res) => srv.stdout.on('data', (d) => String(d).includes('running') && res()));
  }
  const URL = `http://localhost:${PORT}/`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) } : {});
  const open = async (label, o) => {
    const ctx = await browser.newContext(o);
    await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    p.errs = [];
    p.label = label;
    p.on('pageerror', (e) => p.errs.push(String(e)));
    p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && p.errs.push(m.text().slice(0, 200)));
    await p.goto(URL, { waitUntil: 'domcontentloaded' });
    return p;
  };
  const dm = await open('dm', { viewport: { width: 1360, height: 900 } });
  const pl = await open('player', { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const step = async (name, fn) => {
    try {
      const v = await fn();
      results.push(['ok', name, v === undefined ? '' : JSON.stringify(v).slice(0, 160)]);
    } catch (e) {
      results.push(['FAIL', name, String(e.message || e).split('\n')[0].slice(0, 260)]);
      if (SHOTS) for (const p of [dm, pl]) await p.screenshot({ path: path.join(SHOTS, `fail-${results.length}-${p.label}.png`) }).catch(() => {});
      for (const p of [dm, pl]) await p.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close(true)).catch(() => {});
    }
  };
  const shot = (p, n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, n + '.png') }) : null);
  const register = async (p, name) => {
    await p.waitForSelector('#signin #siName', { timeout: 15000 });
    if (!(await p.isVisible('#siPass2'))) await p.click('#signin [data-m=create]');
    await p.fill('#siName', name);
    await p.fill('#siPass', 'lanternlight');
    await p.fill('#siPass2', 'lanternlight');
    await p.click('#siGo');
    await p.waitForFunction('typeof Store !== "undefined" && Store.S.loaded && Store.S.server && Store.S.accountsMode && !!Store.Data.rules', null, { timeout: 15000 });
  };
  const tab = async (p, t) => {
    await p.click(`[data-tab=${t}] >> visible=true`);
    await wait(120);
  };
  const say = async (p, t) => {
    await p.fill('#diceExpr', t);
    await p.press('#diceExpr', 'Enter');
    await wait(100);
  };
  const until = (p, f, arg) => p.waitForFunction(f, arg, { timeout: 7000 });
  // everything this browser has been sent, as text
  const sent = (p) => p.evaluate(() => JSON.stringify(['journal', 'dmdocs', 'objs', 'macros', 'rolltables', 'decks', 'hands', 'music', 'files', 'shops', 'tokens', 'init', 'encs', 'hb', 'chars', 'lib'].map((k) => [...Store.S[k].entries()])) + JSON.stringify(Store.S.log));

  await register(dm, 'Dana');
  await register(pl, 'Pip');
  const pip = await pl.evaluate('Store.S.me.pk');

  await step('chat: talk, rolls inside sentences and a whisper arrive', async () => {
    await tab(dm, 'log');
    await tab(pl, 'log');
    await say(dm, 'Welcome **all**, roll [[2d6+3]]');
    await until(pl, () => document.querySelector('#p-log .entry .ir') && /Welcome all/.test(document.querySelector('#p-log').textContent));
    await say(dm, '/w Pip the KEYSTONE is under the mat');
    await until(pl, () => /KEYSTONE/.test(document.querySelector('#p-log').textContent));
    await say(pl, '/reply thanks for WHISPERBACK');
    await until(dm, () => /WHISPERBACK/.test(document.querySelector('#p-log').textContent));
    await shot(pl, 'chat-phone');
  });
  await step('chat: hidden and secret rolls stay with those who may see them', async () => {
    await say(dm, '/gmroll 1d20+90');
    await say(pl, '/sr 1d20+500');
    await until(dm, () => Store.S.log.some((e) => e.sec && e.rolls));
    await wait(700);
    const p = await pl.evaluate(() => [Store.S.log.some((e) => e.priv), Store.S.log.filter((e) => e.sec).map((e) => !!e.rolls)]);
    expect(p[0] === false, 'the player was sent the DM’s hidden roll');
    expect(p[1].length === 1 && p[1][0] === false, 'the roller was sent their own secret result: ' + JSON.stringify(p[1]));
    expect(!/5(0[1-9]|1\d|20)/.test(await pl.textContent('#logList')), 'a secret total shows');
  });
  await step('chat: a macro with a question and a number from the sheet', async () => {
    await pl.evaluate(() => Store.Act.saveChar('pipA', { name: 'Tam', owner: Store.S.me.pk, race: 'human', cls: 'fighter', level: 3, base: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 }, weapons: ['longsword'], conds: [], spells: [], feats: [], coins: { gp: 12 } }));
    await until(pl, () => Store.S.chars.has('pipA'));
    await pl.evaluate(() => Store.setMyChar('pipA'));
    await say(pl, '/r 1d20+@{str_mod}+?{Bonus|2} to hit');
    await pl.fill('.sheet input[data-q="0"]', '4');
    await pl.click('.sheet [data-act=go]');
    await until(pl, () => Store.S.log.some((e) => e.label === 'to hit' && e.rolls[0].e.replace(/\s/g, '') === '1d20+3+4'));
    await say(pl, '%{Tam|Longsword}');
    await until(dm, () => Store.S.log.some((e) => e.label === 'Longsword'));
  });
  await step('journal: a shared page opens for the player, its DM notes and secret pages never leave', async () => {
    await dm.evaluate((id) => {
      const a = Store.Act.put('journal', null, { title: 'Harbor', body: 'Ships *leave* at dawn.', see: 'all', tags: ['sea'] });
      Store.Act.dmNote('j-' + a, { body: 'HARBORSECRET' });
      Store.Act.put('journal', null, { title: 'Villain', body: 'VILLAINPLAN', see: 'dm' });
      Store.Act.put('journal', 'jpip', { title: 'For Pip', body: 'Your aunt wrote.', see: [id], edit: [id] });
    }, pip);
    await tab(pl, 'journal');
    await until(pl, () => /Harbor/.test(document.querySelector('#p-journal').textContent) && /For Pip/.test(document.querySelector('#p-journal').textContent));
    const all = await sent(pl);
    expect(!/HARBORSECRET|VILLAINPLAN/.test(all), 'a DM secret reached the player');
    await tab(dm, 'journal');
    await dm.click('.row:has-text("Harbor") [data-act=j-show]');
    await pl.waitForSelector('.sheet:has-text("Ships leave at dawn")');
    await shot(pl, 'journal-phone');
    await pl.click('.sheet [data-close]');
    const ok = await pl.evaluate(() => Promise.all([Store.Act.patch('journal', 'jpip', { body: 'Pip wrote back.' }), Store.Act.patch('journal', 'jpip', { see: 'all' })]));
    expect(ok[0] === true && ok[1] === false, 'edit rights wrong: ' + JSON.stringify(ok));
  });

  // a book the player owns: everything here is made up, and stands in for a paid one
  const book = Core.bookSample();
  book.origin = 'official';
  book.book = 'Pretend paid book';
  const words = JSON.stringify(book).replace(/"desc":"/g, '"desc":"HUSHWORD ');
  await step('book: the review shows whole entries and no gaps; it stays private', async () => {
    await tab(pl, 'homebrew');
    await pl.click('[data-act=hb-book]');
    await pl.fill('#bk-text', words);
    await pl.click('[data-act=bk-read]');
    await pl.waitForSelector('[data-act=bk-save]');
    const gaps = await pl.evaluate(() => [...document.querySelectorAll('#p-homebrew .badge.red')].map((x) => x.textContent));
    expect(!gaps.length, 'gaps: ' + gaps);
    expect((await pl.evaluate(() => document.querySelector('#p-homebrew').scrollWidth - document.querySelector('#p-homebrew').clientWidth)) <= 0, 'the review is wider than the phone');
    await shot(pl, 'review-phone');
    await pl.click('.row:has-text("Order of the Lantern") [data-act=bk-look]');
    await pl.waitForSelector('.sheet:has-text("Guiding Glow")');
    await shot(pl, 'book-phone');
    await pl.click('.sheet [data-close]');
    await pl.click('[data-act=bk-save]');
    await until(pl, () => Store.S.hb.size >= 9);
    const r = await pl.evaluate(() => [...Store.S.hb.values()].map((f) => [f.kind, f.vis, f.origin]));
    expect(r.every((x) => x[1] === 'me' && x[2] === 'official'), 'not private: ' + JSON.stringify(r));
  });
  await step('book: missing parts are pointed out, and importing again replaces the old entry', async () => {
    const thin = JSON.parse(words);
    thin.items = thin.items.filter((x) => x.name === 'Order of the Lantern');
    const whole = JSON.stringify(thin);
    thin.items[0].features.forEach((f) => (f.effects = (f.effects || []).filter((e) => e.t !== 'options')));
    await pl.click('[data-act=hb-back]').catch(() => {});
    await pl.click('[data-act=hb-book]');
    await pl.fill('#bk-text', JSON.stringify(thin));
    await pl.click('[data-act=bk-read]');
    await wait(300);
    await shot(pl, 'gaps-phone');
    const t = await pl.textContent('#p-homebrew');
    expect(/Incomplete/i.test(t), 'no gap shown for a subclass whose options are missing');
    await pl.fill('#bk-text', whole).catch(async () => {
      await pl.click('[data-act=hb-back]');
      await pl.click('[data-act=hb-book]');
      await pl.fill('#bk-text', whole);
    });
    await pl.click('[data-act=bk-read]');
    await wait(300);
    const id = await pl.evaluate(() => [...Store.S.hb.values()].find((f) => f.name === 'Order of the Lantern').id);
    const rep = await pl.$('[data-act=bk-rep]');
    expect(rep, 'no Replace choice for an entry that is already here');
    if ((await rep.getAttribute('aria-pressed')) !== 'true') await rep.click();
    await pl.click('[data-act=bk-save]');
    await wait(900);
    const same = await pl.evaluate(() => [...Store.S.hb.values()].filter((f) => f.name === 'Order of the Lantern').map((f) => [f.id, f.vis]));
    expect(same.length === 1 && same[0][0] === id && same[0][1] === 'me', 'replaced wrongly: ' + JSON.stringify(same));
  });
  await step('book: a hero with it picks options, spends dice; the DM sees numbers and names, not the text', async () => {
    const r = await pl.evaluate(async () => {
      const sub = [...Store.S.hb.values()].find((f) => f.kind === 'subclass');
      Store.Act.patchChar('pipA', { subclass: 'hb-' + sub.id, level: 3 });
      await new Promise((ok) => setTimeout(ok, 600));
      const d = Store.derived(Store.S.chars.get('pipA'));
      const c = d.choices.find((x) => x.kind === 'options');
      Store.Act.patchChar('pipA', { picks: { [c.key]: c.options.slice(0, 2).map((o) => o.id) } });
      await new Promise((ok) => setTimeout(ok, 600));
      const d2 = Store.derived(Store.S.chars.get('pipA'));
      const pool = d2.resources.find((x) => /Lantern/.test(x.n));
      return { choose: c.n || c.max, pool: [pool.max, pool.die], acts: d2.abilities.map((a) => a.name || a.n || '').join('|') };
    });
    expect(r.pool[0] === 4 && r.pool[1] === 'd8', 'pool: ' + JSON.stringify(r));
    await until(dm, () => { const d = Store.derived(Store.S.chars.get('pipA')); return d && d.resources.some((x) => /Lantern/.test(x.n) && x.max === 4); });
    const all = await sent(dm);
    expect(!/HUSHWORD/.test(all), 'the private text reached the DM');
    await tab(dm, 'heroes');
    await dm.click('[data-act=open-hero][data-id=pipA]');
    await wait(300);
    const t = await dm.textContent('#p-heroes');
    expect(/Dazzle/.test(t) && /Lantern/.test(t), 'the DM can’t see which options were chosen');
    expect(!/HUSHWORD/.test(t) && /only|Only/.test(t), 'text shown to the DM');
    await tab(pl, 'heroes');
    await pl.click('[data-act=open-hero][data-id=pipA]');
    await wait(300);
    expect(/HUSHWORD/.test(await pl.textContent('#p-heroes')), 'the owner can’t read the text on their own sheet');
    await shot(pl, 'sheet-phone');
    return r;
  });
  await step('cards: a hand is seen only by its holder; a player draws from an open deck', async () => {
    await tab(dm, 'tools');
    await dm.click('.tool-tab[data-t=cards]');
    await dm.click('[data-act=cd-new][data-v=std]');
    await until(pl, () => Store.S.decks.size === 1);
    await tab(pl, 'tools');
    await pl.click('.tool-tab[data-t=cards]');
    await pl.click('[data-act=cd-draw]');
    await until(pl, () => document.querySelectorAll('#p-tools .hand .pcard').length === 1);
    await dm.click('[data-act=cd-draw]');
    await until(pl, () => [...Store.S.hands.values()].some((h) => h.n === 1));
    const h = await pl.evaluate(() => [...Store.S.hands.values()].filter((x) => x.owner !== Store.S.me.pk).map((x) => 'cards' in x));
    expect(h.length && h.every((x) => !x), 'the player was sent the DM’s cards');
    await until(pl, () => [...Store.S.decks.values()][0].left.length === 50).catch(async () => {
      throw new Error('cards left: ' + JSON.stringify([await dm.evaluate(() => [[...Store.S.decks.values()].map((d) => d.left.length), [...Store.S.hands.values()]]), await pl.evaluate(() => [...Store.S.decks.values()].map((d) => d.left.length))]));
    });
  });
  await step('shop: the player buys with their coins and the item arrives with its explanation', async () => {
    await dm.evaluate(async () => {
      await Store.loadData('gear');
      const g = Store.Data.gear.gear.find((x) => x.n === 'Rope, hempen (50 feet)') || Store.Data.gear.gear.find((x) => /Rope/.test(x.n));
      Store.Act.put('shops', 'shop1', { name: 'Corner store', vis: 'all', open: 1, items: [Object.assign(Hero.newItem({ gear: g }), { cp: 250, q: 2 })] });
      Store.Act.put('shops', 'shop2', { name: 'HIDDENVAULT', vis: 'dm', open: 1, items: [] });
    });
    await pl.click('.tool-tab[data-t=shops]');
    await pl.click('[data-act=sh-open]');
    await pl.click('.sheet [data-act=buy]');
    await until(pl, () => (Store.S.chars.get('pipA').inv || []).length === 1 && Store.S.shops.get('shop1').items[0].q === 1);
    const coins = await pl.evaluate(() => [Table.cpOf(Store.S.chars.get('pipA').coins), Store.S.shops.has('shop2')]);
    expect(coins[0] === 950 && !coins[1], 'purse or hidden shop: ' + JSON.stringify(coins));
    await shot(pl, 'shop-phone');
    await pl.click('.sheet [data-close]');
  });
  await step('heroes: the DM offers one, the player takes it', async () => {
    await dm.evaluate(() => Store.Act.saveChar('spare', { name: 'Orla', owner: '', claim: 1, race: 'elf', cls: 'wizard', level: 1, base: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 }, conds: [], spells: [], feats: [], weapons: [] }));
    await until(pl, () => Store.S.chars.has('spare'));
    await tab(pl, 'heroes');
    if (await pl.$('[data-act=hero-back]')) await pl.click('[data-act=hero-back]');
    await pl.click('[data-act=hero-take][data-id=spare]');
    await until(dm, (id) => Store.S.chars.get('spare').owner === id && !Store.S.chars.get('spare').claim, pip);
  });
  await step('scenes: split the party, and only the DM’s own view moves when they look around', async () => {
    const ids = await dm.evaluate(async () => [await Store.Act.newBlankScene(20, 14, 'Tavern'), await Store.Act.newBlankScene(20, 14, 'Cellar')]);
    await dm.evaluate((id) => Store.Act.setGame({ scene: id, split: { [[...Store.S.accounts.entries()].find(([, a]) => a.name === 'Pip')[0]]: 0 } }), ids[0]);
    await until(pl, (id) => Store.activeScene().id === id, ids[0]);
    await dm.evaluate((id) => Store.setView(id), ids[1]);
    await wait(500);
    expect((await pl.evaluate(() => Store.activeScene().id)) === ids[0], 'the player followed the DM’s look');
    await dm.evaluate(([p, id]) => Store.Act.setGame({ split: { [p]: id } }), [pip, ids[1]]);
    await until(pl, (id) => Store.activeScene().id === id, ids[1]);
    await dm.evaluate((p) => Store.Act.setGame({ split: { [p]: 0 } }), pip);
    await until(pl, (id) => Store.activeScene().id === id, ids[0]);
  });
  await step('map: hidden things, DM layer, drawings and doors follow the rules', async () => {
    const sid = await dm.evaluate(() => {
      Store.setView(null);
      const id = Store.S.game.scene;
      Store.Act.addToken({ id: 'ghost', scene: id, kind: 'monster', name: 'LURKER', hidden: 1, c: 3, r: 3, size: 1, hp: 5, max: 5 });
      Store.Act.addObj({ scene: id, k: 'text', text: 'GMLAYERNOTE', x: 10, y: 10, w: 100, h: 40, fs: 30, ly: 'gm' });
      Store.Act.patchScene(id, { walls: [[100, 100, 200, 100, 'd'], [200, 100, 300, 100, 's']] });
      return id;
    });
    await wait(1000);
    const all = await sent(pl);
    expect(!/LURKER|GMLAYERNOTE/.test(all), 'something hidden reached the player');
    const w = await pl.evaluate((id) => Store.S.scenes.get(id).walls, sid);
    expect(w.length === 2 && w[0][4] === 'd' && w[1][4] === undefined, 'the secret door shows: ' + JSON.stringify(w));
    const ok = await pl.evaluate((id) => Promise.all([
      Store.Act.patchScene(id, { open: { '100_100_200_100': 1 } }), Store.Act.patchScene(id, { open: { '200_100_300_100': 1 } }), Store.Act.patchScene(id, { name: 'Mine now' }),
      Store.W.set('objs/pipdraw', { scene: id, k: 'draw', sh: 'rect', x: 1, y: 1, w: 9, h: 9, stroke: '#ffffff', ly: 'map', by: Store.S.me.pk, ts: 1 }), Store.W.set('objs/pipwall', { scene: id, k: 'light', x: 1, y: 1, ly: 'gm', by: Store.S.me.pk, ts: 1 }),
    ]), sid);
    expect(JSON.stringify(ok) === '[true,false,false,true,false]', 'door/scene/drawing rights: ' + JSON.stringify(ok));
  });
  await step('turn order: a hidden creature is only “Someone”; a timer counts down', async () => {
    await dm.evaluate(() => {
      Store.Act.initSet('i1', { name: 'LURKERTWO', val: 15, dex: 1, kind: 'monster', hidden: 1, ts: 1 });
      Store.Act.initSet('i2', { name: 'Fog lifts', val: 10, kind: 'note', cnt: 2, rd: -1, dex: 0, ts: 2 });
    });
    await tab(dm, 'combat');
    await dm.click('[data-act=start]');
    await dm.click('[data-act=next]');
    await until(dm, () => Store.S.init.get('i2').cnt === 1);
    await dm.click('[data-act=prev]');
    await until(dm, () => Store.S.init.get('i2').cnt === 2);
    await tab(pl, 'combat');
    await wait(500);
    expect(!/LURKERTWO/.test(await sent(pl)), 'the hidden name reached the player');
    await shot(pl, 'combat-phone');
  });
  await step('music: what the DM plays reaches the player, what isn’t playing doesn’t', async () => {
    await dm.evaluate(() => {
      Store.Act.put('music', 'm1', { name: 'Rainy night', syn: 'rain', vol: 0.5, loop: 1, play: { on: 1, at: Date.now(), pos: 0 } });
      Store.Act.put('music', 'm2', { name: 'BOSSTHEME', syn: 'dread', vol: 0.5, loop: 1, play: { on: 0, at: 0, pos: 0 } });
    });
    await until(pl, () => Store.S.music.has('m1'));
    expect(!/BOSSTHEME/.test(await sent(pl)), 'the player was told about music that isn’t playing');
    await tab(pl, 'tools');
    await pl.click('.tool-tab[data-t=music]');
    await until(pl, () => /Rainy night/.test(document.querySelector('#p-tools').textContent));
  });
  await step('a phone loses its connection: what the player does is kept and arrives when it’s back', async () => {
    const at = await pl.evaluate(() => {
      const s = Store.activeScene().id;
      const c = [...Store.S.chars.values()].find((x) => x.owner === Store.S.me.pk);
      window.told = [];
      new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => window.told.push(n.textContent)))).observe(document.querySelector('#toasts'), { childList: true });
      Store.Act.addToken({ id: 'walker', scene: s, kind: 'pc', char: c.id, name: c.name, c: 2, r: 2, size: 1, owner: Store.S.me.pk });
      return s;
    });
    await until(dm, () => Store.S.tokens.has('walker'));
    await pl.context().setOffline(true);
    await pl.evaluate(() => {
      Board.x.moveToken(Store.S.tokens.get('walker'), 5, 2);
      Chat.send('Can you hear me?');
    });
    await until(pl, () => window.told.some((m) => /kept and sent/.test(m)));
    await wait(1500);
    expect((await pl.evaluate(() => (Board.x.pendingMove('walker') || Store.S.tokens.get('walker')).c)) === 5, 'the token jumped back while waiting');
    expect((await dm.evaluate(() => Store.S.tokens.get('walker').c)) === 2, 'it arrived without a connection?');
    const t = Date.now();
    await pl.context().setOffline(false);
    await dm.waitForFunction(() => Store.S.tokens.get('walker').c === 5 && Store.S.log.some((e) => e.text === 'Can you hear me?'), null, { timeout: 15000 });
    const ms = Date.now() - t;
    await pl.waitForFunction(() => !Store.S.offline, null, { timeout: 15000 });
    const told = await pl.evaluate(() => window.told.join(' | '));
    expect(!/didn’t save/.test(told), 'the player was told: ' + told);
    expect((await dm.evaluate((s) => Store.S.log.filter((e) => e.text === 'Can you hear me?').length + ' in ' + s, at)).startsWith('1 '), 'the message is there twice');
    return ms + ' ms after the connection came back';
  });
  await step('a window that only watches shows the map as a player and has no controls', async () => {
    const w = await dm.context().newPage();
    w.on('pageerror', (e) => dm.errs.push('watch: ' + e));
    await w.goto(URL + '?watch=1', { waitUntil: 'domcontentloaded' });
    await w.waitForFunction('typeof Store !== "undefined" && Store.S.loaded && !!Store.Data.rules', null, { timeout: 15000 });
    await wait(500);
    const r = await w.evaluate(() => [Store.S.dm, getComputedStyle(document.querySelector('#side')).display, getComputedStyle(document.querySelector('.rail')).display, document.querySelectorAll('.tok').length]);
    if (SHOTS) await w.screenshot({ path: path.join(SHOTS, 'watch.png') });
    await w.close();
    expect(r[0] === false && r[1] === 'none' && r[2] === 'none', JSON.stringify(r));
  });

  for (const p of [dm, pl]) results.push([p.errs.length ? 'FAIL' : 'ok', p.label + ': no page errors', p.errs.slice(0, 3).join(' | ')]);
  results.forEach((r) => console.log(r.join(' | ')));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`table check${PHP ? ' (php)' : ''}: ${results.length - failed} ok, ${failed} failed`);
  await browser.close();
  srv.kill();
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
