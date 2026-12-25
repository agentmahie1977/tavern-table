#!/usr/bin/env node
/* Browser check of the Campaigns section: the list, a campaign's own page, starting, changing, putting away and deleting one,
   heroes that come along from another campaign, notes, dates, invite links, and who is the DM where.
   Run: node tools/check_campaigns.js            the website on a computer and on a phone, on this device only
        node tools/check_campaigns.js --server   the table's owner and a player at server.js (--php: at php/api.php)
        node tools/check_campaigns.js --online   "Play online": a host with a second campaign, and a friend (needs PEER_PATH, like check_online.js)
   [--shots dir]   (needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const has = (x) => process.argv.includes(x);
const PHP = has('--php');
const SHOTS = has('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript' };
const results = [];
const pages = [];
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
const until = (p, f, arg, ms) => p.waitForFunction(f, arg, { timeout: ms || 8000 });
const live = (p) => until(p, () => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules && document.readyState === 'complete', null, 15000);
const step = async (name, fn) => {
  try {
    const v = await fn();
    results.push(['ok', name, v === undefined ? '' : JSON.stringify(v).slice(0, 160)]);
  } catch (e) {
    const line = (String(e.stack).match(/check_campaigns\.js:(\d+)/g) || []).map((x) => x.split(':')[1]).slice(0, 2).join(', called from ');
    results.push(['FAIL', name, `line ${line}: ` + String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, 330)]);
    if (SHOTS) for (const p of pages) await p.screenshot({ path: path.join(SHOTS, `camp-fail-${results.length}-${p.label}.png`) }).catch(() => {});
    for (const p of pages) await p.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close(true)).catch(() => {});
  }
};
const shot = (p, n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, 'camp-' + n + '.png') }) : null);
async function site() {
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname;
    fs.readFile(path.join(ROOT, 'docs', u === '/' ? 'index.html' : path.normalize(u)), (e, b) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TYPES[path.extname(u) || '.html'] || 'text/plain' }).end(b)));
  });
  await new Promise((res) => s.listen(0, '127.0.0.1', res));
  return `http://127.0.0.1:${s.address().port}/`;
}
let browser;
async function person(label, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
  await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(7000);
  p.errs = [];
  p.label = label;
  p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 300)));
  p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && p.errs.push(m.text().slice(0, 200)));
  pages.push(p);
  return p;
}
// what someone does and sees in the section
const list = async (p) => {
  if (!(await p.evaluate(() => Camps.isOpen()))) await p.click('#campBtn');
  else if (await p.$('.camps-bar [data-act=list]')) await p.click('.camps-bar [data-act=list]');
  await p.waitForSelector('.camps-in.list .camp-card, .camps-in.list .empty');
};
const page = async (p) => {
  await p.waitForSelector('.camps-in.page .camp-title h1');
  return p.textContent('.camps-in.page .camp-title h1');
};
const text = (p, q) => p.$$eval(q, (l) => l.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
const card = (name) => `.camp-card:has(.camp-name:text-is("${name}"))`;
const fits = (p) => p.evaluate(() => {
  const b = document.getElementById('campsBody');
  return b.scrollWidth <= b.clientWidth + 1;
});
// a tap that starts the app again
const reloads = async (p, fn) => {
  await p.evaluate(() => (window.old = 1));
  await fn();
  await until(p, () => !window.old && typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules, null, 15000);
};
const start = async (p, name, about) => {
  await list(p);
  await p.click('[data-act=new]');
  await p.fill('#cpName', name);
  if (about) await p.fill('#cpDesc', about);
};

/* ------------------------------------------------ on this device only */
async function alone(w, h, label) {
  const p = await person(label, w, h);
  const url = await site();
  const phone = w < 500;
  await p.goto(url);
  await live(p);
  let id;
  await step(`${label}: the campaign’s name opens the list, Escape goes back to the table`, async () => {
    await p.evaluate(() => Store.setNick('Dana'));
    await p.click('#campBtn');
    await p.waitForSelector('.camps-in.list .camp-card.open');
    expect(await p.evaluate(() => document.getElementById('app').inert && !document.querySelector('#campBtn.new')), 'the table behind it still takes taps');
    const t = await text(p, '.camp-card .camp-name');
    expect(t.length === 1 && t[0] === 'Main campaign', 'cards: ' + t);
    await p.keyboard.press('Escape');
    expect(await p.evaluate(() => !Camps.isOpen() && document.getElementById('camps').hidden && !document.getElementById('app').inert && document.activeElement.id === 'campBtn'), 'the table isn’t back');
  });
  await step(`${label}: a campaign without a picture always gets an emblem in a color of its own`, async () => {
    const r = await p.evaluate(async () => {
      const ids = Array.from({ length: 300 }, (_, i) => Camps.picOf({ id: 'c' + i, name: 'Zq ' + i, pic: '' }));
      const kinds = [...new Set(ids)];
      kinds.slice(0, 40).forEach((x) => Pics.url(x)); // asks for them
      await new Promise((r) => setTimeout(r, 1500));
      return { bad: ids.filter((x) => !/^pic:[a-z-]+\.[0-9a-f]{6}$/.test(x)).slice(0, 3), kinds: kinds.length, none: kinds.slice(0, 40).filter((x) => !Pics.url(x)) };
    });
    expect(!r.bad.length && r.kinds > 60 && !r.none.length, JSON.stringify(r));
  });
  await step(`${label}: start one with a name, a text and a picture; its page opens`, async () => {
    await p.evaluate(async () => {
      const S = Store.S;
      Store.Act.put('homebrew', 'hf1', { kind: 'feat', name: 'Tough as Rope', camps: ['main'], effects: [{ t: 'bonus', to: 'ac', v: 1 }] });
      Store.Act.saveChar('mog', { name: 'Mog', race: 'human', cls: 'fighter', level: 3, owner: S.me.pk, method: 'array', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, feats: ['hf1'], conds: ['prone'] });
      await new Promise((r) => setTimeout(r, 400));
    });
    await start(p, 'The Sunken Crown', 'Pirates and **old gods**.');
    await p.click('.sheet [data-act=shelf]');
    await p.fill('#cpPicQ', 'kraken');
    await p.click('.sheet .pic[data-v="pic:kraken"]');
    expect((await p.inputValue('#cpName')) === 'The Sunken Crown', 'the name was lost while choosing a picture');
    await reloads(p, () => p.click('.sheet button[type=submit]'));
    expect((await page(p)) === 'The Sunken Crown', 'another page');
    id = await p.evaluate(() => Store.S.camp);
    const t = (await text(p, '.camps-in.page'))[0];
    expect(/You’re the DM/.test(t) && /Pirates and old gods\./.test(t) && /First steps/.test(t) && /No heroes yet/.test(t), t.slice(0, 200));
    await until(p, () => !document.querySelector('#campPic').hidden && document.querySelector('.camp-banner .camp-pic img'));
    expect(await fits(p), 'the page is wider than the screen');
    await shot(p, label + '-new');
    return id;
  });
  await step(`${label}: a hero comes along from the other campaign, with its homebrew`, async () => {
    await p.click('.o-heroes [data-act=add]');
    await p.click('.sheet [data-act=bring]');
    await p.waitForSelector('.hero-card .title:text-is("Mog")');
    const r = await p.evaluate(() => {
      const c = [...Store.S.chars.values()][0];
      return { n: Store.S.chars.size, id: c.id, conds: c.conds, feats: c.feats, camps: Store.S.hb.get('hf1').camps, me: Store.S.myChar === c.id, there: JSON.parse(localStorage['tt.local.v1'])['chars/mog'].conds };
    });
    expect(r.n === 1 && r.id !== 'mog' && !r.conds && r.feats[0] === 'hf1' && r.me, JSON.stringify(r));
    expect(r.camps.length === 2 && r.there[0] === 'prone', 'homebrew or the other hero: ' + JSON.stringify(r));
    expect(/Level 3 Human Fighter/.test((await text(p, '.hero-card'))[0]), (await text(p, '.hero-card'))[0]);
  });
  await step(`${label}: notes for everyone and only for the DM`, async () => {
    for (const [v, t] of [['all', '# House rules\n- Be kind'], ['dm', 'The mayor is a *lich*']]) {
      await p.click(`[data-act=note][data-v=${v}]`);
      await p.fill('#cpNote', t);
      await p.click('.sheet button[type=submit]');
      await p.waitForSelector('.sheet', { state: 'detached' });
    }
    await until(p, () => document.querySelectorAll('.camp-text').length === 2);
    const h = await p.evaluate(() => [...document.querySelectorAll('.camp-text')].map((x) => x.innerHTML));
    expect(/<li>Be kind<\/li>/.test(h[0]) && /<i>lich<\/i>/.test(h[1]), h.join());
    expect(await p.evaluate(() => Store.S.about.notes && Store.S.dmdocs.get('about').notes && true), 'not where they belong');
  });
  await step(`${label}: set a date, answer it, and see it on the card`, async () => {
    await p.click('.o-next [data-act=dates]');
    await p.click('.sheet button[type=submit]');
    await p.click('.sheet [data-close] >> nth=0');
    await p.waitForSelector('.camp-when');
    await p.click('.o-next [data-v=m]');
    await until(p, () => /1 maybe/.test(document.querySelector('.o-next').textContent));
    await list(p);
    await p.waitForSelector(card('The Sunken Crown') + ' .soon');
    await p.waitForSelector(card('Main campaign') + ' .camp-faces');
    const t = await text(p, '.camp-card');
    expect(/Open now/.test(t[0]) && /The Sunken Crown/.test(t[0]) && /1 hero/.test(t[1]), t.join(' | '));
    expect(await fits(p), 'the list is wider than the screen');
    await shot(p, label + '-list');
  });
  await step(`${label}: change its name, its text and take a photo for the cover`, async () => {
    await p.click(card('The Sunken Crown') + ' [data-act=page] >> nth=0');
    await page(p);
    await p.click('.camp-acts [data-act=edit]');
    await p.fill('#cpName', 'Crown & <b>Kraken</b>');
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sheet [data-act=photo]')]);
    const png = await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1800;
      c.height = 1300;
      const g = c.getContext('2d');
      for (let i = 0; i < 5000; i++) {
        g.fillStyle = `hsl(${i * 7},70%,${30 + (i % 50)}%)`;
        g.fillRect((i * 137) % 1800, (i * 71) % 1300, 90, 60);
      }
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    await fc.setFiles({ name: 'cover.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') });
    await p.waitForSelector('.sheet .camp-pic.photo');
    await p.click('.sheet button[type=submit]');
    await p.waitForSelector('.sheet', { state: 'detached' });
    await until(p, () => document.querySelector('.camp-title h1').textContent === 'Crown & <b>Kraken</b>');
    const r = await p.evaluate((x) => {
      const c = Store.S.camps.get(x);
      return { pic: c.pic.slice(0, 23), n: c.pic.length, top: document.querySelector('.brand-name').textContent, bold: !!document.querySelector('.camp-title b, .brand-name b') };
    }, id);
    expect(r.pic === 'data:image/jpeg;base64,' && r.n < 60000 && r.top === 'Crown & <b>Kraken</b>' && !r.bold, JSON.stringify(r));
    await shot(p, label + '-photo');
  });
  await step(`${label}: put away and brought back`, async () => {
    await p.click('.camp-acts [data-act=more]');
    await p.click('.sheet [data-act=arch]');
    await p.waitForSelector('.camp-note');
    await list(p);
    expect((await text(p, 'details.fold .camp-name')).length === 1 && (await text(p, '.camps-in > .camp-grid .camp-name')).join() === 'Main campaign', 'it’s in the wrong place');
    await p.click('details.fold summary');
    await p.click('details.fold [data-act=page] >> nth=0');
    await p.click('.camp-note [data-act=back]');
    await p.waitForSelector('.camp-note', { state: 'detached' });
  });
  await step(`${label}: “Play” opens another campaign at its table`, async () => {
    await list(p);
    await reloads(p, () => p.click(card('Main campaign') + ' [data-act=play]'));
    const r = await p.evaluate(() => ({ camp: Store.S.camp, open: Camps.isOpen(), hero: Store.S.chars.has('mog') }));
    expect(r.camp === 'main' && !r.open && r.hero, JSON.stringify(r));
    await p.reload();
    await live(p);
    expect(await p.evaluate(() => !Camps.isOpen() && Store.S.camp === 'main'), 'the list came first though this device has chosen');
  });
  await step(`${label}: links that aren’t for here say so, a friend’s link opens their table`, async () => {
    await list(p);
    await p.click('[data-act=paste]');
    await p.fill('#cpLink', 'hello there');
    await p.press('#cpLink', 'Enter');
    expect(/doesn’t look like/.test(await p.textContent('.sheet .err')) && (await p.inputValue('#cpLink')) === 'hello there', 'no explanation');
    await p.fill('#cpLink', url + '?c=cnope');
    await p.press('#cpLink', 'Enter');
    expect(/isn’t here any more/.test(await p.textContent('.sheet .err')), await p.textContent('.sheet .err'));
    await p.evaluate(() => {
      window.went = null;
      Store.openTable = (c, q) => (window.went = c + q);
    });
    await p.fill('#cpLink', `Come and play! ${url}?broker=a.example:9000/x#join=tt-abcdefgh1234`);
    await p.press('#cpLink', 'Enter');
    expect((await p.evaluate(() => window.went)) === 'tt-abcdefgh1234?broker=a.example:9000/x', String(await p.evaluate(() => window.went)));
    await p.evaluate(() => UI.kit.Sheet.close(true));
  });
  await step(`${label}: deleting asks first, and takes only that campaign`, async () => {
    await p.goto(url + '#campaigns');
    await p.reload();
    await live(p);
    await p.waitForSelector('.camps-in.list');
    expect(await p.evaluate(() => location.hash === ''), 'the address keeps #campaigns');
    await reloads(p, () => p.click(card('Crown & <b>Kraken</b>') + ' [data-act=page] >> nth=0'));
    await page(p);
    await p.click('.camp-acts [data-act=more]');
    await p.click('.sheet [data-act=del]');
    expect(await p.isDisabled('.sheet [data-act=ok]'), 'it can be deleted without the tick');
    await p.click('.sheet .check');
    await reloads(p, () => p.click('.sheet [data-act=ok]'));
    const r = await p.evaluate((x) => ({ camp: Store.S.camp, left: Object.keys(localStorage).filter((k) => k.includes(x)), known: Store.S.camps.has(x), hero: Store.S.chars.has('mog'), hb: Store.S.hb.has('hf1') }), id);
    expect(r.camp === 'main' && !r.left.length && !r.known && r.hero && r.hb, JSON.stringify(r));
    await list(p);
    expect((await text(p, '.camp-card .camp-name')).join() === 'Main campaign', 'it’s still in the list');
    await p.click('.camps-bar [data-act=table-open]');
  });
  if (phone) {
    await step(`${label}: the page keeps its order: next game, heroes, notes`, async () => {
      await p.evaluate(() => {
        Store.Act.put('dates', 'd1', { at: Date.now() + 864e5, rep: '', note: '', by: Store.S.me.pk, ans: {} });
        Camps.open('page');
      });
      await p.waitForSelector('.o-next');
      const y = await p.evaluate(() => ['.o-next', '.o-heroes', '.o-notes', '.o-links'].map((q) => document.querySelector(q).getBoundingClientRect().top));
      expect(y.every((v, i) => !i || v > y[i - 1]), y.join());
    });
  }
}

