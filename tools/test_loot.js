/* Unit tests for src/loot.js (run: node tools/test_loot.js) */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../src/loot.js');
const read = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', n + '.json'), 'utf8'));
const src = { gear: read('gear').gear, magic: read('compendium').magic, spells: read('spells'), hb: [] };
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
// the same numbers every time
let seed = 7;
L._setRng(() => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; });
const gp = (l) => l.reduce((a, p) => a + (p.coins ? p.coins.pp * 10 + p.coins.gp + p.coins.sp / 10 + p.coins.cp / 100 : p.val ? p.val.gp * (p.val.q || 1) : 0), 0);
const mean = (o, times) => { let t = 0; for (let i = 0; i < times; i++) t += gp(L.treasure(o, src)); return t / times; };

/* treasure: always something, always whole coins, worth about what the level says */
for (const level of [1, 4, 9, 14, 20]) {
  for (const [size, , k] of L.SIZES) {
    for (let i = 0; i < 40; i++) {
      const l = L.treasure({ level, size }, src);
      ok(l.length, `empty ${size} at level ${level}`);
      l.forEach((p) => {
        if (p.coins) ok(Object.values(p.coins).every((x) => Number.isInteger(x) && x >= 0), 'odd coins ' + JSON.stringify(p.coins));
        if (p.val) ok(p.val.n && p.val.gp > 0 && (p.val.q === undefined || p.val.q >= 1), 'odd valuable ' + JSON.stringify(p.val));
      });
    }
    const m = mean({ level, size }, 150);
    const want = L.chestGp(level) * k;
    ok(m > want * 0.7 && m < want * 1.45, `level ${level} ${size}: ${Math.round(m)} gp on average, wanted about ${Math.round(want)}`);
  }
}
ok(mean({ level: 10, size: 'chest' }, 80) > 4 * mean({ level: 3, size: 'chest' }, 80), 'higher levels find more');

/* what's switched off stays out */
for (let i = 0; i < 60; i++) {
  const only = (o) => L.treasure(Object.assign({ level: 8, size: 'hoard' }, o), src);
  ok(only({ coins: 0 }).every((p) => !p.coins), 'coins off');
  ok(only({ gems: 0 }).every((p) => !p.val), 'gems off');
  ok(only({ gear: 0 }).every((p) => !p.gear), 'gear off');
  ok(only({ potions: 0, magic: 0 }).every((p) => !p.magic), 'magic off');
  ok(only({ magic: 0 }).every((p) => !p.magic || L.usedUp(p.magic)), 'only things that get used up');
}
/* nothing curses, ends campaigns or is one of a kind; the first levels find nothing rare */
const seen = new Set();
for (let i = 0; i < 400; i++) L.treasure({ level: 1 + (i % 20), size: 'hoard', magic: 2 }, src).forEach((p) => p.magic && seen.add(p.magic));
ok(seen.size > 120, 'a good mix of magic items: ' + seen.size);
seen.forEach((m) => ok(!/deck of many things|sphere of annihilation|bag of devouring|orb of dragonkind/i.test(m.n) && !/\bcursed?\b/i.test(m.d), 'should stay out: ' + m.n));
for (let i = 0; i < 120; i++) L.treasure({ level: 2, size: 'hoard', magic: 2 }, src).forEach((p) => p.magic && ok(/^(common|uncommon)$/i.test(p.magic.r), 'too good for level 2: ' + p.magic.n));
/* scrolls know their spell, of the right level */
let scrolls = 0;
for (let i = 0; i < 300; i++) L.treasure({ level: 12, size: 'hoard' }, src).forEach((p) => {
  const m = p.magic && /^spell scroll \((cantrip|\d)/i.exec(p.magic.n);
  if (m) { scrolls++; ok(p.spell && Number(p.spell.lvl) === (/cantrip/i.test(m[1]) ? 0 : Number(m[1])), 'scroll without a fitting spell'); }
});
ok(scrolls > 5, 'scrolls turn up');
/* homebrew items join in, by their rarity */
const hb = [{ id: 'h1', kind: 'item', name: 'Lantern of Whispers', rarity: 'uncommon' }, { id: 'h2', kind: 'item', name: 'Potion of Bark', rarity: 'common' }, { id: 'h3', kind: 'item', name: 'Tin spoon', rarity: 'mundane', cp: 5 }];
const found = new Set();
for (let i = 0; i < 40; i++) L.treasure({ level: 5, size: 'hoard', magic: 2 }, { hb }).forEach((p) => p.hb && found.add(p.hb.id));
ok(found.has('h1') && found.has('h2') && !found.has('h3'), 'homebrew: ' + [...found]);
ok(L.treasure({ level: 5, size: 'chest' }, {}).length > 0, 'works with no item lists at all');

/* shops: every kind has stock, a price on everything, and nothing better than allowed */
for (const [kind] of L.SHOPS) {
  for (const [how] of L.HOW) {
    for (let i = 0; i < 15; i++) {
      const l = L.stock({ kind, how, top: 1 }, src);
      ok(l.length >= 5, `${kind} (${how}) has only ${l.length} things`);
      l.forEach((p) => {
        ok(p.cp > 0 && Number.isInteger(p.cp), `${kind}: no price on ${JSON.stringify(p).slice(0, 80)}`);
        ok(p.q === null || p.q >= 1, 'odd number');
        if (p.magic) ok(/^(common|uncommon)$/i.test(p.magic.r), `${kind} sells ${p.magic.r}`);
      });
    }
  }
  ok(L.stock({ kind, top: -1 }, src).every((p) => !p.magic), kind + ': no magic means none');
  ok(/^The \S+ \S+$/.test(L.shopName(kind)), 'shop name');
}
ok(L.stock({ kind: 'magic', top: -1 }, src).length === 0, 'a magic shop without magic is empty, and says so');
L._setRng(null);
ok(L.treasure({ level: 3 }, src).length, 'real dice');
console.log(n + ' loot tests passed');
