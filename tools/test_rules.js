// Node tests for book entries that come in whole, and for what they do on a hero. Every book here is made up.
const path = require('path');
const fs = require('fs');
const assert = require('assert');
global.crypto = require('crypto').webcrypto;
const dir = path.join(__dirname, '..');
const Core = require(path.join(dir, 'src/core.js'));
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'data', f), 'utf8'));
const SRD = load('rules.json');
const GEAR = load('gear.json');
const COMP = load('compendium.json');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- the sample file reads back whole, with nothing missing
const book = Core.parseBookAnswer(JSON.stringify(Core.bookSample()));
eq(book.entries.length, 9);
const lists = Core.bookLists(book.entries);
const got = {};
book.entries.forEach((e) => {
  const r = Core.bookEntry(e, SRD, { origin: 'homebrew', book: 'Sample', classIds: {}, raceIds: {}, lists, pools: [] });
  eq(r.gaps, [], e.name + ' has no gaps');
  eq(r.notes, [], e.name + ' loses nothing: ' + r.notes);
  got[r.doc.name] = Object.assign({ id: 'x' + Object.keys(got).length }, r.doc);
});
// reading what was exported gives the same entry again
const sub = got['Order of the Lantern'];
const opts = (f) => f.effects.find((e) => e.t === 'options');
eq(opts(sub.features[0]).options.length, 5, 'every option came along');
ok(opts(sub.features[0]).options.every((o) => o.desc.length > 60), 'each with its full text');

// ---- parts that are missing are named
const gaps = (raw) => Core.bookEntry(raw, SRD, { origin: 'homebrew' }).gaps.join(' ');
const F = (o) => ({ kind: 'subclass', name: 'Order of Ink', cls: 'fighter', desc: 'Fighters who write their blows down first.', features: [3, 7, 10, 15, 18].map((lvl, i) => (i ? { lvl, name: 'Page ' + lvl, desc: 'Your handwriting gets a little better every day.' } : Object.assign({ lvl, name: 'Inked Blade' }, o))) });
eq(gaps(F({ desc: 'You write a short word on your blade and it glows softly.' })), '');
ok(/choose from a list/.test(gaps(F({ desc: 'You learn three techniques of your choice from the list below.' }))), 'a list that didn’t come');
ok(/options to choose from/.test(gaps(F({ desc: 'You have four ink dice. You spend one whenever you use an ink technique.', effects: [{ t: 'resource', name: 'Ink dice', max: 4, die: 'd8', reset: 'short' }] }))), 'dice without the options that use them');
ok(/no tracker/.test(gaps(F({ desc: 'You can do this twice, and regain all expended uses when you finish a long rest.' }))), 'uses without a tracker');
ok(/isn’t in this entry/.test(gaps(F({ desc: 'You write a word that explodes when it is read aloud.', act: 'action', costRes: 'Ink dice', costN: 1 }))), 'a cost without its pool');
ok(/without an explanation/.test(gaps(F({ desc: '' }))), 'no text at all');
ok(/explanation/.test(gaps({ kind: 'feat', name: 'Inky', desc: 'Ink.' })), 'a feat with one word');
ok(/explanation/.test(gaps({ kind: 'item', name: 'Quill', desc: '' })), 'an item with no text');
ok(/level 7/.test(gaps(Object.assign(F({ desc: 'You write a short word on your blade.' }), { features: F({ desc: 'You write a short word on your blade.' }).features.filter((f) => f.lvl !== 7) }))), 'a missing level');