/* ------------------------------------- the table's owner and a player */
async function server() {
  const PORT = await freePort();
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-camps-'));
  let srv;
  if (PHP) {
    const conf = path.join(DATA, 'config.php');
    fs.writeFileSync(conf, `<?php return array('accounts' => true, 'invite_code' => 'lantern', 'data_dir' => ${JSON.stringify(path.join(DATA, 'db'))}, 'poll_fast' => 250, 'poll_slow' => 500);`);
    srv = spawn('php', ['-S', '127.0.0.1:' + PORT, '-t', path.join(ROOT, 'dist-php'), path.join(ROOT, 'php', 'router.php')], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '6' }) });
    srv.stderr.on('data', (d) => /PHP (Fatal|Warning|Notice|Parse)/.test(String(d)) && process.stderr.write('php: ' + d));
    await wait(800);
  } else {
    srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--accounts', '--port', String(PORT), '--data', DATA], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((res) => srv.stdout.on('data', (d) => String(d).includes('running') && res()));
  }
  const url = `http://localhost:${PORT}/`;
  const register = async (p, name, code) => {
    await p.waitForSelector('#signin #siName', { timeout: 15000 });
    if (!(await p.isVisible('#siPass2'))) await p.click('#signin [data-m=create]');
    await p.fill('#siName', name);
    await p.fill('#siPass', 'lanternlight');
    await p.fill('#siPass2', 'lanternlight');
    if (code && (await p.isVisible('#siInvite'))) await p.fill('#siInvite', code);
    await p.click('#siGo');
    await until(p, 'typeof Store !== "undefined" && Store.S.loaded && Store.S.accountsMode && !!Store.Data.rules', null, 15000);
  };
  const dana = await person('dana', 1280, 860);
  const pip = await person('pip', 390, 800);
  let crown;
  let ship;
  let link;
  await step('the owner starts a campaign; its page has the link to send', async () => {
    await dana.goto(url);
    await register(dana, 'Dana', 'lantern');
    await start(dana, 'The Sunken Crown', 'Pirates!');
    await reloads(dana, () => dana.click('.sheet button[type=submit]'));
    await page(dana);
    crown = await dana.evaluate(() => Store.S.camp);
    if (PHP) await until(dana, () => /#invite=lantern$/.test((document.querySelector('#campInvite input') || {}).value));
    link = await dana.inputValue('#campInvite input');
    expect(link === `${url}?c=${crown}#invite${PHP ? '=lantern' : ''}`, link);
    await dana.evaluate(() => {
      Store.Act.saveChar('offer', { name: 'Old Tom', race: 'human', cls: 'rogue', level: 2, owner: '', claim: 1, method: 'array', base: { str: 10, dex: 15, con: 13, int: 12, wis: 14, cha: 8 } });
      Store.Act.saveAbout({ notes: 'Bring **snacks**' });
      Store.Act.dmNote('about', { notes: 'The captain is a ghost' });
      Store.Act.put('encounters', 'e1', { name: 'Ghost ship', mons: [{ i: 'ghost', n: 1 }] });
    });
    return link.replace(url, '');
  });
  await step('a friend with the link makes an account and lands in that campaign', async () => {
    await pip.goto(link);
    await pip.waitForSelector('#signin #siPass2', { state: 'visible', timeout: 15000 });
    await register(pip, 'Pip');
    const r = await pip.evaluate(() => ({ camp: Store.S.camp, dm: Store.S.dm, at: location.search + location.hash, open: Camps.isOpen() }));
    expect(r.camp === crown && !r.dm && r.at === '' && !r.open, JSON.stringify(r));
    await until(pip, (c) => (Store.S.accounts.get(Store.S.me.pk).playing || {})[c] === '', crown);
  });
  await step('the page as a player: no secrets, nothing to change, a hero to take', async () => {
    await list(pip);
    await pip.waitForSelector(card('The Sunken Crown'));
    const cards = await text(pip, '.camps-in > .camp-grid >> nth=0');
    expect(/Player/.test(cards[0]) && /DM: Dana/.test(cards[0]) && !/Main campaign/.test(cards[0]), cards[0]);
    expect(/Main campaign/.test((await text(pip, '.camps-in')).join().split('Other campaigns here')[1] || ''), 'the first campaign isn’t among the others');
    await pip.click(card('The Sunken Crown') + ' [data-act=page] >> nth=0');
    await page(pip);
    const t = (await text(pip, '.camps-in.page'))[0];
    expect(/You’re a player/.test(t) && /Bring snacks/.test(t) && !/captain is a ghost/.test(t) && !/Ghost ship/.test(t) && !/Only for the DM|Encounters/.test(t) && !(await pip.$('[data-act=edit], [data-act=dm-on], [data-act=note]')), t.slice(0, 300));
    expect(await pip.evaluate(() => !Store.S.dmdocs.size && !Store.S.encs.size), 'secrets were sent');
    expect(await fits(pip), 'the page is wider than the phone');
    await shot(pip, 'player');
    await pip.click('[data-act=hero-take]');
    await until(pip, () => /Yours/.test(document.querySelector('.hero-card').textContent) && Store.S.myChar === 'offer');
    await dana.waitForSelector('.hero-card .sub:has-text("Pip")');
    await until(dana, () => /Pip.*plays Old Tom · here now/.test(document.querySelector('.o-players').textContent));
    await shot(dana, 'owner');
  });
  await step('the player starts one too, and the owner is a player in it', async () => {
    await start(pip, 'Pip’s Pirates', '');
    await reloads(pip, () => pip.click('.sheet button[type=submit]'));
    ship = await pip.evaluate(() => Store.S.camp);
    expect((await page(pip)) === 'Pip’s Pirates' && (await pip.evaluate(() => Store.S.dm)), 'not the DM there');
    await pip.evaluate(() => {
      Store.Act.put('encounters', 'e2', { name: 'Boarding', mons: [{ i: 'bandit', n: 4 }] });
      Store.Act.dmNote('about', { notes: 'Dana’s uncle is the villain' });
    });
    await list(dana);
    await dana.waitForSelector(card('Pip’s Pirates') + ' [data-act=join]');
    await reloads(dana, () => dana.click(card('Pip’s Pirates') + ' .btn[data-act=join]'));
    expect((await page(dana)) === 'Pip’s Pirates', 'another page');
    const r = await dana.evaluate(() => ({ dm: Store.S.dm, encs: Store.S.encs.size, notes: Store.S.dmdocs.size, tab: !!document.querySelector('.side-tab[data-tab=encounter]') }));
    expect(!r.dm && !r.encs && !r.notes && !r.tab, JSON.stringify(r));
    expect(!(await dana.$('.camps-in.page [data-act=edit]')), 'she can edit it');
  });
  await step('made a DM there, she sees everything at once; and back', async () => {
    await pip.waitForSelector('.o-players .row:has-text("Dana") [data-act=dm-on]');
    await pip.click('.o-players .row:has-text("Dana") [data-act=dm-on]');
    await pip.click('.sheet [data-act=ok]');
    await until(dana, () => Store.S.dm && Store.S.encs.has('e2') && Store.S.dmdocs.has('about') && /You’re the DM/.test(document.querySelector('.camp-title').textContent) && /uncle is the villain/.test(document.querySelector('.camps-in').textContent));
    await dana.click('.o-players .row:has-text("Dana") [data-act=dm-off]');
    await dana.click('.sheet [data-act=ok]');
    await until(dana, () => !Store.S.dm && !Store.S.encs.size && !Store.S.dmdocs.size && !document.querySelector('.camps-in.page [data-act=edit]'));
    await until(pip, () => Store.S.dm && Store.campaignInfo().dm.length === 1);
  });
  await step('in People and settings the owner can’t change others’ homebrew from there', async () => {
    const r = await dana.evaluate(() => ({ table: Store.tableDm(), here: Store.S.dm }));
    const q = await pip.evaluate(() => ({ table: Store.tableDm(), here: Store.S.dm }));
    expect(r.table && !r.here && !q.table && q.here, JSON.stringify([r, q]));
    await dana.evaluate(() => Store.Act.put('homebrew', 'dfeat', { kind: 'feat', name: 'Dana’s feat', desc: 'x' }));
    await until(pip, () => Store.S.hb.has('dfeat'));
    await pip.evaluate(() => Camps.close('homebrew'));
    await pip.waitForSelector('#p-homebrew');
    await pip.waitForTimeout(500);
    expect(!(await pip.$('#p-homebrew [data-act=hb-edit][data-id=dfeat]')), 'Pip is offered to edit Dana’s feat');
  });
  await step('leaving: out of the list, and the list comes first next time', async () => {
    await dana.click('.camp-acts [data-act=more]');
    await dana.click('.sheet [data-act=leave]');
    await dana.waitForSelector('.camps-in.list');
    await until(dana, () => /Other campaigns here[^]*Pip’s Pirates/.test(document.querySelector('.camps-in').textContent));
    expect(!/Pip’s Pirates/.test((await text(dana, '.camps-in > .camp-grid >> nth=0'))[0]), 'still among hers');
    await dana.goto(url + '?acct');
    await live(dana);
    await dana.waitForSelector('.camps-in.list');
    await reloads(dana, () => dana.click(card('Pip’s Pirates') + ' .btn[data-act=join]'));
    await page(dana);
  });
  await step('its DM deletes it while she’s there: she hears why and goes on in the first one', async () => {
    await pip.evaluate(() => Camps.open('page'));
    await page(pip);
    await pip.click('.camp-acts [data-act=more]');
    await pip.click('.sheet [data-act=del]');
    await pip.click('.sheet .check');
    await dana.evaluate(() => (window.old = 1));
    await reloads(pip, () => pip.click('.sheet [data-act=ok]'));
    await dana.waitForSelector('.toast:has-text("was deleted")');
    await until(dana, () => !window.old && typeof Store !== 'undefined' && Store.S.loaded && Store.S.camp === 'main', null, 15000);
    expect(await pip.evaluate(() => Store.S.camp === 'main' && !Store.S.dm), 'Pip');
    await list(pip);
    await pip.waitForSelector(card('The Sunken Crown'));
    expect(!(await pip.$(card('Pip’s Pirates'))), 'it’s still in the list');
  });
  await step('an old link to it ends in the first campaign, not in an empty table', async () => {
    await pip.goto(`${url}?c=${ship}`);
    await live(pip);
    expect(await pip.evaluate(() => Store.S.camp === 'main' && !Store.S.readOnly && location.search === ''), await pip.evaluate(() => Store.S.camp + location.search));
  });
  srv.kill();
}

