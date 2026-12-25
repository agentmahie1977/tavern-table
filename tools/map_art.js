/* Things for the map, seen from above: this app's own drawings (used by prep_pictures.js).
   Each is [name, group, width, height, svg] with the size in map squares and 100 units to a square. */
const r1 = (n) => Math.round(n * 10) / 10;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rnd() * (b - a);
const TAU = Math.PI * 2;
const INK = '#231a12';
const OUT = ` stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"`;
const THIN = ` stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"`;
const P = (d, fill, o) => `<path d="${d}" fill="${fill}"${o || ''}/>`;
const L = (d, c, w, o) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o || ''}/>`;
const E = (x, y, a, b, fill, o) => (a === b ? `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(a)}" fill="${fill}"${o || ''}/>` : `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(a)}" ry="${r1(b)}" fill="${fill}"${o || ''}/>`);
const R = (x, y, w, h, rx, fill, o) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"${rx ? ` rx="${rx}"` : ''} fill="${fill}"${o || ''}/>`;
const op = (n) => ` opacity="${n}"`;
const at = (x, y, inner, rot) => `<g transform="translate(${r1(x)} ${r1(y)})${rot ? ` rotate(${r1(rot)})` : ''}">${inner}</g>`;
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
// a closed shape through points: round, or with corners (whole numbers, but halves for small ones)
let ri = Math.round;
const fine = (small) => (ri = small ? (n) => Math.round(n * 2) / 2 : Math.round);
const round = (p) => {
  const n = p.length;
  let d = `M${ri(p[0][0])} ${ri(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [p[(i - 1 + n) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    d += `C${ri(b[0] + (c[0] - a[0]) / 6)} ${ri(b[1] + (c[1] - a[1]) / 6)} ${ri(c[0] - (e[0] - b[0]) / 6)} ${ri(c[1] - (e[1] - b[1]) / 6)} ${ri(c[0])} ${ri(c[1])}`;
  }
  return d + 'Z';
};
const poly = (p) => 'M' + p.map((q) => ri(q[0]) + ' ' + ri(q[1])).join('L') + 'Z';
const ring = (x, y, a, b, n, wob, turn) => Array.from({ length: n }, (_, i) => {
  const t = (i / n) * TAU + (turn || 0);
  const k = 1 - wob + rnd() * wob * 2;
  return [x + Math.cos(t) * a * k, y + Math.sin(t) * b * k];
});
const blob = (x, y, a, b, n, wob) => (fine(a < 16), round(ring(x, y, a, b, n, wob)));
const stoneShape = (x, y, a, b, n, wob) => (fine(a < 16), poly(ring(x, y, a, b, n, wob, rnd() * 3)));
// light or smoke with a soft edge
let key = '';
let softs = 0;
const soft = (x, y, r, c, o, mid) => {
  const id = `${key}-${++softs}`;
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset="${mid || 0.5}" stop-color="${c}" stop-opacity="${r1(o * 6.5) / 10}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="url(#${id})"/>`;
};
const drop = (d, x, y, o) => `<path d="${d}" fill="#000" opacity="${o || 0.28}" transform="translate(${x == null ? 5 : x} ${y == null ? 7 : y})"/>`;
const dropR = (x, y, w, h, rx) => R(x + 5, y + 7, w, h, rx, '#000', op(0.28));
const dropE = (x, y, a, b) => E(x + 5, y + 7, a, b, '#000', op(0.28));

/* ---- wood and stone */
const W = { d: '#5d3f24', m: '#80582f', l: '#a5763f', h: '#c4965a' };
// a board surface: planks along x
function planks(x, y, w, h, n, c, rx) {
  const col = c || [W.m, W.l];
  let s = R(x, y, w, h, rx || 3, col[0], OUT);
  const t = h / n;
  for (let i = 0; i < n; i++) {
    s += R(x + 2, y + i * t + 1.5, w - 4, t - 3, 1.5, col[(i + 1) % 2 ? 1 : 0]);
    s += L(`M${r1(x + 8 + rnd() * w * 0.2)} ${r1(y + (i + 0.35) * t)}h${r1(w * between(0.25, 0.5))}`, INK, 1, op(0.3)) + L(`M${r1(x + w * between(0.4, 0.55))} ${r1(y + (i + 0.7) * t)}h${r1(w * between(0.15, 0.35))}`, INK, 1, op(0.22));
  }
  return s;
}
const planksV = (x, y, w, h, n, c, rx) => at(x + w, y, planks(0, 0, h, w, n, c, rx), 90);
function stone(x, y, a, b, c) {
  const col = c || ['#6f757a', '#959ca1', '#b6bcc0'];
  const s0 = seed;
  const d = stoneShape(x, y, a, b, 8, 0.12);
  seed = s0;
  const hi = stoneShape(x - a * 0.14, y - b * 0.18, a * 0.68, b * 0.66, 8, 0.12);
  if (a < 12) return drop(d, 1.5, 2) + P(d, col[0], THIN) + P(hi, col[1]);
  return drop(d, a * 0.09, b * 0.13) + P(d, col[0], OUT) + P(hi, col[1]) + P(stoneShape(x - a * 0.26, y - b * 0.32, a * 0.3, b * 0.26, 6, 0.15), col[2], op(0.8)) + L(`M${r1(x + a * 0.15)} ${r1(y - b * 0.1)}l${r1(a * 0.2)} ${r1(b * 0.22)}l${r1(-a * 0.06)} ${r1(b * 0.24)}`, INK, 1.4, op(0.45));
}
// blocks laid around a circle
const blocks = (x, y, a, b, n, c) => times(n, (i) => {
  const t0 = (i / n) * TAU + 0.02;
  const t1 = ((i + 1) / n) * TAU - 0.02;
  const q = (t, r) => `${r1(x + Math.cos(t) * r)} ${r1(y + Math.sin(t) * r)}`;
  return P(`M${q(t0, a)}A${a} ${a} 0 0 1 ${q(t1, a)}L${q(t1, b)}A${b} ${b} 0 0 0 ${q(t0, b)}Z`, c[Math.floor(rnd() * c.length)], THIN);
});
const GREY = ['#8b9196', '#7d8388', '#9aa1a6', '#878d91'];

/* ---- plants */
const LEAF = { green: ['#2f5424', '#457a31', '#63993f', '#8abb57'], dark: ['#1f3f2a', '#2f5c3a', '#437a4b', '#639a62'], autumn: ['#7c3d17', '#ab5a1d', '#d5822b', '#f0b352'], pink: ['#8c4964', '#bd7390', '#e3a4b9', '#f6d2dd'], bush: ['#365c25', '#4f8433', '#70a445', '#98c465'] };
function crown(x, y, r, pal, n) {
  const d = blob(x, y, r, r, 13, 0.1);
  let s = drop(d, r * 0.09, r * 0.13) + P(d, pal[0], OUT);
  const spots = [[0, 0, 0.5]].concat(Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU + 0.4) * 0.55, Math.sin((i / n) * TAU + 0.4) * 0.55, between(0.33, 0.42)]));
  [[0, 0, 1, 1], [-0.07, -0.09, 0.68, 2], [-0.13, -0.16, 0.34, 3]].forEach(([dx, dy, k, c]) => spots.forEach(([a, b, q]) => (s += P(blob(x + (a + dx) * r, y + (b + dy) * r, q * k * r, q * k * r, 8, 0.13), pal[c], c === 3 ? op(0.75) : ''))));
  return s;
}
function pine(x, y, r, pal) {
  let s = '';
  [[1, 0], [0.76, 1], [0.52, 2], [0.28, 3]].forEach(([k, c], j) => {
    const n = 14 - j * 2;
    const p = Array.from({ length: n * 2 }, (_, i) => {
      const t = (i / (n * 2)) * TAU + j * 0.3;
      const q = r * k * (i % 2 ? 0.7 : between(0.94, 1.04));
      return [x + Math.cos(t) * q, y + Math.sin(t) * q];
    });
    if (!j) s += drop(poly(p), r * 0.09, r * 0.13);
    s += P(poly(p), pal[c], j ? ` stroke="${INK}" stroke-width="1.2" stroke-opacity=".5"` : OUT);
  });
  return s;
}
const flower = (x, y, r, c) => times(5, (i) => E(x + Math.cos((i / 5) * TAU) * r, y + Math.sin((i / 5) * TAU) * r, r * 0.72, r * 0.72, c, ` stroke="${INK}" stroke-width=".8" stroke-opacity=".5"`)) + E(x, y, r * 0.55, r * 0.55, '#f6d04d');

