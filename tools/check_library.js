#!/usr/bin/env node
/* Two people at a local copy of the PHP site (php/api.php + dist-php/), driving the real page in jsdom:
   book import into one campaign, official content kept out of the library, sharing a whole book, adding one
   entry and a whole set to another campaign, links between class, subclass and spell copies, taking entries off.
   Run: npm i jsdom (anywhere on the module path, or JSDOM_PATH=/path/to/node_modules/jsdom)
        node tools/check_library.js */
'use strict';
const { JSDOM, CookieJar, VirtualConsole } = require(process.env.JSDOM_PATH || 'jsdom');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = process.argv[2] || path.join(__dirname, '..');
const results = [];
const check = (name, cond, extra) => { results.push([!!cond, name, cond ? '' : JSON.stringify(extra === undefined ? '' : extra).slice(0, 400)]); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-lib-'));
  const conf = path.join(data, 'config.php');
  fs.writeFileSync(conf, `<?php return array('accounts' => true, 'data_dir' => ${JSON.stringify(data + '/d')}, 'poll_fast' => 200, 'poll_slow' => 300);`);
  const port = 18000 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}/`;
  const proc = spawn('php', ['-S', '127.0.0.1:' + port, '-t', path.join(ROOT, 'dist-php'), path.join(ROOT, 'php', 'router.php')], { stdio: 'ignore', env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '4' }) });
  try {
    await sleep(800);
    const reg = async (name) => {
      const r = await fetch(base + 'api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: name + '-password-1' }) });
      const j = await r.json();
      return { id: j.user.id, cookie: r.headers.get('set-cookie').split(';')[0] };
    };
    const ana = await reg('Ana');
    const bo = await reg('Bo');
    let r = await fetch(base + 'api/campaigns', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ana.cookie }, body: JSON.stringify({ name: 'Second' }) });
    const camp2 = (await r.json()).id;
    const errors = [];
    async function open(who, q) {
      const jar = new CookieJar();
      await jar.setCookie(who.cookie + '; Path=/', base);
      const vc = new VirtualConsole();
      vc.on('jsdomError', (e) => errors.push(who.name + ': ' + (e.message || e)));
      vc.on('error', (e) => errors.push(who.name + ' console: ' + e));
      const dom = await JSDOM.fromURL(base + (q || ''), {
        cookieJar: jar, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
        beforeParse(w) {
          w.fetch = async (u, o) => {
            const url = new URL(String(u), w.location.href).href;
            const h = Object.assign({}, (o && o.headers) || {}, { cookie: await jar.getCookieString(url) });
            const res = await fetch(url, Object.assign({}, o || {}, { headers: h }));
            return res;
          };
          w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
          w.HTMLCanvasElement.prototype.getContext = () => null;
          w.scrollTo = () => {};
          w.Element.prototype.scrollIntoView = () => {};
          ['play', 'load', 'pause'].forEach((k) => (w.HTMLMediaElement.prototype[k] = () => {})); // no sound in here
        },
      });
      const w = dom.window;
      for (let i = 0; i < 100 && !(w.eval('typeof Store') !== 'undefined' && w.eval('Store.S.loaded')); i++) await sleep(100);
      await sleep(400);
      return w;
    }
    const $ = (w, sel) => w.document.querySelector(sel);
    const click = async (w, sel) => {
      const b = typeof sel === 'string' ? $(w, sel) : sel;
      if (!b) throw new Error('no element ' + sel);
      b.click();
      await sleep(150);
    };
    const byText = (w, sel, text) => [...w.document.querySelectorAll(sel)].find((b) => b.textContent.includes(text));
    const tab = async (w, id) => click(w, `[data-tab="${id}"]`);

    // ---- Ana imports a homebrew book (class, subclass, spell, feat) into the main campaign
    ana.name = 'Ana';
    bo.name = 'Bo';
    const A = await open(ana);
    check('Ana: page loaded, signed in', A.eval('Store.S.loaded') && A.eval('Store.S.accountsMode'), errors);
    await tab(A, 'homebrew');
    await click(A, '[data-act="hb-book"]');
    check('book import: "This campaign" is the default', byText(A, '[data-act="bk-where"]', 'This campaign').getAttribute('aria-pressed') === 'true');
    const book = { type: 'tavern-table-book', v: 1, book: 'Ana’s Grimoire', origin: 'homebrew', items: [
      { kind: 'class', name: 'Runesmith', hd: 8, desc: 'Carves runes.' },
      { kind: 'subclass', name: 'Path of Embers', cls: 'Runesmith', desc: 'Fire runes.', features: [{ lvl: 3, name: 'Ember rune', desc: 'Burn.' }] },
      { kind: 'spell', name: 'Rune Bolt', level: 1, school: 'Evocation', cls: ['Runesmith', 'Wizard'], dmg: '2d8', dmgType: 'force', desc: 'A bolt.' },
      { kind: 'feat', name: 'Rune Touched', desc: 'You know runes.' },
    ] };
    const ta = $(A, '#bk-text');
    ta.value = JSON.stringify(book);
    ta.dispatchEvent(new A.Event('input', { bubbles: true }));
    await click(A, '[data-act="bk-read"]');
    await click(A, '[data-act="bk-save"]');
    await sleep(600);
    const hbA = () => [...A.eval('Store.S.hb').values()];
    const grim = hbA().filter((f) => f.src === 'Ana’s Grimoire');
    check('book import saved 4 entries, each for the main campaign only', grim.length === 4 && grim.every((f) => JSON.stringify(f.camps) === '["main"]'), grim.map((f) => [f.name, f.camps]));
    const cls = grim.find((f) => f.kind === 'class');
    // an official book too
    await click(A, '[data-act="hb-book"]');
    await click(A, '[data-act="bk-origin"][data-v="official"]');
    const ta2 = $(A, '#bk-text');
    ta2.value = JSON.stringify({ type: 'tavern-table-book', v: 1, book: 'Bought Book', origin: 'official', items: [{ kind: 'feat', name: 'Bought Feat', desc: 'From a bought book.' }] });
    ta2.dispatchEvent(new A.Event('input', { bubbles: true }));
    await click(A, '[data-act="bk-read"]');
    await click(A, '[data-act="bk-save"]');
    await sleep(600);
    const off = hbA().find((f) => f.name === 'Bought Feat');
    check('official entry saved private', off && off.vis === 'me' && off.origin === 'official', off);
    await click(A, '[data-act="hb-kind"][data-k="feat"]');
    const rowOf = (w, name) => [...w.document.querySelectorAll('#p-homebrew .row')].find((x) => [...x.querySelectorAll('.title, .linkish')].some((y) => y.textContent.includes(name)));
    check('Homebrew list: Share button on own homebrew', rowOf(A, 'Rune Touched') && rowOf(A, 'Rune Touched').querySelector('[data-act="lib-share"]'));
    check('Homebrew list: no Share button on official content', rowOf(A, 'Bought Feat') && !rowOf(A, 'Bought Feat').querySelector('[data-act="lib-share"]'));
    // forcing it through the store is refused too, and the server refuses a hand-made library doc
    const forced = A.eval(`Store.Act.libShare([${JSON.stringify(off.id)}])`);
    check('store refuses to share official content', forced.n === 0 && forced.refused === 1, forced);
    r = await fetch(base + 'api/write', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ana.cookie }, body: JSON.stringify({ t: 'set', p: 'library/' + off.id, d: { kind: 'feat', name: 'Bought Feat', set: 'x', by: ana.id, at: 1, doc: { kind: 'feat', name: 'Bought Feat', desc: 'x' } } }) });
    check('server refuses official content even when the doc is made by hand', r.status === 403, r.status);

    // ---- Ana shares the whole book from the library page
    await click(A, '[data-act="hb-lib"]');
    await sleep(500);
    check('library: empty at first', byText(A, '#p-homebrew h3', 'Nothing shared yet'));
    const mineRows = [...A.document.querySelectorAll('[data-act="lib-share-set"]')];
    check('library: "Share your homebrew" lists the book, not the official one', mineRows.length === 1 && !A.document.querySelector('#p-homebrew').textContent.includes('Bought Book'), mineRows.length);
    await click(A, mineRows[0]);
    await click(A, '.sheet [data-act="ok"], [role="dialog"] [data-act="ok"]').catch(async () => click(A, byText(A, 'button', 'Share')));
    check('share without ticking the box: nothing shared', A.eval('Store.S.lib.size') === 0, A.eval('Store.S.lib.size'));
    const box = $(A, '#lib-own');
    box.checked = true;
    await click(A, byText(A, '[data-act="ok"]', 'Share'));
    await sleep(800);
    check('Ana shared 4 entries', A.eval('Store.S.lib.size') === 4, A.eval('Store.S.lib.size'));
    const libDoc = [...A.eval('Store.S.lib').values()][0];
    check('library copy keeps no campaign list, owner or private flag in its content', !('camps' in libDoc.doc) && !('by' in libDoc.doc) && !('vis' in libDoc.doc) && libDoc.byName === 'Ana', libDoc);

    // ---- Bo sees the set, adds it to the Second campaign
    const B = await open(bo);
    await tab(B, 'homebrew');
    await click(B, '[data-act="hb-lib"]');
    await sleep(700);
    const pageB = B.document.querySelector('#p-homebrew').textContent;
    check('Bo sees Ana’s set with her name', pageB.includes('Ana’s Grimoire') && pageB.includes('Shared by Ana'), pageB.slice(0, 600));
    check('Bo: entries already in the main campaign (Ana imported them there)', pageB.includes('In Main campaign') && !B.document.querySelector('[data-act="lib-add-set"]:not([disabled])'), pageB.slice(0, 800));
    check('Bo: no take-off buttons on someone else’s set', !B.document.querySelector('[data-act="lib-off-set"]'));
    const sel = $(B, '#lib-camp');
    check('Bo: campaign picker lists Second', [...sel.options].some((o) => o.value === camp2), [...sel.options].map((o) => o.value));
    sel.value = camp2;
    sel.dispatchEvent(new B.Event('change', { bubbles: true }));
    await sleep(300);
    const addAll = $(B, '[data-act="lib-add-set"]');
    check('Bo: "Add all 4 entries to Second"', addAll && /Add all 4 entries to Second/.test(addAll.textContent), addAll && addAll.textContent);
    // add the spell alone first (its class isn't there yet), then the whole set
    const spellLib = [...B.eval('Store.S.lib').values()].find((e) => e.kind === 'spell');
    await click(B, `[data-act="lib-add"][data-id="${spellLib.id}"]`);
    await sleep(700);
    const toastText = B.document.body.textContent;
    check('adding a spell before its class warns to add the class', /belong to a class that isn’t in Second yet/.test(toastText));
    await click(B, '[data-act="lib-add-set"]');
    await sleep(900);
    const hbB = [...B.eval('Store.S.hb').values()].filter((f) => f.by === bo.id);
    check('Bo now has his own 4 copies, for Second only', hbB.length === 4 && hbB.every((f) => JSON.stringify(f.camps) === JSON.stringify([camp2]) && f.from && f.byName === 'Bo' && f.origin === 'homebrew'), hbB.map((f) => [f.name, f.camps, f.from]));
    const bCls = hbB.find((f) => f.kind === 'class');
    const bSub = hbB.find((f) => f.kind === 'subclass');
    const bSpell = hbB.find((f) => f.kind === 'spell');
    check('Bo’s subclass points at Bo’s class copy', bSub && bSub.cls === 'hb-' + bCls.id, [bSub && bSub.cls, bCls && bCls.id]);
    // the spell was added before its class; adding the set afterwards points it at Bo’s class copy
    check('spell added alone, then the set: its class tag points at the copy in Second', bSpell && bSpell.cls.includes('hb-' + bCls.id) && bSpell.cls.includes('wizard') && !bSpell.cls.includes('hb-' + cls.id), bSpell && bSpell.cls);
    check('Bo: everything now shows as in Second', !B.document.querySelector('[data-act="lib-add"]'), [...B.document.querySelectorAll('[data-act="lib-add"]')].length);
    // adding again does nothing
    const again = B.eval(`Store.Act.libAdd([...Store.S.lib.keys()], ${JSON.stringify(camp2)})`);
    check('adding the set again adds nothing', again.added === 0 && again.already === 4, again);

    // ---- Bo plays in Second: the rules there include the copies; main doesn't have Bo's copies
    const B2 = await open(bo, '?c=' + camp2);
    await sleep(500);
    const R2 = B2.eval('Store.Data.rules');
    check('Second campaign: Bo’s class is in the rules', R2 && R2.classes['hb-' + bCls.id] && R2.classes['hb-' + bCls.id].subs.some((s) => s.i === 'hb-' + bSub.id), R2 && Object.keys(R2.classes).filter((k) => k.startsWith('hb-')));
    check('Second campaign: Ana’s main-only originals are not in its rules', R2 && !R2.classes['hb-' + cls.id], Object.keys(R2.classes).filter((k) => k.startsWith('hb-')));
    const RA = A.eval('Store.Data.rules');
    check('Main campaign: Bo’s copies are not in its rules, Ana’s class is', RA && !RA.classes['hb-' + bCls.id] && RA.classes['hb-' + cls.id]);
    await B2.eval("Store.loadData('spells')");
    await sleep(300);
    check('Second campaign: Bo’s spell is in the spell list', B2.eval(`Store.Data.spellsById.has('hb-${bSpell.id}')`) && !B2.eval(`Store.Data.spellsById.has('hb-${grim.find((f) => f.kind === 'spell').id}')`));
    // the homebrew list in Second shows Bo’s copies, and Ana’s originals under "Kept for other campaigns"
    await tab(B2, 'homebrew');
    await click(B2, '[data-act="hb-kind"][data-k="class"]');
    const listText = B2.document.querySelector('#p-homebrew').textContent;
    check('Second campaign list: Bo’s copy here, Ana’s original folded away', /Kept for other campaigns/.test(listText) && (listText.match(/Runesmith/g) || []).length >= 2, listText.slice(0, 900));
    check('Bo: no Share button on a library copy', !(rowOf(B2, 'Runesmith') || { querySelector: () => 1 }).querySelector('[data-act="lib-share"]'));
    r = await fetch(base + 'api/write', { method: 'POST', headers: { 'content-type': 'application/json', cookie: bo.cookie }, body: JSON.stringify({ t: 'set', p: 'library/' + bCls.id, d: { kind: 'class', name: 'Runesmith', set: '', by: bo.id, at: 1, doc: { kind: 'class', name: 'Runesmith' } } }) });
    check('server refuses Bo re-sharing his copy as his own', r.status === 403, r.status);

    // ---- Ana takes one entry off; Bo's copy stays
    const featLib = [...A.eval('Store.S.lib').values()].find((e) => e.kind === 'feat');
    await click(A, `[data-act="lib-off"][data-id="${featLib.id}"]`);
    await click(A, byText(A, '[data-act="ok"]', 'Take it off'));
    await sleep(1200);
    check('Ana took the feat off the library', A.eval('Store.S.lib.size') === 3, A.eval('Store.S.lib.size'));
    check('Bo still has his copy of the feat', [...B.eval('Store.S.hb').values()].some((f) => f.by === bo.id && f.from === featLib.id), 'missing');
    check('Bo’s library page no longer lists it', B.eval('Store.S.lib.size') === 3, B.eval('Store.S.lib.size'));

    // ---- Bo shares his own hand-made homebrew; Ana (the site owner) removes it
    await B.eval(`Store.Act.saveHomebrew('hbo1', { kind: 'feat', name: 'Bo Original', desc: 'Mine', by: ${JSON.stringify(bo.id)}, byName: 'Bo' })`);
    await sleep(500);
    const sh = B.eval(`Store.Act.libShare(['hbo1'])`);
    await sh.done;
    await sleep(1200);
    check('Bo shared his own entry; Ana sees it', sh.n === 1 && A.eval(`Store.S.lib.has('hbo1')`), sh);
    await click(A, '[data-act="hb-back"]');
    await click(A, '[data-act="hb-lib"]');
    await sleep(300);
    const rm = A.document.querySelector('[data-act="lib-off"][data-id="hbo1"]');
    check('Ana (owner) gets a remove button on Bo’s entry', rm && /Remove/.test(rm.getAttribute('aria-label')));
    await click(A, rm);
    await click(A, byText(A, '[data-act="ok"]', 'Remove'));
    await sleep(1200);
    check('Ana removed Bo’s entry; Bo’s own homebrew stays', !B.eval(`Store.S.lib.has('hbo1')`) && B.eval(`Store.S.hb.has('hbo1')`));
    // ---- the editor's "Used in" chips
    await click(A, '[data-act="hb-back"]');
    await click(A, '[data-act="hb-kind"][data-k="feat"]');
    await click(A, rowOf(A, 'Rune Touched').querySelector('[data-act="hb-edit"]'));
    await sleep(400);
    check('editor: Used in shows Main picked', byText(A, '[data-act="hb-camp"]', 'Main campaign') && byText(A, '[data-act="hb-camp"]', 'Main campaign').getAttribute('aria-pressed') === 'true', [...A.document.querySelectorAll('[data-act="hb-camp"]')].map((b) => b.textContent + b.getAttribute('aria-pressed')));
    await click(A, '[data-act="hb-camp"][data-v="*"]');
    await click(A, '[data-act="hb-save"]');
    await sleep(800);
    const rt = hbA().find((f) => f.name === 'Rune Touched');
    check('editor: Every campaign removes the campaign list', rt && !('camps' in rt), rt);
    // ---- a hero with a private official class: the owner's numbers reach everyone, the text doesn't
    B.eval(`Store.Act.saveHomebrew('priv1', { kind: 'class', name: 'Veiled', desc: 'HIDDENTEXT', origin: 'official', vis: 'me', hd: '6', saves: ['int', 'wis'], armor: [], weapons: 'simple', cast: 'full', castAb: 'int', cantrips: '2', subLevel: '3', features: [{ lvl: '1', name: 'Veil', desc: 'HIDDENTEXT', act: 'bonus', effects: [{ t: 'ac', n: 2 }] }], by: ${JSON.stringify(bo.id)}, byName: 'Bo' });
      Store.Act.saveChar('hero1', { name: 'Vex', owner: ${JSON.stringify(bo.id)}, race: 'human', cls: 'hb-priv1', level: 5, base: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 }, hp: null, conds: [], spells: [], feats: [], weapons: [] })`);
    await sleep(2500);
    const nums = (w) => JSON.parse(w.eval(`JSON.stringify((() => { const d = Store.derived(Store.S.chars.get('hero1')) || {}; return [d.cls && d.cls.n, d.hpMax, d.ac, d.cast && d.cast.slots, d.cast && d.cast.dc]; })())`));
    check('DM can’t see the private class', !A.eval(`Store.S.hb.has('priv1')`));
    check('DM sees the owner’s numbers for that hero', nums(A)[0] === 'Veiled' && JSON.stringify(nums(A)) === JSON.stringify(nums(B)), [nums(A), nums(B)]);
    check('the private text isn’t in the hero', !/HIDDENTEXT/.test(A.eval(`JSON.stringify(Store.S.chars.get('hero1'))`)));
    await tab(A, 'heroes');
    await click(A, '[data-act="open-hero"][data-id="hero1"]');
    await sleep(300);
    check('DM’s sheet shows the class and the note', /Veiled/.test($(A, '#p-heroes').textContent) && /only Bo can see/.test($(A, '#p-heroes').textContent), $(A, '#p-heroes').textContent.slice(0, 400));
    await click(A, '[data-act="edit-hero"]');
    check('DM can’t replace the class through the builder', !!$(A, '[data-act="edit-hero"]') && A.eval(`Store.S.chars.get('hero1').cls`) === 'hb-priv1');
    $(A, '#hpAmt').value = '5';
    await click(A, '[data-act="hp-dmg"]');
    await sleep(1000);
    check('DM damages the hero from the right maximum', B.eval(`Store.S.chars.get('hero1').hp`) === nums(B)[1] - 5, B.eval(`Store.S.chars.get('hero1').hp`));
    B.eval(`Store.Act.patchChar('hero1', { level: 9 })`);
    await sleep(2500);
    check('a level-up reaches the DM', JSON.stringify(nums(A)) === JSON.stringify(nums(B)) && nums(A)[3][4] === 1, [nums(A), nums(B)]);
    const before = B.eval(`Store.S.chars.get('hero1').snap`);
    await sleep(1500);
    check('the numbers are saved once, not over and over', before === B.eval(`Store.S.chars.get('hero1').snap`));
    B.eval(`Store.Act.deleteHomebrew('priv1')`);
    await sleep(2500);
    check('deleting the class drops the saved numbers', A.eval(`Store.S.chars.get('hero1').snap`) === '', A.eval(`Store.S.chars.get('hero1').snap`));
    check('no page errors', errors.length === 0, errors.slice(0, 5));
    [A, B, B2].forEach((w) => w.close());
  } finally {
    proc.kill();
  }
  const bad = results.filter((x) => !x[0]);
  results.forEach(([ok, n, e]) => console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : '  ' + e)));
  console.log(`\n${results.length - bad.length} passed, ${bad.length} failed`);
  process.exit(bad.length ? 1 : 0);
}
main().catch((e) => {
  results.forEach(([ok, n, x]) => console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : '  ' + x)));
  console.error(e);
  process.exit(2);
});