/* ------------------------------------------------------- "Play online" */
async function online() {
  const { PeerServer } = require(process.env.PEER_PATH || 'peer');
  const lobby = await freePort();
  PeerServer({ port: lobby, path: '/tt', host: '127.0.0.1' });
  const base = await site();
  const url = `${base}?broker=127.0.0.1:${lobby}/tt&broker_secure=0&ice=none`;
  const host = await person('host', 1280, 860);
  const ann = await person('ann', 390, 800);
  let link;
  await step('the host opens a second campaign and puts it online from its page', async () => {
    await host.goto(url);
    await live(host);
    await host.evaluate(() => Store.setNick('Dana'));
    await start(host, 'Winter Court', 'Snow and knives.');
    await reloads(host, () => host.click('.sheet button[type=submit]'));
    await page(host);
    await host.evaluate(async () => {
      Store.Act.put('homebrew', 'hf', { kind: 'feat', name: 'Cold Blood', camps: [Store.S.camp], desc: 'x' });
      Store.Act.put('homebrew', 'hm', { kind: 'feat', name: 'Not here', camps: ['main'], desc: 'x' });
      Store.Act.saveChar('eli', { name: 'Eli', race: 'elf', cls: 'bard', level: 2, owner: '', claim: 1, method: 'array', base: { str: 10, dex: 15, con: 13, int: 12, wis: 8, cha: 14 } });
      Store.LS.set('tt.campPage', Date.now());
      await new Promise((r) => setTimeout(r, 400));
    });
    await reloads(host, () => host.click('#campInvite [data-act=host-start]'));
    await page(host);
    await until(host, () => Store.S.p2p && Store.S.p2p.status === 'online', null, 15000);
    link = await host.inputValue('#campInvite input');
    expect(/#join=tt-/.test(link), link);
  });
  await step('a friend sees that campaign, its homebrew, and who is there', async () => {
    await ann.goto(link);
    await live(ann);
    if (await ann.waitForSelector('#nickFirst', { timeout: 1500 }).catch(() => null)) {
      await ann.fill('#nickFirst', 'Ann');
      await ann.press('#nickFirst', 'Enter');
    }
    const id = await host.evaluate(() => Store.S.camp);
    await until(ann, (c) => Store.S.camp === c && Store.campaignName() === 'Winter Court' && Store.S.peers.some((p) => !p.isMe && p.presence.nm === 'Dana'), id);
    await until(host, () => Store.S.peers.some((p) => !p.isMe && p.presence.nm === 'Ann'));
    expect(await ann.evaluate(() => [...Store.S.hb.values()].filter((f) => Store.hbIn(f, Store.S.camp)).map((f) => f.name).join() === 'Cold Blood'), 'homebrew of this campaign');
    await ann.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close(true));
    await ann.click('#campBtn');
    await ann.waitForSelector(card('Winter Court') + '.open');
    expect(!(await ann.$('[data-act=new]')) && (await text(ann, '.camp-card')).length === 1, 'more than the one table');
    await ann.click(card('Winter Court') + ' [data-act=page] >> nth=0');
    await page(ann);
    const t = (await text(ann, '.camps-in.page'))[0];
    expect(/Snow and knives/.test(t) && /Dana.*here now/.test(t) && /You’re a player/.test(t) && !(await ann.$('.camps-in.page [data-act=edit]')), t.slice(0, 300));
    await ann.click('[data-act=hero-take]');
    await until(host, () => Store.S.chars.get('eli').owner && /Ann/.test(document.querySelector('.hero-card').textContent));
    await shot(ann, 'guest');
    await shot(host, 'host');
  });
  await step('the host makes her a DM from the page; she can write the notes', async () => {
    await host.click('.o-players .row:has-text("Ann") [data-act=dm-on]');
    await host.click('.sheet [data-act=ok]');
    await ann.waitForSelector('.camps-in.page [data-act=note][data-v=all]');
    await ann.click('.camps-in.page [data-act=note][data-v=all]');
    await ann.fill('#cpNote', 'It snows.');
    await ann.click('.sheet button[type=submit]');
    await until(host, () => Store.S.about.notes === 'It snows.' && /It snows\./.test(document.querySelector('.camps-in').textContent));
  });
  await step('back on her own, the friend’s table is in her list, and one tap leads back', async () => {
    await ann.waitForTimeout(1800);
    await reloads(ann, () => ann.evaluate(() => Store.leaveOnline()));
    await list(ann);
    await ann.waitForSelector(card('Winter Court'));
    const t = (await text(ann, card('Winter Court')))[0];
    expect(/DM: Dana/.test(t) && /You play Eli/.test(t) && /Last played today/.test(t), t);
    await shot(ann, 'friends');
    await reloads(ann, () => ann.click(card('Winter Court') + ' .btn[data-act=table]'));
    await until(ann, () => Store.S.p2p && Store.S.p2p.role === 'guest' && !Store.S.offline && Store.S.peers.some((p) => !p.isMe) && Store.campaignName() === 'Winter Court');
  });
  await step('switching campaigns while a friend is there asks first', async () => {
    await list(host);
    await host.click(card('Main campaign') + ' [data-act=play]');
    expect(/disconnected/.test(await host.textContent('.sheet')), 'no question');
    await host.click('.sheet [data-close] >> nth=0');
    expect(await host.evaluate(() => Store.S.camp !== 'main'), 'it switched');
  });

  // who may do what with the music: `tries` is every change a page could send, whatever its buttons say
  const musicTab = async (p) => {
    await p.evaluate(() => {
      Camps.close();
      UI.kit.Sheet.cur && UI.kit.Sheet.close(true);
      UI.kit.show('tools');
    });
    await p.click('.tool-tab[data-t=music]');
    await p.waitForSelector('#muVol');
  };
  const buttons = (p) => p.$$eval('[data-act^=mu-]', (l) => [...new Set(l.map((b) => b.dataset.act))].join());
  const tries = (p) => p.evaluate(async () => {
    const A = Store.Act;
    const ok = async (x) => (await x) !== false;
    const r = [];
    if (await ok(A.patch('music', 'rain', { play: { on: 0, at: 0, pos: 0 } }))) r.push('stop');
    if (await ok(A.patch('music', 'rain', { vol: 1 }))) r.push('louder');
    if (await ok(A.setGame({ pl: { x1: { mode: 'shuffle', seen: [] } } }))) r.push('playlist');
    if (await ok(Store.saveCampaign(Store.S.camp, { dm: [Store.S.me.pk] }).catch(() => false))) r.push('be the DM');
    return r.join();
  });
  const rain = (p) => p.evaluate(() => {
    const m = Store.S.music.get('rain');
    return m && [m.play.on, m.vol].join();
  });
  const meet = async (p, to) => {
    await p.goto('about:blank');
    await p.goto(to);
    await live(p);
    if (await p.waitForSelector('#nickFirst', { timeout: 800 }).catch(() => null)) await p.keyboard.press('Escape');
    await until(p, () => !Store.S.offline && Store.S.peers.some((x) => !x.isMe) && Store.S.music.has('rain'));
  };
  const bob = await person('bob', 1280, 860);
  await step('a campaign that names no DM: a friend who is a DM at their own table is a player here', async () => {
    await list(host);
    await host.click(card('Main campaign') + ' [data-act=play]');
    await reloads(host, () => host.click('.sheet [data-act=ok]'));
    await until(host, () => Store.S.camp === 'main' && Store.S.p2p && Store.S.p2p.status === 'online', null, 15000);
    await host.evaluate(() => Store.Act.put('music', 'rain', { name: 'Rain', syn: 'rain', vol: 0.5, loop: 1, play: { on: 1, at: Store.now(), pos: 0 } }));
    link = await host.evaluate(() => Store.inviteLink());
    await bob.goto(base);
    await live(bob);
    await bob.evaluate(() => Store.createAccount('Bob', '1234'));
    await reloads(bob, () => bob.evaluate(() => location.reload()));
    await until(bob, () => Store.S.dm && Store.S.me.acct && Store.LS.get('tt.role') === 'dm');
    await meet(bob, link);
    expect(await bob.evaluate(() => !Store.S.dm && !document.querySelector('.side-tab[data-tab=encounter]')), 'he is the DM');
    await bob.evaluate(() => UI.kit.openPeople());
    const t = await bob.textContent('.sheet');
    expect(!(await bob.$('.sheet [data-act=role]')) && /Role\s*Player/.test(t) && /Its DM can make you a DM too/.test(t), t.slice(0, 300));
  });
  await step('the music is the DM’s: a friend hears it and sets how loud it is here, and the host’s page refuses the rest', async () => {
    await musicTab(bob);
    expect((await buttons(bob)) === 'mu-mute' && /Only the DM controls the music/.test(await bob.textContent('.my-vol + .hint')), await buttons(bob));
    const r = await tries(bob);
    expect(r === '' && (await rain(host)) === '1,0.5', `went through: ${r}; ${await rain(host)}`);
    await until(bob, () => Store.S.music.get('rain').play.on === 1 && !Store.S.dm);
    await shot(bob, 'music-player');
  });
  await step('made a DM on the campaign’s page he runs the music, until he is a player again', async () => {
    await list(host);
    await host.click(card('Main campaign') + ' [data-act=page] >> nth=0');
    await page(host);
    await host.click('.o-players .row:has-text("Bob") [data-act=dm-on]');
    await host.click('.sheet [data-act=ok]');
    await until(bob, () => Store.S.dm && !!document.querySelector('[data-act=mu-add]'));
    await bob.click('#npBox [data-act=mu-play]');
    await until(host, () => !Store.S.music.get('rain').play.on);
    await reloads(bob, () => bob.evaluate(() => location.reload()));
    await until(bob, () => Store.S.dm && !Store.S.offline && Store.S.music.has('rain'));
    await bob.evaluate(() => Music.play('rain', 0));
    await until(host, () => Store.S.music.get('rain').play.on);
    await host.click('.o-players .row:has-text("Bob") [data-act=dm-off]');
    await until(bob, () => !Store.S.dm);
    const r = await tries(bob);
    expect(r === '' && (await rain(host)) === '1,0.5', `went through: ${r}; ${await rain(host)}`);
    // at his own table he is the DM as before
    await reloads(bob, () => bob.evaluate(() => Store.leaveOnline()));
    await until(bob, () => Store.S.mode === 'local' && Store.S.dm);
  });
  await step('the host’s phone, signed in to the same account, is a DM as well', async () => {
    const id = await host.evaluate(() => Store.createAccount('Dana', '4321'));
    await reloads(host, () => host.evaluate(() => location.reload()));
    await until(host, () => Store.S.p2p && Store.S.p2p.status === 'online' && Store.S.me.acct && Store.S.dm, null, 15000);
    const phone = await person('the host’s phone', 390, 800);
    await meet(phone, link);
    expect(await phone.evaluate(() => !Store.S.dm), 'a DM before signing in');
    expect(await phone.evaluate((x) => Store.signIn(x, '4321'), id), 'signing in');
    await reloads(phone, () => phone.evaluate(() => location.reload()));
    await until(phone, () => Store.S.dm && !Store.S.offline && Store.S.music.has('rain'));
    await phone.evaluate(() => Music.stopList(null));
    await until(host, () => !Store.S.music.get('rain').play.on);
  });
}

(async () => {
  const args = ['--disable-features=WebRtcHideLocalIpsWithMdns'].concat((process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean));
  browser = await chromium.launch(Object.assign({ args }, process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}));
  try {
    if (has('--server') || PHP) await server();
    else if (has('--online')) await online();
    else await Promise.all([alone(1280, 860, 'computer'), alone(390, 800, 'phone')]);
  } catch (e) {
    results.push(['FAIL', 'the check itself', String(e.stack || e).slice(0, 500)]);
  }
  const errs = pages.flatMap((p) => p.errs.map((e) => p.label + ': ' + e));
  results.push([errs.length ? 'FAIL' : 'ok', 'no errors in the pages', errs.slice(0, 6).join(' | ')]);
  const bad = results.filter((r) => r[0] !== 'ok').length;
  results.forEach((r) => console.log(r[0].padEnd(5), r[1], r[2] ? '· ' + r[2] : ''));
  console.log(`campaigns check: ${results.length - bad} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();