/* ---- fire, water, small things */
const flames = (x, y, r) => P(blob(x, y, r, r, 9, 0.24), '#c8401c') + P(blob(x, y, r * 0.74, r * 0.74, 8, 0.24), '#ee7a22') + P(blob(x - r * 0.04, y - r * 0.05, r * 0.48, r * 0.48, 7, 0.22), '#fbb636') + P(blob(x, y, r * 0.24, r * 0.24, 6, 0.2), '#fff0a8');
const glow = (x, y, r, c) => soft(x, y, r, c, 0.55);
const coin = (x, y, r) => E(x, y, r, r, '#e8b53a', ` stroke="#7d5612" stroke-width="1.3"`) + E(x - r * 0.15, y - r * 0.15, r * 0.5, r * 0.5, '#fbdd7c');
// many coins as dots (a line of no length with round ends), a handful at a time so they lie on each other
const coins = (x, y, a, b, n, r) => times(Math.ceil(n / 9), () => {
  const w = (r || 6) * 2;
  const d = times(9, () => {
    const t = rnd() * TAU;
    const k = Math.sqrt(rnd());
    return `M${Math.round(x + Math.cos(t) * a * k)} ${Math.round(y + Math.sin(t) * b * k)}h0`;
  });
  return L(d, '#7d5612', w + 2.6) + L(d, '#e8b53a', w) + L(d, '#fbdd7c', r1(w * 0.48), ' transform="translate(-1 -1)"');
});
const plate = (x, y, r) => E(x + 2, y + 3, r, r, '#000', op(0.25)) + E(x, y, r, r, '#dfe3e2', THIN) + E(x, y, r * 0.66, r * 0.66, '#c5cbca') + P(blob(x, y, r * 0.42, r * 0.36, 7, 0.2), '#a8672f');
const mug = (x, y) => E(x + 2, y + 3, 9, 9, '#000', op(0.25)) + L(`M${x + 8} ${y - 4}q8 4 0 8`, W.d, 3.4) + E(x, y, 9, 9, W.l, THIN) + E(x, y, 6, 6, '#f5e2a0');
const candle = (x, y, r) => E(x, y, r * 2.6, r * 2.6, '#ffd66b', op(0.18)) + E(x, y, r, r, '#f3ead2', THIN) + E(x, y, r * 0.42, r * 0.42, '#ff9a2e') + E(x, y, r * 0.2, r * 0.2, '#fff3b8');
const skull = (x, y, k, rot) => at(x, y, P(`M${-13 * k} ${-3 * k}C${-14 * k} ${-18 * k} ${14 * k} ${-18 * k} ${13 * k} ${-3 * k}C${13 * k} ${3 * k} ${9 * k} ${5 * k} ${8 * k} ${8 * k}L${7 * k} ${14 * k}H${-7 * k}L${-8 * k} ${8 * k}C${-9 * k} ${5 * k} ${-13 * k} ${3 * k} ${-13 * k} ${-3 * k}Z`, '#e9e0c8', THIN) + E(-5.5 * k, -1 * k, 3.4 * k, 4 * k, INK) + E(5.5 * k, -1 * k, 3.4 * k, 4 * k, INK) + L(`M0 ${5 * k}v${2.5 * k}M${-3 * k} ${10 * k}v${3 * k}M${3 * k} ${10 * k}v${3 * k}`, INK, 1.2), rot);
const bone = (x, y, l, rot) => at(x, y, L(`M${-l} 0H${l}`, INK, 9) + times(4, (i) => E((i % 2 ? 1 : -1) * (l + 2), i < 2 ? -4 : 4, 5.6, 5.6, INK)) + L(`M${-l} 0H${l}`, '#e9e0c8', 5.4) + times(4, (i) => E((i % 2 ? 1 : -1) * (l + 2), i < 2 ? -4 : 4, 4, 4, '#e9e0c8')), rot);
const barrel = (x, y, r) => dropE(x, y, r, r) + E(x, y, r, r, W.d, OUT) + E(x, y, r * 0.88, r * 0.88, '#5a6066', THIN) + E(x, y, r * 0.78, r * 0.78, W.l, THIN) + times(5, (i) => {
  const dx = (i - 2) * r * 0.29;
  const hh = Math.sqrt(Math.max(0, (r * 0.76) ** 2 - dx * dx));
  return L(`M${r1(x + dx)} ${r1(y - hh)}V${r1(y + hh)}`, INK, 1.4, op(0.55));
}) + E(x + r * 0.3, y - r * 0.3, r * 0.1, r * 0.1, INK);
const crate = (x, y, s, rot) => at(x, y, R(-s / 2 + 5, -s / 2 + 7, s, s, 3, '#000', op(0.28)) + planks(-s / 2, -s / 2, s, s, 4) + R(-s / 2 + s * 0.06, -s / 2 + s * 0.06, s * 0.88, s * 0.88, 2, 'none', ` stroke="${W.d}" stroke-width="${r1(s * 0.12)}"`) + L(`M${r1(-s * 0.36)} ${r1(-s * 0.36)}L${r1(s * 0.36)} ${r1(s * 0.36)}`, INK, s * 0.15) + L(`M${r1(-s * 0.36)} ${r1(-s * 0.36)}L${r1(s * 0.36)} ${r1(s * 0.36)}`, W.d, s * 0.11) + R(-s / 2, -s / 2, s, s, 3, 'none', OUT) + times(4, (i) => E((i % 2 ? 1 : -1) * s * 0.43, (i < 2 ? -1 : 1) * s * 0.43, 1.8, 1.8, '#c9ced1')), rot);
const sack = (x, y, r, rot) => at(x, y, dropE(0, 0, r, r * 0.86) + P(blob(0, 0, r, r * 0.86, 9, 0.07), '#b3925c', OUT) + P(blob(-r * 0.16, -r * 0.16, r * 0.6, r * 0.5, 8, 0.1), '#cbae78') + P(blob(r * 0.62, 0, r * 0.3, r * 0.26, 7, 0.16), '#a07f4b', THIN) + L(`M${r1(r * 0.42)} ${r1(-r * 0.3)}q${r1(r * 0.12)} ${r1(r * 0.3)} 0 ${r1(r * 0.6)}`, '#6b4a22', 3), rot);
const chair = (rot) => at(30, 30, dropR(-19, -17, 38, 36, 5) + R(-19, -15, 38, 34, 5, W.l, OUT) + R(-14, -9, 28, 23, 3, '#8e2f2a', THIN) + R(-21, -22, 42, 10, 4, W.m, OUT), rot);
const book = (x, y, c, rot) => at(x, y, R(-10 + 2, -13 + 3, 20, 26, 2, '#000', op(0.25)) + R(-10, -13, 20, 26, 2, c, THIN) + R(-6, -8, 12, 16, 1, '#f0d58a', op(0.5)), rot);
const paper = (x, y, w, h, rot) => at(x, y, R(-w / 2, -h / 2, w, h, 1, '#efe3c2', THIN) + times(4, (i) => L(`M${r1(-w * 0.34)} ${r1(-h * 0.3 + i * h * 0.19)}h${r1(w * (i % 2 ? 0.5 : 0.66))}`, '#7a6a4c', 1.2)), rot);
const bottle = (x, y, c, r) => E(x + 2, y + 3, r, r, '#000', op(0.25)) + E(x, y, r, r, c, THIN) + E(x, y, r * 0.42, r * 0.42, W.l, ` stroke="${INK}" stroke-width="1"`) + E(x - r * 0.45, y - r * 0.45, r * 0.2, r * 0.2, '#fff', op(0.8));
const sword = (x, y, l, rot) => at(x, y, P(`M${-l * 0.36} -3.4H${l * 0.52}L${l * 0.62} 0L${l * 0.52} 3.4H${-l * 0.36}Z`, '#c9d0d4', THIN) + L(`M${-l * 0.3} 0H${l * 0.5}`, '#8f989e', 1.2) + R(-l * 0.4, -9, 5, 18, 2, '#c4932a', THIN) + R(-l * 0.58, -2.6, l * 0.19, 5.2, 2, '#5d3f24', THIN) + E(-l * 0.6, 0, 3.6, 3.6, '#c4932a', THIN), rot);
const water = (d, x, y, a, b) => P(d, '#5a4a30', ` stroke="#5a4a30" stroke-width="9" stroke-linejoin="round" opacity=".75"`) + P(d, '#2f6d92', ` stroke="#1e4a66" stroke-width="2.5"`) + P(blob(x, y, a * 0.78, b * 0.76, 11, 0.08), '#3f86ab') + P(blob(x - a * 0.05, y - b * 0.05, a * 0.5, b * 0.46, 10, 0.1), '#5aa2c2') + times(4, (i) => L(`M${r1(x - a * 0.5 + i * a * 0.24)} ${r1(y - b * 0.4 + ((i * 37) % 80) / 100 * b)}q${r1(a * 0.07)} ${r1(-b * 0.09)} ${r1(a * 0.14)} 0t${r1(a * 0.14)} 0`, '#d6eef7', 2.2, op(0.65)));

const art = {};
const add = (name0, name, group, w, h, make) => {
  key = name0;
  softs = 0;
  seed = 7 + [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100003, 7);
  art[key] = [name, group, w, h, make()];
};

