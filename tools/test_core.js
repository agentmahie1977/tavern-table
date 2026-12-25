// Node unit tests for core.js (dice, character math, encounter math, geometry)
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const dir = process.argv[2] || path.join(__dirname, '..');
global.crypto = require('crypto').webcrypto;
const Core = require(path.join(dir, 'src/core.js'));
const R = JSON.parse(fs.readFileSync(path.join(dir, 'data/rules.json'), 'utf8'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- dice parsing
eq(Core.termsToExpr(Core.parseDice('2d6+3')), '2d6+3');
eq(Core.termsToExpr(Core.parseDice('d20')), '1d20');
eq(Core.termsToExpr(Core.parseDice('4d6dl1')), '4d6kh3');
eq(Core.termsToExpr(Core.parseDice('2d20kl1 - 2')), '2d20kl1-2');
eq(Core.termsToExpr(Core.parseDice('1d8 + 1d6 + 2')), '1d8+1d6+2');
eq(Core.termsToExpr(Core.parseDice('d%')), '1d100');
eq(Core.parseDice('2d6 3'), null, 'missing operator');
eq(Core.parseDice('hello'), null);
eq(Core.parseDice(''), null);
eq(Core.parseDice('1000d6'), null);
eq(Core.parseDice('+'), null);
eq(Core.parseDice('2d6+'), null);
eq(Core.termsToExpr(Core.parseDice('-1+1d4')), '-1+1d4');
// rolling with fixed rng
let seq = [];
Core._setRng((s) => seq.shift());
seq = [17, 4];
let r = Core.roll('2d20kh1+5');
eq(r.t, 22); eq(r.nat, 17); eq(r.p[0].x, [1]);
seq = [3, 19];
r = Core.roll('2d20kl1');
eq(r.t, 3); eq(r.nat, 3);
seq = [6, 1, 4, 3];
r = Core.roll('4d6kh3');
eq(r.t, 13); eq(r.p[0].x, [1]);
seq = [20];
r = Core.roll(Core.d20Expr(7, 'normal'));
eq(r.e, '1d20+7'); eq(r.nat, 20); eq(r.t, 27);
eq(Core.critExpr('2d6+3'), '4d6+3');
eq(Core.critExpr('1d8+1d6-1'), '2d8+2d6-1');
eq(Core.avgExpr('7d10+21'), 59);
eq(Core.avgExpr('2d6'), 7);
eq(Core.cleanExpr('1d8 + MOD', 3), '1d8+3');
eq(Core.cleanExpr('1d8 + MOD', -1), '1d8-1');
eq(Core.cleanExpr('1d4 + 4', 2), '1d4+4');
Core._setRng(null);
for (let i = 0; i < 200; i++) { const x = Core.roll('1d6').t; ok(x >= 1 && x <= 6); }

// ---- encounter
let e = Core.encounter([3, 3, 3, 3], [{ xp: 50, count: 6 }]);
eq(e.thresholds, [300, 600, 900, 1600]); eq(e.xp, 300); eq(e.mult, 2); eq(e.adjusted, 600); eq(e.label, 'Medium');
e = Core.encounter([1, 1], [{ xp: 200, count: 1 }]);
eq(e.mult, 1.5); eq(e.adjusted, 300); eq(e.label, 'Deadly');
e = Core.encounter([5, 5, 5, 5, 5, 5], [{ xp: 1800, count: 1 }]);
eq(e.mult, 0.5); eq(e.adjusted, 900); eq(e.label, 'Trivial');
e = Core.encounter([5, 5, 5, 5], []);
eq(e.label, 'Empty');
eq(Core.encounterMultiplier(15, 4), 4);
eq(Core.encounterMultiplier(15, 2), 5);

// ---- geometry: fireball, 20 ft radius at a grid intersection, 50px squares
const grid = { size: 50, ox: 0, oy: 0 };
let cells = Core.templateCells({ shape: 'circle', x: 500, y: 500, size: 20 }, grid);
ok(cells.length >= 44 && cells.length <= 52, 'fireball cells ' + cells.length);
const has = (cs, c, r) => cs.some(([a, b]) => a === c && b === r);
ok(has(cells, 9, 9) && has(cells, 10, 10) && has(cells, 6, 9) && has(cells, 13, 10), 'fireball covers axis');
ok(!has(cells, 6, 6) && !has(cells, 13, 13), 'fireball corners excluded');
// cube 15 ft at intersection
cells = Core.templateCells({ shape: 'cube', x: 100, y: 100, size: 15 }, grid);
eq(cells.length, 9);
// line 30x5 pointing right from intersection
cells = Core.templateCells({ shape: 'line', x: 100, y: 125, size: 30, width: 5, angle: 0 }, grid);
eq(cells.length, 6, 'line cells');
// cone 15 ft pointing right from an intersection: classic 15-ft cone ≈ 6-9 squares
cells = Core.templateCells({ shape: 'cone', x: 100, y: 100, size: 15, angle: 0 }, grid);
eq(cells.length, 4, 'cone from intersection');
ok(cells.every(([c]) => c >= 2), 'cone not behind origin');
// from the edge midpoint of a medium token: 1 + 1 + 3 squares
cells = Core.templateCells({ shape: 'cone', x: 100, y: 125, size: 15, angle: 0 }, grid);
eq(cells.length, 5, 'cone from token edge');
// diagonal cone from a corner
cells = Core.templateCells({ shape: 'cone', x: 100, y: 100, size: 15, angle: Math.PI / 4 }, grid);
ok(cells.length >= 4 && cells.length <= 7, 'diagonal cone ' + cells.length);
ok(Core.cellsHit([[3, 4]], { c: 2, r: 3, size: 2 }));
ok(!Core.cellsHit([[5, 5]], { c: 2, r: 3, size: 2 }));
eq(Core.distanceFt(3, 4, '5'), 20);
eq(Core.distanceFt(3, 4, '5-10'), 25);
eq(Core.edgePoint(0, 0, 50, 0), [25, 0]);

// ---- character derivation
const fighter = { cls: 'fighter', level: 5, race: 'dwarf', subrace: 'hill-dwarf', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 }, asi: { str: 2 }, skills: ['athletics', 'perception'], background: 'acolyte', armor: 'chain-mail', shield: true, weapons: ['battleaxe', 'longbow'] };
let d = Core.derive(fighter, R);
eq(d.scores.str, 17); eq(d.scores.con, 16); eq(d.scores.wis, 14); eq(d.pb, 3);
eq(d.ac, 18, 'chain mail + shield');
// HP: 10+3 + 4*(6+3) + 5 (hill dwarf) = 13+36+5 = 54
eq(d.hpMax, 54);
eq(d.speed, 25);
eq(d.skills.athletics.bonus, 6); eq(d.skills.insight.prof, true); eq(d.saves.con.bonus, 6);
const axe = d.attacks.find((a) => a.id === 'battleaxe');
eq(axe.hit, 6); eq(axe.dmg, '1d8+3'); eq(axe.vers, '1d10+3');
const bow = d.attacks.find((a) => a.id === 'longbow');
eq(bow.hit, 4); eq(bow.dmg, '1d8+1');
ok(d.features.some((f) => f.id === 'action-surge-1-use') || d.features.length > 3, 'features');
eq(d.cast, null);

const wiz = { cls: 'wizard', level: 3, race: 'elf', subrace: 'high-elf', base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, skills: ['arcana', 'history'], background: 'custom', bgSkills: ['investigation', 'religion'], weapons: ['dagger', 'longsword'] };
d = Core.derive(wiz, R);
eq(d.scores.int, 16); eq(d.scores.dex, 16); eq(d.cast.dc, 13); eq(d.cast.atk, 5); eq(d.cast.slots.slice(0, 2), [4, 2]); eq(d.cast.maxLvl, 2);
eq(d.cast.prepared, 6); eq(d.cast.cantrips, 3);
eq(d.skills.perception.prof, true, 'keen senses');
eq(d.attacks.find((a) => a.id === 'longsword').hit, -1 + 2, 'elf weapon training'); eq(d.attacks.find((a) => a.id === 'longsword').prof, true);
eq(d.attacks.find((a) => a.id === 'dagger').hit, 3 + 2, 'finesse uses dex');
eq(d.ac, 13);
eq(d.hpMax, 6 + 1 + 2 * (4 + 1));

const monk = { cls: 'monk', level: 5, race: 'human', base: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 }, weapons: ['quarterstaff', 'shortsword'] };
d = Core.derive(monk, R);
eq(d.ac, 10 + 3 + 2, 'monk unarmored');
eq(d.speed, 40);
const staff = d.attacks.find((a) => a.id === 'quarterstaff');
eq(staff.hit, 3 + 3); eq(staff.dmg, '1d6+3');
ok(d.resources.some((x) => x.key === 'ki' && x.max === 5));
const unarmed = d.attacks.find((a) => a.id === 'unarmed');
eq(unarmed.dmg, '1d6+3');

