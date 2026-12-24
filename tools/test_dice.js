/* Unit tests for src/dice.js (run: node tools/test_dice.js) */
const assert = require('assert');
const Core = require('../src/core.js');
const D = require('../src/dice.js');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const seq = (...v) => { let i = 0; Core._setRng((s) => { const x = v[i++ % v.length]; if (x > s) throw new Error('bad test die ' + x + ' of d' + s); return x; }); };
// plain expressions go to the old roller
seq(3, 4); eq(D.roll('2d6+3').t, 10); eq(D.roll('2d6+3').p[0].d, 6);
// maths
Core._setRng(null);
eq(D.roll('(2+3)*4').t, 20); eq(D.roll('10/4').t, 2.5); eq(D.roll('floor(10/4)').t, 2); eq(D.roll('ceil(10/4)').t, 3); eq(D.roll('round(2.5)').t, 3); eq(D.roll('abs(0-5)').t, 5);
eq(D.roll('2**3**2').t, 512); eq(D.roll('10%4').t, 2); eq(D.roll('-(3)+1').t, -2); eq(D.roll('2+3*4').t, 14); ok(D.roll('(2+3)*4').math);
// labels and comments
seq(5); let r = D.roll('1d8[slashing]+3[strength] hits the orc'); eq(r.t, 8); eq(r.rest, 'hits the orc');
seq(12); r = D.roll('1d20 - a comment'); eq(r.t, 12); eq(r.rest, '- a comment'); eq(r.nat, 12);
seq(7); eq(D.roll('1d20 \\+5').rest, '+5');
// exploding
seq(6, 6, 2); r = D.roll('1d6!'); eq(r.t, 14); eq(r.p[0].r, [6, 6, 2]);
seq(5, 1); eq(D.roll('1d6!>5').t, 6); seq(6, 6, 2); r = D.roll('1d6!!'); eq(r.t, 14); eq(r.p[0].r, [14]);
seq(6, 6, 2); r = D.roll('1d6!p'); eq(r.p[0].r, [6, 5, 1]);
Core._setRng(null); eq(D.roll('1d1!'), null); eq(D.roll('1d6!>1'), null);
// successes and failures
seq(1, 3, 5, 6); r = D.roll('4d6>5'); eq(r.t, 2); ok(r.s); seq(1, 3, 5, 6); eq(D.roll('4d6>5f1').t, 1); seq(1, 2, 3); eq(D.roll('3d6<2').t, 2); seq(4, 4, 1); eq(D.roll('3d6=4').t, 2);
// keep, drop
seq(4, 1, 6, 3); eq(D.roll('4d6d1+0').t, 13); seq(4, 1, 6, 3); eq(D.roll('(4)d6dl1').t, 13); seq(4, 1, 6, 3); eq(D.roll('4d6dh1 x'.trim()).t, 8); seq(15, 8); r = D.roll('2d20kh1 sneaky'); eq([r.t, r.nat], [15, 15]);
// rerolls
seq(1, 1, 4); r = D.roll('1d6r1'); eq(r.t, 4); seq(1, 1); eq(D.roll('1d6ro1').t, 1); seq(2, 1, 5); eq(D.roll('1d6r<2').t, 5); seq(1, 2, 6); eq(D.roll('1d6r1r2').t, 6);
// fate, sort, match, crit range
seq(1, 2, 3, 3); r = D.roll('4dF'); eq(r.p[0].r, [-1, 0, 1, 1]); eq(r.t, 1);
seq(4, 1, 6); eq(D.roll('3d6s').p[0].r, [1, 4, 6]); seq(4, 1, 6); eq(D.roll('3d6sd').p[0].r, [6, 4, 1]);
seq(3, 3, 5); r = D.roll('3d6mt'); eq(r.t, 1); eq(r.p[0].m, [0, 1]); seq(3, 3, 5); eq(D.roll('3d6m').t, 11);
seq(19); r = D.roll('1d20cs>19'); eq(r.p[0].c, [0]); seq(2); eq(D.roll('1d20cf<3').p[0].f, [0]);
// groups
seq(4, 1, 6, 3, 8); r = D.roll('{2d6,2d6,1d8}kh1'); eq(r.t, 9); seq(4, 1, 6, 3); eq(D.roll('{2d6+2d6}kh2').t, 10); seq(4, 1, 6, 3); eq(D.roll('{2d6+2d6+5}dl1').t, 18);
seq(10, 3); eq(D.roll('{1d20+3,1d6}>10').t, 1);
// computed counts
seq(2, 2, 2); eq(D.roll('(1+2)d6').t, 6); seq(5); eq(D.roll('1d(3+3)').t, 5);
// tables
r = D.roll('2t[Loot]+1', { table: (x) => (x === 'Loot' ? { t: 'Gem', v: 3 } : null) }); eq(r.t, 7); eq(r.w, ['Gem', 'Gem']);
let why = ''; eq(D.roll('1t[No]', { table: () => null, why: (m) => (why = m) }), null); ok(/No roll table/.test(why));
// never runs away, never eats plain talk
Core._setRng(null);
eq(D.roll('hello there'), null); eq(D.roll('2 dragons attack'), D.roll('2 dragons attack')); ok(!D.roll('600d6')); eq(D.roll('('.repeat(80) + '1' + ')'.repeat(80)), null); eq(D.roll('1d6+'), null); eq(D.roll(''), null);
ok(D.roll('500d6!').p); eq(D.roll('9**999'), null); eq(D.roll('1/0'), null);
// macro text
const q = D.queries('1d20+?{Bonus?|0} ?{Weapon|Sword,1d8|Dagger,1d4} ?{Bonus?|0}');
eq(q.length, 2); eq(q[0], { name: 'Bonus?', kind: 'text', def: '0' }); eq(q[1].opts, [{ n: 'Sword', v: '1d8' }, { n: 'Dagger', v: '1d4' }]);
eq(D.answer('1d20+?{Bonus?|0}+?{X|2}', { 'Bonus?': '7' }), '1d20+7+2');
eq(D.attrs('1d20+@{str_mod}+@{selected|ac}', (w, k) => (w === 'selected' ? 15 : k === 'str_mod' ? 3 : null)), '1d20+3+15');
const miss = []; eq(D.attrs('@{nope}', () => null, miss), '0'); eq(miss, ['nope']);
eq(D.macros('#atk now #{big hit} #nope', (k) => ({ atk: '1d20+#mod', mod: '5', 'big hit': 'x' }[k])), '1d20+5 now x #nope');
ok(D.macros('#a', () => '#a #a').length < 200000, 'a macro that calls itself stops');
seq(11, 4); let il = D.inline('I hit for [[1d8+[[1d20]]]] and [[2+2]]'); eq(il.rolls.length, 2); eq(il.rolls[0].t, 15); eq(il.rolls[1].t, 4); ok(/\u00010\u0002/.test(il.text));
eq(D.inline('a [[zz]]').err, 'zz');
const t = D.template('&{template:default} {{name=Fire Bolt}} {{Attack=[[1d20+5]]}} {{Range=120 ft}}'); eq(t.title, 'Fire Bolt'); eq(t.rows, [['Attack', '[[1d20+5]]'], ['Range', '120 ft']]);
eq(D.pickRow([{ t: 'a', w: 1 }, { t: 'b', w: 3 }], () => 2).t, 'b'); eq(D.pickRow([{ t: 'a', w: 0 }]), null); eq(D.pickRow([]), null);
console.log(n + ' passed');