/* ================================================================ nature */
add('tree', 'Tree', 'nature', 2, 2, () => crown(97, 95, 86, LEAF.green, 7));
add('tree-dark', 'Dark tree', 'nature', 2, 2, () => crown(97, 95, 86, LEAF.dark, 7));
add('tree-autumn', 'Autumn tree', 'nature', 2, 2, () => crown(97, 95, 86, LEAF.autumn, 7));
add('tree-blossom', 'Blossom tree', 'nature', 2, 2, () => crown(97, 95, 86, LEAF.pink, 7));
add('tree-big', 'Great old tree', 'nature', 4, 4, () => crown(195, 192, 178, LEAF.green, 9) + times(16, () => P(blob(between(80, 310), between(80, 310), between(10, 20), between(10, 20), 7, 0.2), LEAF.green[3], op(0.5))));
add('pine', 'Pine tree', 'nature', 2, 2, () => pine(97, 95, 88, ['#1d3f2c', '#2a573a', '#3b7049', '#5a9160']));
add('pine-snow', 'Pine with snow', 'nature', 2, 2, () => pine(97, 95, 88, ['#23463a', '#6f93a0', '#b8d0d9', '#eef6f9']));
add('palm', 'Palm tree', 'nature', 2, 2, () => {
  const leaf = 'M0 0C18 -17 52 -20 84 -4C88 -1 88 2 83 4C54 12 20 13 0 0Z';
  return times(9, (i) => at(103, 104, P(leaf, '#000', op(0.22)), i * 40 + 8)) + times(9, (i) => at(98, 96, P(leaf, i % 2 ? '#4d8a38' : '#5f9f41', OUT) + L('M4 -1C30 -8 56 -8 80 0', '#2f5a24', 2) + times(5, (k) => L(`M${16 + k * 13} -6l7 -7M${16 + k * 13} -3l7 8`, '#2f5a24', 1.3)), i * 40 + 8)) + E(98, 96, 11, 11, W.m, OUT) + E(90, 101, 7, 7, '#7a4a25', THIN) + E(106, 100, 7, 7, '#7a4a25', THIN);
});
add('tree-dead', 'Dead tree', 'nature', 2, 2, () => {
  const arms = times(7, (i) => {
    const t = (i / 7) * TAU + between(-0.2, 0.2);
    const r = between(66, 88);
    const q = (a, k) => `${r1(98 + Math.cos(t + a) * r * k)} ${r1(96 + Math.sin(t + a) * r * k)}`;
    return `M98 96L${q(0.12, 0.45)}L${q(-0.05, 0.98)}M${q(0.12, 0.45)}L${q(0.42, 0.8)}M${q(0.04, 0.68)}L${q(-0.3, 0.92)}`;
  });
  return L(arms, '#000', 8, ' opacity=".25" transform="translate(6 9)"') + L(arms, INK, 9.5) + L(arms, '#7d6b57', 5) + E(98, 96, 17, 17, '#6b5a48', OUT) + E(95, 92, 8, 8, '#948069');
});
add('bush', 'Bush', 'nature', 1, 1, () => crown(48, 47, 42, LEAF.bush, 5));
add('bush-berries', 'Berry bush', 'nature', 1, 1, () => crown(48, 47, 42, LEAF.bush, 5) + times(9, () => E(between(20, 76), between(20, 74), 4, 4, '#c22f3c', ` stroke="${INK}" stroke-width="1"`)));
add('hedge', 'Hedge', 'nature', 2, 0.6, () => dropR(6, 7, 188, 44, 14) + R(6, 7, 188, 44, 14, LEAF.bush[0], OUT) + times(16, (i) => P(blob(18 + (i % 8) * 23.4, 19 + (i > 7 ? 19 : 0), 13, 11, 7, 0.14), LEAF.bush[1 + (i % 2)])) + times(8, (i) => P(blob(20 + i * 22, 20, 5, 4, 6, 0.2), LEAF.bush[3], op(0.8))));
add('flowers', 'Flowers', 'nature', 1, 1, () => times(12, (i) => L(`M${r1(between(20, 80))} ${r1(between(20, 80))}q${r1(between(-9, 9))} -9 ${r1(between(-14, 14))} -12`, '#4f8433', 3.4)) + [[24, 27, '#e9e4f5'], [52, 20, '#d9548c'], [77, 33, '#7a6fd1'], [35, 52, '#e2653f'], [63, 53, '#f0f0f5'], [24, 77, '#7a6fd1'], [52, 79, '#d9548c'], [79, 72, '#e2653f']].map(([x, y, c]) => flower(x, y, 6.4, c)).join(''));
add('grass', 'Tall grass', 'nature', 1, 1, () => times(30, () => {
  const x = between(14, 86);
  const y = between(24, 88);
  return L(`M${r1(x)} ${r1(y)}q${r1(between(-4, 4))} -12 ${r1(between(-9, 9))} -20`, ['#4f7f2f', '#6a9c3d', '#8bb552', '#3f6b27'][Math.floor(rnd() * 4)], 3);
}));
add('rock', 'Rock', 'nature', 1, 1, () => stone(48, 48, 40, 37));
add('boulders', 'Boulders', 'nature', 2, 2, () => stone(62, 62, 48, 44) + stone(140, 72, 42, 40) + stone(92, 138, 50, 42) + stone(156, 142, 26, 24) + stone(32, 122, 20, 18));
add('rock-moss', 'Mossy rock', 'nature', 1, 1, () => stone(48, 48, 41, 38) + times(6, () => P(blob(between(22, 66), between(20, 70), between(6, 12), between(5, 9), 7, 0.25), '#5f8a3a', op(0.85))));
add('stump', 'Tree stump', 'nature', 1, 1, () => {
  const d = blob(48, 47, 38, 36, 11, 0.1);
  return drop(d) + P(d, W.d, OUT) + P(blob(48, 46, 30, 28, 11, 0.04), '#c79a62', THIN) + [22, 15, 8].map((r) => P(blob(48, 46, r, r * 0.93, 10, 0.05), 'none', ` stroke="#8a5f31" stroke-width="1.8"`)).join('') + L('M48 46L70 36M48 46L36 66', '#8a5f31', 1.6);
});
add('log', 'Fallen log', 'nature', 2, 0.8, () => dropR(12, 16, 172, 44, 18) + R(12, 16, 172, 44, 18, W.d, OUT) + R(18, 20, 158, 26, 12, W.m) + times(9, (i) => L(`M${r1(24 + between(0, 90))} ${22 + i * 4}h${r1(between(20, 60))}`, INK, 1.5, op(0.45))) + E(178, 38, 11, 21, '#c79a62', OUT) + E(178, 38, 6, 12, 'none', ' stroke="#8a5f31" stroke-width="1.6"') + P(blob(62, 24, 22, 8, 8, 0.2), '#5f8a3a') + P(blob(128, 50, 14, 6, 8, 0.2), '#5f8a3a') + L('M54 18L42 6', INK, 10) + L('M54 18L42 6', W.m, 6));
add('mushrooms', 'Mushrooms', 'nature', 1, 1, () => [[36, 38, 23], [68, 56, 18], [34, 74, 13], [72, 24, 10]].map(([x, y, r]) => dropE(x, y, r, r) + E(x, y, r, r, '#b93327', OUT) + E(x - r * 0.18, y - r * 0.2, r * 0.6, r * 0.55, '#d4513b') + times(5, (i) => E(x + Math.cos(i * 1.9) * r * 0.58, y + Math.sin(i * 1.9) * r * 0.58, r * 0.15, r * 0.13, '#f6ecd8')) + E(x, y, r * 0.17, r * 0.17, '#f6ecd8')).join(''));
add('pond', 'Pond', 'nature', 4, 3, () => {
  const d = blob(200, 150, 180, 128, 13, 0.1);
  const pad = (x, y, r, t) => at(x, y, P(`M0 0L${r1(r * 0.96)} ${r1(-r * 0.26)}A${r} ${r} 0 1 0 ${r1(r * 0.96)} ${r1(r * 0.26)}Z`, '#5b9a45', THIN) + L(`M0 0L${-r * 0.8} 0M0 0L0 ${-r * 0.8}M0 0L0 ${r * 0.8}`, '#3b6e2c', 1.3), t);
  return water(d, 200, 150, 180, 128) + pad(108, 104, 17, 20) + pad(138, 92, 12, 200) + pad(286, 196, 18, 110) + pad(258, 214, 11, 300) + flower(122, 114, 5, '#f2c4d6') + times(9, (i) => L(`M${r1(330 + between(-12, 16))} ${r1(98 + between(-16, 20))}q${r1(between(-4, 6))} -14 ${r1(between(-8, 10))} -26`, i % 3 ? '#5f8a3a' : '#8c6a35', 3.4));
});
add('puddle', 'Puddle', 'nature', 1.6, 1.2, () => {
  const d = blob(80, 60, 68, 46, 10, 0.14);
  return P(d, '#33617a', ` stroke="#254858" stroke-width="2" opacity=".85"`) + P(blob(76, 56, 50, 31, 9, 0.12), '#4f8aa8', op(0.9)) + P(blob(60, 45, 19, 8, 8, 0.15), '#cfe9f2', op(0.6));
});
add('crystals', 'Crystals', 'nature', 1, 1, () => {
  const c = (x, y, l, w, rot, p) => at(x, y, P(`M${-w} 0L${-w * 0.8} ${-l * 0.72}L0 ${-l}L${w * 0.8} ${-l * 0.72}L${w} 0Z`, p[0], OUT) + P(`M${-w} 0L${-w * 0.8} ${-l * 0.72}L0 ${-l}L${-w * 0.1} 0Z`, p[1]) + L(`M${-w * 0.1} -2L0 ${-l + 3}`, '#fff', 1.4, op(0.7)), rot);
  const v = ['#6d4bb3', '#a88be0'];
  const b = ['#3c7fb8', '#8cc6ea'];
  return glow(50, 54, 46, '#a88be0') + drop(blob(50, 60, 34, 26, 9, 0.1)) + [[50, 58, 40, 10, -74, b], [50, 58, 38, 10, 70, v], [50, 60, 34, 9, 128, b], [50, 60, 33, 9, -128, v], [50, 60, 44, 12, -34, v], [50, 60, 46, 12, 28, b], [50, 62, 50, 13, -2, v]].map((a) => c(...a)).join('') + P(blob(50, 66, 17, 11, 8, 0.12), '#6f757a', THIN);
});
add('bones', 'Bones', 'nature', 1, 1, () => `<g opacity=".25" transform="translate(4 6)">${bone(48, 62, 28, 24)}${bone(50, 60, 26, -30)}</g>` + bone(48, 62, 28, 24) + bone(50, 60, 26, -30) + bone(76, 34, 12, 70) + skull(46, 36, 1.45, -8));

/* ============================================================== outdoors */
add('campfire', 'Campfire', 'camp', 1, 1, () => glow(50, 50, 49, '#ff9a3a') + E(50, 50, 30, 30, '#2a211b') + times(3, (i) => at(50, 50, R(-29, -5, 58, 10, 5, W.d, THIN) + R(-27, -3.4, 54, 3.4, 2, W.m), i * 60 + 12)) + flames(50, 48, 20) + times(10, (i) => {
  const t = (i / 10) * TAU;
  return stone(50 + Math.cos(t) * 36, 50 + Math.sin(t) * 36, 10, 9);
}));
add('tent', 'Tent', 'camp', 2, 2.2, () => {
  const c = ['#b9884a', '#d3a762', '#8f6433'];
  const pegs = [[14, 24], [186, 24], [14, 196], [186, 196]];
  return pegs.map(([x, y]) => L(`M${x} ${y}L${x < 100 ? 36 : 164} ${y < 100 ? 38 : 182}`, '#e6d9b8', 2.4) + E(x, y, 4, 4, W.d, THIN)).join('') + drop('M32 34L100 22L168 34V186L100 198L32 186Z', 7, 10) + P('M32 34L100 22V198L32 186Z', c[1], OUT) + P('M100 22L168 34V186L100 198Z', c[0], OUT) + L('M54 31V189M77 27V193', c[2], 1.8, op(0.5)) + L('M123 27V193M146 31V189', c[2], 1.8, op(0.6)) + P('M100 198L76 194L100 142L124 194Z', '#2b2016', OUT) + P('M76 194L100 142L88 196Z', c[1], THIN) + L('M100 20V146', W.d, 5);
});
add('bedroll', 'Bedroll', 'camp', 0.8, 1.6, () => dropR(11, 12, 58, 134, 10) + R(11, 12, 58, 134, 10, '#8b6a42', OUT) + R(15, 46, 50, 96, 8, '#5c7a4b', THIN) + R(15, 46, 50, 16, 6, '#7d9c68', THIN) + R(19, 17, 42, 24, 9, '#e8dfc8', THIN) + L('M23 78h34M23 100h34M23 122h34', '#3f5733', 2, op(0.7)));
add('well', 'Well', 'camp', 1.6, 1.6, () => dropE(80, 80, 66, 66) + E(80, 80, 66, 66, '#5d6368', OUT) + blocks(80, 80, 65, 44, 14, GREY) + E(80, 80, 44, 44, '#15232c', OUT) + E(80, 82, 36, 35, '#1f4a63') + P('M58 74q12 -8 24 0t24 0', 'none', ' stroke="#7fb8d2" stroke-width="2.4" opacity=".7"') + dropR(8, 70, 144, 14, 5) + R(8, 70, 144, 14, 5, W.m, OUT) + R(12, 73, 136, 4, 2, W.h, op(0.7)) + times(5, (i) => R(66 + i * 6, 68, 5, 18, 2, '#d8c08a', ` stroke="${INK}" stroke-width="1"`)) + E(80, 108, 12, 12, W.l, OUT) + E(80, 108, 8, 8, '#4f8aa8'));
add('cart', 'Cart', 'camp', 3, 1.6, () => {
  const wheel = (x, y) => R(x + 4, y + 6, 46, 12, 5, '#000', op(0.28)) + R(x, y, 46, 12, 5, '#4a3320', OUT) + times(5, (i) => L(`M${x + 7 + i * 8} ${y + 2}v8`, W.l, 1.8));
  return L('M196 62L290 68M196 98L290 92', INK, 9) + L('M196 62L290 68M196 98L290 92', W.m, 5) + L('M284 60v40', INK, 9) + L('M284 60v40', W.l, 5) + wheel(34, 12) + wheel(34, 136) + wheel(134, 12) + wheel(134, 136) + dropR(16, 28, 184, 104, 5) + planks(16, 28, 184, 104, 6) + R(16, 28, 184, 11, 3, W.d, OUT) + R(16, 121, 184, 11, 3, W.d, OUT) + R(16, 28, 11, 104, 3, W.d, OUT);
});
add('wagon', 'Covered wagon', 'camp', 3.4, 1.8, () => {
  const wheel = (x, y) => R(x + 4, y + 6, 52, 13, 5, '#000', op(0.28)) + R(x, y, 52, 13, 5, '#4a3320', OUT) + times(6, (i) => L(`M${x + 7 + i * 7.6} ${y + 2}v9`, W.l, 1.8));
  return L('M236 72L330 80M236 108L330 100', INK, 9) + L('M236 72L330 80M236 108L330 100', W.m, 5) + L('M324 68v44', INK, 9) + L('M324 68v44', W.l, 5) + wheel(36, 12) + wheel(36, 155) + wheel(156, 12) + wheel(156, 155) + dropR(14, 28, 226, 124, 10) + planks(14, 34, 232, 112, 6) + P('M22 28Q118 16 214 28V152Q118 164 22 152Z', '#e6dcc2', OUT) + P('M22 28Q118 16 214 28V62Q118 54 22 62Z', '#f6efdd') + P('M22 122Q118 130 214 122V152Q118 164 22 152Z', '#c6b996') + times(4, (i) => L(`M${60 + i * 38} ${24 - (i % 3 ? 2 : 0)}V${156 + (i % 3 ? 2 : 0)}`, '#a3946f', 2.4));
});
add('boat', 'Rowing boat', 'camp', 3.4, 1.9, () => {
  const hull = 'M10 75C40 22 120 12 220 16C280 20 318 48 332 75C318 102 280 130 220 134C120 138 40 128 10 75Z';
  const inner = 'M30 75C58 38 124 28 216 31C268 34 298 54 310 75C298 96 268 116 216 119C124 122 58 112 30 75Z';
  return at(0, 20, drop(hull, 6, 9) + P(hull, W.d, OUT) + P(inner, W.l, THIN) + L('M44 62C100 56 220 54 298 64M36 75H306M44 88C100 94 220 96 298 86', W.d, 1.8, op(0.75)) + times(3, (i) => R(92 + i * 70, 30, 20, 90, 3, W.m, OUT)) + [[-1, 34], [1, 116]].map(([k, y]) => L(`M150 ${y}L214 ${y + k * 26}`, INK, 7) + L(`M150 ${y}L214 ${y + k * 26}`, W.h, 4) + at(228, y + k * 31, E(0, 0, 17, 6, W.h, THIN), k * 22)).join(''));
});
add('hay', 'Haystack', 'camp', 1.2, 1.2, () => {
  const d = blob(58, 57, 50, 48, 12, 0.08);
  return drop(d) + P(d, '#b98a2c', OUT) + P(blob(54, 52, 36, 34, 11, 0.1), '#d6aa42') + P(blob(50, 47, 20, 18, 9, 0.12), '#ecc967') + times(34, () => {
    const t = rnd() * TAU;
    const r = between(8, 48);
    return L(`M${r1(58 + Math.cos(t) * r)} ${r1(57 + Math.sin(t) * r)}l${r1(Math.cos(t + 0.5) * 9)} ${r1(Math.sin(t + 0.5) * 9)}`, rnd() < 0.5 ? '#8a6117' : '#f7e09a', 1.7, op(0.8));
  });
});
add('fence', 'Fence', 'camp', 2, 0.4, () => dropR(2, 15, 196, 8, 3) + R(2, 14, 196, 8, 3, W.m, THIN) + R(2, 15, 196, 3, 1, W.h, op(0.6)) + times(4, (i) => dropE(20 + i * 53, 18, 9, 9) + E(20 + i * 53, 18, 9, 9, W.l, OUT) + E(19 + i * 53, 17, 4, 4, W.h)));
add('bridge', 'Wooden bridge', 'camp', 4, 1.6, () => dropR(4, 18, 392, 124, 4) + times(20, (i) => R(5 + i * 19.5, 18 + (i % 3) * 1.5, 18.5, 122 - (i % 4), 2, i % 2 ? W.l : W.m, THIN) + L(`M${r1(12 + i * 19.5)} ${30 + (i % 3) * 8}v${50 + (i % 4) * 9}`, INK, 1, op(0.35))) + [14, 133].map((y) => R(0, y, 400, 13, 5, W.d, OUT) + R(4, y + 2.5, 392, 3.5, 2, W.h, op(0.5))).join('') + times(5, (i) => [20, 140].map((y) => E(14 + i * 93, y, 9, 9, W.l, OUT)).join('')));
add('stall', 'Market stall', 'camp', 2.4, 1.6, () => dropR(8, 10, 224, 134, 4) + times(8, (i) => P(`M${8 + i * 28} 10H${36 + i * 28}V132q-14 20 -28 0Z`, i % 2 ? '#f0e6cf' : '#b23a30', THIN)) + R(8, 10, 224, 16, 3, W.m, OUT) + L('M8 70H232', '#000', 3, op(0.14)) + R(8, 10, 224, 122, 3, 'none', OUT));
add('grave', 'Grave', 'camp', 0.9, 1.8, () => {
  const d = blob(45, 106, 34, 62, 11, 0.06);
  return drop(d) + P(d, '#5b452e', OUT) + P(blob(43, 102, 24, 48, 10, 0.08), '#735a3c') + times(9, () => stone(between(24, 66), between(66, 156), 4, 3.4)) + dropR(16, 12, 58, 24, 8) + P('M16 34V22Q18 10 45 10Q72 10 74 22V34Z', '#8f969b', OUT) + P('M20 24Q24 14 45 14Q66 14 70 24Z', '#b6bcc0') + L('M45 17v13M38 22h14', '#5d6368', 2.6);
});
add('signpost', 'Signpost', 'camp', 0.9, 0.9, () => dropE(45, 45, 8, 8) + at(45, 45, P('M-38 -10H26L38 0L26 10H-38Z', '#000', ' opacity=".28" transform="translate(5 7)"') + P('M-38 -10H26L38 0L26 10H-38Z', W.l, OUT) + L('M-30 -3H18M-28 4H8', W.d, 2), -24) + at(45, 45, P('M-32 -8H22L32 0L22 8H-32Z', W.h, OUT) + L('M-24 0H16', W.d, 2), 58) + E(45, 45, 7, 7, W.m, OUT));
add('cannon', 'Cannon', 'camp', 1.8, 1, () => dropR(20, 20, 78, 60, 4) + R(22, 8, 54, 12, 4, '#4a3320', OUT) + R(22, 80, 54, 12, 4, '#4a3320', OUT) + planks(18, 22, 80, 56, 4) + drop('M34 34L160 40V60L34 66Q22 50 34 34Z') + P('M34 34L160 40V60L34 66Q22 50 34 34Z', '#3c4247', OUT) + P('M36 37L158 42V47L34 47Z', '#6a7279') + [60, 100, 138].map((x) => R(x, 35, 7, 30, 2, '#565d63', THIN)).join('') + R(156, 36, 12, 28, 4, '#565d63', OUT) + E(164, 50, 4, 7, '#14181a') + E(28, 50, 7, 7, '#565d63', THIN));