const bard = { cls: 'bard', level: 3, race: 'half-elf', raceChoice: ['dex', 'con'], raceSkills: ['stealth', 'insight'], base: { str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 15 }, skills: ['persuasion', 'deception', 'performance'], expertise: ['persuasion', 'stealth'] };
d = Core.derive(bard, R);
eq(d.scores.cha, 17); eq(d.scores.dex, 15); eq(d.scores.con, 13);
eq(d.skills.persuasion.bonus, 3 + 4); eq(d.skills.stealth.bonus, 2 + 4); eq(d.skills.athletics.bonus, -1 + 1, 'jack of all trades');
eq(d.init, 2 + 1);
const db = { cls: 'sorcerer', level: 6, subclass: 'draconic', race: 'dragonborn', ancestry: 'draconic-ancestry-red', base: { str: 10, dex: 14, con: 14, int: 8, wis: 10, cha: 15 } };
d = Core.derive(db, R);
eq(d.ac, 13 + 2, 'draconic resilience');
eq(d.breath.dmg, '3d6'); eq(d.breath.dc, 8 + 2 + 3); eq(d.breath.area.shape, 'cone');
eq(d.hpMax, 6 + 2 + 5 * (4 + 2) + 6);
const war = { cls: 'warlock', level: 5, race: 'tiefling', base: { str: 8, dex: 14, con: 14, int: 12, wis: 10, cha: 15 } };
d = Core.derive(war, R);
eq(d.cast.pact, true); eq(d.cast.maxLvl, 3); eq(d.cast.slots[2], 2); eq(d.cast.known, 6);
eq(Core.pointBuyCost({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 }), 27);
eq(Core.pointBuyCost({ str: 16, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }), null);

// ---- homebrew feat effects (made-up test feats)
const archer = { cls: 'fighter', level: 5, race: 'human', base: { str: 10, dex: 16, con: 14, int: 10, wis: 12, cha: 8 }, weapons: ['longbow', 'longsword'] };
const trade = { id: 'f1', name: 'Steady Draw', effects: [{ t: 'attack', when: 'toggle', filter: 'ranged', hit: -3, dmg: '6' }] };
const kit = { id: 'f2', name: 'Grab Bag', effects: [
  { t: 'ability', ab: 'dex', n: 1 }, { t: 'ac', n: 1 }, { t: 'speed', n: 5 }, { t: 'init', n: 2 }, { t: 'hpPerLevel', n: 1 },
  { t: 'saveProf', ab: 'wis' }, { t: 'skillProf', sk: 'stealth' }, { t: 'resource', name: 'Lucky break', max: 'pb', reset: 'short' },
  { t: 'crit', min: 19 }, { t: 'attack', filter: 'melee', dmg: '1d4', dmgType: 'fire' }, { t: 'bogus', n: 99 }] };
let base0 = Core.derive(archer, R);
let hbBow = (d) => d.attacks.find((a) => a.id === 'longbow');
let hbSword = (d) => d.attacks.find((a) => a.id === 'longsword');
d = Core.derive(archer, R, [trade]);
eq(hbBow(d).hit, hbBow(base0).hit, 'toggle off: no change');
eq(d.toggles.length, 1); eq(d.toggles[0].key, 'f1_0'); eq(d.toggles[0].on, false);
d = Core.derive(Object.assign({}, archer, { fx: { f1_0: 1 } }), R, [trade]);
eq(hbBow(d).hit, hbBow(base0).hit - 3, 'toggle on: to hit');
eq(hbBow(d).dmg, hbBow(base0).dmg + '+6', 'toggle on: damage');
eq(hbBow(d).using, ['Steady Draw']);
eq(hbSword(d).hit, hbSword(base0).hit, 'ranged-only effect leaves melee alone');
d = Core.derive(archer, R, [kit]);
eq(d.scores.dex, 18, 'human +1 and feat +1'); eq(d.mods.dex, 4);
eq(d.ac, base0.ac + 1 + 1, '+1 from the dex mod, +1 from the feat');
eq(d.speed, base0.speed + 5); eq(d.init, base0.init + 1 + 2, 'dex mod +1, feat +2');
eq(d.hpMax, base0.hpMax + 5);
eq(d.saves.wis.prof, true); eq(d.saves.wis.bonus, 1 + 3);
eq(d.skills.stealth.prof, true);
eq(d.resources.find((r) => r.key === 'h:f2_7').max, 3); eq(d.resources.find((r) => r.key === 'h:f2_7').reset, 'short');
eq(d.critMin, 19);
eq(hbSword(d).extra, [['1d4', 'fire']]); eq(hbBow(d).extra, []);
d = Core.derive(Object.assign({}, archer, { base: Object.assign({}, archer.base, { dex: 19 }) }), R, [kit, kit]);
eq(d.scores.dex, 20, 'ability boost stops at 20');
d = Core.derive(archer, R, [{ id: 'x', name: 'Junk', effects: [{ t: 'attack', hit: 'abc', dmg: '<b>1d4</b>' }, { t: 'ac', n: 1e9 }] }]);
eq(hbBow(d).hit, hbBow(base0).hit, 'bad numbers ignored'); eq(hbBow(d).dmg, hbBow(base0).dmg, 'bad dice ignored'); eq(d.ac, base0.ac + 10, 'clamped');
eq(Core.describeEffect(trade.effects[0]), '−3 to hit, +6 damage on ranged attacks, when switched on');

