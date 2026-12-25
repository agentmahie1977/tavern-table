#!/usr/bin/env node
/* Browser check of the Encounters tab: finding monsters, how hard the fight is, "Fill it for me", saving, changing and
   copying encounters, and putting them on the map, on a computer and on a phone (the website, on this device only).
   Run: node tools/check_encounters.js [--shots dir]   (needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript' };
const results = [];
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const site = () => new Promise((res) => {
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname;
    fs.readFile(path.join(ROOT, 'docs', u === '/' ? 'index.html' : path.normalize(u)), (e, b) => (e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TYPES[path.extname(u) || '.html'] || 'text/plain' }).end(b)));
  });
  s.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${s.address().port}/`));
});
const live = (p) => p.waitForFunction(() => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules, null, { timeout: 15000 });

async function person(browser, label, w, h) {
  const phone = w < 500;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone });
  await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && errs.push(m.text().slice(0, 200)));
  const step = async (name, fn) => {
    try {
      const v = await fn();
      results.push(['ok', label + ': ' + name, v === undefined ? '' : JSON.stringify(v).slice(0, 160)]);
    } catch (e) {
      results.push(['FAIL', label + ': ' + name, String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, 330)]);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `enc-fail-${label}-${results.length}.png`) }).catch(() => {});
      await p.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close(true)).catch(() => {});
    }
  };
  const until = (f, arg) => p.waitForFunction(f, arg, { timeout: 6000 });
  const text = (q) => p.$$eval(q, (l) => l.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  const word = async () => (await text('#p-encounter .enc-stick .diff-label'))[0];
  const calls = (xp, n) => p.evaluate(([x, c]) => Core.encounter([5, 5, 4, 5], [{ xp: x, count: c }]).label.replace('Trivial', 'Very easy'), [xp, n]);
  const fight = () => p.evaluate(() => [...document.querySelectorAll('#p-encounter .enc-fight .enc-mon')].map((r) => r.querySelector('.title').textContent + ' ' + (r.querySelector('.val') || {}).textContent));
  // on a phone the monsters and the fight are two parts; beside each other on a computer
  const go = async (v) => phone && (await p.getAttribute('.enc-cols', 'data-part')) !== v && p.click(`[data-act=part][data-v=${v}]`);
  const list = async () => {
    await p.evaluate(() => UI.show('encounter'));
    if (await p.$('#p-encounter [data-act=list]')) await p.click('#p-encounter [data-act=list]');
    await p.waitForSelector('#p-encounter [data-act=new]');
  };
  const card = (name) => `.enc-card:has(.title:text-is("${name}"))`;

  // someone who used the old builder: a fight on the workbench, and their choices
  await p.addInitScript(() => {
    if (!localStorage['tt.enc'] && !sessionStorage.old) localStorage['tt.enc'] = JSON.stringify({ name: 'Old fight', sum: 's', note: 'n', mons: [{ i: 'goblin', n: 3, hp: 9 }], crMin: '', crMax: '', type: '', hpMode: 'avg', hidden: true, group: true, partyMode: 'heroes', exclude: [], count: 4, level: 3, loaded: null });
    sessionStorage.old = 1;
  });
  await p.goto(await site());
  await live(p);
  await step('a fight from the old builder is still there', async () => {
    await p.evaluate(() => {
      Store.setNick('Dana');
      UI.show('encounter');
    });
    await p.waitForSelector('#encName', { state: 'attached' });
    await go('fight');
    expect((await p.inputValue('#encName')) === 'Old fight' && (await fight()).join() === 'Goblin 3', (await fight()).join());
    expect(/9 HP, yours/.test((await text('.enc-fight .sub'))[0]), 'its own hit points are gone');
    expect((await p.inputValue('#encNote', { strict: false })) === 'n', 'the notes are gone');
  });
  await step('without heroes it’s rated for four of level 3, and says so', async () => {
    expect(/No heroes here yet\. For 4 heroes, level 3\./.test((await text('.enc-party'))[0]), (await text('.enc-party'))[0]);
    await p.evaluate(() => {
      const H = [['Mog', 5], ['Eli', 5], ['Tom', 4], ['Ann', 5]];
      H.forEach(([name, level], i) => Store.Act.saveChar('h' + i, { name, race: 'human', cls: 'fighter', level, owner: Store.S.me.pk, method: 'array', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } }));
    });
    await until(() => /^For 4 heroes, levels 4 to 5\./.test(document.querySelector('.enc-party').textContent));
  });
  await step('all monsters out, and Undo', async () => {
    await p.click('[data-act=clear]');
    await until(() => !document.querySelector('.enc-fight .enc-mon'));
    await p.click('.toast:has-text("All monsters are out") button');
    await until(() => document.querySelectorAll('.enc-fight .enc-mon').length === 1);
    await p.click('[data-act=clear]');
    await go('add');
    expect((await word()) === 'No monsters yet' && !(await p.$('.enc-scale .on')), await word());
  });
  await step('monsters that fit the party, weak ones first; each says what one more makes', async () => {
    const r = await p.evaluate(() => {
      const ids = [...document.querySelectorAll('.enc-add [data-act=add]')].map((b) => Store.Data.monstersById.get(b.dataset.i));
      const lv = [5, 5, 4, 5];
      const tags = [...document.querySelectorAll('.enc-add .enc-then')].map((e) => e.textContent);
      const want = ids.map((m) => Core.encounter(lv, [{ xp: m.xp, count: 1 }]).label.replace('Trivial', 'Very easy'));
      return { n: ids.length, fit: ids.every((m) => Core.fitsParty(lv, m.xp)), order: ids.every((m, i) => !i || m.cr >= ids[i - 1].cr), tags: JSON.stringify(tags) === JSON.stringify(want), heads: document.querySelector('.enc-cr').textContent };
    });
    expect(r.n === 60 && r.fit && r.order && r.tags && /^CR 1\/2/.test(r.heads), JSON.stringify(r));
    await p.click('[data-act=more-mons]');
    expect((await p.$$('.enc-add [data-act=add]')).length === 120, 'no more of them');
    await p.click('[data-act=fits]');
    expect(/^334 monsters/.test((await text('.enc-cap'))[0]), (await text('.enc-cap'))[0]);
    await p.click('[data-act=fits]');
  });
  await step('searching finds any monster, and keeps the cursor', async () => {
    await p.click('#monQ');
    await p.keyboard.type('frog');
    expect((await text('.enc-add .enc-mon .title')).includes('Frog') && (await p.evaluate(() => document.activeElement.id)) === 'monQ', 'Frog doesn’t suit the party, but it was asked for');
    await p.fill('#monQ', 'goblin');
    const t = await text('.enc-add .enc-mon .title');
    expect(t[0] === 'Goblin' && t.includes('Hobgoblin') && t.includes('Bugbear'), 'names first, then its kind: ' + t);
    await p.fill('#monQ', 'xyzzy');
    await p.click('[data-act=all]');
    expect((await p.inputValue('#monQ')) === '' && /^334/.test((await text('.enc-cap'))[0]), 'not all of them');
    await p.click('[data-act=fits]');
  });
  await step('kind, strength and order', async () => {
    await p.selectOption('#monType', 'undead');
    await p.click('[data-act=filters]');
    await p.selectOption('#crMin', '1');
    await p.selectOption('#crMax', '3');
    await p.selectOption('#monSort', 'down');
    const r = await p.$$eval('.enc-add .enc-mon .main', (l) => l.map((b) => Store.Data.monstersById.get(b.dataset.i)));
    expect(r.length > 2 && r.every((m) => m.type === 'undead' && m.cr >= 1 && m.cr <= 3) && r[0].cr === 3, r.map((m) => m.n).join());
    expect((await text('.enc-dot'))[0] === '3', 'the button doesn’t say how many filters are on');
    await p.selectOption('#monType', '');
    await p.selectOption('#crMin', '');
    await p.selectOption('#crMax', '');
    await p.selectOption('#monSort', 'up');
    await p.click('[data-act=filters]');
  });
  await step('adding: the word, the mark and the numbers follow', async () => {
    await p.fill('#monQ', 'ogre');
    await p.click('[data-act=add][data-i=ogre]');
    const seen = [await word()];
    for (let i = 0; i < 4; i++) {
      await p.click('.enc-add [data-act=cnt][data-i=ogre][data-d="1"]');
      seen.push(await word());
    }
    const want = [];
    for (const n of [1, 2, 3, 4, 5]) want.push(await calls(450, n));
    expect(seen.join() === want.join(), seen + ' / ' + want);
    const at = await p.$eval('.enc-scale i', (e) => parseFloat(e.style.left));
    expect(at > 80 && at < 100 && (await text('.enc-scale .on')).join() === 'Deadly', 'the mark is at ' + at);
    await go('fight');
    expect((await fight()).join() === 'Ogre 5', (await fight()).join());
    await p.click('.enc-fight [data-act=cnt][data-i=ogre][data-d="-1"]');
    await p.click('.enc-fight [data-act=cnt][data-i=ogre][data-d="-1"]');
    expect(/3 monsters, 1,350 XP together\. Each hero earns 337 XP/.test((await text('.enc-fight > .hint'))[0]), (await text('.enc-fight > .hint'))[0]);
  });
  await step('who plays changes how hard it is', async () => {
    const was = await word();
    await p.click('.enc-party button');
    await p.uncheck('.sheet [data-who=h0]');
    await p.uncheck('.sheet [data-who=h1]');
    await p.click('.sheet .btn[data-close] >> nth=1');
    expect(/For 2 of 4 heroes/.test((await text('.enc-party'))[0]) && was === 'Hard' && (await word()) === 'Deadly', was + ' → ' + (await word()) + ' ' + (await text('.enc-party'))[0]);
    await p.click('.enc-party button');
    await p.click('.sheet [data-act=mode][data-v=manual]');
    for (let i = 0; i < 4; i++) await p.click('.sheet [data-act=step][data-k=level][data-d="1"]');
    expect(/For 4 heroes, level 7/.test((await text('.enc-party'))[0]), (await text('.enc-party'))[0]);
    await p.click('.sheet [data-act=mode][data-v=heroes]');
    await p.check('.sheet [data-who=h0]');
    await p.check('.sheet [data-who=h1]');
    await p.keyboard.press('Escape');
    expect((await word()) === 'Hard' && !(await p.$('.sheet')) && (await p.isVisible('#p-encounter')), 'back to four heroes: ' + (await word()));
  });
  await step('“Fill it for me” makes what was asked, and Undo brings mine back', async () => {
    await p.click('[data-act=fill]');
    await p.selectOption('#fillKind', 'undead');
    for (const [v, w] of [['0', 'Easy'], ['3', 'Deadly'], ['2', 'Hard'], ['1', 'Medium']]) {
      await p.click(`.sheet [data-act=hard][data-v="${v}"]`);
      expect((await text('.sheet .diff-label'))[0] === w, w + ' gave ' + (await text('.sheet .diff-label'))[0]);
    }
    await p.selectOption('#fillShape', 'many');
    expect(/^([7-9]|1[0-2])× /.test((await text('.sheet .title'))[0]), (await text('.sheet .title'))[0]);
    const one = (await text('.sheet .title')).join();
    await p.click('.sheet [data-act=again]');
    expect((await text('.sheet .title')).join() !== one, 'the same again: ' + one);
    const got = (await text('.sheet .title')).join();
    await p.click('.sheet [data-act=use]');
    const f = await fight();
    expect(f.length === 1 && got.startsWith(f[0].split(' ').pop() + '×') && (await word()) === 'Medium', f + ' / ' + got);
    await p.click('.toast:has-text("replaced") button');
    await until(() => /Ogre/.test(document.querySelector('.enc-fight').textContent));
  });
  await step('save it with a line and notes; it’s in the list, rated', async () => {
    await go('fight');
    await p.fill('#encName', 'Ogres at <b>noon</b>');
    await p.click('details[data-fold=enc-note] summary');
    await p.fill('#encSum', 'They want the bridge');
    await p.fill('#encNote', 'Treasure: 40 gp');
    await p.click('[data-act=save-enc]');
    await p.waitForSelector('.enc-ok');
    await list();
    const t = (await text('.enc-card'))[0];
    expect(/^Ogres at <b>noon<\/b>They want the bridge3× Ogre/.test(t) && /Hard/.test(t) && !(await p.$('.enc-card b')), t);
    expect(!(await p.$('.enc-card.lost')) && (await p.evaluate(() => [...Store.S.encs.values()][0].note)) === 'Treasure: 40 gp', 'a second one, or no notes');
  });
  await step('a changed one keeps its changes until they’re saved or thrown away', async () => {
    await p.click(card('Ogres at <b>noon</b>') + ' .enc-open');
    await go('fight');
    await p.click('.enc-fight [data-act=cnt][data-d="1"]');
    await p.waitForSelector('[data-act=save-enc]');
    await list();
    expect(/changes aren’t saved/.test((await text('.enc-card'))[0]), (await text('.enc-card'))[0]);
    await p.click('[data-act=new]');
    expect(/4× Ogre/.test(await p.textContent('.sheet')), await p.textContent('.sheet'));
    await p.click('.sheet [data-act=no]');
    await p.waitForSelector('#encName', { state: 'attached' });
    expect((await word()) === 'No monsters yet' && (await p.evaluate(() => [...Store.S.encs.values()][0].mons[0].n)) === 3, 'the saved one changed');
    await go('add');
    await p.fill('#monQ', 'wolf');
    await p.click('[data-act=add][data-i=wolf]');
    await list();
    await p.waitForSelector('.enc-card.lost');
    await p.click('[data-act=save-lost]');
    await p.waitForSelector(card('Wolf'));
    expect(!(await p.$('.enc-card.lost')) && (await p.$$('.enc-card')).length === 2, 'it isn’t among the others');
  });
  await step('copy and delete', async () => {
    await p.click(card('Wolf') + ' [data-act=dup]');
    await p.waitForSelector(card('Wolf (copy)'));
    for (const n of ['Wolf (copy)', 'Wolf']) {
      await p.click(card(n) + ' [data-act=del]');
      await p.click('.sheet [data-act=ok]');
      await p.waitForSelector(card(n), { state: 'detached' });
    }
    expect((await p.$$('.enc-card')).length === 1, 'something is left');
  });
  await step('start it from the list: hidden on the map, in the turn order, played today', async () => {
    await p.click(card('Ogres at <b>noon</b>') + ' [data-act=start]');
    expect(/3× Ogre on the map “Blank grid”/.test(await p.textContent('.sheet')), await p.textContent('.sheet'));
    await p.click('.sheet [data-act=go]');
    await until(() => Store.S.tokens.size === 3 && Store.S.init.size === 3 && Store.S.game.combat);
    const r = await p.evaluate(() => ({ hid: [...Store.S.tokens.values()].every((t) => t.hidden && t.hp === 59 && t.mon === 'ogre'), one: new Set([...Store.S.init.values()].map((e) => e.val)).size, tab: UI.kit.currentPanel() }));
    expect(r.hid && r.one === 1 && r.tab === (phone ? null : 'combat'), JSON.stringify(r));
    await list();
    expect(/Played today/.test((await text('.enc-card'))[0]) && (await text('.enc-past')).join() === 'Played', (await text('.enc-card'))[0]);
  });
  await step('starting a saved one leaves the unsaved one as it is', async () => {
    await p.click('[data-act=new]');
    await go('add');
    await p.fill('#monQ', 'wolf');
    await p.click('[data-act=add][data-i=wolf]');
    await list();
    await p.click(card('Ogres at <b>noon</b>') + ' [data-act=start]');
    await p.click('.sheet [data-act=put]');
    await until(() => Store.S.tokens.size === 6);
    expect((await p.evaluate(() => Store.S.init.size)) === 3, 'the turn order changed');
    await list();
    await p.click('.enc-card.lost [data-act=resume]');
    await go('fight');
    expect((await fight()).join() === 'Wolf 1' && !/You put it on the map/.test((await text('.enc-fight')).join()), 'the wolf counts as played: ' + (await text('.enc-fight .hint')).join(' | '));
    await list();
    await p.click('[data-act=drop]');
    await p.waitForSelector('.enc-card.lost', { state: 'detached' });
  });
  await step('own hit points, rolled ones, in sight; put on the map without a fight', async () => {
    await p.click(card('Ogres at <b>noon</b>') + ' .enc-open');
    await go('add');
    await p.fill('#monQ', 'gnoll');
    await p.click('[data-act=add][data-i=gnoll]');
    await go('fight');
    await p.click('details[data-fold=enc-how] summary');
    await p.uncheck('[data-opt=hidden]');
    await p.click('[data-act=hp][data-v=roll]');
    await p.fill('#ehp-ogre', '80');
    await p.press('#ehp-ogre', 'Tab');
    await until(() => /80 HP, yours/.test(document.querySelector('.enc-fight').textContent));
    await p.click('[data-act=deploy]');
    await until(() => Store.S.tokens.size === 10);
    const r = await p.evaluate(() => ({ now: [...Store.S.tokens.values()].filter((t) => !t.hidden).map((t) => t.mon + ' ' + t.hp).sort(), init: Store.S.init.size }));
    expect(r.init === 3 && r.now.filter((x) => x === 'ogre 80').length === 3 && r.now.some((x) => /^gnoll \d+$/.test(x)), JSON.stringify(r));
    await list();
    expect(/changes aren’t saved/.test((await text('.enc-card'))[0]), 'the changes are gone');
    await p.click(card('Ogres at <b>noon</b>') + ' .enc-open');
    await go('fight');
    expect(/on the map today\. Starting it again adds the monsters once more/.test((await text('.enc-fight')).join()), 'no warning');
    await p.click('[data-act=save-new]');
    await list();
    expect((await p.$$('.enc-card')).length === 2, 'not two of them');
  });
  await step('from a stat block, and somebody who isn’t in the list', async () => {
    await p.click('[data-act=new]');
    await go('add');
    await p.fill('#monQ', 'troll');
    await p.click('.enc-add .main[data-i=troll]');
    await p.click('.sheet [data-act=m-enc]');
    await p.waitForSelector('.toast:has-text("Troll added. The fight is now")');
    await p.keyboard.press('Escape');
    await until((w) => document.querySelector('.enc-stick .diff-label').textContent === w, await calls(1800, 1));
    await p.click('details[data-fold=enc-own] summary');
    await p.fill('#ctName', 'Captain Vex');
    await p.fill('#ctHp', '22');
    await p.selectOption('#ctSize', '2');
    await p.click('[data-act=custom-token]');
    await until(() => [...Store.S.tokens.values()].some((t) => t.name === 'Captain Vex' && t.hp === 22 && t.size === 2));
  });
  await step('a homebrew monster, alone in the list, and after it was deleted', async () => {
    await p.evaluate(() => {
      Store.Act.put('homebrew', 'mx', { kind: 'monster', name: 'Lantern Horror', cr: '2', hp: 40, ac: 14, type: 'aberration', size: 'Large', abil: [10, 10, 10, 10, 10, 10] });
      UI.show('encounter');
    });
    await until(() => Store.Data.monstersById.has('hb-mx'));
    await go('add');
    await p.fill('#monQ', '');
    await p.click('[data-act=filters]');
    await p.check('[data-opt=own]');
    expect((await text('.enc-add .enc-mon .title')).join() === 'Lantern Horror', (await text('.enc-add .enc-mon .title')).join());
    await p.click('[data-act=add][data-i=hb-mx]');
    await p.uncheck('[data-opt=own]');
    await p.click('[data-act=filters]');
    await p.evaluate(() => Store.Act.remove('homebrew', 'mx'));
    await go('fight');
    await until(() => /Not in the list any more/.test(document.querySelector('.enc-fight').textContent));
    await p.click('.enc-fight [data-act=cnt][data-i=hb-mx]');
    expect((await fight()).join() === 'Troll 1', (await fight()).join());
  });
  await step(phone ? 'nothing is wider than the phone, and how hard it is stays in sight' : 'monsters and fight side by side, the fight stays in sight; another tab is narrow again', async () => {
    await go('add');
    const r = await p.evaluate(async () => {
      const el = document.querySelector('#p-encounter');
      const box = (q) => el.querySelector(q).getBoundingClientRect();
      const wide = document.querySelector('#main').classList.contains('side-wide');
      const flat = el.scrollWidth <= el.clientWidth + 1;
      el.scrollTop = 1500;
      await new Promise((x) => setTimeout(x, 80));
      return { wide, flat, top: el.getBoundingClientRect().top, now: box('.enc-stick').top, add: box('.enc-add'), side: box('.enc-fight'), y: el.scrollTop };
    });
    expect(r.flat && r.y > 1000 && r.now >= r.top - 1 && r.now < r.top + 90, JSON.stringify(r));
    if (!phone) {
      expect(r.wide && r.side.left >= r.add.right, JSON.stringify(r));
      await p.evaluate(() => UI.show('combat'));
      expect(!(await p.evaluate(() => document.querySelector('#main').classList.contains('side-wide'))), 'still wide');
    }
  });
  await step('every campaign has its own workbench; a player has none', async () => {
    await p.evaluate(async () => {
      const id = await Store.createCampaign({ name: 'Second' });
      Store.switchCampaign(id);
    });
    await p.waitForFunction(() => typeof Store !== 'undefined' && Store.S.loaded && Store.S.camp !== 'main' && !!Store.Data.rules, null, { timeout: 15000 });
    await p.evaluate(() => UI.show('encounter'));
    await p.waitForSelector('.enc-stick');
    expect((await word()) === 'No monsters yet', 'the fight of the other campaign: ' + (await word()));
    await p.evaluate(() => {
      Store.setRole(false);
      UI.show('encounter');
    });
    expect(!(await p.isVisible('#p-encounter')), 'a player sees it');
  });
  await step('no errors in the page', async () => expect(!errs.length, errs.slice(0, 6).join(' | ')));
}

(async () => {
  const browser = await chromium.launch(Object.assign({ args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) }, process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}));
  await Promise.all([[1280, 860, 'computer'], [390, 800, 'phone']].map(([w, h, l]) => person(browser, l, w, h).catch((e) => results.push(['FAIL', l + ': the check itself', String(e.stack || e).slice(0, 500)]))));
  const bad = results.filter((r) => r[0] !== 'ok').length;
  results.forEach((r) => console.log(r[0].padEnd(5), r[1], r[2] ? '· ' + r[2] : ''));
  console.log(`encounters check: ${results.length - bad} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();