/* ============================================================= furniture */
add('table-round', 'Round table', 'room', 1.6, 1.6, () => {
  let s = dropE(78, 77, 68, 68) + E(78, 77, 68, 68, W.d, OUT) + E(78, 77, 61, 61, W.l, THIN);
  for (let i = -3; i <= 3; i++) {
    const h = Math.sqrt(60 * 60 - (i * 17) ** 2);
    s += L(`M${78 + i * 17} ${r1(77 - h)}V${r1(77 + h)}`, W.d, 1.8, op(0.75));
  }
  return s + plate(48, 60, 15) + plate(108, 92, 15) + mug(62, 104) + mug(98, 46) + candle(78, 76, 7);
});
add('table', 'Table', 'room', 2, 1.2, () => dropR(8, 9, 182, 98, 5) + planks(8, 9, 182, 98, 5, null, 5));
add('table-feast', 'Table with food', 'room', 3, 1.3, () => dropR(8, 9, 282, 108, 5) + planks(8, 9, 282, 108, 5, null, 5) + [48, 114, 184, 250].map((x) => plate(x, 34, 15) + plate(x, 92, 15)).join('') + E(149, 64, 34, 17, '#c5cbca', THIN) + P(blob(149, 62, 25, 12, 9, 0.12), '#a8622a', THIN) + P(blob(144, 58, 13, 6, 8, 0.12), '#cf8a45') + mug(82, 62) + mug(218, 66) + candle(82, 34, 5) + candle(217, 94, 5));
add('table-small', 'Small table', 'room', 1, 1, () => dropR(10, 10, 76, 76, 5) + planks(10, 10, 76, 76, 4, null, 5) + candle(34, 36, 6) + mug(62, 60));
add('chair', 'Chair', 'room', 0.6, 0.6, () => chair(0));
add('armchair', 'Armchair', 'room', 1, 1, () => dropR(14, 14, 70, 68, 12) + R(14, 14, 70, 68, 12, '#6d211e', OUT) + R(28, 32, 42, 44, 8, '#a83a34', THIN) + R(33, 37, 26, 20, 6, '#c45850', op(0.8)) + R(14, 14, 70, 19, 9, '#842a26', OUT) + R(12, 28, 17, 50, 8, '#842a26', OUT) + R(69, 28, 17, 50, 8, '#842a26', OUT));
add('sofa', 'Sofa', 'room', 2, 1, () => dropR(12, 14, 174, 70, 12) + R(12, 14, 174, 70, 12, '#23405a', OUT) + R(30, 34, 68, 44, 8, '#3f6c93', THIN) + R(100, 34, 68, 44, 8, '#3f6c93', THIN) + R(36, 39, 40, 18, 7, '#5f8db3', op(0.8)) + R(106, 39, 40, 18, 7, '#5f8db3', op(0.8)) + R(12, 14, 174, 20, 9, '#2f5474', OUT) + R(10, 28, 19, 52, 8, '#2f5474', OUT) + R(169, 28, 19, 52, 8, '#2f5474', OUT));
add('stool', 'Stool', 'room', 0.5, 0.5, () => dropE(24, 23, 18, 18) + E(24, 23, 18, 18, W.m, OUT) + E(23, 22, 12.5, 12.5, W.l) + L('M17 13V31M24 11V33M31 14V31', W.d, 1.4, op(0.6)));
add('bench', 'Bench', 'room', 2, 0.5, () => dropR(6, 8, 184, 30, 5) + planks(6, 8, 184, 30, 2, null, 5) + E(16, 23, 2.4, 2.4, INK) + E(180, 23, 2.4, 2.4, INK));
const bed = (w, c) => dropR(6, 6, w - 14, 184, 6) + R(6, 6, w - 14, 184, 6, W.m, OUT) + R(12, 14, w - 26, 168, 5, '#ece4d0', THIN) + (w > 150 ? R(20, 20, (w - 50) / 2, 34, 9, '#fbf7ea', THIN) + R(w / 2 + 1, 20, (w - 50) / 2, 34, 9, '#fbf7ea', THIN) : R(20, 20, w - 42, 34, 9, '#fbf7ea', THIN)) + R(11, 66, w - 24, 117, 5, c[0], OUT) + R(11, 66, w - 24, 20, 4, c[1], THIN) + L(`M${r1(w * 0.3)} 92q8 40 -3 86M${r1(w * 0.64)} 94q-9 40 4 84`, c[2], 2.6, op(0.7)) + R(6, 4, w - 14, 10, 4, W.d, OUT);
add('bed', 'Bed', 'room', 1, 2, () => bed(100, ['#3f6a86', '#dfe9ee', '#2a4a60']));
add('bed-double', 'Double bed', 'room', 2, 2, () => bed(200, ['#8c2f33', '#f0dfc9', '#651f24']));
add('bookcase', 'Bookcase', 'room', 2, 0.7, () => {
  const c = ['#8c2f33', '#2f5d80', '#3f7046', '#b58a35', '#5b3f7c', '#7a5230', '#2f6f73'];
  let x = 14;
  let s = dropR(6, 6, 186, 52, 3) + R(6, 6, 186, 52, 3, W.d, OUT) + R(11, 12, 176, 40, 1, '#2c1d10');
  while (x < 178) {
    const w = between(7, 13);
    if (rnd() < 0.08) x += 8;
    else s += R(x, 14 + between(0, 6), Math.min(w, 185 - x), 34 - between(0, 4), 1.5, c[Math.floor(rnd() * c.length)], ` stroke="${INK}" stroke-width="1.2"`) + R(x + 1.5, 24, Math.min(w, 185 - x) - 3, 3, 0, '#f0d58a', op(0.75));
    x += w + 0.6;
  }
  return s + R(6, 6, 186, 8, 3, W.m, OUT);
});
add('cupboard', 'Cupboard', 'room', 1.4, 0.7, () => dropR(6, 6, 126, 50, 4) + planks(6, 6, 126, 50, 3) + R(6, 46, 126, 10, 3, W.d, OUT) + L('M69 46v10', INK, 2) + E(62, 51, 2.4, 2.4, '#d9b34a') + E(76, 51, 2.4, 2.4, '#d9b34a') + bottle(30, 26, '#6aa0b8', 8) + E(100, 27, 13, 13, '#c5cbca', THIN) + E(100, 27, 8, 8, '#9aa3a6'));
add('desk', 'Desk with papers', 'room', 2, 1.1, () => dropR(8, 8, 180, 90, 5) + planks(8, 8, 180, 90, 4, null, 5) + paper(74, 52, 46, 56, -9) + paper(116, 44, 40, 50, 12) + book(38, 40, '#8c2f33', -14) + book(42, 70, '#2f5d80', 22) + bottle(158, 34, '#1d2530', 9) + L('M158 34L174 14', '#f4f0e4', 3.4) + candle(160, 74, 8));
add('rug', 'Red rug', 'room', 3, 2, () => R(8, 10, 284, 180, 3, '#7d2226', OUT) + times(28, (i) => L(`M8 ${15 + i * 6.3}H1M292 ${15 + i * 6.3}h7`, '#d9b87c', 2)) + R(20, 22, 260, 156, 2, 'none', ' stroke="#d9a94a" stroke-width="5"') + R(32, 34, 236, 132, 2, '#96302f', ' stroke="#4e1518" stroke-width="2"') + times(5, (i) => P(`M${62 + i * 44} 100l18 -26l18 26l-18 26Z`, i % 2 ? '#d9a94a' : '#2f4f63', ` stroke="#4e1518" stroke-width="2"`) + E(80 + i * 44, 100, 6, 6, '#f0dfc0')) + times(6, (i) => E(58 + i * 37, 48, 4, 4, '#d9a94a') + E(58 + i * 37, 152, 4, 4, '#d9a94a')));
add('rug-round', 'Round rug', 'room', 2, 2, () => E(100, 100, 92, 92, '#27485e', OUT) + E(100, 100, 82, 82, 'none', ' stroke="#d9b87c" stroke-width="4"') + E(100, 100, 66, 66, '#3a657f', ' stroke="#1b3242" stroke-width="2"') + times(12, (i) => at(100, 100, P('M0 -62l8 14l-8 14l-8 -14Z', i % 2 ? '#d9b87c' : '#b34a3c', ' stroke="#1b3242" stroke-width="1.5"'), i * 30)) + E(100, 100, 24, 24, '#b34a3c', ' stroke="#d9b87c" stroke-width="4"') + E(100, 100, 9, 9, '#f0dfc0'));
add('bearskin', 'Bear skin rug', 'room', 2, 1.8, () => {
  const d = 'M100 22C112 22 118 30 119 40C134 44 150 38 170 24C182 18 190 32 178 42C166 52 154 62 150 78C148 98 152 112 172 132C182 144 172 156 160 150C140 140 128 144 100 158C72 144 60 140 40 150C28 156 18 144 28 132C48 112 52 98 50 78C46 62 34 52 22 42C10 32 18 18 30 24C50 38 66 44 81 40C82 30 88 22 100 22Z';
  return drop(d, 4, 5) + P(d, '#6b4526', OUT) + P(d, '#8a5e36', ' transform="translate(18 18) scale(.82)"') + E(87, 24, 7, 7, '#6b4526', THIN) + E(113, 24, 7, 7, '#6b4526', THIN) + E(100, 32, 17, 15, '#7d5330', OUT) + E(94, 29, 2.4, 2.4, INK) + E(106, 29, 2.4, 2.4, INK) + E(100, 38, 7, 5.6, '#b08a5e', THIN) + E(100, 36, 2.8, 2, INK);
});
add('fireplace', 'Fireplace', 'room', 2, 1, () => dropR(6, 6, 186, 80, 3) + R(6, 6, 186, 34, 3, '#6b7176', OUT) + times(12, (i) => R(8 + i * 15.3, 8 + (i % 2) * 15, 14.4, 14, 2, GREY[i % 4], ` stroke="${INK}" stroke-width="1.2"`) + R(8 + i * 15.3, 23 - (i % 2) * 15, 14.4, 14, 2, GREY[(i + 2) % 4], ` stroke="${INK}" stroke-width="1.2"`)) + R(6, 38, 32, 48, 3, '#7d8388', OUT) + R(160, 38, 32, 48, 3, '#7d8388', OUT) + R(38, 38, 122, 40, 0, '#1d1511', THIN) + glow(99, 58, 44, '#ff9a3a') + at(99, 62, R(-34, -5, 68, 10, 5, W.d, THIN), 8) + at(99, 62, R(-32, -5, 64, 10, 5, W.m, THIN), -10) + flames(99, 56, 17) + flames(78, 60, 10) + flames(121, 60, 10));
add('stove', 'Kitchen stove', 'room', 1.6, 1, () => dropR(8, 8, 142, 78, 5) + R(8, 8, 142, 78, 5, '#3b4147', OUT) + R(14, 14, 130, 60, 3, '#565d63', THIN) + E(48, 44, 24, 24, '#22272b', THIN) + E(48, 44, 17, 17, '#c8401c', op(0.75)) + E(108, 44, 25, 25, '#6f767c', OUT) + E(108, 44, 19, 19, '#8a5a2b', THIN) + times(6, () => E(between(96, 120), between(34, 54), 3.6, 3.6, '#d59a4e')) + L('M132 32l16 -10', INK, 7) + L('M132 32l16 -10', '#8a9298', 4) + R(20, 78, 118, 5, 2, '#8a9298', THIN));
add('counter', 'Bar counter', 'room', 3, 0.8, () => dropR(6, 8, 284, 58, 6) + planks(6, 8, 284, 58, 3, null, 6) + R(6, 56, 284, 10, 4, W.d, OUT) + mug(46, 30) + mug(76, 36) + mug(224, 28) + bottle(124, 28, '#4f8a4a', 9) + bottle(146, 32, '#8c4a2a', 9) + bottle(168, 27, '#c4932a', 9) + plate(258, 34, 14));
add('candles', 'Candles', 'room', 0.6, 0.6, () => candle(30, 24, 7) + candle(18, 38, 5.4) + candle(41, 40, 6));
add('piano', 'Piano', 'room', 1.8, 1, () => dropR(8, 8, 164, 78, 5) + R(8, 8, 164, 48, 5, '#4a2f1c', OUT) + R(14, 13, 152, 18, 3, '#6a452a') + R(8, 54, 164, 32, 4, '#3a2415', OUT) + R(16, 60, 148, 21, 1, '#f6f1e2', THIN) + times(20, (i) => L(`M${r1(16 + (i + 1) * 7.05)} 60v21`, INK, 0.9)) + times(20, (i) => ([2, 6].includes(i % 7) ? '' : R(20.6 + i * 7.05, 60, 4.2, 12, 0.5, INK))) + paper(90, 38, 34, 22, 0));
add('sink', 'Wash tub', 'room', 1.2, 1.2, () => dropE(58, 57, 48, 48) + E(58, 57, 48, 48, W.d, OUT) + E(58, 57, 42, 42, W.l, THIN) + E(58, 57, 36, 36, '#3f86ab', THIN) + P(blob(52, 50, 20, 14, 8, 0.14), '#8cc3dc', op(0.7)) + times(7, () => E(between(38, 78), between(40, 76), between(3, 6), between(3, 6), '#eef8fb', op(0.85))));

