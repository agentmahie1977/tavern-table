#!/usr/bin/env node
/* Browser check of random treasure and shops (loot.js), the next game (dates.js) and the ready-made pictures (pics.js),
   on the plain website (docs/, so run python3 tools/build.py first): a DM on a computer, then a phone.
     node tools/check_extras.js     (Playwright for Node; CHROMIUM_PATH / CHROMIUM_ARGS as in the other checks) */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'docs');
const results = [];
const step = async (name, fn) => {
  try {
    const v = await fn();
    results.push(['ok', name, v === undefined ? '' : JSON.stringify(v).slice(0, 160)]);
  } catch (e) {
    results.push(['FAIL', name, String(e.message || e).split('\n').slice(0, 2).join(' ').slice(0, 260)]);
  }
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

(async () => {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const site = http.createServer((q, r) => {
    const f = path.join(ROOT, path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }).end(b)));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) } : {});
  const errs = [];
  const open = async (o) => {
    const ctx = await browser.newContext(o);
    await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
    const p = await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    await p.goto(`http://127.0.0.1:${site.address().port}/`);
    await p.waitForFunction(() => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules && !!Store.Data.gear);
    return p;
  };
  const until = (p, f, arg) => p.waitForFunction(f, arg);
  const p = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => {
    Store.setNick('Sam');
    ['Ayla', 'Borin', 'Cass'].forEach((n, i) => Store.Act.saveChar('h' + i, { name: n, owner: i ? 'u' + i : Store.S.me.pk, level: 5, cls: 'fighter', race: 'human', base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, coins: { gp: 20 }, inv: [] }));
    Store.setMyChar('h0');
  });

  /* ------------------------------------------------------------ treasure */
  const cp = (c) => ['cp', 'sp', 'ep', 'gp', 'pp'].reduce((s, k, i) => s + (Number((c || {})[k]) || 0) * [1, 10, 50, 100, 1000][i], 0);
  const purses = async () => (await p.evaluate(() => [...[...Store.S.chars.values()].map((c) => c.coins), Store.S.game.coins])).map(cp);
  await step('one tap makes a chest with treasure in it', async () => {
    await p.click('.side-tab[data-tab=tools]');
    await p.click('.tool-tab[data-t=shops]');
    await p.click('[data-act=sh-rnd][data-v=chest]');
    await p.waitForSelector('.sheet .inv-row');
    const x = await p.evaluate(() => [...Store.S.shops.values()].find((s) => s.chest));
    expect(x && x.items.length > 1, 'an empty chest');
    return x.items.map((i) => i.n).slice(0, 6);
  });
  await step('its coins can be split: nothing is lost and nothing comes from nowhere', async () => {
    const coins = await p.evaluate(() => { const i = [...Store.S.shops.values()].find((s) => s.chest).items.find((y) => y.coins); return i && i.coins; });
    const was = (await purses()).reduce((a, b) => a + b, 0);
    await p.click('.sheet [data-act=split]');
    await p.click('.sheet [data-act=go]');
    await until(p, () => ![...Store.S.shops.values()].find((s) => s.chest).items.some((i) => i.coins));
    const now = (await purses()).reduce((a, b) => a + b, 0);
    expect(now - was === cp(coins), `${cp(coins)} cp in the chest, ${now - was} cp arrived`);
    return cp(coins) + ' cp';
  });
  await step('a hero takes something out', async () => {
    await p.click('.sheet [data-act=buy]');
    await until(p, () => (Store.S.chars.get('h0').inv || []).length === 1);
    await p.click('.sheet [data-close]:not(.scrim)');
  });
  await step('one tap fills a shop, and its things have prices', async () => {
    await p.click('[data-act=sh-rnd][data-v=shop]');
    await p.click('.sheet [data-k=potions]');
    await p.click('.sheet [data-act=go]');
    await p.waitForSelector('.sheet .inv-row');
    const x = await p.evaluate(() => [...Store.S.shops.values()].find((s) => !s.chest));
    expect(x.items.length > 3 && x.items.every((i) => i.cp > 0), 'things without a price: ' + JSON.stringify(x.items.filter((i) => !(i.cp > 0)).map((i) => i.n)));
    await p.click('.sheet [data-close]:not(.scrim)');
    return x.items.length;
  });

  /* ----------------------------------------------------------- next game */
  await step('the DM sets the next game and everyone sees it at the top', async () => {
    await p.click('#datePill');
    await p.waitForSelector('#dtDay');
    await p.click('.sheet [data-act=rep][data-v=week]');
    await p.click('.sheet button[type=submit]');
    await p.waitForSelector('.date-card');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.sheet [data-act=ics]')]);
    const ics = fs.readFileSync(await dl.path(), 'utf8');
    expect(/BEGIN:VEVENT[\s\S]*RRULE:FREQ=WEEKLY/.test(ics), 'the calendar file: ' + ics.slice(0, 80));
    expect(/\d/.test(await p.innerText('#datePill')), 'no date at the top');
  });
  await step('a player is asked, and answers', async () => {
    await p.evaluate(() => { const d = [...Store.S.dates.values()][0]; Store.Act.patch('dates', d.id, { by: 'uZ', ans: { [Store.S.me.pk]: null, u1: { v: 'y', n: 'Bo', at: d.at } } }); });
    await p.waitForSelector('.sheet [data-act=ans][data-v=y]');
    await p.click('.sheet [data-act=ans][data-v=y]');
    await until(p, () => ([...Store.S.dates.values()][0].ans[Store.S.me.pk] || {}).v === 'y');
    await p.click('.sheet [data-close]:not(.scrim)');
  });

  /* ------------------------------------------------------------ pictures */
  await step('tokens get a picture from their name; a name that says nothing keeps letters', async () => {
    await p.evaluate(async () => {
      const scene = await Store.Act.ensureScene();
      await Store.loadData('monsters');
      const mon = (n) => Store.Data.monsters.find((m) => m.n === n).i;
      [['Goblin', 'Goblin 2', 2, 2], ['Wolf', 'Wolf', 3, 2], ['Lich', 'Old man', 4, 2]].forEach(([m, name, c, r]) => Store.Act.addToken({ scene, kind: 'monster', mon: mon(m), name, c, r, size: 1, hp: 5, max: 5 }));
      UI.show('table');
    });
    await until(p, () => document.querySelectorAll('.tok-disc.has-pic').length === 2);
    const plain = await p.evaluate(() => [...document.querySelectorAll('.tok')].filter((t) => !t.querySelector('.tok-disc.has-pic')).map((t) => t.getAttribute('aria-label')).join());
    expect(/Old man/.test(plain) && !/lich/i.test(plain), 'given away: ' + plain);
  });
  await step('the DM can show it as the lich, or as something else in another color', async () => {
    const tok = () => p.evaluate(() => { const t = [...Store.S.tokens.values()].find((x) => x.name === 'Old man'); return JSON.stringify([t.pic, t.ref]); });
    await p.evaluate(() => Tokens.sheet([...Store.S.tokens.values()].find((x) => x.name === 'Old man')));
    await p.click('.sheet [data-act=pic-as]');
    await until(p, () => document.querySelectorAll('.tok-disc.has-pic').length === 3);
    const lich = await tok();
    await p.click('.sheet [data-act=pic]');
    await p.click('.sheet .swatch[data-v="6b459e"]');
    await p.click('.pk-grid [data-v^="pic:"] >> nth=3');
    await p.waitForTimeout(200);
    expect((await tok()) !== lich && /6b459e/.test(await tok()), 'the color didn’t come along: ' + (await tok()));
    await p.evaluate(() => UI.kit.Sheet.close());
  });
  await step('the DM can switch the pictures off', async () => {
    await p.evaluate(() => Store.Act.setGame({ opts: { pics: 0 } }));
    await until(p, () => document.querySelectorAll('.tok-disc.has-pic').length === 1);
    await p.evaluate(() => Store.Act.setGame({ opts: { pics: 1 } }));
    await until(p, () => document.querySelectorAll('.tok-disc.has-pic').length === 3);
  });
  await step('things for the map: each click puts one down', async () => {
    await p.click('[data-act=toolbox]');
    await p.click('[data-act=lt][data-t=pics]');
    await p.click('.pk-grid [data-v="pic:m-tree"]');
    await p.waitForSelector('.aimbar [data-act=st-rot]');
    const b = await p.locator('#board').boundingBox();
    for (const [x, y] of [[700, 330], [820, 420], [560, 560]]) await p.mouse.click(b.x + x, b.y + y);
    await until(p, () => Store.S.objs.size === 3);
    await p.click('[data-act=tool-done]');
    expect(await p.evaluate(() => [...Store.S.objs.values()].every((o) => o.k === 'img' && o.src === 'pic:m-tree' && o.w > 0)), 'not trees');
    await until(p, () => [...document.querySelectorAll('#board img, #board image')].some((i) => /^(blob|data):/.test(i.src || (i.href && i.href.baseVal) || '')));
  });
  await step('a homebrew monster and a journal page take a picture too', async () => {
    await p.evaluate(() => Store.Act.put('homebrew', 'hbm', { kind: 'monster', name: 'Mud Prince', type: 'elemental', hp: 40, ac: 13, cr: '3', size: 'Large', by: Store.S.me.pk, img: 'pic:slime' }));
    await until(p, () => Store.Data.monsters.some((m) => m.n === 'Mud Prince' && m.img === 'pic:slime'));
    const shown = '.sheet img[src^="blob:"], .sheet img[src^="data:"]';
    await p.evaluate(() => UI.openStatBlock(Store.Data.monsters.find((x) => x.n === 'Mud Prince').i));
    await p.waitForSelector(shown);
    await p.evaluate(() => { UI.kit.Sheet.close(); Store.Act.put('journal', 'j1', { title: 'The gate', body: 'Closed.', see: 'all', edit: 'dm', ref: Pics.ref('pic:m-door') }); });
    await until(p, () => Store.S.journal.has('j1'));
    await p.evaluate(() => Table.openPage('j1'));
    await p.waitForSelector(shown);
    await p.evaluate(() => UI.kit.Sheet.close());
  });

  /* --------------------------------------------------------------- phone */
  const q = await open({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await step('a hero is printed with everything in its own words, also right after opening the page', async () => {
    const r = await browser.newContext().then((c) => c.newPage());
    r.on('pageerror', (e) => errs.push('print: ' + e.message));
    let late = 0; // the rules text comes last, like on a slow connection
    await r.route(/data\/(features|spells)\.json/, async (x) => { await new Promise((k) => setTimeout(k, 900)); late++; await x.continue(); });
    await r.goto(p.url());
    await until(r, () => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules);
    const text = await r.evaluate(async () => {
      const add = Node.prototype.appendChild;
      const page = new Promise((done) => {
        Node.prototype.appendChild = function (n) {
          if (n.tagName === 'IFRAME' && n.srcdoc) done(n.srcdoc);
          return add.call(this, n);
        };
      });
      const id = Store.Act.saveChar(null, { name: 'Vell', race: 'elf', subrace: 'high-elf', cls: 'wizard', level: 3, base: { str: 8, dex: 14, con: 14, int: 15, wis: 12, cha: 10 }, spells: ['fireball'], owner: Store.S.me.pk });
      while (!Store.S.chars.has(id)) await new Promise((k) => setTimeout(k, 20));
      Hero.printHero(Store.S.chars.get(id));
      const d = new DOMParser().parseFromString(await page, 'text/html');
      Node.prototype.appendChild = add;
      d.querySelectorAll('style').forEach((x) => x.remove());
      return d.body.textContent;
    });
    expect(/Arcane Recovery/.test(text) && /Fireball/.test(text), 'names or spells are missing: ' + text.slice(0, 300));
    expect(!/arcane-recovery|undefined|null|NaN|· *·/.test(text), 'something raw is on the page');
    expect(late, 'the rules text was there before, so this proves nothing');
    await r.context().close();
  });
  /* ------------------------------------------------- panels that keep what didn't change */
  await step('after every change a panel is exactly what a new drawing would be', async () => {
    const r = await p.evaluate(async () => {
      const { panels, show, renderPanel } = UI.kit;
      const A = Store.Act;
      const nap = () => new Promise((k) => requestAnimationFrame(() => setTimeout(k, 15)));
      let seed = 7;
      const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
      const plain = (h) => h.replace(/ open=""/g, ''); // folds stay as the person left them
      const bad = [];
      const seen = new Set();
      let drawn = 0;
      const look = async (id, what) => {
        await nap();
        renderPanel(id, true);
        const t = document.createElement('template');
        t.innerHTML = panels[id].last;
        drawn++;
        if (plain(panels[id].el.innerHTML) !== plain(t.innerHTML)) bad.push(id + ' after ' + what);
      };
      const id = A.saveChar(null, { name: 'Quill', race: 'human', cls: 'wizard', level: 5, owner: Store.S.me.pk, base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, spells: ['fireball', 'shield', 'light'], coins: { gp: 9 }, inv: [{ id: 'a', n: 'Rope', q: 1 }, { id: 'b', n: 'Torch', q: 5 }] });
      while (!Store.S.chars.has(id)) await nap();
      const ch = () => Store.S.chars.get(id);
      show('heroes');
      await look('heroes', 'the list');
      document.querySelector(`#p-heroes [data-act=open-hero][data-id="${id}"]`).click();
      await look('heroes', 'opening');
      const conds = ['blinded', 'prone', 'poisoned'];
      const HERO = {
        hp: () => A.patchChar(id, { hp: rnd(24) }),
        'no hit points': () => A.patchChar(id, { hp: 0, death: { s: rnd(3), f: rnd(3) } }),
        'temporary hit points': () => A.patchChar(id, { tmp: rnd(9) }),
        inspiration: () => A.patchChar(id, { insp: !ch().insp }),
        coins: () => A.patchChar(id, { coins: { gp: rnd(500) } }),
        'one more item': () => A.patchChar(id, { inv: ch().inv.concat({ id: 'x' + seed, n: ['Dagger', 'Bell', 'Potion of healing'][rnd(3)], q: 1 + rnd(4) }) }),
        'one item less': () => A.patchChar(id, { inv: ch().inv.filter((x, i, l) => i !== rnd(l.length || 1)) }),
        'items turned around': () => A.patchChar(id, { inv: ch().inv.slice().reverse() }),
        'a condition': () => A.patchChar(id, { conds: conds.filter(() => rnd(2)) }),
        exhaustion: () => A.patchChar(id, { exh: rnd(6) }),
        concentration: () => A.patchChar(id, { conc: rnd(2) ? { n: 'Shield' } : { n: '' } }),
        notes: () => A.patchChar(id, { notes: 'Clue ' + rnd(99) }),
        level: () => A.patchChar(id, { level: 1 + rnd(20) }),
        'another class': () => A.patchChar(id, { cls: ['wizard', 'fighter', 'cleric', 'rogue'][rnd(4)] }),
        color: () => A.patchChar(id, { color: ['#aa3333', '#33aa33'][rnd(2)] }),
        spells: () => A.patchChar(id, { spells: ['fireball', 'shield', 'light', 'fly', 'sleep'].filter(() => rnd(2)) }),
      };
      const names = Object.keys(HERO);
      for (let i = 0; i < 90; i++) {
        const k = i < names.length ? names[i] : names[rnd(names.length)];
        HERO[k]();
        await look('heroes', k);
      }
      // the turn order
      show('combat');
      const ini = [];
      for (let i = 0; i < 40; i++) {
        const k = rnd(5);
        if (k < 2 || !ini.length) ini.push(A.initSet(null, { name: 'Rat ' + i, val: rnd(25), dex: 1, kind: 'custom', ts: i }));
        else if (k === 2) A.initRemove(ini.splice(rnd(ini.length), 1)[0]);
        else if (k === 3) A.initSet(ini[rnd(ini.length)], { val: rnd(25) });
        else A.setGame({ combat: 1, turn: ini[rnd(ini.length)], round: 1 + rnd(4) });
        await look('combat', 'step ' + i);
      }
      await A.setGame({ combat: 0, turn: '', round: 1 });
      // a fight: monsters in, out, more, fewer, another search
      show('encounter');
      await look('encounter', 'the list');
      const E = panels.encounter.el;
      const open = E.querySelector('[data-act=new], [data-act=enc-new]');
      if (open) open.click();
      await look('encounter', 'a new fight');
      for (let i = 0; i < 45; i++) {
        const l = [...E.querySelectorAll('button[data-act]')].filter((b) => /^(add|cnt|step|fits|filters|all|clear|again|hard|mode|more-mons|fill|part|hp)$/.test(b.dataset.act) && !b.disabled);
        const q = E.querySelector('input[type=search]');
        let what = 'a search';
        if (q && rnd(4) === 0) {
          q.value = ['go', 'dragon', '', 'wolf'][rnd(4)];
          q.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (l.length) {
          const b = l[rnd(l.length)];
          what = b.dataset.act;
          b.click();
        }
        seen.add(what);
        await look('encounter', what);
      }
      UI.kit.Sheet.close(true);
      show('heroes');
      return { seen: [...seen], drawn, bad: [...new Set(bad)] };
    });
    expect(!r.bad.length, 'not the same: ' + r.bad.slice(0, 6).join(', '));
    expect(r.drawn > 130, 'too few drawings: ' + r.drawn);
    return r.drawn + ' drawings, in a fight: ' + r.seen.join(' ');
  });
  await step('one lost hit point leaves the rest of the sheet alone; a typed number is used once', async () => {
    await p.evaluate(async () => {
      const c = [...Store.S.chars.values()].find((x) => x.name === 'Quill');
      await Store.Act.patchChar(c.id, { cls: 'wizard', level: 5, hp: 20, tmp: 0, conds: [], conc: { n: '' } });
    });
    await until(p, () => /^20/.test(document.querySelector('#p-heroes .hp-big').textContent));
    await p.evaluate(() => {
      window.__skills = document.getElementById('sec-skill');
      window.__notes = document.getElementById('heroNotes');
      const f = document.querySelector('#p-heroes details[data-fold]');
      window.__fold = f;
      if (f) f.open = true;
    });
    await p.fill('#hpAmt', '7');
    await p.click('#p-heroes [data-act=hp-dmg]');
    await until(p, () => /^13/.test(document.querySelector('#p-heroes .hp-big').textContent));
    const r = await p.evaluate(() => ({ typed: document.getElementById('hpAmt').value, skills: window.__skills.isConnected, notes: window.__notes.isConnected, fold: !window.__fold || (window.__fold.isConnected && window.__fold.open) }));
    expect(r.typed === '', 'the 7 is still in the box');
    expect(r.skills && r.notes, 'the whole sheet was written again');
    expect(r.fold, 'an open part of the sheet closed');
  });
  await step('phone: a tap puts a thing down', async () => {
    await q.evaluate(() => UI.show('table'));
    await q.tap('[data-act=toolbox]');
    await q.tap('[data-act=lt][data-t=pics]');
    await q.tap('.pk-grid [data-v="pic:m-pine"]');
    await q.waitForSelector('.aimbar [data-act=st-rot]');
    await q.touchscreen.tap(120, 320);
    await q.waitForTimeout(150);
    await q.touchscreen.tap(230, 380);
    await until(q, () => Store.S.objs.size === 2);
    await q.tap('[data-act=tool-done]');
  });
  await step('phone: a ready-made face for a new hero', async () => {
    await q.evaluate(() => UI.show('heroes'));
    await q.tap('#p-heroes [data-act=new-hero]');
    await q.tap('[data-act=portrait-pick]');
    await q.tap('.pk-grid [data-v="pic:wizard"]');
    await q.waitForSelector('#p-heroes img[src^="blob:"], #p-heroes img[src^="data:"]');
  });
  await step('phone: the next game', async () => {
    await q.evaluate(() => Store.Act.put('dates', null, { at: Date.now() + 5e7, tz: 'Asia/Baghdad', rep: '', note: '', by: 'uZ', ans: {} }));
    await until(q, () => /ask/.test(document.getElementById('datePill').className));
    await q.tap('#datePill');
    await q.tap('.sheet [data-act=ans][data-v=m]');
    await until(q, () => !/ask/.test(document.getElementById('datePill').className));
  });

  await browser.close();
  site.close();
  results.push([errs.length ? 'FAIL' : 'ok', 'no page errors', [...new Set(errs)].slice(0, 3).join(' | ')]);
  results.forEach((r) => console.log(r.join(' | ')));
  const bad = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`extras check: ${results.length - bad} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  results.forEach((r) => console.log(r.join(' | ')));
  console.error(e);
  process.exit(1);
});