// ---- homebrew items, classes, spells, monsters (made-up test content)
const blade = { id: 'i1', kind: 'item', name: 'Test Blade', weapon: 'longsword', effects: [{ t: 'attack', filter: 'item', hit: 1, dmg: '1' }, { t: 'ac', n: 1 }] };
d = Core.derive(archer, R, [blade]);
const ib = d.attacks.find((a) => a.id === 'item-i1');
ok(!!ib, 'item brings its own weapon'); eq(ib.n, 'Test Blade'); eq(ib.hit, hbSword(Core.derive(archer, R)).hit + 1, 'item effect on its own weapon');
eq(hbSword(d).hit, hbSword(Core.derive(archer, R)).hit, 'item effect leaves other weapons alone'); eq(d.ac, base0.ac + 1);
eq(Core.scaleExpr('2d6+1', 3), '6d6+3');
const hc = Core.homebrewClass({ id: 'k1', name: 'Test Warden', hd: 10, saves: ['str', 'wis'], armor: ['Light', 'Shield', 'Bogus'], weapons: 'simple', skillsChoose: 2, skills: ['athletics', 'nope'], cast: 'half', castAb: 'wis', spellList: 'ranger', subLevel: 3, features: [{ lvl: 1, name: 'A' }, { lvl: 1, name: 'B' }, { lvl: 6, name: 'C' }] }, R);
eq(hc.hd, 10); eq(hc.armor, ['Light', 'Shield']); eq(hc.skills.from, ['athletics']); eq(hc.levels[0].feats, ['hb-k1-0', 'hb-k1-1']); eq(hc.levels[5].feats, ['hb-k1-2']);
eq(hc.levels[4].slots, R.classes.paladin.levels[4].slots, 'half caster slots'); eq(hc.levels[3].asi, 1); eq(hc.weapons.every((w) => R.weapons[w].cat === 'Simple'), true);
const R2 = Object.assign({}, R, { classes: Object.assign({}, R.classes, { 'hb-k1': hc }) });
d = Core.derive({ cls: 'hb-k1', level: 5, race: 'human', base: { str: 14, dex: 12, con: 14, int: 8, wis: 15, cha: 10 } }, R2);
eq(d.hpMax, 10 + 2 + 4 * (6 + 2), 'con 14 +1 human = +2'); eq(d.saves.wis.prof, true); eq(d.cast.ab, 'wis'); eq(d.cast.maxLvl, 2); eq(d.cast.prepared, 3 + 2);
eq(Core.homebrewClass({ id: 'k2', cast: 'third' }, R).levels[2].slots[0], 2, 'third caster gets slots at 3');
const hs = Core.spellFromHomebrew({ id: 's1', name: 'Test Bolt', lvl: 2, cls: ['wizard', 'hb-k1'], dmg: '3d8', dmgUp: '1d8', dmgType: 'lightning', save: 'dex', saveOn: 'half', area: 'line', areaSize: 60 });
eq(hs.i, 'hb-s1'); eq(hs.dmg.type, 'Lightning'); eq(hs.dmg.slot['2'], '3d8'); eq(hs.dmg.slot['4'], '3d8+2d8'); eq(hs.dc, { ability: 'dex', success: 'half' }); eq(hs.area, { shape: 'line', size: 60, kind: 'line', width: 5 });
const hcan = Core.spellFromHomebrew({ id: 's2', name: 'Test Spark', lvl: 0, dmg: '1d10', dmgType: 'fire', atk: 'ranged' });
eq(hcan.dmg.char, { 1: '1d10', 5: '2d10', 11: '3d10', 17: '4d10' }); eq(hcan.atk, 'ranged');
eq(Core.spellFromHomebrew({ id: 's3', lvl: 1, heal: '1d8+MOD', healUp: '1d8' }).heal['3'], '1d8+MOD+2d8');
eq(Core.spellFromHomebrew({ id: 's4', lvl: 1, dmg: '<img>', area: 'blob' }).dmg, undefined);
const hm = Core.monsterFromHomebrew({ id: 'm1', name: 'Test Lurker', size: 'Large', cr: '1/2', hp: 30, hd: '4d10+8', abil: [16, 12, 14, 3, 10, 5], saves: { con: 4, wis: '' },
  actions: [{ n: 'Claw', d: 'Rake.', hit: 5, dmg: '2d6+3', dmgType: 'slashing' }, { n: 'Spit', save: 'dex', dc: 12, saveOn: 'half', dmg: '3d6', dmgType: 'acid', area: 'line', areaSize: 30 }, { d: 'no name' }] });
eq(hm.cr, 0.5); eq(hm.xp, 100); eq(hm.pb, 2); eq(hm.saves, { con: 4 }); eq(hm.actions.length, 2); eq(hm.actions[0].dmg, [['2d6+3', 'Slashing']]); eq(hm.actions[1].dc, ['dex', 12, 'half']); eq(hm.actions[1].area.shape, 'line');
eq(Core.encounter([3, 3, 3, 3], [{ xp: hm.xp, count: 4 }]).label, 'Medium');