/* ====================================================== loot and storage */
add('barrel', 'Barrel', 'store', 0.8, 0.8, () => barrel(38, 37, 31));
add('barrels', 'Barrels', 'store', 1.7, 1.7, () => barrel(46, 46, 35) + barrel(120, 50, 35) + barrel(80, 112, 35) + at(140, 126, R(-17 + 4, -24 + 6, 34, 48, 10, '#000', op(0.28)) + R(-17, -24, 34, 48, 10, W.l, OUT) + L('M-8 -23V23M0 -24V24M8 -23V23', W.d, 1.5, op(0.7)) + R(-18, -15, 36, 6, 2, '#5a6066', THIN) + R(-18, 9, 36, 6, 2, '#5a6066', THIN), 24));
add('crate', 'Crate', 'store', 0.9, 0.9, () => crate(43, 42, 72));
add('crates', 'Crates', 'store', 1.8, 1.8, () => crate(50, 52, 74, -4) + crate(130, 48, 66, 8) + crate(64, 128, 64, 5) + crate(132, 124, 70, -9) + crate(92, 88, 52, 24));
add('sacks', 'Sacks', 'store', 1.3, 1.2, () => sack(42, 42, 32, -150) + sack(88, 48, 30, -20) + sack(62, 84, 31, 70));
add('chest', 'Chest', 'store', 1, 0.8, () => dropR(10, 12, 78, 52, 6) + planks(10, 12, 78, 52, 4, ['#6e4420', '#8f5c2c'], 6) + R(10, 12, 78, 52, 6, 'none', OUT) + [18, 72].map((x) => R(x, 10, 9, 56, 2, '#c4932a', THIN) + R(x + 1.6, 12, 2.4, 52, 1, '#f3d47c', op(0.8))).join('') + R(10, 50, 78, 5, 0, '#4a2c13', op(0.7)) + R(41, 44, 17, 19, 3, '#c4932a', THIN) + E(49.500, 51, 2.8, 2.8, INK) + L('M49.500 52v5', INK, 2.4));
add('chest-open', 'Open chest', 'store', 1, 1, () => dropR(10, 12, 78, 76, 6) + R(10, 8, 78, 30, 6, '#5c3718', OUT) + R(16, 13, 66, 19, 4, '#3d230e', THIN) + planks(10, 36, 78, 50, 4, ['#6e4420', '#8f5c2c'], 4) + R(18, 41, 62, 36, 3, '#2a180a', THIN) + `<g>${coins(49, 58, 27, 14, 46, 5.6)}</g>` + P('M34 52l6 -7h7l6 7l-9.500 10Z', '#4fb3d9', THIN) + E(66, 64, 5.500, 5.500, '#c23a4a', THIN) + [18, 72].map((x) => R(x - 1, 7, 9, 31, 2, '#c4932a', THIN)).join('') + R(40, 78, 18, 10, 3, '#c4932a', THIN));
add('chest-iron', 'Iron chest', 'store', 1, 0.8, () => dropR(10, 12, 78, 52, 5) + R(10, 12, 78, 52, 5, '#565e65', OUT) + R(15, 17, 68, 42, 3, '#747d85', THIN) + R(18, 20, 60, 12, 2, '#929ba3', op(0.7)) + [26, 49, 72].map((x) => R(x - 4, 11, 8, 54, 2, '#3f464c', THIN)).join('') + times(6, (i) => E(26 + (i % 3) * 23, i < 3 ? 17 : 59, 2, 2, '#b5bdc3')) + R(40, 42, 18, 20, 3, '#c4932a', OUT) + E(49, 50, 3, 3, INK) + L('M49 51v6', INK, 2.6));
add('gold', 'Pile of gold', 'store', 1.4, 1.2, () => drop(blob(70, 62, 54, 42, 10, 0.1)) + P(blob(70, 62, 54, 42, 11, 0.09), '#a97a1c', OUT) + coins(70, 62, 52, 40, 60, 6.5) + coins(68, 57, 34, 24, 34, 6.5) + coins(66, 52, 16, 11, 14, 6.5) + P('M92 44l6 -7h8l6 7l-10 11Z', '#4fb3d9', THIN) + E(44, 68, 6, 6, '#c23a4a', THIN) + sword(84, 74, 62, -28));
add('hoard', 'Dragon’s hoard', 'store', 3, 3, () => drop(blob(148, 148, 130, 122, 14, 0.08), 8, 11) + P(blob(148, 148, 130, 122, 14, 0.08), '#a97a1c', OUT) + coins(148, 148, 126, 118, 230, 7) + coins(144, 138, 78, 70, 110, 7) + coins(140, 128, 36, 30, 44, 7) + sword(92, 96, 96, -36) + sword(206, 176, 90, 22) + at(196, 92, P('M-24 12L-28 -14L-14 -2L0 -20L14 -2L28 -14L24 12Z', '#f3cf5a', OUT) + E(0, 5, 4, 4, '#c23a4a', THIN) + E(-13, 6, 3, 3, '#4fb3d9', THIN) + E(13, 6, 3, 3, '#4fb3d9', THIN), 14) + at(100, 204, E(0, 0, 21, 21, '#cfd6da', OUT) + E(0, 0, 14, 14, '#aeb7bd', THIN) + E(0, 0, 5, 5, '#c4932a', THIN)) + [[70, 150, '#c23a4a'], [158, 224, '#58b368'], [232, 132, '#4fb3d9'], [150, 74, '#a66ad6'], [184, 150, '#c23a4a']].map(([x, y, c]) => P(`M${x - 11} ${y - 4}l6 -7h10l6 7l-11 12Z`, c, THIN)).join(''));
add('cauldron', 'Cauldron', 'store', 1, 1, () => glow(48, 48, 46, '#ff9a3a') + times(3, (i) => at(48, 48, R(-42, -4.5, 84, 9, 4, W.d, THIN), i * 60)) + dropE(48, 48, 34, 34) + E(48, 48, 34, 34, '#2c3135', OUT) + E(48, 48, 27, 27, '#454c52', THIN) + E(48, 48, 23, 23, '#4c8f2f', THIN) + P(blob(44, 44, 14, 11, 8, 0.15), '#7cc24e') + [[40, 54, 4], [56, 42, 5], [54, 56, 3], [40, 40, 3]].map(([x, y, r]) => E(x, y, r, r, '#c0ea8c', ' stroke="#3f7a26" stroke-width="1.2"')).join('') + L('M12 48h-6M84 48h6', '#454c52', 6));
add('anvil', 'Anvil', 'store', 1, 0.9, () => E(48 + 5, 44 + 7, 36, 34, '#000', op(0.25)) + E(48, 44, 36, 34, W.d, OUT) + E(48, 44, 29, 27, '#b98a54', THIN) + E(48, 44, 18, 16, 'none', ' stroke="#8a5f31" stroke-width="1.6"') + drop('M8 44Q22 32 34 32H84V56H34Q22 56 8 44Z', 3, 5) + P('M8 44Q22 32 34 32H84V56H34Q22 56 8 44Z', '#5a636a', OUT) + P('M16 43Q26 36 36 36H80V42H20Z', '#96a0a7') + E(74, 49, 2.6, 2.6, INK) + at(56, 66, R(-26, -2.5, 40, 5, 2, W.l, THIN) + R(12, -9, 13, 18, 2, '#7f8990', THIN), -14));
add('forge', 'Forge', 'store', 2, 1.4, () => dropR(8, 8, 180, 118, 5) + R(8, 8, 180, 118, 5, '#6b7176', OUT) + times(11, (i) => R(10 + i * 16.1, 10, 15, 13, 2, GREY[i % 4], ` stroke="${INK}" stroke-width="1.2"`) + R(10 + i * 16.1, 111, 15, 13, 2, GREY[(i + 1) % 4], ` stroke="${INK}" stroke-width="1.2"`)) + times(6, (i) => R(10, 24 + i * 14.5, 14, 13.500, 2, GREY[i % 4], ` stroke="${INK}" stroke-width="1.2"`) + R(172, 24 + i * 14.5, 14, 13.500, 2, GREY[(i + 2) % 4], ` stroke="${INK}" stroke-width="1.2"`)) + R(26, 25, 144, 84, 3, '#1b1412', OUT) + glow(98, 67, 60, '#ff6a2a') + times(46, () => P(stoneShape(between(38, 158), between(36, 98), between(5, 9), between(4, 8), 6, 0.2), ['#c8401c', '#ee7a22', '#3a2a24', '#fbb636', '#5a2418'][Math.floor(rnd() * 5)], ` stroke="#1b1412" stroke-width="1"`)) + sword(108, 70, 96, -12));
add('weapon-rack', 'Weapon rack', 'store', 2, 0.9, () => at(0, 13, dropR(6, 8, 186, 46, 4) + R(6, 8, 186, 12, 4, W.m, OUT) + R(6, 42, 186, 12, 4, W.m, OUT) + R(6, 8, 10, 46, 3, W.d, OUT) + R(182, 8, 10, 46, 3, W.d, OUT) + sword(46, 31, 58, 90) + sword(74, 31, 58, 90) + at(110, 31, R(-29, -2.5, 58, 5, 2, W.l, THIN) + P('M-26 -3Q-30 -18 -12 -17Q-14 -8 -12 -3Z', '#aeb7bd', THIN) + P('M-26 3Q-30 18 -12 17Q-14 8 -12 3Z', '#aeb7bd', THIN), 90) + at(140, 31, R(-29, -2.4, 50, 4.8, 2, W.l, THIN) + P('M18 -6L32 0L18 6Z', '#c9d0d4', THIN), -90) + at(164, 31, E(0, 0, 15, 15, '#8c2f33', OUT) + E(0, 0, 5, 5, '#c4932a', THIN) + L('M0 -13V13M-13 0H13', '#c4932a', 2.4))));
add('potion-shelf', 'Potion shelf', 'store', 2, 0.6, () => dropR(6, 6, 186, 44, 3) + R(6, 6, 186, 44, 3, W.d, OUT) + R(10, 12, 178, 34, 1, '#3a2614') + times(9, (i) => bottle(24 + i * 19.2, 29 + (i % 2 ? 3 : -2), ['#c23a4a', '#4c8f2f', '#3f7fc4', '#a66ad6', '#e0a02f', '#3fb0a5'][(i * 5) % 6], 6.500 + (i % 3))) + R(6, 6, 186, 7, 3, W.m, OUT));
add('alchemy', 'Alchemist’s table', 'store', 2, 1.1, () => dropR(8, 8, 180, 90, 5) + planks(8, 8, 180, 90, 4, null, 5) + paper(50, 58, 44, 52, -12) + book(150, 74, '#5b3f7c', 14) + bottle(96, 30, '#4c8f2f', 13) + bottle(124, 40, '#c23a4a', 9) + bottle(150, 28, '#3f7fc4', 10) + bottle(172, 40, '#e0a02f', 8) + E(100, 70, 16, 16, '#8f969b', THIN) + E(100, 70, 11, 11, '#5d6368') + L('M94 64l18 18', W.h, 5) + candle(24, 24, 6) + skull(66, 26, 0.8, 12));