// ---- a hero who uses them
const R = JSON.parse(JSON.stringify(SRD));
R.extra = GEAR;
R.classes.fighter.subs.push({ i: 'hb-' + sub.id, n: sub.name, start: 3, levels: Core.featureLevels(sub.features, 'hb-' + sub.id), hb: true, casting: null });
const feature = (lvl) => sub.features.map((ft, k) => Object.assign({}, ft, { id: sub.id + 'f' + k, kind: 'feature', src: sub.name, cl: 'fighter' })).filter((ft) => ft.lvl <= lvl);
const hero = (level, more) => Object.assign({ name: 'Tam', race: 'human', cls: 'fighter', subclass: 'hb-' + sub.id, level, base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, feats: [], weapons: [], conds: [] }, more || {});
const at = (level, more, extra) => Core.derive(hero(level, more), R, feature(level).concat(extra || []));
const pool = (d) => d.resources.filter((r) => /lantern/i.test(r.n)).map((r) => [r.max, r.die]);
eq([3, 7, 10, 15, 18].map((l) => pool(at(l))[0]), [[4, 'd8'], [5, 'd8'], [5, 'd10'], [6, 'd10'], [6, 'd12']], 'number and size of the dice by level');
const tricks = (d) => d.choices.find((c) => c.kind === 'options');
eq([3, 7, 10, 15].map((l) => tricks(at(l)).n), [2, 3, 4, 5], 'how many to choose by level');
eq(tricks(at(3)).next, { lvl: 7, n: 3 }, 'and when the next one comes');
const c = tricks(at(3));
const pick = (names) => ({ picks: { [c.key]: names.map((x) => c.options.find((o) => o.name === x).id) } });
let d = at(3, pick(['Guiding Glow', 'Warm Ward']));
const ab = (x, name) => x.abilities.find((a) => a.name === name);
ok(ab(d, 'Guiding Glow') && ab(d, 'Warm Ward') && !ab(d, 'Beacon'), 'only the chosen ones can be used');
eq([ab(d, 'Guiding Glow').act, ab(d, 'Warm Ward').act], ['bonus', 'reaction']);
ok(ab(d, 'Warm Ward').desc.length > 60, 'the full text is there where it’s used');
eq(tricks(at(3, pick(['Guiding Glow', 'Warm Ward', 'Beacon']))).got.length, 2, 'no more than the level allows');
// a feat that adds to the same dice
const feat = Object.assign({}, got['Lantern Initiate'], { kind: 'feat' });
eq(pool(at(3, {}, [feat])), [[5, 'd8']], 'the feat’s die joins the pool');
eq(Core.derive(hero(3, { subclass: '' }), R, [feat]).resources.filter((r) => /lantern/i.test(r.n)).map((r) => [r.max, r.die]), [[1, 'd6']], 'or stands alone');
eq(at(3, {}, [got['Quick Reflexes']]).init - at(3).init, 2, 'a feat’s bonus counts');
// an item: worn it helps, and its charges are tracked
const ring = Object.assign({}, got['Ember Ring'], { kind: 'item' });
d = at(3, {}, [ring]);
eq(d.ac - at(3).ac, 1);
ok(d.defenses.some((x) => JSON.stringify(x).includes('cold')), 'resistant to cold');
const ch = d.resources.find((r) => /charges|ember/i.test(r.n));
eq([ch.max, ch.reset], [3, 'dawn']);
// what others get: names and numbers, none of the wording
const snap = JSON.stringify(Core.snapDerived(at(3, pick(['Guiding Glow', 'Dazzle'])), () => ''));
ok(/Guiding Glow/.test(snap) && /Dazzle/.test(snap), 'names of the chosen options');
opts(sub.features[0]).options.concat(sub.features).forEach((o) => ok(!snap.includes(o.desc.slice(0, 40)), 'no wording: ' + o.name));

// ---- the free rules' own items explain themselves
ok(COMP.magic.length > 200 && COMP.magic.every((m) => m.n && m.d && m.d.length > 20), 'every magic item has its text');
ok(GEAR.gear.every((g) => g.i && g.n), 'gear is named');
eq(new Set(COMP.magic.map((m) => m.i)).size, COMP.magic.length, 'ids are unique');
const staff = Core.itemMechanics('Staff of Testing', 'Staff, rare (requires attunement)', 'This staff has 10 charges. It regains 1d6 + 4 expended charges daily at dawn. While holding it you gain a +2 bonus to AC.');
ok(staff.attune, 'attunement read from the type line');
ok(JSON.stringify(staff).includes('1d6+4') || JSON.stringify(staff).includes('1d6 + 4'), 'charges read from an item’s text: ' + JSON.stringify(staff));
console.log('rules and book tests passed: ' + n);