// ---- SRD class mechanics the testers reported
const rageBarb = { cls: 'barbarian', level: 9, race: 'human', base: { str: 16, dex: 14, con: 15, int: 8, wis: 12, cha: 10 }, weapons: ['greataxe', 'longbow'] };
d = Core.derive(rageBarb, R);
eq(d.toggles.map((t) => t.feat), ['Rage', 'Reckless Attack']);
let gaxe = (d) => d.attacks.find((a) => a.id === 'greataxe');
const gaxe0 = gaxe(d);
eq(gaxe0.brutal, '1d12', 'brutal critical: one extra weapon die at 9');
d = Core.derive(Object.assign({}, rageBarb, { fx: { 'b-rage_0': 1, 'b-reckless_0': 1 } }), R);
eq(gaxe(d).dmg, gaxe0.dmg + '+3', 'rage damage +3 at level 9'); eq(gaxe(d).adv, true, 'reckless: advantage');
eq(d.attacks.find((a) => a.id === 'longbow').dmg, Core.derive(rageBarb, R).attacks.find((a) => a.id === 'longbow').dmg, 'rage is melee only');
const champFtr = { cls: 'fighter', subclass: 'champion', level: 10, race: 'human', base: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }, weapons: ['longsword', 'longbow'], styles: ['archery', 'dueling', 'defense'], armor: 'chain-mail' };
d = Core.derive(champFtr, R);
eq(d.critMin, 19, 'improved critical'); eq(d.styleSlots, 2, 'champion 10: second style'); eq(d.styles, ['archery', 'dueling'], 'only as many styles as slots');
eq(d.attacks.find((a) => a.id === 'longbow').hit, 2 + 4 + 2, 'archery +2 (dex 15 = +2)'); eq(d.attacks.find((a) => a.id === 'longsword').dmg, '1d8+3+2', 'dueling +2');
eq(d.skills.athletics.bonus, 3 + 2, 'athletics not proficient here: half PB'); eq(d.skills.acrobatics.bonus, 2 + 2, 'remarkable athlete: half PB rounded up'); eq(d.skills.arcana.bonus, 0, 'int checks unaffected'); eq(d.init, 2 + 2);
eq(Core.derive(Object.assign({}, champFtr, { level: 15 }), R).critMin, 18, 'superior critical');
eq(Core.derive(Object.assign({}, champFtr, { styles: ['defense'] }), R).ac, 16 + 1, 'defense +1 in armor');
eq(Core.derive(Object.assign({}, champFtr, { weapons: ['greatsword'], styles: ['great-weapon-fighting'] }), R).attacks[0].gwf, true);
eq(Core.derive({ cls: 'paladin', level: 1, styles: ['defense'] }, R).styleSlots, 0, 'paladin style at 2');
const loreBard = { cls: 'bard', subclass: 'lore', level: 10, race: 'human', base: { str: 8, dex: 14, con: 12, int: 10, wis: 12, cha: 16 }, skills: ['persuasion'], picks: {} };
d = Core.derive(loreBard, R);
eq(d.expertiseSlots, 4); eq(d.songOfRest, 'd8');
eq(d.choices.map((x) => [x.label, x.kind, x.n]), [['College of Lore', 'skills', 3], ['Magical Secrets', 'spells', 2], ['College of Lore', 'spells', 2]]);
const loreKey = d.choices[0].key, msKey = d.choices[1].key;
d = Core.derive(Object.assign({}, loreBard, { picks: { [loreKey]: ['arcana', 'history', 'nature', 'religion'], [msKey]: ['fireball', 'counterspell', 'extra'] } }), R);
eq(d.skills.arcana.prof, true); eq(d.skills.religion.prof, false, 'only 3 lore skills'); eq(d.granted.map((g) => g.id), ['fireball', 'counterspell']);
const lifeCler = { cls: 'cleric', subclass: 'life', level: 8, race: 'human', base: { str: 12, dex: 10, con: 14, int: 10, wis: 16, cha: 10 }, weapons: ['mace'] };
d = Core.derive(lifeCler, R);
eq(d.granted.filter((g) => g.always).map((g) => g.id), ['bless', 'cure-wounds', 'lesser-restoration', 'spiritual-weapon', 'beacon-of-hope', 'revivify', 'death-ward', 'guardian-of-faith']);
eq(d.armorTraining, ['Heavy']); eq(d.disciple, true); eq(d.actions.map((a) => a.n), ['Turn Undead', 'Preserve Life']); ok(/DC 14/.test(d.actions[0].text)); ok(/40 HP/.test(d.actions[1].text));
eq(d.toggles.map((t) => t.feat), ['Divine Strike']);
d = Core.derive(Object.assign({}, lifeCler, { level: 10, fx: { 'b-divine-strike_0': 1 } }), R);
eq(d.attacks.find((a) => a.id === 'mace').extra, [['1d8', 'radiant']]); eq(d.actions.map((a) => a.n), ['Turn Undead', 'Divine Intervention', 'Preserve Life']);
// homebrew uses of the new effects
const hbf = { id: 'n1', name: 'Test Adept', effects: [{ t: 'spells', mode: 'choose', count: 2, from: 'wizard', maxLvl: 1, ab: 'int', free: true }, { t: 'extraAttack', n: 1 }, { t: 'unarmored', ab: 'wis' }, { t: 'expertise', n: 1 }] };
d = Core.derive(Object.assign({}, archer, { picks: { n1_0: ['magic-missile', 'shield'] } }), R, [hbf]);
eq(d.granted.map((g) => [g.id, g.ab, g.free]), [['magic-missile', 'int', true], ['shield', 'int', true]]); eq(d.extraAttacks, 1); eq(d.ac, 10 + 3 + 1, 'unarmored with wis');
Core._setRng((sides) => 1); eq(Core.roll('2d6', { reroll: 2 }).t, 2, 'reroll keeps the second roll'); Core._setRng(null);

// ---- abilities byAct action type, SRD option lists, homebrew option lists (made-up test content)
const metaSorc = { cls: 'sorcerer', level: 10, race: 'human', base: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 16 } };
d = Core.derive(metaSorc, R);
const metaCh = d.choices.find((x) => x.label === 'Metamagic');
eq(metaCh.n, 3, 'metamagic: 2 + 1 at 10'); eq(metaCh.options.length, 8);
d = Core.derive(Object.assign({}, metaSorc, { picks: { [metaCh.key]: ['metamagic-quickened-spell', 'metamagic-twinned-spell'] } }), R);
const qk = d.abilities.find((a) => a.featId === 'metamagic-quickened-spell');
eq([qk.act, qk.res, qk.n], ['other', 'sorcery', 2]); eq(d.abilities.find((a) => a.featId === 'metamagic-twinned-spell').n, 0);
const pactLock = { cls: 'warlock', level: 5, race: 'human', base: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 16 } };
d = Core.derive(pactLock, R);
eq(d.choices.map((x) => [x.label, x.n]), [['Eldritch Invocations', 3], ['Pact Boon', 1]]);
const kiMonk = { cls: 'monk', level: 6, race: 'human', base: { str: 10, dex: 16, con: 14, int: 10, wis: 15, cha: 8 } };
d = Core.derive(kiMonk, R);
const byAct = (act) => d.abilities.filter((a) => a.act === act).map((a) => a.key);
ok(byAct('bonus').includes('srd-flurry-of-blows') && byAct('bonus').includes('srd-patient-defense'), 'ki bonus actions');
ok(byAct('reaction').includes('srd-deflect-missiles'), 'deflect missiles is a reaction');
eq(d.abilities.find((a) => a.key === 'srd-flurry-of-blows').res, 'ki');
d = Core.derive({ cls: 'fighter', level: 3, race: 'human', base: {} }, R);
eq(d.abilities.find((a) => a.key === 'ca-second-wind').act, 'bonus'); eq(d.abilities.find((a) => a.key === 'srd-action-surge').act, 'other');
// a homebrew subclass-style source with an options list and a costed feature
const shadeSrc = { id: 'sh', kind: 'feature', name: 'Shade Arts', act: 'action', costRes: 'Ki points', costN: 2, note: 'Cast a spell from the list',
  effects: [{ t: 'options', label: 'Shade Tricks', n: 1, more: '6:1', options: [{ id: 'o1', name: 'Dark Step', act: 'bonus', costRes: 'ki', costN: 1, roll: '1d6+WIS', effects: [{ t: 'speed', n: 10 }] }, { id: 'o2', name: 'Gloom Ward', act: 'reaction', effects: [{ t: 'ac', n: 1 }] }] }] };
d = Core.derive(kiMonk, R, [shadeSrc]);
const trickCh = d.choices.find((x) => x.label === 'Shade Tricks');
eq(trickCh.n, 2, 'option count grows at 6'); eq(trickCh.options.map((o) => o.name), ['Dark Step', 'Gloom Ward']);
const sp0 = Core.derive(kiMonk, R).speed;
d = Core.derive(Object.assign({}, kiMonk, { picks: { [trickCh.key]: ['o1'] } }), R, [shadeSrc]);
eq(d.speed, sp0 + 10, 'chosen option applies its effects');
const hbA = d.abilities.find((a) => a.key === 'hb-sh'); eq([hbA.act, hbA.res, hbA.n], ['action', 'ki', 2], 'cost written as "Ki points" resolves to the ki tracker');
const optA = d.abilities.find((a) => a.name === 'Dark Step'); eq([optA.act, optA.res, optA.n, optA.roll], ['bonus', 'ki', 1, '1d6+WIS']);
ok(!d.abilities.some((a) => a.name === 'Gloom Ward'), 'unchosen options are not abilities');
d = Core.derive(Object.assign({}, kiMonk, { picks: { n9_0: ['shield'] } }), R, [{ id: 'n9', name: 'Shadow Casting', effects: [{ t: 'spells', mode: 'choose', count: 1, from: 'any', maxLvl: 1, costRes: 'ki', costN: 2 }] }]);
eq(d.grantedCost.map((g) => [g.id, g.res, g.costN]), [['shield', 'ki', 2]]);