/* =============================================================== dungeon */
add('altar', 'Altar', 'dungeon', 2, 1.1, () => dropR(8, 8, 180, 90, 4) + R(8, 8, 180, 90, 4, '#7b8287', OUT) + R(15, 15, 166, 76, 3, '#a0a7ab', THIN) + R(62, 8, 74, 90, 0, '#7c1f26', OUT) + R(68, 8, 62, 90, 0, 'none', ' stroke="#d9a94a" stroke-width="2.6"') + E(99, 52, 21, 21, '#c4932a', OUT) + E(99, 52, 15, 15, '#4f0f16', THIN) + P(blob(96, 49, 8, 6, 7, 0.15), '#a02430') + candle(34, 32, 7) + candle(164, 32, 7) + candle(34, 74, 7) + candle(164, 74, 7) + L('M50 60l18 10', '#c9d0d4', 4));
add('sarcophagus', 'Sarcophagus', 'dungeon', 1.1, 2.1, () => dropR(9, 9, 90, 188, 6) + R(9, 9, 90, 188, 6, '#70767b', OUT) + R(16, 16, 76, 174, 5, '#9aa1a6', THIN) + P('M54 26C68 26 74 36 73 48C72 60 66 64 66 68C82 72 84 84 82 104L76 172C76 180 68 184 54 184C40 184 32 180 32 172L26 104C24 84 26 72 42 68C42 64 36 60 35 48C34 36 40 26 54 26Z', '#b9bfc3', THIN) + E(54, 48, 13, 15, '#cfd4d7', THIN) + L('M48 46h3M57 46h3M50 55h8', '#5d6368', 2) + L('M34 92L74 112M74 92L34 112', '#7b8287', 7) + L('M54 118V170', '#7b8287', 5) + L('M44 126h20', '#7b8287', 5));
add('coffin', 'Coffin', 'dungeon', 1, 2.1, () => {
  const d = 'M34 8H62L88 56L70 200H26L8 56Z';
  return drop(d) + P(d, '#4a2f1a', OUT) + P('M37 16H59L79 57L63 192H33L17 57Z', '#6d4727', THIN) + L('M48 18V190M30 26L25 184M66 26L71 184', INK, 1.3, op(0.4)) + L('M48 46V112M34 66H62', '#c4932a', 7) + L('M48 46V112M34 66H62', '#f0cf74', 2.4) + [[24, 56], [72, 56], [31, 180], [65, 180]].map(([x, y]) => E(x, y, 3, 3, '#c9ced1', ` stroke="${INK}" stroke-width="1"`)).join('');
});
add('statue', 'Statue', 'dungeon', 1.2, 1.2, () => {
  const cloak = 'M36 58C36 40 46 36 58 36C70 36 80 40 80 58C82 76 76 92 58 94C40 92 34 76 36 58Z';
  return dropE(58, 57, 50, 50) + E(58, 57, 50, 50, '#6b7176', OUT) + E(58, 57, 43, 43, '#878d91', THIN) + drop(cloak, 5, 6) + P(cloak, '#a0a7ab', OUT) + L('M48 58L45 86M58 60V91M68 58L71 86', '#6b7176', 2) + P('M28 40C30 32 46 30 58 30C70 30 86 32 88 40C89 50 78 52 58 52C38 52 27 50 28 40Z', '#b4babe', OUT) + sword(88, 26, 46, -82) + E(28, 34, 15, 15, '#9aa1a6', OUT) + E(28, 34, 9, 9, '#c6cccf', THIN) + E(28, 34, 3, 3, '#6b7176') + E(88, 40, 6, 6, '#c6cccf', THIN) + E(58, 40, 12, 13, '#c6cccf', OUT) + L('M58 28V52', '#6b7176', 5) + L('M58 29V51', '#dfe3e5', 2.2);
});
add('pillar', 'Pillar', 'dungeon', 1, 1, () => dropE(48, 47, 41, 41) + E(48, 47, 41, 41, '#6b7176', OUT) + times(12, (i) => at(48, 47, E(35, 0, 5, 7, '#8b9196', ` stroke="${INK}" stroke-width="1.2" stroke-opacity=".6"`), i * 30)) + E(48, 47, 29, 29, '#9aa1a6', OUT) + E(45, 44, 20, 20, '#b4babe') + L('M58 36l-6 12l5 10', INK, 1.4, op(0.45)));
add('pillar-square', 'Square pillar', 'dungeon', 1, 1, () => dropR(9, 9, 78, 78, 3) + R(9, 9, 78, 78, 3, '#6b7176', OUT) + R(18, 18, 60, 60, 2, '#8b9196', THIN) + R(26, 26, 44, 44, 2, '#a5acb0', THIN) + R(29, 29, 26, 14, 2, '#bec5c8', op(0.8)) + L('M60 30l-7 13l9 12', INK, 1.4, op(0.45)));
add('pillar-broken', 'Broken pillar', 'dungeon', 2, 1, () => E(42 + 5, 48 + 7, 36, 36, '#000', op(0.28)) + E(42, 48, 36, 36, '#6b7176', OUT) + P(stoneShape(42, 48, 27, 27, 11, 0.14), '#a5acb0', THIN) + at(130, 52, R(-40 + 5, -23 + 7, 80, 46, 4, '#000', op(0.28)) + R(-40, -23, 80, 46, 4, '#8b9196', OUT) + R(-40, -19, 80, 12, 0, '#b4babe', op(0.7)) + L('M-38 -4H38M-38 9H38', '#6b7176', 2.4) + P('M34 -23l10 9l-6 9l8 12l-7 16h-7Z', '#a5acb0', THIN), 10) + stone(84, 84, 8, 7) + stone(90, 18, 7, 6));
add('stairs-down', 'Stairs down', 'dungeon', 2, 2, () => R(6, 6, 188, 188, 2, '#6b7176', OUT) + times(8, (i) => R(14, 14 + i * 21.6, 172, 21, 0, `#${[158, 142, 126, 110, 92, 74, 54, 34].map((v) => v.toString(16).padStart(2, '0'))[i].repeat(3)}`, ` stroke="${INK}" stroke-width="1.6"`) + R(14, 14 + i * 21.6, 172, 5, 0, '#fff', op(0.16 - i * 0.018))));
add('stairs-up', 'Stairs up', 'dungeon', 2, 2, () => dropR(6, 6, 188, 186, 2) + R(6, 6, 188, 188, 2, '#6b7176', OUT) + times(8, (i) => R(10, 172 - i * 23.1, 180, 22.4, 1, GREY[i % 4], ` stroke="${INK}" stroke-width="1.8"`) + R(12, 173.500 - i * 23.1, 176, 6, 1, '#fff', op(0.2)) + R(12, 188 - i * 23.1, 176, 5, 0, '#000', op(0.22))) + L('M60 178l8 -10l-4 -8M140 88l-9 8l3 8', INK, 1.5, op(0.5)));
add('stairs-spiral', 'Spiral stairs', 'dungeon', 2, 2, () => E(100, 100, 94, 94, '#4f555a', OUT) + times(14, (i) => {
  const t0 = (i / 14) * TAU;
  const t1 = ((i + 1) / 14) * TAU;
  const v = Math.round(168 - i * 9.5).toString(16).padStart(2, '0');
  return P(`M100 100L${r1(100 + Math.cos(t0) * 88)} ${r1(100 + Math.sin(t0) * 88)}A88 88 0 0 1 ${r1(100 + Math.cos(t1) * 88)} ${r1(100 + Math.sin(t1) * 88)}Z`, `#${v.repeat(3)}`, ` stroke="${INK}" stroke-width="1.8"`);
}) + E(100, 100, 17, 17, '#8b9196', OUT) + E(97, 97, 9, 9, '#b4babe'));
add('ladder', 'Ladder', 'dungeon', 0.7, 2, () => `<g opacity=".28" transform="translate(5 7)">${R(12, 6, 9, 184, 3, '#000')}${R(47, 6, 9, 184, 3, '#000')}</g>` + times(9, (i) => R(14, 16 + i * 20, 40, 7, 2, W.h, THIN)) + R(12, 6, 9, 184, 3, W.m, OUT) + R(47, 6, 9, 184, 3, W.m, OUT));
add('trapdoor', 'Trapdoor', 'dungeon', 1, 1, () => R(6, 6, 88, 88, 4, '#4f555a', OUT) + planksV(13, 13, 74, 74, 5) + R(13, 26, 74, 8, 0, '#4a5157', THIN) + R(13, 66, 74, 8, 0, '#4a5157', THIN) + [22, 50, 78].map((x) => E(x, 30, 1.9, 1.9, '#c9ced1') + E(x, 70, 1.9, 1.9, '#c9ced1')).join('') + E(50, 50, 8, 8, 'none', ` stroke="${INK}" stroke-width="6"`) + E(50, 50, 8, 8, 'none', ' stroke="#9aa3a9" stroke-width="3"'));
add('pit', 'Pit', 'dungeon', 2, 2, () => P(blob(100, 100, 92, 90, 12, 0.07), '#5f5647', OUT) + P(blob(100, 101, 80, 78, 12, 0.07), '#3a332a', THIN) + P(blob(101, 104, 68, 65, 12, 0.06), '#1f1b16') + P(blob(102, 108, 52, 48, 11, 0.06), '#0c0a08') + times(9, (i) => {
  const t = (i / 9) * TAU + 0.3;
  return stone(100 + Math.cos(t) * 86, 100 + Math.sin(t) * 84, between(6, 11), between(5, 9), ['#6e6453', '#8d8270', '#a89c88']);
}));
add('pit-spikes', 'Pit with spikes', 'dungeon', 2, 2, () => R(6, 6, 188, 188, 3, '#5f5647', OUT) + R(16, 16, 168, 168, 2, '#1d1813', THIN) + R(16, 16, 168, 26, 0, '#000', op(0.4)) + times(16, (i) => {
  const x = 42 + (i % 4) * 39;
  const y = 54 + Math.floor(i / 4) * 38;
  return P(`M${x - 10} ${y + 10}L${x} ${y - 20}L${x + 10} ${y + 10}Q${x} ${y + 15} ${x - 10} ${y + 10}Z`, '#aeb7bd', THIN) + P(`M${x} ${y - 20}L${x + 10} ${y + 10}Q${x + 5} ${y + 13} ${x} ${y + 13}Z`, '#737c83');
}));
add('grate', 'Iron grate', 'dungeon', 1, 1, () => R(6, 6, 88, 88, 3, '#5d6368', OUT) + R(14, 14, 72, 72, 1, '#0f1113', THIN) + times(5, (i) => R(20 + i * 13.500, 12, 7, 76, 2, '#7f888f', THIN)) + times(2, (i) => R(12, 32 + i * 29, 76, 7, 2, '#97a0a7', THIN)));
add('door', 'Door', 'dungeon', 1, 0.3, () => dropR(3, 6, 94, 17, 2) + planks(3, 6, 94, 17, 2) + R(14, 5, 6, 19, 1, '#4a5157', THIN) + R(80, 5, 6, 19, 1, '#4a5157', THIN) + E(68, 14.500, 3, 3, '#d9b34a', ` stroke="${INK}" stroke-width="1"`));
add('door-double', 'Double door', 'dungeon', 2, 0.3, () => dropR(3, 6, 194, 17, 2) + planks(3, 6, 96, 17, 2) + planks(101, 6, 96, 17, 2) + [14, 80, 114, 180].map((x) => R(x, 5, 6, 19, 1, '#4a5157', THIN)).join('') + E(93, 14.500, 3, 3, '#d9b34a', ` stroke="${INK}" stroke-width="1"`) + E(107, 14.500, 3, 3, '#d9b34a', ` stroke="${INK}" stroke-width="1"`));
add('portcullis', 'Portcullis', 'dungeon', 2, 0.3, () => dropR(3, 10, 194, 9, 2) + R(3, 10, 194, 9, 2, '#5d666d', OUT) + times(10, (i) => E(13 + i * 19.3, 14.500, 6.500, 6.500, '#7f888f', THIN) + E(12 + i * 19.3, 13, 2.500, 2.500, '#b5bdc3')));
add('rubble', 'Rubble', 'dungeon', 1.7, 1.6, () => times(24, () => stone(between(24, 146), between(24, 136), between(4, 9), between(4, 8))) + stone(56, 56, 24, 21) + stone(108, 62, 21, 19) + stone(76, 104, 27, 22) + stone(124, 112, 17, 15) + stone(34, 100, 13, 12));
add('cage', 'Cage', 'dungeon', 1.2, 1.2, () => dropR(8, 8, 102, 102, 4) + planks(8, 8, 102, 102, 6, ['#4d3a28', '#5f4932']) + times(6, (i) => R(15 + i * 16.6, 8, 5, 102, 2, '#8a939a', THIN)) + R(8, 54, 102, 6, 2, '#8a939a', THIN) + R(8, 8, 102, 102, 4, 'none', ` stroke="${INK}" stroke-width="9"`) + R(8, 8, 102, 102, 4, 'none', ' stroke="#737c83" stroke-width="5"') + R(50, 100, 18, 17, 3, '#c4932a', OUT) + E(59, 107, 2.500, 2.500, INK));
add('throne', 'Throne', 'dungeon', 1.3, 1.3, () => dropR(14, 12, 100, 100, 6) + R(14, 12, 100, 100, 6, '#6b5320', OUT) + R(20, 34, 88, 74, 4, '#c4932a', THIN) + R(35, 36, 58, 64, 5, '#7c1f26', OUT) + R(40, 41, 34, 26, 5, '#a43a40', op(0.8)) + R(18, 36, 15, 70, 5, '#e0b34a', OUT) + R(95, 36, 15, 70, 5, '#e0b34a', OUT) + R(12, 8, 104, 26, 6, '#d9a53a', OUT) + R(18, 12, 92, 8, 3, '#f6dc8c', op(0.8)) + E(64, 21, 6.500, 6.500, '#c23a4a', THIN) + E(38, 21, 4, 4, '#4fb3d9', THIN) + E(90, 21, 4, 4, '#4fb3d9', THIN));
add('fountain', 'Fountain', 'dungeon', 3, 3, () => dropE(147, 145, 132, 132) + E(147, 145, 132, 132, '#5d6368', OUT) + blocks(147, 145, 131, 106, 24, GREY) + E(147, 145, 106, 106, '#2f6d92', OUT) + E(147, 145, 88, 88, '#3f86ab') + [98, 78, 60].map((r) => E(147, 145, r, r, 'none', ' stroke="#bfe3f0" stroke-width="2.4" opacity=".45"')).join('') + times(10, (i) => coin(147 + Math.cos(i * 2.2) * (62 + (i % 3) * 14), 145 + Math.sin(i * 2.2) * (62 + (i % 3) * 14), 4)) + E(147, 145, 40, 40, '#7d8388', OUT) + E(147, 145, 31, 31, '#4f97ba', THIN) + E(147, 145, 14, 14, '#9aa1a6', OUT) + times(8, (i) => at(147, 145, L('M15 0Q26 -5 34 2', '#e6f6fb', 3, op(0.9)), i * 45)) + E(147, 145, 6, 6, '#e6f6fb'));
add('brazier', 'Brazier', 'dungeon', 0.9, 0.9, () => glow(44, 44, 43, '#ff9a3a') + times(3, (i) => at(44, 44, R(24, -3.5, 14, 7, 2, '#3c4247', THIN), i * 120 + 30)) + dropE(44, 44, 27, 27) + E(44, 44, 27, 27, '#3c4247', OUT) + E(44, 44, 21, 21, '#1d1511', THIN) + flames(44, 43, 17));
add('lever', 'Lever', 'dungeon', 0.6, 0.6, () => dropR(12, 10, 34, 38, 4) + R(12, 10, 34, 38, 4, '#6b7176', OUT) + R(24, 16, 10, 26, 3, '#14181a', THIN) + L('M29 32L40 14', INK, 9) + L('M29 32L40 14', '#8a939a', 5) + E(41, 13, 6.500, 6.500, '#b23a30', THIN));
add('skulls', 'Pile of skulls', 'dungeon', 1.2, 1.1, () => drop(blob(58, 58, 46, 38, 9, 0.1)) + [[34, 38, 1.05, -18], [82, 40, 1.05, 16], [58, 32, 1.1, 4], [30, 70, 1.1, -30], [88, 70, 1.1, 24], [58, 62, 1.25, -4], [46, 88, 1, 10], [74, 88, 1, -12]].map((a) => skull(...a)).join(''));
add('crack', 'Crack in the ground', 'dungeon', 3, 1, () => {
  const d = 'M6 52L40 40L66 50L104 30L140 44L176 34L214 52L252 42L294 54L254 62L218 72L180 56L144 68L106 54L70 70L38 60Z';
  return P(d, '#5c5346', ` stroke="#5c5346" stroke-width="11" stroke-linejoin="round"`) + P(d, '#0f0c09', ` stroke="${INK}" stroke-width="2"`) + L('M104 30L98 12M176 34L184 14M218 72L228 90M70 70L62 88', '#2c251c', 4);
});
add('bear-trap', 'Bear trap', 'dungeon', 0.8, 0.8, () => dropE(38, 38, 28, 28) + E(38, 38, 28, 28, 'none', ` stroke="${INK}" stroke-width="11"`) + E(38, 38, 28, 28, 'none', ' stroke="#8a939a" stroke-width="6"') + times(16, (i) => at(38, 38, P('M27 -4L15 0L27 4Z', '#c9d0d4', ` stroke="${INK}" stroke-width="1.2"`), i * 22.5 + 11)) + E(38, 38, 8, 8, '#6b7278', THIN) + L('M66 38h9', INK, 7) + L('M66 38h9', '#8a939a', 4));

