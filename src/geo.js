/* ===================================================================
   geo.js — grids (squares, hexes, diamonds), walls and doors, light and
   sight, measuring, and files from map makers. No DOM, tested in Node.
   =================================================================== */
const Geo = (() => {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('./core.js');
  const S3 = Math.sqrt(3);
  const GRID_TYPES = [['sq', 'Squares'], ['hexr', 'Hexes, flat rows'], ['hexc', 'Hexes, straight columns'], ['iso', 'Diamonds (isometric)']];
  const DIAG_RULES = [['5', 'Every square 5 ft'], ['5-10', '5-10-5'], ['euc', 'Straight line'], ['man', 'No diagonals']];
  const KINDS = { w: 'Wall', d: 'Door', l: 'Locked door', s: 'Secret door', g: 'Window', c: 'Curtain', x: 'One-way wall' };

  /* ------------------------------------------------------- the grid */
  function make(grid) {
    const g = Math.max(1, Number(grid && grid.size) || 70);
    const ox = Number(grid && grid.ox) || 0;
    const oy = Number(grid && grid.oy) || 0;
    const type = grid && ['hexr', 'hexc', 'iso'].includes(grid.type) ? grid.type : 'sq';
    const o = { type, size: g, ox, oy, grid: { size: g, ox, oy } };
    const odd = (n) => ((n % 2) + 2) % 2;
    if (type === 'sq') {
      o.center = (c, r) => [ox + (c + 0.5) * g, oy + (r + 0.5) * g];
      o.at = (x, y) => [Math.floor((x - ox) / g), Math.floor((y - oy) / g)];
      o.poly = (c, r) => [[ox + c * g, oy + r * g], [ox + (c + 1) * g, oy + r * g], [ox + (c + 1) * g, oy + (r + 1) * g], [ox + c * g, oy + (r + 1) * g]];
    } else if (type === 'hexr') {
      // points up; every other row moved half a hex to the right. g is the width across the flats.
      const R = g / S3; // center to point
      const step = 1.5 * R;
      o.center = (c, r) => [ox + (c + 0.5 + odd(r) / 2) * g, oy + R + r * step];
      o.poly = (c, r) => {
        const [x, y] = o.center(c, r);
        return [[x, y - R], [x + g / 2, y - R / 2], [x + g / 2, y + R / 2], [x, y + R], [x - g / 2, y + R / 2], [x - g / 2, y - R / 2]];
      };
      o.at = (x, y) => nearest(o, Math.floor((x - ox) / g), Math.floor((y - oy) / step), x, y);
    } else if (type === 'hexc') {
      const R = g / S3;
      const step = 1.5 * R;
      o.center = (c, r) => [ox + R + c * step, oy + (r + 0.5 + odd(c) / 2) * g];
      o.poly = (c, r) => {
        const [x, y] = o.center(c, r);
        return [[x + R, y], [x + R / 2, y + g / 2], [x - R / 2, y + g / 2], [x - R, y], [x - R / 2, y - g / 2], [x + R / 2, y - g / 2]];
      };
      o.at = (x, y) => nearest(o, Math.floor((x - ox) / step), Math.floor((y - oy) / g), x, y);
    } else {
      // diamonds twice as wide as tall: g across, g/2 high
      o.center = (c, r) => [ox + ((c - r) * g) / 2, oy + ((c + r + 1) * g) / 4];
      o.poly = (c, r) => {
        const [x, y] = o.center(c, r);
        return [[x, y - g / 4], [x + g / 2, y], [x, y + g / 4], [x - g / 2, y]];
      };
      o.at = (x, y) => {
        const a = (x - ox) / (g / 2);
        const b = (y - oy) / (g / 4) - 1;
        return [Math.round((a + b) / 2) + 0, Math.round((b - a) / 2) + 0];
      };
    }
    // the square a token of s cells is drawn in: top left corner
    o.box = (c, r, s) => {
      if (type === 'sq') return [ox + c * g, oy + r * g];
      if (type === 'iso') {
        const k = (Math.max(1, s || 1) - 1) / 2;
        const [x, y] = o.center(c + k, r + k);
        return [x - ((s || 1) * g) / 2, y - ((s || 1) * g) / 2];
      }
      const [x, y] = o.center(c, r);
      return [x - g / 2, y - g / 2];
    };
    // the cell a token belongs to when its square is dropped with its top left corner here
    o.drop = (x, y, s) => {
      if (type === 'sq') return [Math.round((x - ox) / g) + 0, Math.round((y - oy) / g) + 0];
      if (type === 'iso') {
        const k = (Math.max(1, s || 1) - 1) / 2;
        const [c, r] = o.at(x + ((s || 1) * g) / 2, y + ((s || 1) * g) / 2);
        return [Math.round(c - k) + 0, Math.round(r - k) + 0];
      }
      return o.at(x + g / 2, y + g / 2);
    };
    // the cells a token stands on
    o.cells = (t) => {
      const s = Math.max(1, Math.round(Number(t.size) || 1));
      if (type === 'sq' || type === 'iso' || s === 1) return C.tokenCells(t);
      const [bx, by] = o.box(t.c || 0, t.r || 0, s);
      const cx = bx + (s * g) / 2;
      const cy = by + (s * g) / 2;
      const out = [];
      for (let c = (t.c || 0) - 2; c <= (t.c || 0) + s + 1; c++) {
        for (let r = (t.r || 0) - 2; r <= (t.r || 0) + s + 1; r++) {
          const [x, y] = o.center(c, r);
          if (Math.hypot(x - cx, y - cy) <= (s * g) / 2 - g * 0.2) out.push([c, r]);
        }
      }
      return out.length ? out : [[t.c || 0, t.r || 0]];
    };
    o.tokenCenter = (t) => {
      const s = Math.max(1, Number(t.size) || 1);
      const [x, y] = o.box(t.c || 0, t.r || 0, s);
      return [x + (s * g) / 2, y + (s * g) / 2];
    };
    // feet between two cells
    o.feet = (c1, r1, c2, r2, rule) => {
      if (type === 'hexr' || type === 'hexc') return 5 * hexSteps(type, c1, r1, c2, r2);
      return feet(c2 - c1, r2 - r1, rule);
    };
    // every cell whose center lies in this rectangle
    o.within = (x0, y0, x1, y1) => {
      const out = [];
      const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => o.at(x, y));
      const cs = corners.map((p) => p[0]);
      const rs = corners.map((p) => p[1]);
      for (let c = Math.min(...cs) - 1; c <= Math.max(...cs) + 1; c++) {
        for (let r = Math.min(...rs) - 1; r <= Math.max(...rs) + 1; r++) {
          const [x, y] = o.center(c, r);
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) out.push([c, r]);
          if (out.length > 60000) return out;
        }
      }
      return out;
    };
    return o;
  }
  function nearest(o, c0, r0, x, y) {
    let best = null;
    let bd = Infinity;
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        const [cx, cy] = o.center(c, r);
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bd) {
          bd = d;
          best = [c, r];
        }
      }
    }
    return best;
  }
  function hexSteps(type, c1, r1, c2, r2) {
    const ax = (c, r) => (type === 'hexr' ? [c - (r - (((r % 2) + 2) % 2)) / 2, r] : [c, r - (c - (((c % 2) + 2) % 2)) / 2]);
    const [q1, s1] = ax(c1, r1);
    const [q2, s2] = ax(c2, r2);
    const dq = q1 - q2;
    const ds = s1 - s2;
    return (Math.abs(dq) + Math.abs(ds) + Math.abs(dq + ds)) / 2;
  }
  function feet(dc, dr, rule) {
    if (rule === 'euc') return Math.round(5 * Math.hypot(dc, dr));
    if (rule === 'man') return 5 * (Math.abs(dc) + Math.abs(dr));
    return C.distanceFt(dc, dr, rule);
  }
  // 30 -> "30 ft", or in the scene's own scale ("9 m", "6 squares")
  function fmtDist(ft, grid) {
    const per = Number(grid && grid.per) > 0 ? Number(grid.per) : 5;
    const unit = (grid && grid.unit) || 'ft';
    const v = Math.round((ft / 5) * per * 10) / 10;
    return v + ' ' + String(unit).slice(0, 8);
  }
  function templateCells(t, G) {
    if (G.type === 'sq') return C.templateCells(t, G.grid);
    const L = (t.size / 5) * G.size + G.size;
    const out = [];
    const x0 = t.x - L;
    const y0 = t.y - L;
    G.within(x0, y0, t.x + L, t.y + L).forEach(([c, r]) => {
      const [cx, cy] = G.center(c, r);
      // a hex counts when its middle is in the area, or most of it is
      if (C.inTemplate(t, cx, cy, G.size)) return out.push([c, r]);
      const pts = G.poly(c, r).map(([x, y]) => [cx + (x - cx) * 0.6, cy + (y - cy) * 0.6]);
      if (pts.filter(([x, y]) => C.inTemplate(t, x, y, G.size)).length > pts.length / 2) out.push([c, r]);
    });
    return out;
  }

  /* --------------------------------------------------- walls, doors */
  // on the scene: [x1, y1, x2, y2] or [x1, y1, x2, y2, kind]; open doors are named in scene.open
  const doorKey = (w) => w.slice(0, 4).join('_');
  const isDoor = (k) => k === 'd' || k === 'l' || k === 's' || k === 'c';
  function walls(scene) {
    const raw = scene && Array.isArray(scene.walls) ? scene.walls : [];
    const open = (scene && scene.open) || {};
    const out = [];
    raw.forEach((w, i) => {
      if (!Array.isArray(w) || w.length < 4 || !w.slice(0, 4).every((v) => Number.isFinite(Number(v)))) return;
      const k = KINDS[w[4]] ? w[4] : 'w';
      const n = w.slice(0, 4).map(Number);
      n.k = k;
      n.i = i;
      n.key = doorKey(w);
      n.open = isDoor(k) && !!open[n.key];
      out.push(n);
    });
    return out;
  }
  const stopsSight = (w) => !(w.k === 'g' || w.open);
  const stopsMove = (w) => !(w.k === 'c' || w.open);
  // the side of a one-way wall you can't see (or walk) through from
  const faces = (w, x, y) => (w[2] - w[0]) * (y - w[1]) - (w[3] - w[1]) * (x - w[0]) > 0;
  const seenFrom = (list, x, y) => (list.some((w) => w.k === 'x') ? list.filter((w) => w.k !== 'x' || faces(w, x, y)) : list);
  function cross(a, b, c, d) {
    const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = o(c, d, a);
    const d2 = o(c, d, b);
    const d3 = o(a, b, c);
    const d4 = o(a, b, d);
    return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 >= -1e-9 && d4 <= 1e-9) || (d3 <= 1e-9 && d4 >= -1e-9));
  }
  // may a token's middle go straight from a to b?
  const pathClear = (a, b, list) => !list.some((w) => stopsMove(w) && (w.k !== 'x' || faces(w, a[0], a[1])) && cross(a, b, [w[0], w[1]], [w[2], w[3]]));
  function nearSegment(w, x, y) {
    const L = (w[2] - w[0]) ** 2 + (w[3] - w[1]) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - w[0]) * (w[2] - w[0]) + (y - w[1]) * (w[3] - w[1])) / L));
    return Math.hypot(x - (w[0] + t * (w[2] - w[0])), y - (w[1] + t * (w[3] - w[1])));
  }

  /* -------------------------------------------------- light and sight */
  const inArc = (x, y, cx, cy, facing, arc) => {
    if (!(arc > 0 && arc < 360)) return true;
    let d = (Math.atan2(y - cy, x - cx) * 180) / Math.PI - facing;
    d = ((d % 360) + 540) % 360 - 180;
    return Math.abs(d) <= arc / 2 + 1e-6;
  };
  // The walls that decide what can be seen from (x, y) within rad pixels. The list stays the same object while the walls do
  const blockers = new WeakMap(); // walls() -> only those that stop sight
  function nearWalls(list, x, y, rad) {
    let l = blockers.get(list);
    if (!l) blockers.set(list, (l = list.filter(stopsSight)));
    return C.wallsNear(x, y, rad, seenFrom(l, x, y));
  }
  // A door that opens at the other end of the map changes nothing here: what was worked out with the same walls near by stays right
  const sameWalls = (a, b) => a.length === b.length && a.every((w, i) => w[0] === b[i][0] && w[1] === b[i][1] && w[2] === b[i][2] && w[3] === b[i][3]);
  const sightRadius = (tok, G, ft) => (ft / 5) * G.size + (Math.max(1, Number(tok.size) || 1) * G.size) / 2;
  // A token's (or light's) eyes: { sees(c, r), cells() -> ["c,r", ...], near }. o: { ft, rule, arc, facing }
  function eye(tok, G, list, o) {
    const ft = Math.max(0, Number(o.ft) || 0);
    const [cx, cy] = G.tokenCenter(tok);
    const own = new Set(G.cells(tok).map((p) => p.join(',')));
    const square = G.type === 'sq' && o.rule !== 'euc' && o.rule !== 'man';
    const t = square ? Object.assign({}, tok, { vision: ft }) : tok;
    const rad = square ? C.visionRadiusPx(t, G.grid, ft) : sightRadius(tok, G, ft);
    const near = nearWalls(list, cx, cy, rad);
    let sees;
    let every; // calls fn(c, r) for every cell that can be in reach
    if (square) {
      const e = C.eyesOf(t, G.grid, near, ft, rad, o.rule || '5');
      sees = e.sees;
      every = (fn) => {
        for (let c = e.c - e.max; c <= e.c + e.max; c++) for (let r = e.r - e.max; r <= e.r + e.max; r++) fn(c, r);
      };
    } else {
      const poly = near.length ? C.visibilityPolygon(cx, cy, rad, near) : null;
      const from = G.cells(tok);
      sees = (c, r) => {
        if (!from.some(([a, b]) => G.feet(a, b, c, r, o.rule) <= ft)) return false;
        if (!poly) return true;
        const [x, y] = G.center(c, r);
        return C.inPolygon(poly, x, y);
      };
      every = (fn) => G.within(cx - rad, cy - rad, cx + rad, cy + rad).forEach(([c, r]) => fn(c, r));
    }
    const arc = o.arc > 0 && o.arc < 360 ? o.arc : 0;
    const facing = Number(o.facing) || 0;
    const ok = (c, r) => sees(c, r) && (!arc || inArc(...G.center(c, r), cx, cy, facing, arc));
    return {
      near,
      sees: (c, r, k) => ok(c, r) || own.has(k || c + ',' + r),
      cells() {
        const out = [];
        every((c, r) => ok(c, r) && out.push(c + ',' + r));
        if (own.size === 1 && out.length) {
          const [k] = own;
          if (!out.includes(k)) out.push(k);
        } else {
          const has = new Set(out);
          own.forEach((k) => !has.has(k) && out.push(k));
        }
        return out;
      },
    };
  }
  // the cells within ft of a token with nothing in the way: ["c,r", ...]
  const reach = (tok, G, list, o) => eye(tok, G, list, o).cells();
  // a light {x, y, b, d (feet of bright, then dim), cone, rot}: Map "c,r" -> 2 bright, 1 dim
  function lit(light, G, list, rule) {
    const out = new Map();
    const b = Math.max(0, Number(light.b) || 0);
    const d = Math.max(0, Number(light.d) || 0);
    out.near = [];
    if (!(b + d)) return out;
    const [c, r] = G.at(light.x, light.y);
    const e = eye({ c, r, size: 1 }, G, list, { ft: b + d, rule, arc: Number(light.cone) || 0, facing: Number(light.rot) || 0 });
    out.near = e.near;
    e.cells().forEach((k) => {
      const i = k.indexOf(',');
      out.set(k, G.feet(c, r, Number(k.slice(0, i)), Number(k.slice(i + 1)), rule) <= b ? 2 : 1);
    });
    return out;
  }
  // the walls near a light, to see whether what lit() said still holds
  function litNear(light, G, list, rule) {
    const b = Math.max(0, Number(light.b) || 0) + Math.max(0, Number(light.d) || 0);
    if (!b) return [];
    const [c, r] = G.at(light.x, light.y);
    return eyeNear({ c, r, size: 1 }, G, list, b, rule);
  }
  // the walls eye() would use, without the rest
  function eyeNear(tok, G, list, ft, rule) {
    const [cx, cy] = G.tokenCenter(tok);
    const square = G.type === 'sq' && rule !== 'euc' && rule !== 'man';
    return nearWalls(list, cx, cy, square ? C.visionRadiusPx(Object.assign({}, tok, { vision: ft }), G.grid, ft) : sightRadius(tok, G, ft));
  }
  // What a set of tokens sees, together. o: { mode: 'day' | 'dim' | 'dark', ft: usual sight, rule, far: how far anyone could see,
  // lights: [Map from lit()], sight(tok, ft): cached reach(), sees(tok, ft): cached eye().sees (else it goes by sight) }.
  // Returns { "c,r": 2 clear | 1 dim | 3 darkvision only }.
  function vision(tokens, o) {
    const seen = {};
    const sees = o.sees || ((t, ft) => {
      const s = new Set(o.sight(t, ft));
      return (c, r, k) => s.has(k);
    });
    // every lit cell once, with the best light it gets. In the dark only these count far away, so only these are looked at
    let glow = null;
    const lighted = () => {
      if (glow) return glow;
      const best = new Map();
      o.lights.forEach((L) => L.forEach((v, k) => v > (best.get(k) || 0) && best.set(k, v)));
      glow = [...best].map(([k, v]) => {
        const i = k.indexOf(',');
        return [Number(k.slice(0, i)), Number(k.slice(i + 1)), k, v];
      });
      return glow;
    };
    const add = (k, v) => {
      const was = seen[k];
      if (!was || (was !== 2 && v === 2) || (was === 3 && v === 1)) seen[k] = v;
    };
    tokens.forEach((t) => {
      if (t.blind) return;
      const own = Number(t.vision) > 0 || t.vision === 0 ? Number(t.vision) : null;
      if (o.mode === 'dark') {
        const dv = Math.max(0, Number(t.dv) || 0);
        o.sight(t, 5).forEach((k) => add(k, 3)); // you always make out what's right next to you
        if (dv) o.sight(t, dv).forEach((k) => add(k, 3));
        const far = own == null ? o.far : Math.min(own, o.far);
        if (o.lights.length && far) {
          const can = sees(t, far);
          lighted().forEach(([c, r, k, v]) => seen[k] !== 2 && can(c, r, k) && add(k, v));
        }
        return;
      }
      const ft = own == null ? o.ft : own;
      o.sight(t, ft).forEach((k) => add(k, o.mode === 'dim' ? 1 : 2));
      if (o.mode === 'dim' && o.lights.length) {
        const can = sees(t, ft);
        lighted().forEach(([c, r, k, v]) => v === 2 && seen[k] !== 2 && can(c, r, k) && add(k, 2));
      }
    });
    return seen;
  }

  /* ------------------------------------------------- files, drawing */
  // Maps saved for virtual tabletops (Universal VTT: .dd2vtt, .uvtt, .df2vtt): picture, grid, walls, doors and lights
  function fromUvtt(j) {
    const res = j && j.resolution;
    if (!res || !res.map_size) throw new Error('That file isn’t a Universal VTT map.');
    const ppg = Number(res.pixels_per_grid) || 70;
    const o = res.map_origin || { x: 0, y: 0 };
    const px = (p) => [Math.round((Number(p.x) - Number(o.x || 0)) * ppg * 10) / 10, Math.round((Number(p.y) - Number(o.y || 0)) * ppg * 10) / 10];
    const list = [];
    [].concat(j.line_of_sight || [], j.objects_line_of_sight || []).forEach((line) => {
      if (!Array.isArray(line)) return;
      for (let i = 1; i < line.length; i++) {
        const w = px(line[i - 1]).concat(px(line[i]));
        if (w.every(Number.isFinite) && (w[0] !== w[2] || w[1] !== w[3])) list.push(w);
      }
    });
    (j.portals || []).forEach((p) => {
      if (!p || !Array.isArray(p.bounds) || p.bounds.length < 2) return;
      const w = px(p.bounds[0]).concat(px(p.bounds[1]));
      if (w.every(Number.isFinite)) list.push(w.concat([p.closed === false ? 'g' : 'd']));
    });
    const lights = (j.lights || []).filter((l) => l && l.position).map((l) => {
      const [x, y] = px(l.position);
      const ft = Math.max(5, Math.round((Number(l.range) || 4) * 5));
      const m = /^([0-9a-f]{6})/i.exec(String(l.color || '').replace(/^#/, '').replace(/^ff(?=[0-9a-f]{6}$)/i, ''));
      return { x, y, b: Math.round(ft / 10) * 5, d: ft - Math.round(ft / 10) * 5, color: m ? '#' + m[1] : '#ffd9a0' };
    });
    return { w: Math.round(Number(res.map_size.x) * ppg), h: Math.round(Number(res.map_size.y) * ppg), size: ppg, walls: list, lights, image: typeof j.image === 'string' ? j.image : '' };
  }
  // fewer points, the same line (Ramer-Douglas-Peucker)
  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let far = 0;
      let at = -1;
      for (let i = a + 1; i < b; i++) {
        const d = nearSegment([pts[a][0], pts[a][1], pts[b][0], pts[b][1]], pts[i][0], pts[i][1]);
        if (d > far) {
          far = d;
          at = i;
        }
      }
      if (far > tol) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      }
    }
    return pts.filter((p, i) => keep[i]);
  }
  // the grid behind a box drawn over n by n squares of a map picture
  function gridFromBox(x0, y0, x1, y1, n) {
    const size = Math.round(((Math.abs(x1 - x0) + Math.abs(y1 - y0)) / 2 / n) * 100) / 100;
    const mod = (v) => Math.round((((v % size) + size) % size) * 100) / 100;
    return { size, ox: mod(Math.min(x0, x1)), oy: mod(Math.min(y0, y1)) };
  }

  return {
    GRID_TYPES, DIAG_RULES, KINDS, make, feet, fmtDist, templateCells, walls, doorKey, isDoor, stopsSight, stopsMove, faces, seenFrom, pathClear, nearSegment, cross,
    reach, eye, eyeNear, sameWalls, nearWalls, lit, litNear, vision, inArc, fromUvtt, simplify, gridFromBox,
  };
})();
if (typeof module !== 'undefined') module.exports = Geo;