// ---- fog of war
const fg = { size: 10, ox: 0, oy: 0 };
const ftok = { id: 'p1', c: 5, r: 5, size: 1, vision: 20 };
let vis = Core.visibleCells([ftok], fg, [], {}).map(([c, r]) => c + ',' + r);
ok(vis.includes('9,5') && !vis.includes('10,5'), 'vision 20 ft = 4 squares');
vis = Core.visibleCells([ftok], fg, [[70, 0, 70, 120]], {}).map(([c, r]) => c + ',' + r);
ok(vis.includes('6,5') && !vis.includes('8,5'), 'a wall blocks sight');
const fogSt = Core.stepFog(null, [ftok], fg, [], {});
ok(fogSt.visible['5,5'] && fogSt.explored['9,5']); eq(fogSt.history.length, 1);
Core.stepFog(fogSt, [Object.assign({}, ftok, { c: 20 })], fg, [], {});
ok(!fogSt.visible['5,5'] && fogSt.explored['5,5'], 'explored stays after moving away'); eq(fogSt.history.length, 2);
eq(Core.tokenVisibleToPlayers({ c: 22, r: 5 }, fogSt), true); eq(Core.tokenVisibleToPlayers({ c: 40, r: 5 }, fogSt), false);
for (let i = 0; i < 500; i++) Core.stepFog(fogSt, [Object.assign({}, ftok, { c: i % 50 })], fg, [], {});
ok(fogSt.history.length <= 400, 'history stays bounded');
// visibleCells finds squares by rows of polygon crossings: the same squares as testing each one with inPolygon
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const slowCells = (tok, grid, walls, opts) => {
    const ft = Number(tok.vision != null ? tok.vision : opts.defaultVisionFt);
    const [cx, cy] = Core.tokenCenter(tok, grid);
    const rad = Core.visionRadiusPx(tok, grid, opts.defaultVisionFt);
    const near = Core.wallsNear(cx, cy, rad, walls);
    const poly = near.length ? Core.visibilityPolygon(cx, cy, rad, near) : null;
    const tc = Core.tokenCells(tok);
    const m = Math.ceil(ft / 5) + Math.max(1, Math.round(tok.size || 1));
    const bc = Math.floor((cx - grid.ox) / grid.size);
    const br = Math.floor((cy - grid.oy) / grid.size);
    const out = [];
    for (let dc = -m; dc <= m; dc++) {
      for (let dr = -m; dr <= m; dr++) {
        const c = bc + dc;
        const r = br + dr;
        if (Math.min(...tc.map(([a, b]) => Core.distanceFt(c - a, r - b, opts.rule))) > ft) continue;
        if (poly && !Core.inPolygon(poly, grid.ox + (c + 0.5) * grid.size, grid.oy + (r + 0.5) * grid.size)) continue;
        out.push(c + ',' + r);
      }
    }
    return out.sort();
  };
  for (let k = 0; k < 40; k++) {
    const grid = { size: 20 + Math.floor(rnd() * 60), ox: Math.floor(rnd() * 30), oy: Math.floor(rnd() * 30) };
    const walls = [];
    for (let i = 0; i < 5 + Math.floor(rnd() * 60); i++) {
      const x = rnd() * 2000;
      const y = rnd() * 1500;
      walls.push([x, y, x + (rnd() - 0.5) * 400, y + (rnd() - 0.5) * 400]);
    }
    const tok = { c: Math.floor(rnd() * 30), r: Math.floor(rnd() * 20), size: 1 + Math.floor(rnd() * 2), vision: [30, 60, 120][k % 3] };
    const opts = { rule: k % 2 ? '5' : '5-10', defaultVisionFt: 60 };
    const fast = Core.visibleCells([tok], grid, walls, opts).map(([c, r]) => c + ',' + r).sort();
    eq(fast, slowCells(tok, grid, walls, opts), 'fast sight = square-by-square sight #' + k);
  }
}

// ---- rest recovery
const rr = (cls, lvl) => Core.derive({ cls, level: lvl, race: 'human', base: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 14 } }, R).resources;
const resetOf = (cls, lvl, key) => rr(cls, lvl).find((x) => x.key === key).reset;
eq([resetOf('monk', 5, 'ki'), resetOf('fighter', 5, 'second-wind'), resetOf('fighter', 5, 'surge'), resetOf('cleric', 5, 'channel'), resetOf('druid', 5, 'wild-shape')], ['short', 'short', 'short', 'short', 'short']);
eq([resetOf('barbarian', 5, 'rage'), resetOf('paladin', 5, 'lay-on-hands'), resetOf('sorcerer', 5, 'sorcery'), resetOf('wizard', 5, 'arcane-recovery'), resetOf('paladin', 5, 'divine-sense')], ['long', 'long', 'long', 'long', 'long']);
eq([resetOf('bard', 4, 'inspiration'), resetOf('bard', 5, 'inspiration')], ['long', 'short'], 'font of inspiration');
eq(rr('barbarian', 20).find((x) => x.key === 'rage').reset, 'none');
const trk = [{ key: 'a', n: 'Ki points', max: 5, reset: 'short' }, { key: 'b', n: 'Rage', max: 3, reset: 'long' }, { key: 'c', n: 'Charges', max: 7, reset: 'dawn', regain: '1d6+1' }, { key: 'd', n: 'Luck', max: 3, reset: 'short', regain: '1' }, { key: 'e', n: 'Wish', max: 1, reset: 'never' }];
const spent = { a: 4, b: 2, c: 6, d: 3, e: 1 };
let rec = Core.restRecovery(trk, spent, 'short');
eq(rec.res, { a: 0, d: 2 }, 'short rest: short trackers, partial 1');
rec = Core.restRecovery(trk, spent, 'long');
eq(rec.res, { a: 0, b: 0, d: 0 }, 'long rest: short and long trackers, all back');
rec = Core.restRecovery(trk, spent, 'dawn', () => 4);
eq(rec.res, { c: 2 }, 'dawn: dice'); ok(/rolled 1d6\+1: 4/.test(rec.lines[0]));
eq(Core.restRecovery(trk, { c: 1 }, 'dawn', () => 6).res, { c: 0 }, 'never more than was spent');
eq([Core.cleanRegain('all'), Core.cleanRegain(' 2 '), Core.cleanRegain('1d6+1'), Core.cleanRegain('<x>')], ['', '2', '1d6+1', '']);
d = Core.derive(Object.assign({}, archer, { customRes: [{ id: 'q', n: 'Arrows of luck', max: 3, reset: 'dawn', regain: '1d3' }] }), R, [{ id: 'm1', name: 'Wand', effects: [{ t: 'resource', name: 'Charges', max: 5, reset: 'short', regain: '2' }] }]);
eq(d.resources.filter((x) => x.custom || x.feat).map((x) => [x.reset, x.regain]), [['dawn', '1d3'], ['short', '2']]);