/* ======================================================== magic and danger */
const runes = ['M-5 6V-6L5 6V-6', 'M0 -7V7M0 -3L5 -7M0 1L5 -3', 'M-5 -6L5 6M5 -6L-5 6', 'M-4 7V-7L4 -2L-4 2', 'M0 -7L5 0L0 7L-5 0Z', 'M-5 -6H5L-5 6H5', 'M0 7V-7M-5 -2L0 -7L5 -2', 'M-4 -7V7M4 -7V7M-4 0H4'];
const circle = (c, glowC) => E(150, 150, 146, 146, glowC, op(0.1)) + E(150, 150, 130, 130, glowC, op(0.12)) + [138, 112].map((r) => E(150, 150, r, r, 'none', ` stroke="${c}" stroke-width="3.6"`)).join('') + E(150, 150, 60, 60, 'none', ` stroke="${c}" stroke-width="2.6"`) + L(poly(Array.from({ length: 5 }, (_, i) => [150 + Math.cos(i * 2 * (TAU / 5) - Math.PI / 2) * 111, 150 + Math.sin(i * 2 * (TAU / 5) - Math.PI / 2) * 111])), c, 3.2) + times(16, (i) => at(150 + Math.cos((i / 16) * TAU) * 125, 150 + Math.sin((i / 16) * TAU) * 125, L(runes[i % 8], c, 2.4), (i / 16) * 360 + 90)) + times(5, (i) => at(150 + Math.cos((i / 5) * TAU - Math.PI / 2) * 84, 150 + Math.sin((i / 5) * TAU - Math.PI / 2) * 84, L(runes[(i * 3) % 8], c, 3), i * 72)) + E(150, 150, 24, 24, glowC, op(0.35)) + E(150, 150, 24, 24, 'none', ` stroke="${c}" stroke-width="2.6"`);
add('circle-blue', 'Magic circle', 'danger', 3, 3, () => circle('#9fe0ff', '#4fb3ff'));
add('circle-red', 'Summoning circle', 'danger', 3, 3, () => circle('#ff8d7a', '#ff3a2a'));
const swirl = (c) => E(100, 100, 96, 96, c[0], op(0.16)) + P(blob(100, 100, 82, 82, 14, 0.05), c[1], ` stroke="${c[3]}" stroke-width="4"`) + E(100, 100, 62, 62, c[2]) + times(4, (i) => at(100, 100, L('M0 0C24 -8 46 8 44 34C42 58 14 74 -14 70', c[3], 7, op(0.75)) + L('M0 0C16 -14 48 -10 60 18', '#fff', 3, op(0.5)), i * 90)) + E(100, 100, 17, 17, '#fff', op(0.85)) + E(100, 100, 28, 28, '#fff', op(0.25));
add('portal', 'Portal', 'danger', 2, 2, () => swirl(['#8a5cff', '#2a1660', '#4a2a9c', '#b48cff']));
add('portal-green', 'Fey portal', 'danger', 2, 2, () => swirl(['#4fe0a0', '#0f3d2c', '#1d6e4c', '#8cf0c0']));
add('fire', 'Fire', 'danger', 1, 1, () => glow(50, 50, 49, '#ff8a2a') + flames(50, 50, 38) + flames(28, 66, 13) + flames(74, 34, 14));
add('fire-big', 'Big fire', 'danger', 3, 3, () => glow(150, 150, 148, '#ff8a2a') + flames(150, 150, 110) + times(9, (i) => flames(150 + Math.cos(i * 0.7) * 86, 150 + Math.sin(i * 0.7) * 86, between(22, 36))));
add('lava', 'Lava', 'danger', 4, 3, () => {
  const d = blob(200, 150, 182, 130, 14, 0.09);
  return E(200, 150, 196, 146, '#ff6a2a', op(0.14)) + P(d, '#3a1a12', ` stroke="#1f0f0a" stroke-width="10" stroke-linejoin="round"`) + P(d, '#b5300f') + P(blob(200, 150, 158, 106, 14, 0.1), '#e8621a') + P(blob(194, 144, 104, 62, 12, 0.14), '#fba52e') + P(blob(184, 138, 48, 25, 10, 0.16), '#ffe27a') + times(9, () => P(stoneShape(between(70, 330), between(60, 240), between(11, 24), between(7, 15), 7, 0.2), '#4a2217', ` stroke="#250f0a" stroke-width="2"`)) + times(6, () => E(between(90, 310), between(80, 220), between(4, 8), between(4, 8), '#fff0a8', op(0.8)));
});
add('slime', 'Slime puddle', 'danger', 1.7, 1.4, () => {
  const d = blob(84, 70, 70, 54, 12, 0.18);
  return P(d, '#3d6b1c', ` stroke="#23400f" stroke-width="2.6" opacity=".92"`) + P(blob(82, 67, 52, 38, 11, 0.16), '#6aa52a', op(0.95)) + P(blob(76, 60, 26, 15, 9, 0.15), '#a6da52', op(0.85)) + [[52, 84, 6], [112, 60, 7], [96, 90, 5], [66, 48, 4]].map(([x, y, r]) => E(x, y, r, r, '#cdf08a', ' stroke="#3d6b1c" stroke-width="1.4"')).join('');
});
add('blood', 'Blood', 'danger', 1.4, 1.3, () => P(blob(68, 64, 42, 36, 13, 0.24), '#6d1015', op(0.93)) + P(blob(64, 60, 26, 21, 10, 0.2), '#8c1a1f', op(0.9)) + times(13, () => E(between(10, 130), between(10, 120), between(2, 6), between(2, 5), '#6d1015', op(0.9))));
add('web', 'Spider web', 'danger', 2, 2, () => {
  const n = 11;
  const a = Array.from({ length: n }, (_, i) => [(i / n) * TAU + between(-0.12, 0.12), between(80, 97)]);
  const q = (i, k) => [100 + Math.cos(a[i % n][0]) * a[i % n][1] * k, 100 + Math.sin(a[i % n][0]) * a[i % n][1] * k];
  return L(a.map((x, i) => `M100 100L${r1(q(i, 1)[0])} ${r1(q(i, 1)[1])}`).join(''), '#eef2f4', 2.2, op(0.85)) + [0.2, 0.36, 0.53, 0.7, 0.87].map((k) => L(a.map((x, i) => {
    const s = q(i, k);
    const e = q(i + 1, k);
    const m = [(s[0] + e[0]) / 2 + (100 - (s[0] + e[0]) / 2) * 0.17, (s[1] + e[1]) / 2 + (100 - (s[1] + e[1]) / 2) * 0.17];
    return `M${r1(s[0])} ${r1(s[1])}Q${r1(m[0])} ${r1(m[1])} ${r1(e[0])} ${r1(e[1])}`;
  }).join(''), '#eef2f4', 1.9, op(0.75))).join('');
});
const puffs = (a, b) => times(15, (i) => soft(200 + Math.cos(i * 2.4) * (12 + i * 8), 200 + Math.sin(i * 2.4) * (12 + i * 8), between(68, 84), i % 3 ? a : b, 0.62, 0.6));
add('smoke', 'Smoke or fog', 'danger', 4, 4, () => puffs('#c4ccd1', '#eef2f4'));
add('smoke-dark', 'Dark cloud', 'danger', 4, 4, () => puffs('#1d182c', '#0d0a16'));
add('ice', 'Ice', 'danger', 2, 2, () => P(stoneShape(100, 100, 92, 90, 13, 0.09), '#8cc6de', ` stroke="#d9f1fa" stroke-width="4" stroke-linejoin="round" opacity=".88"`) + P(stoneShape(96, 94, 66, 62, 11, 0.12), '#b6e0f0', op(0.8)) + L('M46 70L86 96L78 140M86 96L132 80L156 104M132 80L126 46', '#f4fcff', 3, op(0.9)) + L('M60 128L92 156M140 134L118 160', '#f4fcff', 2.4, op(0.7)));
add('thorns', 'Thorns', 'danger', 2, 2, () => {
  const v = times(7, (i) => {
    const t = i * 0.9;
    return `M${r1(100 + Math.cos(t) * 88)} ${r1(100 + Math.sin(t) * 88)}Q${r1(100 + Math.cos(t + 1) * 92)} ${r1(100 + Math.sin(t + 1) * 60)} ${r1(100 + Math.cos(t + 2.4) * 34)} ${r1(100 + Math.sin(t + 2.4) * 40)}T${r1(100 + Math.cos(t + 3.6) * 86)} ${r1(100 + Math.sin(t + 3.6) * 86)}`;
  });
  return L(v, '#000', 9, ' opacity=".25" transform="translate(4 6)"') + L(v, INK, 9.500) + L(v, '#4c6b2c', 5.500) + times(40, () => {
    const t = rnd() * TAU;
    const r = between(20, 86);
    return at(100 + Math.cos(t) * r, 100 + Math.sin(t) * r, P('M-3.500 0L0 -13L3.500 0Z', '#8a6b3c', ` stroke="${INK}" stroke-width="1.2"`), rnd() * 360);
  });
});
add('crystal-ball', 'Crystal ball', 'danger', 0.7, 0.7, () => glow(34, 34, 33, '#9f7bff') + dropE(34, 34, 21, 21) + E(34, 34, 23, 23, '#8f6b35', OUT) + E(34, 34, 18.500, 18.500, '#5a49b0', THIN) + P(blob(32, 32, 11, 9, 8, 0.2), '#a99bf0') + E(28, 27, 4.500, 3.500, '#fff', op(0.9)));

module.exports = { groups: { nature: 'Nature', camp: 'Outdoors', room: 'Furniture', store: 'Loot and storage', dungeon: 'Dungeon', danger: 'Magic and danger' }, art };
