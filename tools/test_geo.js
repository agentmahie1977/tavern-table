/* Unit tests for src/geo.js (run: node tools/test_geo.js) */
const assert = require('assert');
const C = require('../src/core.js');
const G = require('../src/geo.js');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
for (const type of ['sq', 'hexr', 'hexc', 'iso']) {
  const g = G.make({ size: 60, ox: 7, oy: 11, type });
  for (let c = -4; c < 9; c++) for (let r = -4; r < 9; r++) {
    eq(g.at(...g.center(c, r)), [c, r], type + ' center finds its own cell');
    eq(g.drop(...g.box(c, r, 1), 1), [c, r], type + ' dropping a token where it is leaves it there');
    // points a little inside each corner belong to the cell
    const [x, y] = g.center(c, r);
    g.poly(c, r).forEach(([a, b]) => eq(g.at(x + (a - x) * 0.9, y + (b - y) * 0.9), [c, r], type + ' corners'));
  }
  eq(g.drop(...g.box(3, 2, 3), 3), [3, 2], type + ' big token');
  eq(g.cells({ c: 1, r: 1, size: 1 }), [[1, 1]]);
  eq(g.feet(0, 0, 3, 0, '5'), 15, type + ' three across');
  ok(g.within(0, 0, 300, 300).length > 10);
}
// squares: the same places as before
const sq = G.make({ size: 70, ox: 5, oy: 6 });
eq(sq.center(2, 3), [5 + 175, 6 + 245]);
eq(sq.tokenCenter({ c: 1, r: 1, size: 2 }), C.tokenCenter({ c: 1, r: 1, size: 2 }, { size: 70, ox: 5, oy: 6 }));
// hexes: six neighbours, all 5 ft away; a ring of two has twelve
for (const type of ['hexr', 'hexc']) for (const [c0, r0] of [[4, 4], [5, 5], [4, 5], [-3, -3]]) {
  const h = G.make({ size: 50, type });
  let one = 0, two = 0;
  for (let c = c0 - 3; c <= c0 + 3; c++) for (let r = r0 - 3; r <= r0 + 3; r++) { const f = h.feet(c0, r0, c, r); one += f === 5; two += f === 10; if (f === 5) ok(Math.abs(Math.hypot(h.center(c, r)[0] - h.center(c0, r0)[0], h.center(c, r)[1] - h.center(c0, r0)[1]) - 50) < 1e-6, 'neighbours touch'); }
  eq([one, two], [6, 12], type);
}
// measuring
eq(G.feet(3, 3, '5'), 15); eq(G.feet(3, 3, '5-10'), 20); eq(G.feet(3, 4, 'euc'), 25); eq(G.feet(3, 4, 'man'), 35);
eq(G.fmtDist(30, {}), '30 ft'); eq(G.fmtDist(30, { per: 1.5, unit: 'm' }), '9 m'); eq(G.fmtDist(30, { per: 1, unit: 'squares' }), '6 squares');
// areas on hexes
const h = G.make({ size: 50, type: 'hexr' });
const [hx, hy] = h.center(5, 5);
eq(G.templateCells({ shape: 'circle', x: hx, y: hy, size: 5 }, h).length, 7, 'a 5-ft burst covers a hex and its six neighbours');
eq(G.templateCells({ shape: 'circle', x: 70, y: 70, size: 20 }, G.make({ size: 70 })).length, C.templateCells({ shape: 'circle', x: 70, y: 70, size: 20 }, { size: 70, ox: 0, oy: 0 }).length);
// walls: old ones, doors, open doors, junk
const sc = { walls: [[0, 0, 10, 0], [0, 0, 0, 10, 'd'], [5, 5, 9, 9, 'zz'], ['x', 0, 1, 1], [1, 2], [0, 20, 10, 20, 'g']], open: { '0_0_0_10': 1 } };
const ws = G.walls(sc);
eq(ws.map((w) => w.k), ['w', 'd', 'w', 'g']); eq(ws.map(G.stopsSight), [true, false, true, false]); eq(ws.map(G.stopsMove), [true, false, true, true]);
// a wall between two squares
const wall = (k, open) => G.walls({ walls: [[140, -700, 140, 700].concat(k ? [k] : [])], open: open ? { '140_-700_140_700': 1 } : {} });
const g70 = G.make({ size: 70 });
const sees = (list, c = 0) => G.reach({ c, r: 0, size: 1 }, g70, list, { ft: 30, rule: '5' }).includes((c ? 0 : 4) + ',0');
ok(!sees(wall())); ok(!sees(wall('d'))); ok(sees(wall('d', true))); ok(sees(wall('g'))); ok(!sees(wall('s'))); ok(!sees(wall('l'))); ok(!sees(wall('c')));
ok(sees(wall('x')) !== sees(wall('x'), 4), 'a one-way wall lets one side look through');
const mid = (c) => g70.center(c, 0);
ok(!G.pathClear(mid(0), mid(4), wall())); ok(!G.pathClear(mid(0), mid(4), wall('g'))); ok(G.pathClear(mid(0), mid(4), wall('c'))); ok(G.pathClear(mid(0), mid(4), wall('d', 1))); ok(G.pathClear(mid(0), mid(1), wall()));
ok(G.pathClear(mid(0), mid(4), wall('x')) !== G.pathClear(mid(4), mid(0), wall('x')));
// the same sight as before for plain walls
const old = C.visibleCells([{ c: 0, r: 0, size: 1, vision: 30 }], g70.grid, [[140, -700, 140, 700]], { rule: '5' }).map((p) => p.join(',')).sort();
eq(G.reach({ c: 0, r: 0, size: 1 }, g70, wall(), { ft: 30, rule: '5' }).sort(), old);
// a narrow field of view
const fov = G.reach({ c: 0, r: 0, size: 1 }, g70, [], { ft: 30, rule: '5', arc: 90, facing: 0 });
ok(fov.includes('4,0') && !fov.includes('-4,0') && !fov.includes('0,4') && fov.includes('0,0'));
// light
const L = G.lit({ x: 35, y: 35, b: 10, d: 10 }, g70, [], '5');
eq([L.get('0,0'), L.get('2,0'), L.get('4,0'), L.get('5,0')], [2, 2, 1, undefined]);
eq(G.lit({ x: 35, y: 35, b: 10, d: 10 }, g70, wall(), '5').get('3,0'), undefined, 'walls stop light');
const sight = (t, ft) => G.reach(t, g70, [], { ft, rule: '5' });
let v = G.vision([{ c: 10, r: 0, size: 1 }], { mode: 'dark', ft: 60, far: 100, lights: [L], sight });
eq([v['0,0'], v['4,0'], v['6,0'], v['10,0'], v['11,0'], v['13,0']], [2, 1, undefined, 3, 3, undefined], 'in the dark you see lit places and your own feet');
v = G.vision([{ c: 10, r: 0, size: 1, dv: 60 }], { mode: 'dark', ft: 60, far: 100, lights: [L], sight });
eq([v['0,0'], v['13,0'], v['22,0'], v['23,0']], [2, 3, 3, undefined], 'darkvision');
v = G.vision([{ c: 10, r: 0, size: 1, vision: 20 }], { mode: 'day', ft: 60, far: 100, lights: [], sight }); eq([v['14,0'], v['15,0']], [2, undefined]);
eq(G.vision([{ c: 1, r: 1, blind: 1 }], { mode: 'day', ft: 60, far: 100, lights: [], sight }), {});
// hexes and other rules see too
ok(G.reach({ c: 3, r: 3, size: 1 }, h, [], { ft: 10, rule: '5' }).length === 19, 'two rings of hexes');
ok(G.reach({ c: 0, r: 0, size: 1 }, g70, [], { ft: 10, rule: 'man' }).length === 13);
// a map-maker file
const u = G.fromUvtt({ resolution: { map_origin: { x: 1, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 100 }, line_of_sight: [[{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 4 }]], portals: [{ bounds: [{ x: 3, y: 4 }, { x: 3, y: 5 }], closed: true }], lights: [{ position: { x: 2, y: 2 }, range: 4, color: 'ffeccd8b' }], image: 'AAAA' });
eq(u.walls, [[0, 100, 200, 100], [200, 100, 200, 400], [200, 400, 200, 500, 'd']]); eq([u.w, u.h, u.size], [1000, 800, 100]); eq(u.lights[0], { x: 100, y: 200, b: 10, d: 10, color: '#eccd8b' });
assert.throws(() => G.fromUvtt({ a: 1 })); n++;
eq(G.simplify([[0, 0], [1, 0.01], [2, 0], [2, 2]], 0.1), [[0, 0], [2, 0], [2, 2]]);
eq(G.gridFromBox(110, 120, 320, 330, 3), { size: 70, ox: 40, oy: 50 });
console.log('geo tests passed: ' + n);