// ---- book import: answers from any AI chat
{
  const P = Core.bookPrompt({ book: 'Ash "Tome"', origin: 'official' });
  ok(/"origin":"official"/.test(P) && /Ash  Tome/.test(P) && /Never invent/.test(P), 'prompt carries the book and the origin, quotes removed');
  ok(/"origin":"homebrew"/.test(Core.bookPrompt({})), 'homebrew by default');
  const whole = 'Sure!\n```json\n{"type":"tavern-table-book","v":1,"book":"Ash Tome","origin":"official","items":[' +
    '{"kind":"spell","name":"Ember Lance","lvl":"3rd","school":"evocation","cls":["Wizard","sorcerer","bard?"],"save":"Dexterity","dmg":"8d6","dmgUp":"1d6","dmgType":"Fire","area":"line","areaSize":60},' +
    '{"kind":"Magic Item","name":"Cinder Blade","rarity":"Rare","attune":"yes","weapon":"Longsword","effects":[{"t":"attack","filter":"item","hit":1,"dmg":"1"},{"t":"teleport"}]},' +
    '{"kind":"monster","name":"Ash Hound","size":"medium","ac":13,"hp":22,"hd":"4d8 + 4","abil":{"str":14,"dex":12,"con":12,"int":3,"wis":12,"cha":6},"cr":"1/2","saves":{"Dex":3},' +
    '"actions":[{"n":"Bite","hit":"+4","dmg":"1d8+2","dmgType":"piercing"},{"n":"Ash Breath","dmg":"2d6 fire","save":"con","dc":11,"area":"cone","areaSize":15}]},' +
    '{"kind":"vehicle","name":"Ash Barge"},' +
    '],}\n```\nLet me know!';
  const r = Core.parseBookAnswer(whole);
  eq([r.book, r.origin, r.cut, r.entries.length], ['Ash Tome', 'official', false, 4], 'whole answer with trailing commas');
  const [sp, it, mon, race] = r.entries.map((e) => Core.bookEntry(e, R, { origin: r.origin, book: r.book }));
  eq([sp.kind, sp.doc.lvl, sp.doc.school, sp.doc.cls, sp.doc.save, sp.doc.dmgType, sp.doc.area, sp.doc.areaSize, sp.doc.origin, sp.doc.src], ['spell', '3', 'Evocation', ['wizard', 'sorcerer'], 'dex', 'fire', 'line', '60', 'official', 'Ash Tome']);
  const s2 = Core.spellFromHomebrew(Object.assign({ id: 'x' }, sp.doc));
  eq([s2.lvl, s2.dc.ability, s2.dmg.slot['3'], s2.dmg.slot['5'], s2.area.shape], [3, 'dex', '8d6', '8d6+2d6', 'line'], 'the draft converts like a hand-made spell');
  eq([it.kind, it.doc.rarity, it.doc.attune, it.doc.weapon, it.doc.effects.map((e) => e.t)], ['item', 'rare', true, 'longsword', ['attack']]);
  ok(it.notes.some((x) => /teleport/.test(x)), 'unknown effect named in a note');
  eq([mon.doc.size, mon.doc.ac, mon.doc.hd, mon.doc.abil, mon.doc.cr, mon.doc.saves], ['Medium', '13', '4d8+4', ['14', '12', '12', '3', '12', '6'], '0.5', { dex: '3' }]);
  eq([mon.doc.actions[0].hit, mon.doc.actions[0].dmg, mon.doc.actions[1].dmg, mon.doc.actions[1].save, mon.doc.actions[1].dc, mon.doc.actions[1].area], ['4', '1d8+2', '', 'con', '11', 'cone']);
  ok(mon.notes.some((x) => /Ash Breath/.test(x)), 'damage that is not one roll is noted');
  const m2 = Core.monsterFromHomebrew(Object.assign({ id: 'y' }, mon.doc));
  eq([m2.cr, m2.xp, m2.hp, m2.actions[0].hit], [0.5, 100, 22, 4]);
  eq([race.kind, race.skip], [null, 'vehicle'], 'kinds the app has no section for are skipped');
  // an answer cut off part way keeps every complete entry
  const cut = Core.parseBookAnswer('```json\n{"type":"tavern-table-book","origin":"homebrew","items":[{"kind":"feat","name":"Tough Hide","effects":[{"t":"ac","n":1}]},{"kind":"subclass","name":"Path of Ash","cls":"Barbarian","features":[{"lvl":3,"name":"Cinders","effects":[{"t":"resource","name":"Cinders","max":"pb","reset":"long"}]},{"name":"Ashwalk"}]},{"kind":"item","name":"Half');
  eq([cut.cut, cut.origin, cut.entries.map((e) => e.name)], [true, 'homebrew', ['Tough Hide', 'Path of Ash']]);
  const sub = Core.bookEntry(cut.entries[1], R, {});
  eq([sub.doc.cls, sub.doc.features.map((f) => f.lvl), sub.doc.features[0].effects[0].max], ['barbarian', ['3', '1'], 'pb']);
  ok(sub.notes.some((x) => /Ashwalk/.test(x)), 'feature without a level noted');
  // grouped by kind, several blocks, and a class that a spell and a subclass in the same answer name
  const g = Core.parseBookAnswer('Part 1\n```json\n{"classes":[{"name":"Ashcaller","hd":"d8","saves":["Wisdom","cha"],"cast":"full","castAb":"wis","features":[{"lvl":1,"name":"Kindle"}]}]}\n```\nPart 2\n```\n{"spells":[{"name":"Spark","level":"cantrip","cls":"Ashcaller, Wizard"}],"subclasses":[{"name":"Circle of Soot","cls":"Ashcaller"}]}\n```');
  eq([g.blocks, g.entries.map((e) => e.kind + ':' + e.name)], [2, ['class:Ashcaller', 'spell:Spark', 'subclass:Circle of Soot']]);
  const ids = { ashcaller: 'hb-h123' };
  const cl = Core.bookEntry(g.entries[0], R, { classIds: ids });
  eq([cl.doc.hd, cl.doc.saves, cl.doc.cast, cl.doc.castAb, cl.doc.spellList], ['8', ['wis', 'cha'], 'full', 'wis', 'own']);
  eq(Core.bookEntry(g.entries[1], R, { classIds: ids }).doc.cls, ['hb-h123', 'wizard']);
  eq(Core.bookEntry(g.entries[2], R, { classIds: ids }).doc.cls, 'hb-h123');
  eq(Core.bookEntry({ kind: 'spell', name: '' }, R, {}).kind, null, 'no name: skipped');
  ok(Core.bookEntry({ kind: 'spell', name: 'Odd', dmg: 'lots' }, R, {}).notes.some((x) => /lots/.test(x)), 'bad dice noted, not kept');
  eq(Core.parseBookAnswer('no json here').entries, []);
}
// ---- fixes from the December 2026 check
{
  const dv = (c) => Core.derive(Object.assign({ race: 'human' }, c), R, []);
  eq([Core.asiPoints({ cls: 'rogue', level: 11 }, R), Core.asiPoints({ cls: 'rogue', level: 20 }, R)], [6, 12], 'rogue keeps its level-10 ASI at 11 and later');
  eq(['barbarian', 'monk', 'paladin', 'ranger', 'fighter', 'wizard'].map((cls) => dv({ cls, level: 5 }).extraAttacks), [1, 1, 1, 1, 1, 0], 'Extra Attack at level 5');
  eq(dv({ cls: 'fighter', level: 1, armor: 'plate-armor', base: { str: 8 } }).speed, 20, 'too weak for plate: 10 ft slower');
  eq(dv({ cls: 'fighter', level: 1, race: 'dwarf', armor: 'plate-armor', base: { str: 8 } }).speed, 25, 'dwarves ignore it');
  ok(dv({ cls: 'monk', level: 14 }).saves.int.prof, 'Diamond Soul');
  ok(dv({ cls: 'rogue', level: 15 }).saves.wis.prof, 'Slippery Mind');
  eq([dv({ cls: 'paladin', level: 6, base: { cha: 16, str: 10 } }).saves.str.bonus, dv({ cls: 'paladin', level: 5, base: { cha: 16, str: 10 } }).saves.str.bonus], [3, 0], 'Aura of Protection from level 6');
  const th = Core.homebrewClass({ id: 'x', name: 'T', cast: 'third', features: [] }, R);
  eq([3, 4, 7, 13, 19].map((l) => th.levels[l - 1].slots.slice(0, 4)), [[2, 0, 0, 0], [3, 0, 0, 0], [4, 2, 0, 0], [4, 3, 2, 0], [4, 3, 3, 1]], 'third-caster slots');
  eq(Core.monsterFromHomebrew({ id: 'm', name: 'M', abil: [18, null, '', 14, 10, 8] }).abil, [18, 10, 10, 14, 10, 8], 'blank ability is 10');
  const mon = Core.bookEntry({ kind: 'monster', name: 'G', ac: '12 (15 with mage armor)', hp: '40 (9d8)' }, R).doc;
  eq([mon.ac, mon.hp], ['12', '40'], 'first number only');
  eq(Core.bookEntry({ kind: 'spell', name: 'S', level: 1, areaSize: '15-foot', area: 'cone' }, R).doc.areaSize, '15');
  eq(Core.bookEntry({ kind: 'item', name: 'X', weapon: 'constructor' }, R).doc.weapon, undefined, 'no inherited names as ids');
  eq(Core.bookEntry({ kind: 'spell', name: 'Y', level: 1, cls: 'constructor' }, R, { classIds: {} }).doc.cls, [], 'no inherited names as class ids');
  ok(Core.derive({ cls: 'fighter', level: 1, race: 'human' }, R, [{ kind: 'item', id: 'i1', name: 'X', weapon: 'constructor', eq: 1 }]), 'odd weapon id does not crash');
  ok(Core.derive({ cls: 'constructor', level: 1, race: 'human' }, R, []), 'odd class id does not crash');
  eq([Core.cleanExpr('MOD+1d4', -1), Core.cleanExpr('1d4-MOD', -1), Core.cleanExpr('1d8 + MOD', 3)], ['-1+1d4', '1d4+1', '1d8+3']);
  ok(Core.roll(Core.cleanExpr('1d4-MOD', -1)) && Core.roll(Core.critExpr('60d6')), 'negative modifier and huge crit still roll');
  const pb = (t) => { const r = Core.parseBookAnswer(t); return [r.entries.map((e) => e.kind + ':' + e.name), r.cut]; };
  eq(pb('{"items":[{"kind":"feat","name":"A"}]}\nLet me know if you want more!'), [['feat:A'], false], 'chat after the JSON');
  eq(pb('~~~\n{"items":[{"kind":"feat","name":"A"}]}\n~~~'), [['feat:A'], false], '~~~ fence');
  eq(pb('{"spells":[{"name":"A","level":1},{"name":"B","level":2},{"name":"C","le'), [['spell:A', 'spell:B'], true], 'grouped and cut off');
  eq(Core.parseBookAnswer('{"items":[{"kind":"feat","name":"A","desc":"pick a, b, ]"}]}').entries[0].desc, 'pick a, b, ]', 'comma inside a string');
  ok((() => { Core.parseBookAnswer('['.repeat(20000) + ']'.repeat(20000)); return true; })(), 'deep nesting does not throw');
  eq(pb('{"items":[{"kind":"feat","name":"A"},{"kind":"feat","na'), [['feat:A'], true], 'a real cut-off is still flagged');
}
{ // heroes with private homebrew: the numbers travel, the text doesn't
  const R = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../data/rules.json')));
  const f = { id: 'p1', kind: 'class', name: 'Secretist', hd: 6, saves: ['int', 'wis'], armor: [], weapons: 'simple', cast: 'full', castAb: 'int', features: [{ lvl: 1, name: 'Hush', desc: 'SECRET TEXT', act: 'bonus', note: 'SECRET NOTE' }] };
  const R2 = Object.assign({}, R, { classes: Object.assign({}, R.classes, { 'hb-p1': Core.homebrewClass(f, R) }) });
  const ch = { cls: 'hb-p1', level: 5, race: 'human', base: { int: 16, con: 12 }, feats: ['q1'] };
  const feats = [{ id: 'p1f0', kind: 'feature', name: 'Hush', desc: 'SECRET TEXT', act: 'bonus', note: 'SECRET NOTE', effects: [{ t: 'ac', n: 2 }] }];
  const real = Core.derive(ch, R2, feats);
  const text = JSON.stringify(Core.snapDerived(real, () => 'Hush'));
  ok(!/SECRET/.test(text), 'no private text in the saved numbers');
  ok(text.length < 20000, 'saved numbers stay small');
  const seen = Core.applySnap(Core.derive(ch, R, []), JSON.parse(text));
  eq([seen.cls.n, seen.hpMax, seen.ac, seen.cast.slots, seen.cast.dc, seen.saves, seen.abilities.length], [real.cls.n, real.hpMax, real.ac, real.cast.slots, real.cast.dc, real.saves, real.abilities.length], 'others see the owner numbers');
  const live = Core.derive(ch, R, []);
  const odd = Core.applySnap(live, { hpMax: '<b>', attacks: 'x', saves: [], cast: { slots: 5 }, cls: null, skills: null });
  eq([odd.hpMax, odd.attacks, odd.saves, odd.cls.n], [live.hpMax, live.attacks, live.saves, live.cls.n], 'numbers of the wrong shape are ignored');
  eq(Core.buildKey({ cls: 'a', base: { str: 1, dex: 2 } }), Core.buildKey({ base: { dex: 2, str: 1 }, cls: 'a', hp: 3, notes: 'x' }), 'build key ignores order and hit points');
  ok(Core.buildKey({ cls: 'a', level: 1 }) !== Core.buildKey({ cls: 'a', level: 2 }), 'build key follows the build');
}
/* the next game: same time on the clock, also when summer time changes */
{
  const B = 'Europe/Berlin';
  const at = Date.UTC(2026, 9, 17, 17, 0); // Saturday 17 October 2026, 19:00 in Berlin (summer time)
  const H = 36e5;
  eq(Core.zoneShift(at, B), 2 * H, 'Berlin in summer');
  eq(Core.zoneShift(Date.UTC(2026, 0, 5), B), H, 'Berlin in winter');
  eq(Core.zoneShift(at, 'Asia/Baghdad'), 3 * H, 'Baghdad');
  eq(Core.daysOn(at, 7, B), at + 7 * 24 * H, 'a week on');
  eq(Core.daysOn(at, 14, B), at + 14 * 24 * H + H, 'over the end of summer time: 19:00 again');
  eq(Core.nextGame({ at, tz: B }, at - 1000), at, 'to come');
  eq(Core.nextGame({ at, tz: B }, at + 5 * H), at, 'being played');
  eq(Core.nextGame({ at, tz: B }, at + 7 * H), 0, 'over');
  eq(Core.nextGame({ at, tz: B, rep: 'week' }, at + 7 * H), at + 7 * 24 * H, 'next week');
  eq(Core.nextGame({ at, tz: B, rep: '2week' }, at + 7 * H), at + 14 * 24 * H + H, 'in two weeks, in winter time');
  eq(Core.nextGame({ at, tz: B, rep: 'week' }, at - 90 * 24 * H), at, 'a repeating date that hasn’t started');
  const far = Core.nextGame({ at, tz: B, rep: 'week' }, at + 1000 * 24 * H);
  ok(far > at + 1000 * 24 * H - 6 * H && far <= at + 1007 * 24 * H + H, 'years later still the nearest one');
  eq(new Intl.DateTimeFormat('en-GB', { timeZone: B, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(far), 'Sat 19:00', 'and still Saturday 19:00');
  eq([Core.nextGame({}, at), Core.nextGame(null, at), Core.nextGame({ at: 'x' }, at)], [0, 0, 0], 'no date');
  eq(Core.nextGame({ at, tz: 'No/Where', rep: 'week' }, at), at, 'an unknown time zone doesn’t break it');
  const one = Core.icsEvent({ id: 'd1', at, title: 'Game: Mines, part 2; the "deep"', note: 'Bring dice\nand snacks', now: at });
  ok(/DTSTART:20261017T170000Z\r\nDTEND:20261017T210000Z/.test(one) && /SUMMARY:Game: Mines\\, part 2\\; the/.test(one) && /DESCRIPTION:Bring dice\\nand snacks/.test(one) && !/RRULE/.test(one), 'calendar file: one evening');
  const many = Core.icsEvent({ id: 'd1', at, tz: B, rep: '2week', title: 'گیم '.repeat(40), now: at });
  ok(/DTSTART;TZID=Europe\/Berlin:20261017T190000\r\n/.test(many) && /RRULE:FREQ=WEEKLY;INTERVAL=2/.test(many), 'calendar file: repeating');
  ok(many.split('\r\n').every((x) => Buffer.byteLength(x) <= 75), 'calendar file: no line over 75 bytes');
}
/* what someone pasted to join a table */
{
  const here = 'https://a.example/table/';
  const f = (t, h) => Core.inviteFrom(t, h || here);
  eq(f('tt-abcdefgh1234'), { join: 'tt-abcdefgh1234', q: '' }, 'the code alone');
  eq(f(' TT-ABCDEFGH1234 '), { join: 'tt-abcdefgh1234', q: '' }, 'in capitals, with spaces');
  eq(f(here + '#join=tt-abcdefgh1234'), { join: 'tt-abcdefgh1234', q: '' }, 'a link to a friend’s table');
  eq(f('Come and play! (' + here + 'index.html?broker=b.example/x#join=tt-abcdefgh1234).'), { join: 'tt-abcdefgh1234', q: '?broker=b.example/x' }, 'inside a message');
  eq(f(here + '?c=c123#invite=lantern'), { camp: 'c123' }, 'a campaign here');
  eq(f('https://b.example/tt/?c=c123#invite'), { url: 'https://b.example/tt/?c=c123#invite' }, 'a campaign somewhere else');
  eq(f('https://b.example/tt/#join=tt-abcdefgh1234'), { url: 'https://b.example/tt/#join=tt-abcdefgh1234' }, 'an online table of another site');
  eq([f(here), f(here + '?c=../x'), f('hello'), f(''), f(null), f('javascript:alert(1)'), f('tt-x')], [null, null, null, null, null, null, null], 'nothing to join');
}
/* fights made by the table: as hard as asked, sensible numbers, helpers that belong to their leader */
{
  const mons = require('../data/monsters.json');
  const by = new Map(mons.map((m) => [m.i, m]));
  const DIFF = ['Easy', 'Medium', 'Hard', 'Deadly'];
  const SIZES = { one: [1, 1, 1], lead: [2, 3, 7], group: [1, 2, 6], many: [1, 7, 12] };
  const wrong = [];
  const none = [];
  const near = [];
  let made = 0;
  for (const levels of [[1], [1, 1, 1], [3, 3, 3, 3], [2, 5, 4, 4, 6], [8, 8, 8, 8, 8, 8, 8], [12, 11, 12, 13], [20, 20, 20, 20]]) {
    for (let want = 0; want < 4; want++) {
      for (const shape of ['', 'one', 'lead', 'group', 'many']) {
        for (let i = 0; i < 4; i++) {
          const g = Core.fillEncounter(levels, mons, want, shape);
          if (!g) {
            none.push([levels.join(), want, shape]);
            continue;
          }
          made++;
          const ev = Core.encounter(levels, g.map((r) => ({ xp: by.get(r.i).xp, count: r.n })));
          const s = SIZES[shape];
          const [a, b] = g.map((r) => by.get(r.i));
          if (ev.label !== DIFF[want]) near.push([levels.join(), want, shape].join(' '));
          if ((s && (g.length !== s[0] || ev.count < s[1] || ev.count > s[2])) || ev.count > 12 || (b && (a.type !== b.type || (a.sub || '') !== (b.sub || '') || b.xp * 2 > a.xp))) wrong.push([levels.join(), want, shape, g, ev.label]);
        }
      }
    }
  }
  eq(wrong, [], 'every fight has the shape that was asked for');
  eq([...new Set(near)].filter((x) => !/^1[ ,]/.test(x)), [], 'and is as hard as asked; only at level 1 some numbers don’t exist, then it’s the nearest');
  ok(made > 500, 'nearly every wish can be met: ' + made);
  ok(!none.some((x) => x[2] === ''), 'without a wish for its shape there is always one: ' + JSON.stringify(none.filter((x) => x[2] === '')));
  const undead = mons.filter((m) => m.type === 'undead');
  ok(Core.fillEncounter([4, 4, 4, 4], undead, 1, '').every((r) => by.get(r.i).type === 'undead'), 'only from the monsters it’s given');
  eq([Core.fillEncounter([], mons, 1, ''), Core.fillEncounter([3], [], 1, ''), Core.fillEncounter([20, 20, 20, 20], [by.get('goblin')], 3, ''), Core.fillEncounter([3], mons, 1, 'nope')], [null, null, null, null], 'nobody, nothing, nothing that fits');
  ok(new Set(Array.from({ length: 12 }, () => JSON.stringify(Core.fillEncounter([3, 3, 3, 3], mons, 2, '')))).size > 5, 'not always the same one');
  const fit = (lv) => mons.filter((m) => Core.fitsParty(lv, m.xp)).map((m) => m.cr);
  const [a, b] = [fit([3, 3, 3, 3]), fit([10, 10, 10, 10])];
  eq([Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)], [0.25, 5, 2, 15], 'what fits a party of level 3, and of level 10');
  eq(fit([]).length, mons.length, 'without a party everything does');
}
console.log('core tests passed:', n);
