/* ===================================================================
   layers.js — everything on the map that isn't a token: drawings, text,
   pictures, colored areas, lights, walls and doors, the fog brush, pins
   and traps; plus token extras, picking several things at once, undo,
   copy and paste, measuring and keyboard shortcuts.
   map.js calls in through Board.hooks; Board.x holds what it shares.
   =================================================================== */
const Layers = (() => {
  'use strict';
  const S = Store.S;
  const B = Board.x;
  const H = Board.hooks;
  const K = () => UI.kit;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const col = (c, d) => Board.safeColor(c) || d || '#e0a02f';
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d || 0);
  const clamp = Core.clamp;
  const r1 = (v) => Math.round(v * 10) / 10;
  const isDm = () => S.dm && !S.readOnly;

  const LAYERS = [['tok', 'Tokens', 'Tokens and things beside them'], ['map', 'Map', 'Part of the map, under the grid'], ['fore', 'Roofs', 'Over the tokens; turns see-through when someone is under it'], ['gm', 'DM only', 'Players never see it']];
  const COLORS = ['#ffffff', '#1b1a17', '#d9483a', '#e0a43a', '#ffd23e', '#7cc576', '#62c7b5', '#5fb2d9', '#8c9de8', '#b98ee0', '#e88fb8', '#8a6b4a'];
  // areas you can lay over the map: color, then the little mark repeated across it (drawn for this app)
  const PATTERNS = {
    plain: ['Plain', '#e0a02f', ''],
    acid: ['Acid', '#9ccf3a', 'M6 16a4 4 0 1 1 8 0a4 4 0 1 1-8 0M18 6a2 2 0 1 1 4 0a2 2 0 1 1-4 0'],
    bludgeoning: ['Bludgeoning', '#b7a38c', 'M5 5h8v6H5zM9 11v11'],
    cold: ['Cold', '#8fd3ff', 'M14 4v20M5 9l18 10M23 9L5 19'],
    fire: ['Fire', '#f0692e', 'M14 3c1 6 7 8 6 14a6 6 0 0 1-12 0c0-3 2-4 2-7c2 1 3 2 3 4c2-3 2-7 1-11'],
    force: ['Force', '#c58bff', 'M14 4l9 5v10l-9 5l-9-5V9z'],
    lightning: ['Lightning', '#7fb2ff', 'M16 2L7 15h6l-3 11L21 12h-6z'],
    necrotic: ['Necrotic', '#6fae7a', 'M8 12a6 6 0 1 1 12 0v4h-3v4h-6v-4H8zM11 12h1M16 12h1'],
    piercing: ['Piercing', '#cfd4d8', 'M4 24L22 6M22 6h-6M22 6v6'],
    poison: ['Poison', '#6cc24a', 'M9 9a3 3 0 1 1 6 0a3 3 0 1 1-6 0M16 19a4 4 0 1 1 8 0a4 4 0 1 1-8 0M5 20a2 2 0 1 1 4 0a2 2 0 1 1-4 0'],
    psychic: ['Psychic', '#ff86c8', 'M14 14c0-3 5-3 5 1c0 6-11 6-11-1C8 5 24 5 24 15'],
    radiant: ['Radiant', '#ffe08a', 'M14 9v10M9 14h10M7 7l3 3M21 7l-3 3M7 21l3-3M21 21l-3-3'],
    slashing: ['Slashing', '#d9dde0', 'M4 20L20 4M10 24L24 10'],
    thunder: ['Thunder', '#b3a5ff', 'M6 9a11 11 0 0 1 0 10M12 6a16 16 0 0 1 0 16M18 3a21 21 0 0 1 0 22'],
    web: ['Web', '#e8e8e8', 'M0 0L28 28M28 0L0 28M7 7q7 5 14 0M7 21q7-5 14 0M7 7q5 7 0 14M21 7q-5 7 0 14'],
    water: ['Water', '#4aa3df', 'M2 10q6-6 12 0t12 0M2 20q6-6 12 0t12 0'],
    plants: ['Plants', '#5b9b4a', 'M14 26V12M14 14c-6 0-8-4-8-8c6 0 8 4 8 8M14 18c5 0 8-3 8-7c-5 0-8 3-8 7'],
    rubble: ['Rubble', '#a08d74', 'M4 20l5-7l6 3l-2 6zM16 10l5-4l4 5l-5 3z'],
    dark: ['Darkness', '#1a1430', 'M18 5a9 9 0 1 0 5 15a10 10 0 0 1-5-15'],
    mist: ['Mist', '#c9d6de', 'M2 8h15M8 14h18M3 20h13'],
  };
  const STICKERS = [
    ['Nature', '🌳🌲🌴🌵🍄🌿🪨🌊🔥❄️🪵🌾🌹🕸️'],
    ['Furniture', '🪑🛏️🛋️🚪🪟🕯️🏮🧺📚🗄️⚱️🖼️🪞🛁'],
    ['Loot', '💰💎👑🗝️📜🧪⚗️🔮📿💍🏺🧿📦🎁'],
    ['Gear', '⚔️🗡️🛡️🏹🪓🔨⛏️🪤🧨🪜🪢⚓🧭🎒'],
    ['Places', '⛺🏰🏚️🛖⛩️🗿⛲🪦⚰️🏛️🌉🛶🐎🏕️'],
    ['Creatures', '🐺🐻🐉🕷️🦇🐀🐍🦂🐗🦅👻💀🧟🧙'],
    ['Signs', '❗❓⚠️☠️⭐❤️🎯🔒🔓⬆️➡️⬇️⬅️🚩'],
  ];
  // markers besides the drawn signs (Pics.marks()): plain colors, and two letters. Older tables also hold emoji
  const MARK_COL = ['#d63b31', '#e8862e', '#e6c229', '#4fa653', '#3b82d6', '#8a5bd0', '#17181a', '#ffffff'];
  const markHtml = (m) => {
    const u = /^[a-z0-9]{2,20}$/.test(m) ? Pics.mark(m) : null;
    return u ? `<img alt="" src="${esc(u)}">` : /^#[0-9a-f]{6}$/.test(m) ? '' : esc(/^[a-z0-9]{2,20}$/.test(m) ? m[0].toUpperCase() : m);
  };
  const glyphs = (s) => (typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map((x) => x.segment) : [...s]);

  /* ---------------------------------------------------- settings */
  const O = Object.assign({
    ly: 'tok', draw: 'free', stroke: '#d9483a', fill: '', sw: 5, op: 1, wall: 'w', wallHow: 'line', wallSnap: 1,
    b: 20, d: 20, lc: '#ffd9a0', cone: 0, fogMode: 'reveal', fogHow: 'brush', fogSize: 3, ms: 'line', msSnap: 'cell', msStick: 0, msShare: 1,
    fx: 'explode', fxc: 'fire', area: 'circle', pat: 'fire', text: 48, keys: 1, trail: 1, scale: 1,
  }, Store.LS.get('tt.layers', {}));
  const saveO = () => Store.LS.set('tt.layers', O);
  let boxOpen = false;
  let pick = new Set(); // 'o:<id>' and 't:<id>'
  let wallSel = -1;
  let draft = null; // what is being drawn right now
  let ruler = null; // { pts: [[x, y], ...], sh, n }
  let rulerT = 0;
  let poly = null; // points tapped so far
  let space = false;
  let lastPointer = null;
  let trail = null;

  const tool = () => B.tool;
  const sid = () => Board.sceneId();
  const setTool = (t) => Board.setTool(t);
  const raw = (m, id) => {
    const d = m.get(id);
    if (!d) return null;
    if (d.__raw) return d.__raw;
    const o = Object.assign({}, d);
    delete o.id;
    return o;
  };
  const MAPS = { tokens: () => S.tokens, objs: () => S.objs, templates: () => S.tpls, scenes: () => S.scenes };
  const peek = (path) => {
    const i = path.indexOf('/');
    const m = MAPS[path.slice(0, i)];
    return m ? raw(m(), path.slice(i + 1)) : null;
  };

  /* -------------------------------------------------- undo and redo */
  const past = [];
  const future = [];
  // steps: { p: path, t: 'set'|'upd'|'del', d }; done together, undone together
  function change(steps, label) {
    const undoSteps = [];
    steps.forEach((s) => {
      const cur = peek(s.p);
      if (s.t === 'upd') {
        if (!cur) return;
        const old = {};
        for (const k in s.d) old[k] = cur[k] === undefined ? null : Store.clone(cur[k]);
        undoSteps.unshift({ p: s.p, t: 'upd', d: old });
        Store.W.upd(s.p, s.d);
      } else {
        undoSteps.unshift(cur ? { p: s.p, t: 'set', d: Store.clone(cur) } : { p: s.p, t: 'del' });
        if (s.t === 'del') Store.W.del(s.p);
        else Store.W.set(s.p, s.d);
      }
    });
    if (!undoSteps.length) return;
    past.push({ undo: undoSteps, redo: steps, label });
    if (past.length > 80) past.shift();
    future.length = 0;
    B.renderHud();
  }
  function step(from, to, key) {
    const h = from.pop();
    if (!h) return K().toast(key === 'undo' ? 'Nothing to undo on the map.' : 'Nothing to redo.');
    h[key].forEach((s) => (s.t === 'del' ? Store.W.del(s.p) : s.t === 'upd' ? peek(s.p) && Store.W.upd(s.p, s.d) : Store.W.set(s.p, s.d)));
    to.push(h);
    B.renderHud();
  }
  const undo = () => step(past, future, 'undo');
  const redo = () => step(future, past, 'redo');

  /* -------------------------------------------- what may be touched */
  const mine = (o) => !!o && !S.readOnly && (S.dm || o.by === S.me.pk);
  const mayDraw = () => !S.readOnly && (S.dm || !(S.game.opts && S.game.opts.draw === 0));
  const objList = () => [...S.objs.values()].filter((o) => o.scene === sid() && (B.dmEye() || o.by === S.me.pk || !(o.ly === 'gm' || o.hid)));
  const zOf = (o) => num(o.z) * 1e14 + num(o.ts);
  function pickAdd(key, on) {
    const g = key[0] === 'o' ? S.objs.get(key.slice(2)) : S.tokens.get(key.slice(2));
    const keys = [key];
    // things grouped together are picked together
    if (g && g.grp) {
      S.objs.forEach((o) => o.grp === g.grp && o.scene === sid() && keys.push('o:' + o.id));
      S.tokens.forEach((t) => t.grp === g.grp && t.scene === sid() && keys.push('t:' + t.id));
    }
    keys.forEach((k) => (on === false ? pick.delete(k) : pick.add(k)));
  }
  function setPick(keys) {
    pick = new Set();
    keys.forEach((k) => pickAdd(k));
    B.renderTokens();
    draw();
    B.renderHud();
  }
  const picked = () => [...pick].map((k) => (k[0] === 'o' ? { k, o: S.objs.get(k.slice(2)) } : { k, t: S.tokens.get(k.slice(2)) })).filter((x) => x.o || x.t);
  const clearPick = () => pick.size && setPick([]);

  /* -------------------------------------------------------- pictures */
  const picUrl = (o) => {
    if (!o) return null;
    if (o.src) return Board.safeImg(o.src);
    const ref = o.ref || o;
    if (!ref || !ref.mapId) return null;
    if (Pics.is(ref.mapId)) return Pics.url(ref.mapId);
    const m = S.maps.get(ref.mapId);
    if (!m) Store.fetchMap(ref);
    return m && m.status === 'ready' ? m.url : null;
  };

  /* --------------------------------------------------------- drawing */
  const elLayer = {};
  const shown = {};
  const box = (o) => ({ x: num(o.x), y: num(o.y), w: Math.max(1, num(o.w, 70)), h: Math.max(1, num(o.h, 70)) });
  function wrap(o, inner) {
    const b = box(o);
    const flip = o.flip ? ` translate(${b.w} 0) scale(-1 1)` : '';
    const rot = num(o.rot) % 360;
    return `<g data-obj="${esc(o.id)}" class="ob${o.hid ? ' is-hid' : ''}${o.lock ? ' is-lock' : ''}" transform="translate(${r1(b.x)} ${r1(b.y)})${rot ? ` rotate(${rot} ${r1(b.w / 2)} ${r1(b.h / 2)})` : ''}${flip}"${o.op != null && o.op < 1 ? ` opacity="${clamp(num(o.op, 1), 0.05, 1)}"` : ''}>${inner}</g>`;
  }
  function pathOf(o, b) {
    const p = (Array.isArray(o.pts) ? o.pts : []).slice(0, 2000).map((q) => [(num(q && q[0]) / 1000) * b.w, (num(q && q[1]) / 1000) * b.h]);
    if (!p.length) return '';
    if (o.sh === 'free' && p.length > 2) {
      let d = `M${r1(p[0][0])} ${r1(p[0][1])}`;
      for (let i = 1; i < p.length - 1; i++) d += `Q${r1(p[i][0])} ${r1(p[i][1])} ${r1((p[i][0] + p[i + 1][0]) / 2)} ${r1((p[i][1] + p[i + 1][1]) / 2)}`;
      const l = p[p.length - 1];
      return d + `L${r1(l[0])} ${r1(l[1])}`;
    }
    return 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + (o.sh === 'poly' ? 'Z' : '');
  }
  function shapeSvg(o) {
    const b = box(o);
    const st = o.stroke ? ` stroke="${col(o.stroke)}" stroke-width="${clamp(num(o.sw, 4), 0.5, 80)}" stroke-linecap="round" stroke-linejoin="round"` : ' stroke="none"';
    const fl = ` fill="${o.fill ? col(o.fill) : 'none'}"${o.fill ? ` fill-opacity="${clamp(num(o.fop, 0.35), 0, 1)}"` : ''}`;
    // a fat see-through line under thin ones, so a finger can pick them up
    const grab = (d) => `<path d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(18 / B.V.z, num(o.sw, 4))}"/>`;
    if (o.sh === 'rect') return `<rect width="${b.w}" height="${b.h}"${fl}${st} pointer-events="all"/>`;
    if (o.sh === 'oval') return `<ellipse cx="${b.w / 2}" cy="${b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}"${fl}${st} pointer-events="all"/>`;
    const d = pathOf(o, b);
    let out = grab(d) + `<path d="${d}"${fl}${st}/>`;
    if (o.sh === 'arrow' && Array.isArray(o.pts) && o.pts.length > 1) {
      const q = o.pts.slice(-2).map((p) => [(num(p[0]) / 1000) * b.w, (num(p[1]) / 1000) * b.h]);
      const a = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]);
      const L = num(o.sw, 4) * 3 + 10;
      const pt = (k) => `${r1(q[1][0] - L * Math.cos(a + k))} ${r1(q[1][1] - L * Math.sin(a + k))}`;
      out += `<path d="M${pt(0.45)}L${r1(q[1][0])} ${r1(q[1][1])}L${pt(-0.45)}" fill="none"${st}/>`;
    }
    return out;
  }
  function areaSvg(o) {
    const b = box(o);
    const P = PATTERNS[o.pat] || PATTERNS.plain;
    const c = col(o.color, P[1]);
    const id = 'pt-' + (PATTERNS[o.pat] ? o.pat : 'plain') + '-' + c.slice(1);
    const at = (f) => (o.sh === 'rect' ? `<rect width="${b.w}" height="${b.h}" ${f}/>` : o.sh === 'cone' ? `<path d="M0 ${b.h / 2}L${b.w} 0V${b.h}Z" ${f}/>` : `<ellipse cx="${b.w / 2}" cy="${b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" ${f}/>`);
    return (P[2] ? `<defs><pattern id="${id}" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="scale(${r1(Math.max(0.6, B.grid.size / 56))})"><path d="${P[2]}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></pattern></defs>` : '') +
      at(`fill="${c}" fill-opacity="0.3" stroke="${c}" stroke-width="${Math.max(2, 3 / B.V.z)}" pointer-events="all"`) + (P[2] ? at(`fill="url(#${id})" stroke="none"`) : '');
  }
  function textSvg(o) {
    const lines = String(o.text || '').slice(0, 400).split('\n').slice(0, 12);
    const fs = clamp(num(o.fs, 40), 6, 600);
    return `<rect width="${box(o).w}" height="${box(o).h}" fill="transparent" pointer-events="all"/><text font-size="${fs}" font-weight="700" fill="${col(o.stroke, '#ffffff')}" stroke="#17181a" stroke-width="${fs * 0.12}" paint-order="stroke" stroke-linejoin="round"${o.font === 'fancy' ? ' style="font-family:var(--font-title)"' : ''}>${lines.map((l, i) => `<tspan x="0" y="${r1(fs * (0.95 + i * 1.2))}">${esc(l) || ' '}</tspan>`).join('')}</text>`;
  }
  function objSvg(o) {
    const b = box(o);
    switch (o.k) {
      case 'draw':
        return wrap(o, shapeSvg(o));
      case 'shape':
        return wrap(o, areaSvg(o));
      case 'text':
        return wrap(o, textSvg(o));
      case 'img': {
        if (o.em) return wrap(o, `<rect width="${b.w}" height="${b.h}" fill="transparent" pointer-events="all"/><text x="${b.w / 2}" y="${b.h * 0.82}" text-anchor="middle" font-size="${b.h * 0.8}">${esc(glyphs(String(o.em))[0] || '')}</text>`);
        const u = picUrl(o);
        return wrap(o, u ? `<image href="${esc(u)}" width="${b.w}" height="${b.h}" preserveAspectRatio="none"/>` : `<rect width="${b.w}" height="${b.h}" fill="#9a9da1" fill-opacity="0.25" stroke="#9a9da1" stroke-dasharray="6 6" pointer-events="all"/>`);
      }
      case 'trap': {
        const c = o.armed === 0 ? '#9a9da1' : '#ff9d5c';
        const m = Math.min(b.w, b.h, B.grid.size) * 0.6;
        return wrap(o, `<rect width="${b.w}" height="${b.h}" fill="${c}" fill-opacity="0.14" stroke="${c}" stroke-width="${Math.max(2, 2.5 / B.V.z)}" stroke-dasharray="10 7" pointer-events="all"/><use href="#i-trap" x="${r1((b.w - m) / 2)}" y="${r1((b.h - m) / 2)}" width="${r1(m)}" height="${r1(m)}" fill="#fff" stroke="#17181a" stroke-width="14" paint-order="stroke"/>`);
      }
      case 'light': {
        const s = Math.max(B.grid.size * 0.36, 16 / B.V.z);
        const c = col(o.color, '#ffd9a0');
        const arm = num(o.cone) ? `<path d="M0 ${-s * 0.6}V${-s * 1.3}" stroke="${c}" stroke-width="${s * 0.14}" transform="rotate(${num(o.rot)})"/>` : '';
        return `<g data-obj="${esc(o.id)}" class="ob" transform="translate(${r1(num(o.x))} ${r1(num(o.y))})">${arm}<circle r="${s * 0.55}" fill="#17181a" fill-opacity="0.75" stroke="${c}" stroke-width="${s * 0.1}"/><use href="#i-lamp" x="${-s * 0.4}" y="${-s * 0.4}" width="${s * 0.8}" height="${s * 0.8}" fill="#fff" opacity="${o.on === 0 ? 0.35 : 1}"/></g>`;
      }
      case 'pin': {
        const s = Math.max(B.grid.size * 0.5 * clamp(num(o.sz, 1), 0.5, 3), 13 / B.V.z);
        const c = col(o.color, '#d9483a');
        const body = o.sh === 'square' ? `M${-s * 0.6} ${-s * 1.75}H${s * 0.6}V${-s * 0.55}H${s * 0.22}L0 0L${-s * 0.22} ${-s * 0.55}H${-s * 0.6}Z` : o.sh === 'diamond' ? `M0 ${-s * 1.95}L${s * 0.72} ${-s * 1.15}L0 0L${-s * 0.72} ${-s * 1.15}Z` : `M0 0C${-s * 0.18} ${-s * 0.6} ${-s * 0.65} ${-s * 0.72} ${-s * 0.65} ${-s * 1.2}A${s * 0.65} ${s * 0.65} 0 1 1 ${s * 0.65} ${-s * 1.2}C${s * 0.65} ${-s * 0.72} ${s * 0.18} ${-s * 0.6} 0 0Z`;
        const u = picUrl(o);
        const face = u ? `<image href="${esc(u)}" x="${-s * 0.45}" y="${-s * 1.65}" width="${s * 0.9}" height="${s * 0.9}" preserveAspectRatio="xMidYMid slice"/>` : `<text text-anchor="middle" y="${-s * 0.95}" font-size="${String(o.label || '').length > 2 ? s * 0.5 : s * 0.72}" font-weight="700" fill="#fff" stroke="#17181a" stroke-width="${s * 0.08}" paint-order="stroke">${esc(String(o.label || '•').slice(0, 3))}</text>`;
        return `<g data-obj="${esc(o.id)}" class="ob pin${o.hid || o.ly === 'gm' ? ' is-hid' : ''}" transform="translate(${r1(num(o.x))} ${r1(num(o.y))})"><path d="${body}" fill="${c}" stroke="#17181a" stroke-width="${s * 0.08}"/>${face}${o.tip ? `<title>${esc(String(o.tip).slice(0, 200))}</title>` : ''}</g>`;
      }
    }
    return '';
  }
  // light on the floor, stopped by walls
  const glow = new Map();
  function glowSvg() {
    const mode = B.lightMode();
    const walls = B.walls();
    if (glow.size > 200) glow.clear();
    return B.lightSources().map((L, i) => {
      const k = JSON.stringify([L, B.grid.size]);
      const R = ((L.b + L.d) / 5) * B.grid.size + B.grid.size / 2;
      const old = glow.get(k);
      const near = old && old.walls === walls ? old.near : Geo.nearWalls(walls, L.x, L.y, R);
      if (old && (old.walls === walls || Geo.sameWalls(old.near, near))) old.walls = walls;
      else {
        let p = Core.visibilityPolygon(L.x, L.y, R, near, 60);
        if (L.cone > 0 && L.cone < 360) {
          const an = (q) => ((((Math.atan2(q[1] - L.y, q[0] - L.x) * 180) / Math.PI - L.rot) % 360) + 540) % 360;
          p = [[L.x, L.y]].concat(p.filter(([x, y]) => Geo.inArc(x, y, L.x, L.y, L.rot, L.cone)).sort((a, b) => an(a) - an(b)));
        }
        glow.set(k, { walls, near, R, d: 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + 'Z', mid: L.b + L.d ? L.b / (L.b + L.d) : 0.5 });
      }
      const m = glow.get(k);
      const c = col(L.color, '#ffd9a0');
      const a = mode === 'dark' ? 0.3 : 0.2;
      return `<radialGradient id="gl-${i}" gradientUnits="userSpaceOnUse" cx="${r1(L.x)}" cy="${r1(L.y)}" r="${r1(m.R)}"><stop offset="0" stop-color="${c}" stop-opacity="${a}"/><stop offset="${m.mid.toFixed(2)}" stop-color="${c}" stop-opacity="${a * 0.6}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><path d="${m.d}" fill="url(#gl-${i})"/>`;
    }).join('');
  }
  const tokNow = (t) => {
    const pm = B.pendingMove(t.id);
    return pm ? Object.assign({}, t, pm) : t;
  };
  function auraSvg() {
    let out = '';
    B.sceneTokens().forEach((t) => {
      const list = Array.isArray(t.aura) ? t.aura.slice(0, 2) : [];
      if (!list.length) return;
      const [cx, cy] = B.geo.tokenCenter(tokNow(t));
      const half = (Math.max(1, num(t.size, 1)) * B.grid.size) / 2;
      list.forEach((a) => {
        if (!a || !(num(a.r) > 0) || (a.see === 0 && !B.dmEye() && !Board.ownsToken(t))) return;
        const R = (num(a.r) / 5) * B.grid.size + half;
        const c = col(a.c);
        const at = `fill="${a.line ? 'none' : c}" fill-opacity="${clamp(num(a.op, 0.18), 0.02, 0.9)}" stroke="${c}" stroke-opacity="0.8" stroke-width="${Math.max(1.5, 2 / B.V.z)}"`;
        if (a.sh === 'sq') out += `<rect x="${r1(cx - R)}" y="${r1(cy - R)}" width="${r1(R * 2)}" height="${r1(R * 2)}" ${at}/>`;
        else if (a.sh === 'hex') out += `<path d="M${[0, 1, 2, 3, 4, 5].map((i) => r1(cx + R * Math.cos((i * Math.PI) / 3)) + ' ' + r1(cy + R * Math.sin((i * Math.PI) / 3))).join('L')}Z" ${at}/>`;
        else out += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(R)}" ${at}/>`;
      });
    });
    return out;
  }
  // is a roof over someone this person cares about? then it fades
  function roofOver(o) {
    const b = box(o);
    let hit = false;
    B.sceneTokens().forEach((t) => {
      if (hit || !(S.dm || Board.ownsToken(t) || t.kind === 'pc')) return;
      const [x, y] = B.geo.tokenCenter(tokNow(t));
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) hit = true;
    });
    return hit;
  }
  const known = (o) => {
    if (B.dmEye() || !B.fogOn() || o.by === S.me.pk) return true;
    const b = o.k === 'pin' || o.k === 'light' ? { x: num(o.x), y: num(o.y), w: 0, h: 0 } : box(o);
    for (const [fx, fy] of [[0.5, 0.5], [0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]]) {
      const [c, r] = B.geo.at(b.x + b.w * fx, b.y + b.h * fy);
      if (B.cellKnown(c, r)) return true;
    }
    return false;
  };
  function put(ly, h) {
    if (shown[ly] === h) return;
    shown[ly] = h;
    elLayer[ly].innerHTML = h;
  }
  function drawObjects() {
    if (!elLayer.map || !B.scene) return;
    const by = { map: '', tok: '', fore: '', gm: '' };
    objList().sort((a, b) => zOf(a) - zOf(b)).forEach((o) => {
      const at = o.k === 'light' || o.k === 'trap' ? 'gm' : o.k === 'pin' ? (B.dmEye() && o.ly === 'gm' ? 'gm' : 'fore') : by[o.ly] !== undefined ? o.ly : 'tok';
      if (at === 'gm' && !B.dmEye()) return;
      if ((o.k === 'pin' || at === 'fore') && !known(o)) return;
      let d = draft && draft.moved && draft.moved[o.id] ? Object.assign({}, o, draft.moved[o.id]) : o;
      if (at === 'fore' && o.k !== 'pin' && o.fade !== 0 && roofOver(o)) d = Object.assign({}, d, { op: S.dm ? 0.35 : 0.2 });
      else if (at === 'gm' && !['trap', 'light', 'pin'].includes(o.k)) d = Object.assign({}, d, { op: 0.6 * num(o.op, 1) });
      by[at] += objSvg(d);
    });
    put('map', by.map);
    put('light', glowSvg());
    put('tok', auraSvg() + by.tok);
    put('fore', by.fore);
    put('gm', by.gm);
  }
  const draw = () => B.need('objects', 'fx'); // with the next picture on the screen

  /* ------------------------------------------------- lines over it all */
  const WALL_LOOK = { w: ['#93bbff', ''], d: ['#ffd23e', ''], l: ['#d9483a', ''], s: ['#b98ee0', '10 6'], g: ['#8fe3ff', '4 6'], c: ['#e88fb8', '14 5'], x: ['#7cc576', ''] };
  function frameSvg() {
    let out = '';
    const w = Math.max(1.5, 2 / B.V.z);
    const list = picked();
    list.forEach(({ o, t }) => {
      if (t) return;
      const d = draft && draft.moved && draft.moved[o.id] ? Object.assign({}, o, draft.moved[o.id]) : o;
      if (o.k === 'light') {
        const R = ((num(d.b) + num(d.d)) / 5) * B.grid.size + B.grid.size / 2;
        const R1 = (num(d.b) / 5) * B.grid.size + B.grid.size / 2;
        out += `<circle cx="${num(d.x)}" cy="${num(d.y)}" r="${R}" fill="none" stroke="#ffd23e" stroke-width="${w}" stroke-dasharray="${w * 4} ${w * 3}"/><circle cx="${num(d.x)}" cy="${num(d.y)}" r="${R1}" fill="none" stroke="#ffd23e" stroke-width="${w}"/>`;
        return;
      }
      if (o.k === 'pin') {
        out += `<circle cx="${num(d.x)}" cy="${num(d.y)}" r="${12 / B.V.z}" fill="none" stroke="#ffd23e" stroke-width="${w}"/>`;
        return;
      }
      const b = box(d);
      const hs = 8 / B.V.z;
      const rot = `rotate(${num(d.rot) % 360} ${b.x + b.w / 2} ${b.y + b.h / 2})`;
      out += `<g transform="${rot}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#17181a" stroke-width="${w * 2.4}"/><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#ffd23e" stroke-width="${w}" stroke-dasharray="${w * 4} ${w * 3}"/>`;
      if (list.length === 1 && !o.lock && mine(o)) {
        out += [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => `<circle data-h="${i}${j}" cx="${b.x + b.w * i}" cy="${b.y + b.h * j}" r="${hs}" fill="#ffd23e" stroke="#17181a" stroke-width="${w}"/>`).join('');
        out += `<line x1="${b.x + b.w / 2}" y1="${b.y}" x2="${b.x + b.w / 2}" y2="${b.y - 26 / B.V.z}" stroke="#ffd23e" stroke-width="${w}"/><circle data-h="rot" cx="${b.x + b.w / 2}" cy="${b.y - 30 / B.V.z}" r="${hs}" fill="#93bbff" stroke="#17181a" stroke-width="${w}"/>`;
      }
      out += '</g>';
    });
    return out;
  }
  // walls and doors: drawn again only when one of the things they depend on is different
  let wallsFor = [];
  let wallsWere = '';
  H.walls = () => {
    if (!B.scene) return '';
    const editing = isDm() && B.dmEye() && (tool() === 'walls' || B.fogOn());
    const now = [B.walls(), B.V.z, editing, B.dmEye(), wallSel, B.grid.size, !B.dmEye() && B.fogOn() ? B.fog : null, B.geo];
    if (now.length === wallsFor.length && now.every((x, i) => x === wallsFor[i])) return wallsWere;
    wallsFor = now;
    return (wallsWere = wallsSvg(editing));
  };
  function wallsSvg(editing) {
    const w = Math.max(2, 3 / B.V.z);
    let out = '';
    const walls = B.walls();
    if (editing) {
      walls.forEach((q) => {
        const [c, dash] = WALL_LOOK[q.k];
        out += `<line x1="${q[0]}" y1="${q[1]}" x2="${q[2]}" y2="${q[3]}" stroke="${c}" stroke-width="${q.i === wallSel ? w * 2.2 : w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash.split(' ').map((v) => v / B.V.z).join(' ')}"` : ''}${q.open ? ' opacity="0.45"' : ''}/>`;
        if (q.k === 'x') {
          // the little arrow points to the side you can look through from
          const mx = (q[0] + q[2]) / 2;
          const my = (q[1] + q[3]) / 2;
          const a = Math.atan2(q[3] - q[1], q[2] - q[0]) - Math.PI / 2;
          const L = 12 / B.V.z;
          out += `<path d="M${mx} ${my}L${mx + Math.cos(a) * L} ${my + Math.sin(a) * L}" stroke="${c}" stroke-width="${w}"/><circle cx="${mx + Math.cos(a) * L}" cy="${my + Math.sin(a) * L}" r="${w}" fill="${c}"/>`;
        }
      });
    }
    // doors anyone can see, ready to be opened
    walls.forEach((q) => {
      if (!Geo.isDoor(q.k) || q.k === 'c') return;
      if (q.k === 's' && !B.dmEye()) return;
      const mx = (q[0] + q[2]) / 2;
      const my = (q[1] + q[3]) / 2;
      if (!B.dmEye() && B.fogOn()) {
        const L = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1;
        const nx = (-(q[3] - q[1]) / L) * B.grid.size * 0.4;
        const ny = ((q[2] - q[0]) / L) * B.grid.size * 0.4;
        if (![[nx, ny], [-nx, -ny]].some(([a, b]) => B.cellSeen(...B.geo.at(mx + a, my + b)))) return;
      }
      const s = clamp(B.grid.size * 0.2, 8 / B.V.z, 40);
      const c = WALL_LOOK[q.k][0];
      if (!editing) out += `<line x1="${q[0]}" y1="${q[1]}" x2="${q[2]}" y2="${q[3]}" stroke="${c}" stroke-width="${w * 1.4}" stroke-linecap="round" opacity="${q.open ? 0.35 : 0.9}"/>`;
      out += `<g data-door="${esc(q.key)}" class="door" transform="translate(${mx} ${my})"><rect x="${-s}" y="${-s}" width="${s * 2}" height="${s * 2}" rx="${s * 0.35}" fill="#17181a" fill-opacity="0.85" stroke="${c}" stroke-width="${s * 0.12}"/>${q.open ? `<path d="M${-s * 0.45} ${-s * 0.6}V${s * 0.6}M${-s * 0.45} ${-s * 0.6}L${s * 0.35} ${-s * 0.3}V${s * 0.75}L${-s * 0.45} ${s * 0.6}" fill="none" stroke="${c}" stroke-width="${s * 0.14}"/>` : `<rect x="${-s * 0.45}" y="${-s * 0.65}" width="${s * 0.9}" height="${s * 1.3}" fill="${q.k === 'l' ? c : 'none'}" fill-opacity="0.35" stroke="${c}" stroke-width="${s * 0.14}"/><circle cx="${s * 0.22}" cy="${s * 0.05}" r="${s * 0.1}" fill="${c}"/>`}</g>`;
    });
    return out;
  }
  const line = (p, c) => {
    const w = Math.max(2, 3 / B.V.z);
    const d = 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L');
    return `<path d="${d}" fill="none" stroke="#17181a" stroke-width="${w * 2.2}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${w * 3} ${w * 2}"/>`;
  };
  const tag = (x, y, text) => {
    const fs = 15 / B.V.z;
    return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#fff" stroke="#17181a" stroke-width="${fs * 0.25}" paint-order="stroke">${esc(text)}</text>`;
  };
  function rulerSvg(ru, c) {
    const pts = (Array.isArray(ru.pts) ? ru.pts : []).slice(0, 30).filter((p) => Array.isArray(p)).map((p) => [num(p[0]), num(p[1])]);
    if (pts.length < 2) return '';
    const a = pts[0];
    const z = pts[pts.length - 1];
    const w = Math.max(2, 3 / B.V.z);
    let out = '';
    const L = Math.hypot(z[0] - a[0], z[1] - a[1]);
    const thin = `fill="${c}" fill-opacity="0.16" stroke="${c}" stroke-width="${w}"`;
    if (ru.sh === 'circle') out += `<circle cx="${a[0]}" cy="${a[1]}" r="${r1(L)}" ${thin}/>`;
    else if (ru.sh === 'square') {
      const m = Math.max(Math.abs(z[0] - a[0]), Math.abs(z[1] - a[1]));
      out += `<rect x="${r1(z[0] < a[0] ? a[0] - m : a[0])}" y="${r1(z[1] < a[1] ? a[1] - m : a[1])}" width="${r1(m)}" height="${r1(m)}" ${thin}/>`;
    } else if (ru.sh === 'cone') out += `<polygon points="${Core.templateCorners({ shape: 'cone', x: a[0], y: a[1], size: (L / B.grid.size) * 5, angle: Math.atan2(z[1] - a[1], z[0] - a[0]) }, B.grid.size).map((p) => r1(p[0]) + ',' + r1(p[1])).join(' ')}" ${thin}/>`;
    out += line(pts, c) + `<circle cx="${a[0]}" cy="${a[1]}" r="${w * 2}" fill="${c}"/>` + pts.slice(1).map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="${w * 1.8}" fill="${c}"/>`).join('');
    return out + tag(z[0], z[1] - w * 5, String(ru.n || '').slice(0, 40));
  }
  H.fx = () => {
    if (!B.scene) return '';
    let out = '';
    if (trail) out += line(trail.pts, '#ffd23e');
    if (draft && draft.svg) out += draft.svg();
    out += ghostSvg();
    if (poly) {
      const w = Math.max(2, 3 / B.V.z);
      out += (poly.pts.length > 1 ? line(poly.pts, '#ffd23e') : '') + `<circle cx="${poly.pts[0][0]}" cy="${poly.pts[0][1]}" r="${w * 3}" fill="#ffd23e" stroke="#17181a" stroke-width="${w}"/>`;
    }
    if (ruler) out += rulerSvg(ruler, col(S.me.color));
    S.peers.forEach((p) => {
      const ru = p.presence && p.presence.ru;
      if (!p.sameTab && ru && ru.sc === sid() && Array.isArray(ru.pts)) out += rulerSvg(ru, col(p.presence.col));
    });
    return out + frameSvg();
  };
  // icons and handles keep their size on screen: the few that are in use at every step, the rest when the zoom is over
  H.zoomed = () => !!(ruler || pick.size || poly || trail);
  H.zoomEnd = () => drawObjects();

  /* ------------------------------------------------------- measuring */
  const LABELS = { circle: 'radius', cone: 'cone', square: 'square', line: '' };
  function measure(pts, sh) {
    const feet = (a, b) => (O.msSnap === 'free' ? Math.round((Math.hypot(b[0] - a[0], b[1] - a[1]) / B.grid.size) * 50) / 10 : B.geo.feet(...B.geo.at(...a), ...B.geo.at(...b), B.diagRule()));
    let ft = 0;
    if (sh === 'line') for (let i = 1; i < pts.length; i++) ft += feet(pts[i - 1], pts[i]);
    else {
      const [a, z] = [pts[0], pts[pts.length - 1]];
      const px = sh === 'square' ? Math.max(Math.abs(z[0] - a[0]), Math.abs(z[1] - a[1])) : Math.hypot(z[0] - a[0], z[1] - a[1]);
      ft = O.msSnap === 'free' ? Math.round((px / B.grid.size) * 50) / 10 : Math.round(px / B.grid.size) * 5;
    }
    return Geo.fmtDist(ft, B.grid) + (LABELS[sh] ? ' ' + LABELS[sh] : '');
  }
  const msPoint = (x, y) => (O.msSnap === 'free' ? [x, y] : O.msSnap === 'corner' ? B.snapPoint(x, y) : B.cellCenter(...B.geo.at(x, y)));
  const shareRuler = () => Store.pushPresence({ ru: ruler && O.msShare ? { pts: ruler.pts.map((p) => p.map(Math.round)), sh: ruler.sh, n: ruler.n, sc: sid() } : null });
  function measureDown(wx, wy) {
    clearTimeout(rulerT);
    const p = msPoint(wx, wy);
    ruler = { pts: [p, p], sh: O.ms, n: measure([p, p], O.ms) };
    draw();
    return {
      move(x, y) {
        const q = msPoint(x, y);
        ruler.pts[ruler.pts.length - 1] = q;
        ruler.n = measure(ruler.pts, ruler.sh);
        draw();
        shareRuler();
      },
      point() {
        if (ruler.sh === 'line' && ruler.pts.length < 20) ruler.pts.push(ruler.pts[ruler.pts.length - 1].slice());
      },
      up(x, y, e, moved, cancel, pinched) {
        if (O.msStick && !cancel && !pinched && moved) return;
        rulerT = setTimeout(dropRuler, cancel || pinched ? 0 : 2600);
      },
    };
  }
  function dropRuler() {
    if (!ruler) return;
    ruler = null;
    shareRuler();
    draw();
  }

  /* -------------------------------------------------- making things */
  const norm = (pts) => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const w = Math.max(1, Math.max(...xs) - x);
    const h = Math.max(1, Math.max(...ys) - y);
    return { x: r1(x), y: r1(y), w: r1(w), h: r1(h), pts: pts.map((p) => [Math.round(((p[0] - x) / w) * 1000), Math.round(((p[1] - y) / h) * 1000)]) };
  };
  const layerNow = () => (S.dm ? O.ly : O.ly === 'map' ? 'map' : 'tok');
  function add(doc, label) {
    const id = Store.uid('o');
    return Store.Act.ensureScene().then((scene) => {
      const d = Object.assign({ scene, ly: layerNow(), by: S.me.pk, ts: Date.now() }, doc);
      change([{ p: 'objs/' + id, t: 'set', d }], label || 'Add');
      return id;
    });
  }
  function drawDown(wx, wy, e) {
    const sh = O.draw;
    const snap = (x, y, ev) => (ev && ev.shiftKey ? B.snapPoint(x, y, B.grid.size / 2) : [x, y]);
    if (sh === 'poly') return polyDown('draw', (pts) => add(Object.assign({ k: 'draw', sh: 'poly', stroke: O.stroke, fill: O.fill, sw: O.sw, op: O.op }, norm(pts))));
    const pts = [snap(wx, wy, e)];
    const doc = () => {
      const p = sh === 'free' ? Geo.simplify(pts, 1.2 / B.V.z) : [pts[0], pts[pts.length - 1]];
      const base = { k: 'draw', sh, stroke: O.stroke, fill: sh === 'line' || sh === 'arrow' ? '' : O.fill, sw: O.sw, op: O.op };
      const n = norm(p);
      if (sh === 'rect' || sh === 'oval') delete n.pts;
      return Object.assign(base, n);
    };
    draft = { svg: () => (pts.length > 1 ? objSvg(Object.assign({ id: 'draft' }, doc())) : '') };
    return {
      move(x, y, ev) {
        const q = snap(x, y, ev);
        if (sh === 'free') {
          const l = pts[pts.length - 1];
          if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 2 / B.V.z && pts.length < 4000) pts.push(q);
        } else pts[1] = q;
        B.renderFx();
      },
      up(x, y, ev, moved, cancel, pinched) {
        draft = null;
        if (moved && !cancel && !pinched && pts.length > 1) {
          const d = doc();
          if (d.pts) d.pts = d.pts.slice(0, 1500);
          add(d);
        }
        B.renderFx();
      },
    };
  }
  // tapping out a shape: each tap adds a corner, tapping the first one (or a double tap) closes it
  function polyDown(kind, done) {
    return {
      up(x, y, e, moved, cancel, pinched) {
        if (cancel || pinched || moved) return;
        const q = kind === 'walls' && O.wallSnap ? wallPoint(x, y) : [x, y];
        if (!poly || poly.kind !== kind) poly = { kind, pts: [q], done };
        else {
          const a = poly.pts[0];
          const l = poly.pts[poly.pts.length - 1];
          if (poly.pts.length > 2 && Math.hypot(a[0] - x, a[1] - y) < 14 / B.V.z) return finishPoly(true);
          if (Math.hypot(l[0] - q[0], l[1] - q[1]) < 3 / B.V.z) return finishPoly(false);
          poly.pts.push(q);
        }
        B.renderFx();
        B.renderHud();
      },
    };
  }
  function finishPoly(closed) {
    const p = poly;
    poly = null;
    if (p && p.pts.length > 1) p.done(p.pts, closed);
    B.renderFx();
    B.renderHud();
  }
  // a box dragged out for an area, a trap or lining up the grid
  function boxDown(wx, wy, look, done, snap) {
    const at = (x, y) => (snap === false ? [x, y] : B.snapPoint(x, y, B.grid.size / 2));
    const a = at(wx, wy);
    let z = a;
    const rect = () => ({ x: Math.min(a[0], z[0]), y: Math.min(a[1], z[1]), w: Math.abs(z[0] - a[0]), h: Math.abs(z[1] - a[1]) });
    draft = { svg: () => look(rect()) };
    return {
      move(x, y) {
        z = at(x, y);
        B.renderFx();
      },
      up(x, y, e, moved, cancel, pinched) {
        draft = null;
        B.renderFx();
        const r = rect();
        if (cancel || pinched) return;
        if (r.w > 3 && r.h > 3) return done(r);
        const g = B.grid.size;
        const [cx, cy] = B.cellCenter(...B.geo.at(wx, wy));
        if (!moved && snap !== false) done({ x: cx - g / 2, y: cy - g / 2, w: g, h: g });
      },
    };
  }

  /* ----------------------------------------------------- walls, doors */
  function wallPoint(x, y) {
    if (!O.wallSnap) return [x, y];
    // the end of a wall that's already there wins over the grid
    let best = null;
    let bd = 12 / B.V.z;
    B.walls().forEach((w) => [[w[0], w[1]], [w[2], w[3]]].forEach((p) => {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }));
    return best || B.snapPoint(x, y, B.geo.type === 'sq' ? B.grid.size / 2 : undefined);
  }
  const rawWalls = () => (Array.isArray(B.scene.walls) ? B.scene.walls : []);
  function setWalls(list, label) {
    if (list.length > 2500) return K().toast('That’s the most walls one map can have (2,500).', 'warn');
    if (S.scenes.has(sid())) change([{ p: 'scenes/' + sid(), t: 'upd', d: { walls: list } }], label || 'Walls');
    else Store.Act.patchScene(sid(), { walls: list });
  }
  const mkWall = (a, b, k) => {
    const w = [r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1])];
    if (k && k !== 'w') w.push(k);
    return w;
  };
  function addWalls(pts, closed) {
    const list = [];
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > 1) list.push(mkWall(pts[i - 1], pts[i], O.wall));
    if (closed && pts.length > 2) list.push(mkWall(pts[pts.length - 1], pts[0], O.wall));
    if (list.length) setWalls(rawWalls().concat(list));
  }
  function wallAt(x, y) {
    let best = -1;
    let bd = 12 / B.V.z;
    B.walls().forEach((w) => {
      const d = Geo.nearSegment(w, x, y);
      if (d < bd) {
        bd = d;
        best = w.i;
      }
    });
    return best;
  }
  const ring = (a, z) => {
    const R = Math.hypot(z[0] - a[0], z[1] - a[1]);
    const n = clamp(Math.round((R / B.grid.size) * 8), 10, 40);
    return Array.from({ length: n }, (x, i) => [a[0] + R * Math.cos((i / n) * 2 * Math.PI), a[1] + R * Math.sin((i / n) * 2 * Math.PI)]);
  };
  function wallsDown(wx, wy) {
    if (O.wallHow === 'poly') {
      const p = polyDown('walls', addWalls);
      return { up: (x, y, e, moved, c, pin) => (!poly && !moved && !c && !pin && wallAt(x, y) >= 0 ? pickWall(wallAt(x, y)) : p.up(x, y, e, moved, c, pin)) };
    }
    const a = wallPoint(wx, wy);
    const pts = [a];
    draft = {
      svg: () => {
        const z = pts[pts.length - 1];
        const rg = O.wallHow === 'round' ? ring(a, z) : null;
        const p = O.wallHow === 'rect' ? [a, [z[0], a[1]], z, [a[0], z[1]], a] : rg ? rg.concat([rg[0]]) : pts;
        return pts.length > 1 ? line(p, WALL_LOOK[O.wall][0]) : '';
      },
    };
    return {
      move(x, y) {
        const q = O.wallHow === 'free' ? [x, y] : wallPoint(x, y);
        if (O.wallHow === 'free') pts.push(q);
        else pts[1] = q;
        B.renderFx();
      },
      up(x, y, e, moved, cancel, pinched) {
        draft = null;
        B.renderFx();
        if (cancel || pinched) return;
        const z = pts[pts.length - 1];
        if (!moved || (O.wallHow !== 'free' && Math.hypot(z[0] - a[0], z[1] - a[1]) < 2)) return pickWall(wallAt(x, y));
        if (O.wallHow === 'free') addWalls(Geo.simplify(pts, 5 / B.V.z));
        else if (O.wallHow === 'rect') addWalls([a, [z[0], a[1]], z, [a[0], z[1]]], true);
        else if (O.wallHow === 'round') addWalls(ring(a, z), true);
        else addWalls([a, z]);
      },
    };
  }
  function pickWall(i) {
    wallSel = i;
    B.renderFx();
    B.renderHud();
  }
  function toggleDoor(key) {
    const w = B.walls().find((q) => q.key === key);
    if (!w || S.readOnly) return;
    if (!S.dm) {
      if (w.k === 'l' && !w.open) return K().toast('It’s locked.');
      if (S.game.pause) return K().toast('The DM has paused things for a moment.');
      const near = [...S.tokens.values()].some((t) => {
        if (t.scene !== sid() || !Board.ownsToken(t)) return false;
        const [x, y] = B.geo.tokenCenter(t);
        return Math.hypot(x - (w[0] + w[2]) / 2, y - (w[1] + w[3]) / 2) <= B.grid.size * (1.8 + num(t.size, 1) / 2);
      });
      if (!near) return K().toast('Move your token next to the door first.');
    }
    Store.Act.patchScene(sid(), { open: { [key]: w.open ? 0 : 1 } });
    if (window.Sound) window.Sound.blip('door');
  }

  /* ---------------------------------------------------------- fog brush */
  function fogDown(wx, wy) {
    const cells = new Set();
    const dab = (c, r) => {
      const k = (O.fogSize - 1) / 2;
      for (let i = -Math.floor(k); i <= Math.ceil(k); i++) for (let j = -Math.floor(k); j <= Math.ceil(k); j++) if (!O.fogRound || Math.hypot(i, j) <= k + 0.3) cells.add(c + i + ',' + (r + j));
    };
    const paint = () => {
      const c = O.fogMode === 'reveal' ? '#8fe3ff' : O.fogMode === 'hide' ? '#d9483a' : '#7cc576';
      let d = '';
      cells.forEach((k) => {
        const [a, b] = k.split(',').map(Number);
        d += 'M' + B.geo.poly(a, b).map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'Z';
      });
      return `<path d="${d}" fill="${c}" fill-opacity="0.4"/>`;
    };
    if (O.fogHow === 'poly') return polyDown('fog', (pts) => {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const inside = B.geo.within(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)).filter(([c, r]) => Core.inPolygon(pts, ...B.geo.center(c, r)));
      fogApply(inside.map((p) => p.join(',')));
    });
    if (O.fogHow === 'rect') return boxDown(wx, wy, (b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#8fe3ff" fill-opacity="0.3" stroke="#8fe3ff" stroke-width="${2 / B.V.z}"/>`, (b) => fogApply(B.geo.within(b.x, b.y, b.x + b.w, b.y + b.h).map((p) => p.join(','))));
    dab(...B.geo.at(wx, wy));
    draft = { svg: paint };
    B.renderFx();
    let last = [wx, wy];
    return {
      move(x, y) {
        // every square between two pointer events, so a quick stroke leaves no gaps
        const n = Math.ceil(Math.hypot(x - last[0], y - last[1]) / (B.grid.size / 2)) || 1;
        for (let i = 1; i <= n; i++) dab(...B.geo.at(last[0] + ((x - last[0]) * i) / n, last[1] + ((y - last[1]) * i) / n));
        last = [x, y];
        B.renderFx();
      },
      up(x, y, e, moved, cancel, pinched) {
        draft = null;
        if (!cancel && !pinched) fogApply([...cells]);
        B.renderFx();
      },
    };
  }
  function fogApply(keys) {
    if (!keys.length) return;
    const f = (B.scene && B.scene.fog) || {};
    const reveal = {};
    const hide = {};
    keys.forEach((k) => {
      if (O.fogMode === 'reveal') reveal[k] = 1;
      else if (f.reveal && f.reveal[k]) reveal[k] = 0;
      if (O.fogMode === 'hide') hide[k] = 1;
      else if (f.hide && f.hide[k]) hide[k] = 0;
    });
    const patch = { fog: { reveal, hide } };
    if (O.fogMode === 'hide') patch.fog.explored = Object.fromEntries(keys.filter((k) => f.explored && f.explored[k]).map((k) => [k, 0]));
    if (!f.enabled) patch.fog.enabled = true;
    Store.Act.patchScene(sid(), patch);
    if (!f.enabled) K().toast('Fog of war is on now.');
  }
  // rewrites the fog settings in one go (merging can't take squares away)
  function fogReset(extra) {
    const doc = Object.assign({}, B.scene);
    delete doc.id;
    delete doc.virtual;
    doc.fog = Object.assign({}, doc.fog || {}, { explored: {}, reveal: {}, hide: {}, open: 0, epoch: Date.now(), enabled: true }, extra || {});
    if (S.scenes.has(sid())) Store.W.set('scenes/' + sid(), doc);
    else Store.Act.patchScene(sid(), { fog: doc.fog });
  }

  /* --------------------------------------------- moving what's picked */
  function dragPicked(wx, wy) {
    const items = picked().filter((x) => (x.o ? mine(x.o) && !x.o.lock : B.canMove(x.t)));
    if (!items.length) return null;
    const lead = items.find((x) => x.t);
    draft = {};
    return {
      move(x, y, e, moved) {
        if (!moved || !draft) return;
        let dx = x - wx;
        let dy = y - wy;
        // with tokens in the group everything keeps to the grid
        if (lead) {
          const s = Math.max(1, num(lead.t.size, 1));
          const a = B.geo.box(lead.t.c || 0, lead.t.r || 0, s);
          const [c, r] = B.geo.drop(a[0] + dx, a[1] + dy, s);
          const b = B.geo.box(c, r, s);
          dx = b[0] - a[0];
          dy = b[1] - a[1];
          draft.cell = [c - (lead.t.c || 0), r - (lead.t.r || 0)];
        }
        const out = {};
        items.forEach((i) => i.o && (out[i.o.id] = { x: r1(num(i.o.x) + dx), y: r1(num(i.o.y) + dy) }));
        draft.moved = out;
        items.forEach((i) => {
          const el = i.t && B.tokEl(i.t.id);
          if (!el) return;
          const p = B.geo.box(i.t.c || 0, i.t.r || 0, Math.max(1, num(i.t.size, 1)));
          B.byHand(el).style.transform = `translate(${p[0] + dx}px, ${p[1] + dy}px)`;
        });
        draw();
      },
      up(x, y, e, moved, cancel, pinched) {
        const d = draft || {};
        draft = null;
        if (moved && !cancel && !pinched && d.moved) {
          const steps = [];
          items.forEach((i) => {
            if (i.o) steps.push({ p: 'objs/' + i.o.id, t: 'upd', d: d.moved[i.o.id] });
            else if (d.cell && !B.blocked(i.t, i.t.c || 0, i.t.r || 0, (i.t.c || 0) + d.cell[0], (i.t.r || 0) + d.cell[1])) steps.push({ p: 'tokens/' + i.t.id, t: 'upd', d: { c: (i.t.c || 0) + d.cell[0], r: (i.t.r || 0) + d.cell[1] } });
          });
          change(steps, 'Move');
        }
        B.renderTokens();
        draw();
      },
    };
  }
  function handleDown(h, wx, wy) {
    const o = (picked()[0] || {}).o;
    if (!o) return null;
    const b = box(o);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const a0 = (num(o.rot) * Math.PI) / 180;
    draft = { moved: {} };
    return {
      move(x, y, e) {
        if (h === 'rot') {
          let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90;
          if (!(e && e.altKey)) deg = Math.round(deg / 15) * 15;
          draft.moved[o.id] = { rot: ((Math.round(deg) % 360) + 360) % 360 };
        } else {
          // the opposite corner stays where it is, also when the thing is turned
          const [i, j] = [Number(h[0]), Number(h[1])];
          const un = (px, py, s) => {
            const dx = px - cx;
            const dy = py - cy;
            return [cx + dx * Math.cos(s) - dy * Math.sin(s), cy + dx * Math.sin(s) + dy * Math.cos(s)];
          };
          const fixed = un(b.x + b.w * (1 - i), b.y + b.h * (1 - j), a0);
          const dx = x - fixed[0];
          const dy = y - fixed[1];
          let w = Math.max(6, (dx * Math.cos(-a0) - dy * Math.sin(-a0)) * (i ? 1 : -1));
          let hh = Math.max(6, (dx * Math.sin(-a0) + dy * Math.cos(-a0)) * (j ? 1 : -1));
          // pictures and text keep their shape unless Shift is held; drawings do the opposite
          if ((o.k === 'img' || o.k === 'text') !== !!(e && e.shiftKey)) {
            const k = Math.max(w / b.w, hh / b.h);
            w = b.w * k;
            hh = b.h * k;
          }
          // the new middle, measured from the corner that stays
          const lx = (w / 2) * (i ? 1 : -1);
          const ly = (hh / 2) * (j ? 1 : -1);
          const mx = fixed[0] + lx * Math.cos(a0) - ly * Math.sin(a0);
          const my = fixed[1] + lx * Math.sin(a0) + ly * Math.cos(a0);
          const m = { x: r1(mx - w / 2), y: r1(my - hh / 2), w: r1(w), h: r1(hh) };
          if (o.k === 'text') m.fs = r1(num(o.fs, 40) * (hh / b.h));
          draft.moved[o.id] = m;
        }
        draw();
      },
      up(x, y, e, moved, cancel, pinched) {
        const m = draft && draft.moved[o.id];
        draft = null;
        if (m && !cancel && !pinched) change([{ p: 'objs/' + o.id, t: 'upd', d: m }], 'Change');
        draw();
      },
    };
  }
  function marquee(wx, wy) {
    let z = [wx, wy];
    const r = () => [Math.min(wx, z[0]), Math.min(wy, z[1]), Math.max(wx, z[0]), Math.max(wy, z[1])];
    draft = {
      svg: () => {
        const q = r();
        return `<rect x="${q[0]}" y="${q[1]}" width="${q[2] - q[0]}" height="${q[3] - q[1]}" fill="#93bbff" fill-opacity="0.15" stroke="#93bbff" stroke-width="${1.5 / B.V.z}"/>`;
      },
    };
    return {
      move(x, y) {
        z = [x, y];
        B.renderFx();
      },
      up(x, y, e, moved, cancel, pinched) {
        draft = null;
        if (cancel || pinched || !moved) return B.renderFx();
        const q = r();
        const keys = [];
        const inside = (px, py) => px >= q[0] && px <= q[2] && py >= q[1] && py <= q[3];
        if (O.ly === 'tok') B.sceneTokens().forEach((t) => B.canMove(t) && inside(...B.geo.tokenCenter(t)) && keys.push('t:' + t.id));
        objList().forEach((o) => {
          if (!mine(o) || o.lock || !reachable(o)) return;
          const b = box(o);
          if (o.k === 'pin' || o.k === 'light' ? inside(num(o.x), num(o.y)) : inside(b.x + b.w / 2, b.y + b.h / 2)) keys.push('o:' + o.id);
        });
        if (tool() === 'area') setTool('select');
        if (keys.length === 1 && keys[0][0] === 't') {
          setPick([]);
          Board.selectTok(keys[0].slice(2));
        } else {
          Board.selectTok(null);
          setPick(keys);
        }
        if (!keys.length) K().toast('Nothing there to pick up on this layer.');
      },
    };
  }
  // things on the layer being worked on; pins and lights answer from any
  const reachable = (o) => o.k === 'pin' || (o.k === 'light' && S.dm) || (o.k === 'trap' ? O.ly === 'gm' : (o.ly || 'tok') === O.ly);
  // dragging the map itself
  const panGesture = (e, tap) => {
    const v0 = [B.V.tx, B.V.ty, e.clientX, e.clientY];
    return {
      move(x, y, ev, moved) {
        if (!moved) return;
        B.V.tx = v0[0] + ev.clientX - v0[2];
        B.V.ty = v0[1] + ev.clientY - v0[3];
        B.applyView();
      },
      up: (x, y, ev, moved, c, p) => !moved && !c && !p && tap && tap(),
    };
  };

  /* ---------------------------------------------------- the gestures */
  H.down = ({ e, wx, wy, tokEl, tool: t }) => {
    if (space) return panGesture(e);
    const at = (sel) => e.target.closest && e.target.closest(sel);
    if (t === 'measure') return measureDown(wx, wy);
    if (['select', 'light', 'pin', 'trap'].includes(t)) {
      const hd = at('[data-h]');
      if (hd) return handleDown(hd.dataset.h, wx, wy);
      const door = at('[data-door]');
      if (door) return panGesture(e, () => toggleDoor(door.dataset.door));
      const obEl = at('[data-obj]');
      const o = obEl && S.objs.get(obEl.dataset.obj);
      if (o && reachable(o)) {
        const key = 'o:' + o.id;
        const had = pick.has(key);
        if (e.shiftKey || e.ctrlKey || e.metaKey) return panGesture(e, () => mine(o) && togglePick(key));
        if (!mine(o) || o.lock) {
          return panGesture(e, () => {
            if (o.k === 'pin') return openPin(o.id);
            if (!mine(o)) return;
            Board.selectTok(null);
            setPick(had ? [] : [key]);
          });
        }
        let g = null;
        return {
          move(x, y, ev, moved) {
            if (moved && !g) {
              if (!had) {
                Board.selectTok(null);
                setPick([key]);
              }
              g = dragPicked(wx, wy);
            }
            if (g) g.move(x, y, ev, moved);
          },
          up(x, y, ev, moved, c, p) {
            if (g) return g.up(x, y, ev, moved, c, p);
            if (moved || c || p) return;
            Board.selectTok(null);
            setPick(had ? [] : [key]);
            if (o.k === 'pin' && !had) openPin(o.id);
          },
        };
      }
    }
    const tap = (fn) => panGesture(e, fn);
    switch (t) {
      case 'walls':
        return isDm() ? wallsDown(wx, wy) : null;
      case 'draw':
        return mayDraw() ? drawDown(wx, wy, e) : null;
      case 'fog':
        return isDm() ? fogDown(wx, wy) : null;
      case 'area':
        return marquee(wx, wy);
      case 'patch':
        return mayDraw() ? boxDown(wx, wy, (b) => objSvg(Object.assign({ id: 'draft', k: 'shape', sh: O.area, pat: O.pat }, b)), (b) => add(Object.assign({ k: 'shape', sh: O.area, pat: O.pat }, b))) : null;
      case 'trap':
        return isDm() ? boxDown(wx, wy, (b) => objSvg(Object.assign({ id: 'draft', k: 'trap' }, b)), (b) => add(Object.assign({ k: 'trap', armed: 1, once: 1, say: '', roll: '' }, b, { ly: 'gm' })).then((id) => {
          setTool('select');
          O.ly = 'gm';
          setTimeout(() => openTrap(id), 60);
        })) : null;
      case 'align':
        return isDm() ? boxDown(wx, wy, (b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#ffd23e" fill-opacity="0.2" stroke="#ffd23e" stroke-width="${2 / B.V.z}"/>`, (b) => alignSheet(b), false) : null;
      case 'light':
        return isDm() ? tap(() => add({ k: 'light', x: r1(wx), y: r1(wy), b: O.b, d: O.d, color: O.lc, cone: O.cone, rot: 0, on: 1, ly: 'gm' }).then((id) => setTimeout(() => setPick(['o:' + id]), 60))) : null;
      case 'pin':
        return isDm() ? tap(() => pinSheet(null, wx, wy)) : null;
      case 'text':
        return mayDraw() ? tap(() => textSheet(null, wx, wy)) : null;
      case 'stamp':
        return mayDraw() && stamp ? tap(() => putStamp(wx, wy)) : null;
      case 'fx': {
        const beam = Fx.LINES.includes(O.fx);
        const go = (z) => Fx.send(Object.assign(Fx.pick(O.fx), { c: O.fxc, x: Math.round(wx), y: Math.round(wy), x2: Math.round(z[0]), y2: Math.round(z[1]), s: O.scale }));
        if (!beam) return tap(() => go([wx, wy]));
        let z = [wx, wy];
        draft = { svg: () => line([[wx, wy], z], Fx.COLORS[O.fxc][0]) };
        return {
          move(x, y) {
            z = [x, y];
            B.renderFx();
          },
          up(x, y, ev, moved, c, p) {
            draft = null;
            B.renderFx();
            if (moved && !c && !p) go(z);
          },
        };
      }
      case 'select': {
        const tk = tokEl && S.tokens.get(tokEl.dataset.id);
        if (tk) {
          if (O.ly !== 'tok') return null;
          const key = 't:' + tk.id;
          if (e.shiftKey || e.ctrlKey || e.metaKey) return tap(() => B.canMove(tk) && togglePick(key));
          if (!pick.has(key) && tk.grp && B.canMove(tk)) {
            Board.selectTok(null);
            setPick([key]);
          }
          if (pick.has(key) && pick.size > 1) {
            const g = dragPicked(wx, wy);
            if (g) return {
              move: g.move,
              up(x, y, ev, moved, c, p) {
                if (moved || c || p) return g.up(x, y, ev, moved, c, p);
                draft = null;
                clearPick();
                Board.selectTok(tk.id);
              },
            };
          }
          if (pick.size) clearPick();
          return null;
        }
        if (e.shiftKey) return marquee(wx, wy);
        // a tap beside what's picked lets go of it; dragging still moves the map
        if (pick.size) return tap(clearPick);
      }
    }
    return null;
  };
  function togglePick(key) {
    const sel = Board.selected();
    const start = sel && !pick.size ? 't:' + sel : null;
    if (sel) Board.selectTok(null);
    if (start) pickAdd(start);
    pickAdd(key, !pick.has(key));
    B.renderTokens();
    draw();
    B.renderHud();
  }

  /* ---------------------------------------------------- picked: actions */
  let clip = Store.LS.get('tt.clip', null);
  const targets = () => {
    const sel = Board.selected();
    return pick.size ? picked() : sel && S.tokens.has(sel) ? [{ t: S.tokens.get(sel), k: 't:' + sel }] : [];
  };
  function copy() {
    const out = targets().filter((x) => x.o || S.dm || Board.ownsToken(x.t)).map((x) => ({ k: x.o ? 'objs' : 'tokens', d: Store.clone(raw(x.o ? S.objs : S.tokens, (x.o || x.t).id)) }));
    if (!out.length) return false;
    clip = { items: out, size: B.grid.size };
    if (Store.sizeOf(clip) < 400000) Store.LS.set('tt.clip', clip);
    K().toast(out.length === 1 ? 'Copied.' : `Copied ${out.length} things.`);
    return true;
  }
  function paste(at) {
    const items = ((clip && clip.items) || []).filter((i) => (i.k === 'objs' ? mayDraw() : S.dm || i.d.kind !== 'pc'));
    if (!items.length) return K().toast('Nothing copied yet.');
    const ctr = (i) => (i.k === 'objs' ? (i.d.w ? [num(i.d.x) + num(i.d.w) / 2, num(i.d.y) + num(i.d.h) / 2] : [num(i.d.x), num(i.d.y)]) : B.geo.tokenCenter(i.d));
    const cs = items.map(ctr);
    const mx = (Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2;
    const my = (Math.min(...cs.map((c) => c[1])) + Math.max(...cs.map((c) => c[1]))) / 2;
    const to = at || lastPointer || B.cellCenter(...Board.viewCenterCell());
    const [c0, r0] = B.geo.at(mx, my);
    const [c2, r2] = B.geo.at(...to);
    return Store.Act.ensureScene().then((scene) => {
      const keys = [];
      const grps = {};
      const steps = items.map((i, n) => {
        const id = Store.uid(i.k === 'objs' ? 'o' : 't');
        const d = Object.assign(Store.clone(i.d), { scene, ts: Date.now() + n });
        if (d.grp) d.grp = grps[d.grp] = grps[d.grp] || Store.uid('g');
        if (i.k === 'objs') {
          d.by = S.me.pk;
          d.x = r1(num(d.x) + (c2 - c0) * B.grid.size);
          d.y = r1(num(d.y) + (r2 - r0) * B.grid.size);
          if (!S.dm && !['map', 'tok'].includes(d.ly)) d.ly = 'tok';
        } else {
          d.c = (d.c || 0) + c2 - c0;
          d.r = (d.r || 0) + r2 - r0;
          if (!S.dm) d.owner = S.me.pk;
        }
        keys.push((i.k === 'objs' ? 'o:' : 't:') + id);
        return { p: i.k + '/' + id, t: 'set', d };
      });
      change(steps, 'Paste');
      setTimeout(() => {
        Board.selectTok(null);
        setPick(keys);
      }, 60);
    });
  }
  function eachPicked(fnO, fnT, label) {
    const steps = [];
    targets().forEach((x) => {
      if (x.o && mine(x.o)) {
        const d = fnO && fnO(x.o);
        if (d) steps.push({ p: 'objs/' + x.o.id, t: 'upd', d });
      } else if (x.t && (S.dm || Board.ownsToken(x.t))) {
        const d = fnT && fnT(x.t);
        if (d) steps.push({ p: 'tokens/' + x.t.id, t: 'upd', d });
      }
    });
    if (steps.length) change(steps, label);
    draw();
  }
  function removePicked() {
    const steps = [];
    targets().forEach((x) => {
      if (x.o && mine(x.o)) steps.push({ p: 'objs/' + x.o.id, t: 'del' });
      else if (x.t && (S.dm || Board.ownsToken(x.t))) {
        steps.push({ p: 'tokens/' + x.t.id, t: 'del' });
        S.init.forEach((e) => e.tok === x.t.id && Store.Act.initRemove(e.id));
      }
    });
    if (!steps.length) return;
    change(steps, 'Remove');
    pick.clear();
    Board.selectTok(null);
    draw();
    B.renderHud();
    K().toast(`${steps.length === 1 ? 'Removed' : 'Removed ' + steps.length + ' things'}. Undo brings ${steps.length === 1 ? 'it' : 'them'} back.`);
  }
  function order(front) {
    const zs = objList().map((o) => num(o.z));
    const z = front ? Math.max(0, ...zs) + 1 : Math.min(0, ...zs) - 1;
    eachPicked(() => ({ z }), () => ({ top: front ? 1 : 0 }), 'Order');
  }
  function group() {
    const list = targets();
    const had = list.some((x) => (x.o || x.t).grp);
    if (!had && list.length < 2) return K().toast('Pick two or more things to group.');
    const g = had ? null : Store.uid('g');
    eachPicked(() => ({ grp: g }), () => ({ grp: g }), 'Group');
    K().toast(had ? 'Ungrouped.' : 'Grouped: they’re picked up together now.');
  }
  const turned = (x, deg) => ({ rot: (((num(x.rot) + deg) % 360) + 360) % 360 });
  const rotate = (deg) => eachPicked((o) => turned(o, deg), (t) => turned(t, deg), 'Turn');
  function align(how) {
    const list = targets();
    if (list.length < 2) return;
    const b = (x) => (x.t ? { x: num(x.t.c), y: num(x.t.r), w: num(x.t.size, 1), h: num(x.t.size, 1) } : box(x.o));
    const toks = list.filter((x) => x.t);
    const use = toks.length >= 2 ? toks : list.filter((x) => x.o);
    const bs = use.map(b);
    const steps = [];
    const set = (x, p) => steps.push(x.t ? { p: 'tokens/' + x.t.id, t: 'upd', d: Object.fromEntries(Object.entries(p).map(([k, v]) => [k === 'x' ? 'c' : 'r', Math.round(v)])) } : { p: 'objs/' + x.o.id, t: 'upd', d: p });
    if (how === 'row' || how === 'colm') {
      const [k, w, k2] = how === 'row' ? ['x', 'w', 'y'] : ['y', 'h', 'x'];
      const sorted = use.map((x, i) => [x, bs[i]]).sort((p, q) => p[1][k] - q[1][k]);
      let pos = sorted[0][1][k];
      const base = sorted[0][1][k2];
      sorted.forEach(([x, q]) => {
        set(x, { [k]: r1(pos), [k2]: base });
        pos += Math.max(1, q[w]) + (x.t ? 0 : B.grid.size * 0.1);
      });
    } else {
      const v = { left: Math.min(...bs.map((q) => q.x)), right: Math.max(...bs.map((q) => q.x + q.w)), top: Math.min(...bs.map((q) => q.y)), bottom: Math.max(...bs.map((q) => q.y + q.h)) }[how];
      use.forEach((x, i) => set(x, how === 'left' ? { x: v } : how === 'right' ? { x: r1(v - bs[i].w) } : how === 'top' ? { y: v } : { y: r1(v - bs[i].h) }));
    }
    change(steps, 'Line up');
  }

  /* ------------------------------------------------------- the toolbox */
  // [id, icon, label, DM only]
  const TOOLS = [
    ['area', 'marquee', 'Pick several', 0], ['draw', 'edit', 'Draw', 0], ['text', 'text', 'Write', 0], ['pics', 'image', 'Pictures', 0], ['patch', 'patch', 'Colored area', 0], ['fx', 'burst', 'Magic effect', 0],
    ['walls', 'wall', 'Walls and doors', 1], ['light', 'lamp', 'Lights', 1], ['fog', 'eye-off', 'Fog brush', 1], ['pin', 'pin', 'Pins', 1], ['trap', 'trap', 'Traps', 1], ['align', 'grid', 'Line up grid', 1],
  ];
  H.toolboxOpen = () => boxOpen || TOOLS.some((t) => t[0] === tool());
  function toolboxHtml() {
    const dm = isDm();
    const can = mayDraw();
    return `<div class="tb-head"><b>Map tools</b><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="toolbox" aria-label="Close">${icon('x')}</button></div>
      <div class="tb-grid">${TOOLS.filter((t) => (t[3] ? dm : t[0] === 'area' || can)).map((t) => `<button type="button" data-act="lt" data-t="${t[0]}" aria-pressed="${tool() === t[0]}">${icon(t[1])}<span>${t[2]}</span></button>`).join('')}</div>
      <div class="tb-row"><span class="small muted">Work on</span><div class="seg">${LAYERS.filter((l) => dm || l[0] === 'tok' || l[0] === 'map').map((l) => `<button type="button" data-act="ly" data-ly="${l[0]}" title="${l[2]}" aria-pressed="${O.ly === l[0]}">${l[1]}</button>`).join('')}</div></div>
      <div class="tb-row"><button type="button" class="btn btn-sm" data-act="undo" ${past.length ? '' : 'disabled'}>${icon('undo')} Undo</button><button type="button" class="btn btn-sm" data-act="redo" ${future.length ? '' : 'disabled'}>${icon('redo')} Redo</button>${clip ? '<button type="button" class="btn btn-sm" data-act="paste">Paste</button>' : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="keys-help">Shortcuts</button></div>
      ${dm ? `<div class="tb-row"><button type="button" class="chip" data-act="pause" aria-pressed="${!!S.game.pause}">${S.game.pause ? 'Players’ movement paused' : 'Pause players’ movement'}</button><button type="button" class="chip" data-act="preview" aria-pressed="${!!B.preview}">${B.preview ? 'Seeing it as players' : 'See it as players'}</button><button type="button" class="btn btn-ghost btn-sm" data-act="scene-set">Scene settings</button></div>` : ''}`;
  }
  H.hud = () => {
    const el = B.root.querySelector('.toolbox');
    if (!el) return;
    el.hidden = !boxOpen;
    if (boxOpen) {
      const h = toolboxHtml();
      if (el._h !== h) {
        el._h = h;
        el.innerHTML = h;
      }
    }
    // which things answer to a tap
    B.root.dataset.ly = ['select', 'light', 'pin', 'trap'].includes(tool()) ? O.ly : 'none';
    B.root.classList.toggle('tool-draw', !['select', 'measure', 'ping', 'template'].includes(tool()));
    B.root.classList.toggle('is-preview', !!B.preview);
  };
  const seg = (act, list, cur) => `<div class="seg">${list.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
  const dots = (act, cur, none) => `<div class="dots">${none ? `<button type="button" class="dot none" data-act="${act}" data-v="" aria-pressed="${!cur}" aria-label="None">×</button>` : ''}${COLORS.map((c) => `<button type="button" class="dot" style="--c:${c}" data-act="${act}" data-v="${c}" aria-pressed="${cur === c}" aria-label="Color ${c}"></button>`).join('')}</div>`;
  const chip = (act, on, label) => `<button type="button" class="chip" data-act="${act}" aria-pressed="${!!on}">${label}</button>`;
  const bar = (title, hint, body) => `<div class="aimbar toolbar"><div class="main"><div class="title">${title}</div>${hint ? `<div class="small muted">${hint}</div>` : ''}</div>${body}<div class="btn-row">${poly ? '<button type="button" class="btn btn-primary btn-sm" data-act="poly-done">Finish shape</button>' : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="tool-done">Done</button></div></div>`;
  const LAMPS = [['Candle', 5, 5, '#ffc97a'], ['Torch', 20, 20, '#ffb45e'], ['Lamp', 15, 30, '#ffd9a0'], ['Hooded lantern', 30, 30, '#ffd9a0'], ['Bullseye lantern', 60, 60, '#ffe3b0', 60], ['Campfire', 30, 30, '#ff9a4a'], ['Light spell', 20, 20, '#ffffff'], ['Daylight spell', 60, 60, '#fff7d6'], ['Moonlight', 0, 40, '#9fb8ff'], ['Magic glow', 10, 10, '#b98ee0'], ['Fungus glow', 0, 15, '#7fe0a0'], ['Burning creature', 30, 30, '#ff7a3a']];
  H.bottom = () => {
    // on a phone the open toolbox and a tool's own bar would lie on top of each other
    if (boxOpen && window.matchMedia('(max-width: 959px)').matches) return '';
    if (pick.size) return pickBar();
    switch (tool()) {
      case 'draw':
        return bar('Draw', O.draw === 'poly' ? 'Tap the corners, then the first one again.' : 'Drag on the map. Hold Shift to keep to the grid.', seg('o-draw', [['free', 'Freehand'], ['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Box'], ['oval', 'Oval'], ['poly', 'Shape']], O.draw) + `<div class="tb-row"><span class="small muted">Line</span>${dots('o-stroke', O.stroke)}</div><div class="tb-row"><span class="small muted">Fill</span>${dots('o-fill', O.fill, 1)}</div>` + seg('o-sw', [[2, 'Fine'], [5, 'Medium'], [12, 'Thick'], [28, 'Broad']], O.sw) + `<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="draw-clear">Clear ${S.dm ? 'all' : 'my'} drawings</button></div>`);
      case 'text':
        return bar('Write on the map', 'Tap where the words should go.', `<div class="tb-row">${dots('o-stroke', O.stroke)}</div>`);
      case 'stamp':
        if (!stamp) return '';
        return `<div class="aimbar toolbar stampbar"><div class="main"><div class="title">${esc(stamp.n)}</div><div class="small muted">Tap the map to put it there, and again for another one.</div></div>
          <div class="btn-row"><span class="mini-pic">${Pics.url(stamp.id) ? `<img alt="" src="${esc(Pics.url(stamp.id))}" style="transform:rotate(${stamp.rot}deg)">` : ''}</span><button type="button" class="btn btn-sm" data-act="st-rot">Turn</button><button type="button" class="btn btn-sm btn-icon" data-act="st-less" aria-label="Smaller" title="Smaller">−</button><button type="button" class="btn btn-sm btn-icon" data-act="st-more" aria-label="Bigger" title="Bigger">+</button><button type="button" class="btn btn-sm" data-act="lt" data-t="pics">${icon('image')} Another</button></div>
          <div class="btn-row">${chip('st-snap', stamp.snap, 'On the grid')}${chip('st-mix', stamp.mix, 'Mix them up')}<button type="button" class="btn btn-primary btn-sm" data-act="tool-done">Done</button></div></div>`;
      case 'patch':
        return bar('Colored area', 'Drag it out on the map.', seg('o-area', [['circle', 'Round'], ['rect', 'Box'], ['cone', 'Cone']], O.area) + `<select data-sel="pat" aria-label="Pattern">${Object.entries(PATTERNS).map(([k, p]) => `<option value="${k}" ${O.pat === k ? 'selected' : ''}>${p[0]}</option>`).join('')}</select>`);
      case 'fx':
        return bar('Magic effect', Fx.LINES.includes(O.fx) ? 'Drag from where it starts to where it goes.' : 'Tap the map. Everyone sees it.', `<div class="grid2"><select data-sel="fx" aria-label="Effect">${Object.entries(Fx.KINDS).map(([k, n]) => `<option value="${k}" ${O.fx === k ? 'selected' : ''}>${n}</option>`).join('')}${Fx.own().map((x, i) => `<option value="own:${i}" ${O.fx === 'own:' + i ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}</select><select data-sel="fxc" aria-label="Color">${Object.entries(Fx.COLORS).map(([k, c]) => `<option value="${k}" ${O.fxc === k ? 'selected' : ''}>${c[1]}</option>`).join('')}</select></div>` + seg('o-scale', [[0.6, 'Small'], [1, 'Medium'], [2, 'Large'], [3.5, 'Huge']], O.scale) + `<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="fx-own">${/^own:/.test(O.fx) ? 'Change this effect' : 'Make your own'}</button></div>`);
      case 'walls': {
        const kinds = Object.entries(Geo.KINDS);
        const w = wallSel >= 0 && B.walls().find((q) => q.i === wallSel);
        if (w) return bar(Geo.KINDS[w.k] + (Geo.isDoor(w.k) ? (w.open ? ' · open' : ' · closed') : ''), '', seg('w-kind', kinds.slice(0, 4), w.k) + seg('w-kind', kinds.slice(4), w.k) + `<div class="btn-row">${Geo.isDoor(w.k) ? `<button type="button" class="btn btn-sm" data-act="w-open">${w.open ? 'Close it' : 'Open it'}</button>` : ''}${w.k === 'x' ? '<button type="button" class="btn btn-sm" data-act="w-flip">Turn it round</button>' : ''}<button type="button" class="btn btn-danger btn-sm" data-act="w-del">${icon('trash')} Remove</button></div>`);
        return bar('Walls and doors', O.wallHow === 'poly' ? 'Tap corner after corner, twice on the last one to stop. Tap a wall to change it.' : 'Drag to draw. Tap a wall to change or remove it.', seg('o-wall', kinds.slice(0, 4), O.wall) + seg('o-wall', kinds.slice(4), O.wall) + seg('o-wallHow', [['line', 'Line'], ['poly', 'Corners'], ['rect', 'Room'], ['round', 'Round'], ['free', 'Freehand']], O.wallHow) + `<div class="btn-row">${chip('w-snap', O.wallSnap, 'Keep to the grid')}<button type="button" class="btn btn-ghost btn-sm" data-act="w-clear">Remove all walls</button></div>`);
      }
      case 'light':
        return bar('Lights', B.lightMode() === 'day' ? 'Tap to place one. Lights matter for sight once the scene is dark (Scene settings).' : 'Tap to place one.', `<select data-sel="lamp" aria-label="Kind of light"><option value="">Choose a light…</option>${LAMPS.map((l, i) => `<option value="${i}" ${O.b === l[1] && O.d === l[2] && O.cone === (l[4] || 0) && O.lc === l[3] ? 'selected' : ''}>${l[0]} (${l[1]}/${l[2]} ft${l[4] ? ', ' + l[4] + '°' : ''})</option>`).join('')}</select>`);
      case 'fog':
        return bar('Fog brush', O.fogHow === 'poly' ? 'Tap the corners, then the first one again.' : 'Drag over the map.', seg('o-fogMode', [['reveal', 'Show'], ['hide', 'Cover'], ['auto', 'Back to normal']], O.fogMode) + seg('o-fogHow', [['brush', 'Brush'], ['rect', 'Box'], ['poly', 'Shape']], O.fogHow) + (O.fogHow === 'brush' ? seg('o-fogSize', [[1, '1'], [3, '3'], [5, '5'], [9, '9']], O.fogSize) + chip('o-round', O.fogRound, 'Round brush') : '') + `<div class="btn-row"><button type="button" class="btn btn-sm" data-act="fog-cover">Cover everything</button><button type="button" class="btn btn-sm" data-act="fog-lift">${B.scene.fog && B.scene.fog.open ? 'Bring the fog back' : 'Show everything'}</button></div>`);
      case 'pin':
        return bar('Pins', 'Tap where the pin goes. Tap a pin to read it, drag it to move it.', '');
      case 'trap':
        return bar('Traps', 'Drag a box, or tap one square. It goes off when a token steps in.', '');
      case 'align':
        return bar('Line up the grid', 'Drag a box exactly over 3 by 3 of the map’s own squares. Zoom in first.', '');
      case 'area':
        return bar('Pick several', 'Drag a box around them. On a computer, hold Shift instead.', '');
      case 'measure':
        return bar('Measure', 'Drag across the map.' + (O.ms === 'line' ? ' Press Space for a corner.' : ''), seg('o-ms', [['line', 'Line'], ['circle', 'Circle'], ['square', 'Square'], ['cone', 'Cone']], O.ms) + seg('o-msSnap', [['cell', 'Middles'], ['corner', 'Corners'], ['free', 'Free']], O.msSnap) + `<div class="btn-row">${chip('ms-stick', O.msStick, 'Stays until the next one')}${chip('ms-share', O.msShare, O.msShare ? 'Everyone sees it' : 'Only I see it')}</div>`);
    }
    if (B.preview) {
      const t = S.tokens.get(B.preview);
      return `<div class="aimbar"><div class="main"><div class="title">${t ? 'What ' + esc(B.tokInfo(t).name) + ' sees' : 'The table as the players see it'}</div></div><div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="preview">Back to the DM’s view</button></div></div>`;
    }
    return '';
  };
  const NAME = { draw: 'Drawing', shape: 'Colored area', text: 'Words', img: 'Picture', light: 'Light', pin: 'Pin', trap: 'Trap' };
  function pickBar() {
    const list = picked();
    if (!list.length) return '';
    const objs = list.filter((x) => x.o).map((x) => x.o);
    const toks = list.filter((x) => x.t).map((x) => x.t);
    const one = list.length === 1 && objs[0];
    const title = one ? esc(one.name || NAME[one.k] || 'Thing') : `${list.length} picked${toks.length ? ` · ${toks.length} token${toks.length === 1 ? '' : 's'}` : ''}`;
    const lk = objs.length && objs.every((o) => o.lock);
    const b = (act, ic, l, extra) => `<button type="button" class="btn btn-sm" data-act="${act}" ${extra || ''}>${ic ? icon(ic) : ''} ${l}</button>`;
    const solid = objs.some((o) => !['light', 'pin', 'trap'].includes(o.k));
    const grouped = list.some((x) => (x.o || x.t).grp);
    const allHid = objs.length && objs.every((o) => o.hid);
    const tokHid = toks.length && toks.every((t) => t.hidden);
    return `<div class="aimbar toolbar pickbar"><div class="main"><div class="title">${title}</div></div>
      <div class="btn-row">${one ? b('pk-edit', 'edit', 'Edit') : ''}${one && one.k === 'light' ? b('pk-lamp', 'lamp', one.on === 0 ? 'Light it' : 'Put it out') : ''}
      ${solid ? b('pk-front', '', 'To front') + b('pk-back', '', 'To back') + b('pk-rot', '', 'Turn') + b('pk-flip', '', 'Flip') : ''}
      ${isDm() && objs.length ? b('pk-hide', allHid ? 'eye' : 'eye-off', allHid ? 'Show to players' : 'Hide') : ''}${isDm() && toks.length ? b('pk-thide', tokHid ? 'eye' : 'eye-off', tokHid ? 'Show tokens' : 'Hide tokens') : ''}
      ${objs.length ? b('pk-lock', '', lk ? 'Unlock' : 'Lock') : ''}${list.length > 1 || grouped ? b('pk-group', '', grouped ? 'Ungroup' : 'Group') : ''}
      ${toks.length > 1 && isDm() ? b('pk-init', 'hourglass', 'Roll initiative') + b('pk-dmg', '', 'Damage or heal') : ''}${toks.length > 1 ? b('pk-align', '', 'In a row', 'data-v="row"') + b('pk-num', '', 'Number them') : ''}
      ${list.length > 1 && !toks.length ? [['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom'], ['row', 'Across'], ['colm', 'Down']].map(([v, l]) => b('pk-align', '', l, `data-v="${v}"`)).join('') : ''}
      ${b('pk-dup', 'copy', 'Copy')}<button type="button" class="btn btn-danger btn-sm" data-act="pk-del">${icon('trash')} Remove</button><button type="button" class="btn btn-ghost btn-sm" data-act="pk-done">Done</button></div>
      ${isDm() && solid ? `<div class="tb-row"><span class="small muted">Layer</span>${seg('pk-ly', LAYERS.map((l) => [l[0], l[1]]), objs.every((o) => o.ly === objs[0].ly) ? objs[0].ly : '')}</div>` : ''}</div>`;
  }
  function pickTool(t) {
    if (window.matchMedia('(max-width: 959px)').matches) boxOpen = false;
    if (t === 'pics') {
      B.renderHud();
      return openPictures();
    }
    poly = null;
    wallSel = -1;
    if (t !== 'select') setPick([]);
    if (['draw', 'text', 'patch', 'walls', 'fog', 'measure'].includes(t)) Board.selectTok(null);
    setTool(tool() === t ? 'select' : t);
  }
  const OPT = { 'o-draw': 'draw', 'o-stroke': 'stroke', 'o-fill': 'fill', 'o-sw': 'sw', 'o-area': 'area', 'o-scale': 'scale', 'o-wall': 'wall', 'o-wallHow': 'wallHow', 'o-fogMode': 'fogMode', 'o-fogHow': 'fogHow', 'o-fogSize': 'fogSize', 'o-ms': 'ms', 'o-msSnap': 'msSnap' };
  const flip = (k) => {
    O[k] = O[k] ? 0 : 1;
    saveO();
  };
  H.act = (a, b) => {
    const k = K();
    if (a === 'fx-own') return ownFxSheet(), true;
    if (OPT[a]) {
      const v = b.dataset.v;
      O[OPT[a]] = ['sw', 'scale', 'fogSize'].includes(OPT[a]) ? Number(v) : v;
      poly = null;
      saveO();
      B.renderHud();
      B.renderFx();
      return true;
    }
    if (/^st-/.test(a) && stamp) {
      stampAct(a);
      B.renderHud();
      return true;
    }
    switch (a) {
      case 'toolbox':
        boxOpen = !boxOpen;
        break;
      case 'lt':
        pickTool(b.dataset.t);
        break;
      case 'ly':
        O.ly = b.dataset.ly;
        saveO();
        setPick([]);
        if (O.ly !== 'tok') {
          Board.selectTok(null);
          k.toast(`Working on “${LAYERS.find((l) => l[0] === O.ly)[1]}”. Tokens stay put until you go back to Tokens.`);
        }
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        redo();
        break;
      case 'paste':
        paste();
        break;
      case 'poly-done':
        finishPoly(poly && poly.kind === 'draw');
        break;
      case 'tool-done':
        poly = null;
        wallSel = -1;
        if (ruler) dropRuler();
        if (tool() === 'stamp' && stamp && stamp.ids.length === 1 && S.objs.has(stamp.ids[0])) {
          // just one: keep hold of it, so it can be made to fit
          setTool('select');
          setPick(['o:' + stamp.ids[0]]);
          break;
        }
        setTool('select');
        break;
      case 'pause':
        Store.Act.setGame({ pause: S.game.pause ? 0 : 1 });
        break;
      case 'preview':
        B.preview = B.preview ? null : '*';
        boxOpen = false;
        break;
      case 'scene-set':
        boxOpen = false;
        Table.sceneSettings(sid());
        break;
      case 'keys-help':
        keysSheet();
        break;
      case 'draw-clear': {
        const list = objList().filter((o) => o.k === 'draw' && mine(o));
        if (!list.length) k.toast('There are no drawings here.');
        else {
          change(list.map((o) => ({ p: 'objs/' + o.id, t: 'del' })), 'Clear drawings');
          k.toast(`Cleared ${k.plural(list.length, 'drawing')}. Undo brings them back.`);
        }
        break;
      }
      case 'w-kind': {
        const list = rawWalls().slice();
        const w = list[wallSel];
        if (w) {
          list[wallSel] = b.dataset.v === 'w' ? w.slice(0, 4) : w.slice(0, 4).concat([b.dataset.v]);
          setWalls(list, 'Change wall');
        }
        break;
      }
      case 'w-open':
        if (rawWalls()[wallSel]) toggleDoor(Geo.doorKey(rawWalls()[wallSel]));
        break;
      case 'w-flip': {
        const list = rawWalls().slice();
        const w = list[wallSel];
        if (w) {
          list[wallSel] = [w[2], w[3], w[0], w[1]].concat(w.slice(4));
          setWalls(list, 'Turn wall');
        }
        break;
      }
      case 'w-del':
        setWalls(rawWalls().filter((x, i) => i !== wallSel), 'Remove wall');
        wallSel = -1;
        break;
      case 'w-snap':
        flip('wallSnap');
        break;
      case 'w-clear':
        if (rawWalls().length) k.confirmSheet('Remove every wall and door here?', 'The map then hides nothing behind walls. Undo brings them back.', 'Remove them', () => setWalls([], 'Remove walls'));
        break;
      case 'o-round':
        flip('fogRound');
        break;
      case 'fog-cover':
        k.confirmSheet('Cover the whole map again?', 'Players forget what they explored here and see only what their heroes see right now.', 'Cover it', () => fogReset());
        break;
      case 'fog-lift':
        Store.Act.patchScene(sid(), { fog: { open: B.scene.fog && B.scene.fog.open ? 0 : 1 } });
        break;
      case 'ms-stick':
        flip('msStick');
        break;
      case 'ms-share':
        flip('msShare');
        shareRuler();
        break;
      case 'pk-done':
        setPick([]);
        break;
      case 'pk-del':
        removePicked();
        break;
      case 'pk-dup':
        if (copy()) paste(B.cellCenter(...Board.viewCenterCell()));
        break;
      case 'pk-front':
        order(true);
        break;
      case 'pk-back':
        order(false);
        break;
      case 'pk-rot':
        rotate(45);
        break;
      case 'pk-flip':
        eachPicked((o) => ({ flip: o.flip ? 0 : 1 }), (t) => ({ flip: t.flip ? 0 : 1 }), 'Flip');
        break;
      case 'pk-hide': {
        const on = !picked().filter((x) => x.o).every((x) => x.o.hid);
        eachPicked(() => ({ hid: on ? 1 : 0 }), null, 'Hide');
        break;
      }
      case 'pk-thide': {
        const toks = picked().filter((x) => x.t);
        const on = !toks.every((x) => x.t.hidden);
        toks.forEach((x) => Store.Act.hideToken(x.t.id, on));
        break;
      }
      case 'pk-lock': {
        const on = !picked().filter((x) => x.o).every((x) => x.o.lock);
        eachPicked(() => ({ lock: on ? 1 : 0 }), null, 'Lock');
        break;
      }
      case 'pk-group':
        group();
        break;
      case 'pk-ly':
        eachPicked(() => ({ ly: b.dataset.v }), null, 'Layer');
        O.ly = b.dataset.v;
        saveO();
        break;
      case 'pk-align':
        align(b.dataset.v);
        break;
      case 'pk-num': {
        const toks = picked().filter((x) => x.t && x.t.kind !== 'pc').map((x) => x.t).sort((p, q) => num(p.r) - num(q.r) || num(p.c) - num(q.c));
        change(toks.map((t, i) => ({ p: 'tokens/' + t.id, t: 'upd', d: { num: i + 1, name: String(t.name || 'Token').replace(/\s+\d+$/, '').slice(0, 34) + ' ' + (i + 1) } })), 'Number');
        break;
      }
      case 'pk-init':
        picked().forEach((x) => x.t && ![...S.init.values()].some((i) => i.tok === x.t.id || (x.t.char && i.char === x.t.char)) && k.rollTokenInit(x.t));
        break;
      case 'pk-dmg':
        massHp();
        break;
      case 'pk-lamp':
        eachPicked((o) => (o.k === 'light' ? { on: o.on === 0 ? 1 : 0 } : null), null, 'Light');
        break;
      case 'pk-edit': {
        const o = (picked()[0] || {}).o;
        if (o) editObj(o.id);
        break;
      }
      default:
        return false;
    }
    B.renderHud();
    draw();
    return true;
  };
  function massHp() {
    const ids = picked().filter((x) => x.t).map((x) => x.t.id);
    const { html, Sheet } = K();
    const go = (f) => {
      const n = Math.max(0, Math.floor(Number(document.getElementById('mhp').value) || 0));
      if (!n) return;
      ids.forEach((id) => S.tokens.has(id) && K().applyHp(S.tokens.get(id), f > 0 ? -Math.floor(n * f) : n));
      Sheet.close(true);
    };
    Sheet.open({
      title: 'Damage or heal them all',
      render: () => html`<p class="hint">${ids.filter((id) => S.tokens.has(id)).map((id) => B.tokInfo(S.tokens.get(id)).name).join(', ')}</p><form class="expr-row"><input type="number" id="mhp" min="0" inputmode="numeric" placeholder="Amount" aria-label="Amount"><button type="submit" class="btn btn-danger">Damage</button></form><div class="btn-row"><button type="button" class="btn btn-sm" data-act="half">Half damage</button><button type="button" class="btn btn-heal btn-sm" data-act="heal">Heal</button></div>`,
      submit: () => go(1),
      act: (a) => go(a === 'half' ? 0.5 : -1),
    });
  }

  /* --------------------------------------------------------- the sheets */
  function editObj(id) {
    const o = S.objs.get(id);
    if (!o) return;
    if (o.k === 'light') return lightSheet(id);
    if (o.k === 'pin') return pinSheet(id);
    if (o.k === 'trap') return openTrap(id);
    if (o.k === 'text') return textSheet(id);
    lookSheet(id);
  }
  const swatch = (act, c, on) => K().html`<button type="button" class="swatch" style="--c:${c}" data-act="${act}" data-c="${c}" aria-pressed="${on}" aria-label="Color ${c}"></button>`;
  const colorRow = (cur, act, none) => K().html`<div class="swatches">${none ? K().html`<button type="button" class="chip" data-act="${act}" data-c="" aria-pressed="${!cur}">None</button>` : ''}${COLORS.map((c) => swatch(act, c, cur === c))}</div>`;
  const noteField = (key) => K().html`<label class="field"><span>Your notes (only DMs see them)</span><textarea id="dmNote" data-key="${key}" maxlength="8000">${(S.dmdocs.get(key) || {}).body || ''}</textarea></label>`;
  const saveNote = (t) => t.id === 'dmNote' && Store.Act.dmNote(t.dataset.key, { body: t.value.slice(0, 8000) });
  function lookSheet(id) {
    const { html, Sheet } = K();
    Sheet.open({
      title: 'Change how it looks',
      live: ['objs'],
      render() {
        const o = S.objs.get(id);
        if (!o) return html`<p class="hint">It’s gone.</p>`;
        return html`<label class="field"><span>Name</span><input type="text" id="lkName" maxlength="40" value="${o.name || ''}"></label>
          ${o.k === 'draw' ? html`<div class="field"><span>Line</span>${colorRow(o.stroke, 'stroke', true)}</div><div class="field"><span>Fill</span>${colorRow(o.fill, 'fill', true)}</div><label class="field"><span>Line width</span><input type="range" id="lkSw" min="1" max="60" value="${num(o.sw, 4)}"></label>` : ''}
          ${o.k === 'shape' ? html`<div class="field"><span>Color</span>${colorRow(o.color, 'color', true)}</div><label class="field"><span>Pattern</span><select id="lkPat">${Object.entries(PATTERNS).map(([k, p]) => html`<option value="${k}" ${o.pat === k ? 'selected' : ''}>${p[0]}</option>`)}</select></label>` : ''}
          <label class="field"><span>See-through</span><input type="range" id="lkOp" min="0.1" max="1" step="0.05" value="${num(o.op, 1)}"></label>
          <div class="grid2"><label class="field"><span>Width (squares)</span><input type="number" id="lkW" step="0.1" min="0.1" value="${r1(num(o.w) / B.grid.size)}"></label><label class="field"><span>Height (squares)</span><input type="number" id="lkH" step="0.1" min="0.1" value="${r1(num(o.h) / B.grid.size)}"></label></div>
          <label class="field"><span>Turned (degrees)</span><input type="number" id="lkRot" step="5" value="${num(o.rot)}"></label>
          ${S.dm && o.ly === 'fore' ? html`<button type="button" class="chip" data-act="fade" aria-pressed="${o.fade !== 0}">Turns see-through when someone is under it</button>` : ''}
          ${S.dm ? noteField('o-' + id) : ''}`;
      },
      act(a, b) {
        const o = S.objs.get(id);
        if (!o) return;
        if (a === 'fade') return Store.Act.patchObj(id, { fade: o.fade === 0 ? 1 : 0 });
        if (['stroke', 'fill', 'color'].includes(a)) change([{ p: 'objs/' + id, t: 'upd', d: { [a]: b.dataset.c } }], 'Color');
      },
      change(t) {
        const g = B.grid.size;
        const d = { lkName: () => ({ name: t.value.trim().slice(0, 40) }), lkSw: () => ({ sw: Number(t.value) }), lkOp: () => ({ op: Number(t.value) }), lkPat: () => ({ pat: t.value, color: '' }), lkW: () => ({ w: Math.max(4, Number(t.value) * g) }), lkH: () => ({ h: Math.max(4, Number(t.value) * g) }), lkRot: () => ({ rot: Number(t.value) || 0 }) }[t.id];
        if (d) change([{ p: 'objs/' + id, t: 'upd', d: d() }], 'Change');
        saveNote(t);
      },
    });
  }
  function lightSheet(id) {
    const { html, Sheet } = K();
    Sheet.open({
      title: 'Light',
      live: ['objs'],
      render() {
        const o = S.objs.get(id);
        if (!o) return html`<p class="hint">It’s gone.</p>`;
        return html`<label class="field"><span>Kind</span><select id="ltLamp"><option value="">Your own</option>${LAMPS.map((l, i) => html`<option value="${i}">${l[0]}</option>`)}</select></label>
          <div class="grid2"><label class="field"><span>Bright light (ft)</span><input type="number" id="ltB" min="0" max="500" step="5" value="${num(o.b)}"></label><label class="field"><span>Then dim light (ft)</span><input type="number" id="ltD" min="0" max="500" step="5" value="${num(o.d)}"></label></div>
          <div class="grid2"><label class="field"><span>Cone (degrees, 0 = all round)</span><input type="number" id="ltC" min="0" max="360" step="5" value="${num(o.cone)}"></label><label class="field"><span>Points to (0 = up)</span><input type="number" id="ltR" step="15" value="${num(o.rot)}"></label></div>
          <div class="field"><span>Color</span><div class="swatches">${['#ffd9a0', '#ffb45e', '#ff7a3a', '#ffffff', '#fff7d6', '#9fb8ff', '#8fe3ff', '#b98ee0', '#7fe0a0', '#ff86c8'].map((c) => swatch('c', c, o.color === c))}</div></div>
          <button type="button" class="chip" data-act="on" aria-pressed="${o.on !== 0}">${o.on === 0 ? 'Out' : 'Lit'}</button>`;
      },
      act(a, b) {
        const o = S.objs.get(id);
        if (a === 'c') Store.Act.patchObj(id, { color: b.dataset.c });
        if (a === 'on' && o) Store.Act.patchObj(id, { on: o.on === 0 ? 1 : 0 });
      },
      change(t) {
        if (t.id === 'ltLamp' && t.value !== '') {
          const l = LAMPS[Number(t.value)];
          return Store.Act.patchObj(id, { b: l[1], d: l[2], color: l[3], cone: l[4] || 0 });
        }
        const d = { ltB: 'b', ltD: 'd', ltC: 'cone', ltR: 'rot' }[t.id];
        if (d) Store.Act.patchObj(id, { [d]: clamp(Number(t.value) || 0, d === 'rot' ? -360 : 0, 500) });
      },
    });
  }
  function textSheet(id, x, y) {
    const { html, Sheet } = K();
    const o = id ? S.objs.get(id) : null;
    const st = { text: o ? o.text : '', fs: o ? num(o.fs, 40) : O.text, font: o ? o.font || '' : O.font || '', c: o ? o.stroke : O.stroke };
    Sheet.open({
      title: 'Words on the map',
      render: () => html`<form class="stack"><label class="field"><span>Words</span><textarea id="txW" maxlength="400" rows="3">${st.text}</textarea></label>
        <label class="field"><span>Size</span><input type="range" id="txS" min="12" max="260" value="${st.fs}"></label>
        <div class="seg"><button type="button" data-act="font" data-v="" aria-pressed="${!st.font}">Plain</button><button type="button" data-act="font" data-v="fancy" aria-pressed="${st.font === 'fancy'}">Old book</button></div>
        <div class="field"><span>Color</span>${colorRow(st.c, 'c')}</div>
        <div class="btn-row end"><button type="submit" class="btn btn-primary">${o ? 'Save' : 'Put it there'}</button></div></form>`,
      act(a, b, e, redraw) {
        if (a === 'font') st.font = b.dataset.v;
        if (a === 'c') st.c = b.dataset.c;
        redraw();
      },
      input(t) {
        if (t.id === 'txS') st.fs = Number(t.value);
        if (t.id === 'txW') st.text = t.value;
      },
      submit() {
        const text = st.text.slice(0, 400);
        if (!text.trim()) return;
        const ls = text.split('\n');
        const d = { text, fs: st.fs, font: st.font, stroke: st.c, w: r1(Math.max(...ls.map((l) => l.length), 1) * st.fs * 0.56), h: r1(ls.length * st.fs * 1.2 + st.fs * 0.1) };
        Object.assign(O, { text: st.fs, font: st.font, stroke: st.c });
        saveO();
        if (o) change([{ p: 'objs/' + id, t: 'upd', d }], 'Words');
        else add(Object.assign({ k: 'text', x: r1(x), y: r1(y) }, d));
        Sheet.close(true);
      },
    });
    setTimeout(() => document.getElementById('txW') && document.getElementById('txW').focus(), 40);
  }
  function ownFxSheet() {
    const { html, Sheet } = K();
    const m = /^own:(\d+)$/.exec(O.fx || '');
    const i = m ? Number(m[1]) : -1;
    let o = Fx.cleanOwn(Fx.own()[i]);
    const opts = (l, cur) => Object.entries(l).map(([k, n]) => html`<option value="${k}" ${cur === k ? 'selected' : ''}>${n}</option>`);
    const range = (k, l, lo, hi, st) => html`<label class="field"><span>${l}</span><input type="range" data-f="${k}" min="${lo}" max="${hi}" step="${st}" value="${o[k]}"></label>`;
    const read = () => {
      const x = Object.assign({}, o);
      document.querySelectorAll('.sheet [data-f]').forEach((el) => (x[el.dataset.f] = el.value));
      o = Fx.cleanOwn(x);
    };
    const show = () => {
      const p = B.cellCenter(...Board.viewCenterCell());
      Fx.play({ k: 'own', o, x: p[0], y: p[1], s: O.scale });
    };
    Sheet.open({
      title: i >= 0 ? 'Your effect' : 'Make an effect',
      render: () => html`<form class="stack"><label class="field"><span>Name</span><input type="text" data-f="n" maxlength="30" value="${o.n}"></label>
        <div class="grid2"><label class="field"><span>Moves</span><select data-f="how">${opts(Fx.OWN_HOW, o.how)}</select></label><label class="field"><span>Looks</span><select data-f="look">${opts(Fx.OWN_LOOK, o.look)}</select></label>
        <label class="field"><span>Color</span><input type="color" data-f="c" value="${o.c}"></label><label class="field"><span>Second color</span><input type="color" data-f="c2" value="${o.c2}"></label>
        ${range('q', 'How many', 5, 250, 5)}${range('sp', 'Speed', 0.2, 10, 0.2)}${range('li', 'How long', 0.2, 4, 0.1)}${range('sz', 'Size', 0.03, 0.6, 0.01)}</div>
        <p class="hint">Your effects are kept on this device. Everyone at the table sees them when you use them.</p>
        <div class="btn-row"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn" data-act="try">Try it</button>${i >= 0 ? html`<button type="button" class="btn btn-ghost" data-act="del">Remove</button>` : ''}</div></form>`,
      act(a) {
        read();
        if (a === 'try') show();
        if (a === 'del') {
          Fx.saveOwn(Fx.own().filter((_, k) => k !== i));
          O.fx = 'burst';
          saveO();
          Sheet.close(true);
          B.renderHud();
        }
      },
      submit() {
        read();
        const l = Fx.own();
        if (i < 0 && l.length >= 20) return K().toast('You have 20 effects already. Remove one first.', 'warn');
        if (i >= 0 && l[i]) l[i] = o;
        else l.push(o);
        Fx.saveOwn(l);
        O.fx = 'own:' + (i >= 0 ? i : l.length - 1);
        saveO();
        Sheet.close(true);
        B.renderHud();
        show();
      },
    });
  }
  function alignSheet(b) {
    const { html, Sheet } = K();
    Sheet.open({
      title: 'Line up the grid',
      render: () => html`<form class="stack"><label class="field"><span>How many squares across was your box?</span><input type="number" id="alN" value="3" min="1" max="40" inputmode="numeric"></label><p class="hint">The grid then gets the size and place of the map’s own squares.</p><div class="btn-row end"><button type="submit" class="btn btn-primary">Line it up</button></div></form>`,
      submit() {
        const g = Geo.gridFromBox(b.x, b.y, b.x + b.w, b.y + b.h, clamp(Math.floor(Number(document.getElementById('alN').value) || 3), 1, 40));
        if (g.size < 8) return K().toast('That box is too small. Zoom in and try again.', 'warn');
        Sheet.close(true);
        change([{ p: 'scenes/' + sid(), t: 'upd', d: { grid: Object.assign({}, B.scene.grid, g) } }], 'Grid');
        setTool('select');
        K().toast('The grid is lined up. Undo puts it back.');
      },
    });
  }

  /* ------------------------------------------------------------- pins */
  function openPin(id) {
    const { html, Sheet, md } = K();
    const o = S.objs.get(id);
    if (!o) return;
    if (!o.text && o.page && S.journal.has(o.page) && !S.dm) return Table.openPage(o.page);
    Sheet.open({
      title: o.title || o.label || 'Pin',
      live: ['objs', 'journal', 'dmdocs'],
      render() {
        const p = S.objs.get(id);
        if (!p) return html`<p class="hint">It’s gone.</p>`;
        const pg = p.page && S.journal.get(p.page);
        const sc = p.scene2 && S.scenes.get(p.scene2);
        const n = S.dm && S.dmdocs.get('o-' + id);
        return html`${p.text ? html`<div class="prose md">${md(p.text)}</div>` : ''}${pg ? html`<button type="button" class="btn" data-act="page">${K().icon('book')} Open “${pg.title || 'page'}”</button>` : ''}
          ${n && n.body ? html`<div class="card"><div class="label">Your notes</div><div class="prose md">${md(n.body)}</div></div>` : ''}
          ${S.dm && sc ? html`<button type="button" class="btn" data-act="scene">${K().icon('map')} Go to “${sc.name}”</button>` : ''}
          ${!p.text && !pg && !(n && n.body) ? html`<p class="hint">Nothing is written here yet.</p>` : ''}
          ${mine(p) ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="edit">${K().icon('edit')} Edit</button><button type="button" class="btn btn-sm" data-act="see">${p.hid ? 'Show to players' : 'Hide from players'}</button></div>` : ''}`;
      },
      act(a) {
        const p = S.objs.get(id);
        if (!p) return;
        if (a === 'page') return Table.openPage(p.page);
        if (a === 'edit') return pinSheet(id);
        if (a === 'see') return Store.Act.patchObj(id, { hid: p.hid ? 0 : 1 });
        if (a === 'scene') {
          Sheet.close(true);
          Store.setView(p.scene2);
        }
      },
    });
  }
  function pinSheet(id, x, y) {
    const { html, Sheet, icon: ic } = K();
    const o = id ? S.objs.get(id) : {};
    const st = Object.assign({ label: '', title: '', text: '', tip: '', color: '#d9483a', sh: 'round', sz: 1, page: '', scene2: '', hid: 1 }, o);
    const scenes = [...S.scenes.values()].filter((s) => s.id !== sid());
    const pages = [...S.journal.values()].sort((a, b) => String(a.title).localeCompare(String(b.title)));
    Sheet.open({
      title: id ? 'Edit pin' : 'New pin',
      render: () => html`<form class="stack"><div class="grid2"><label class="field"><span>On the pin (up to 3 letters)</span><input type="text" id="pn-label" maxlength="3" value="${st.label || ''}"></label><label class="field"><span>Title</span><input type="text" id="pn-title" maxlength="60" value="${st.title || ''}"></label></div>
        <label class="field"><span>What it says</span><textarea id="pn-text" maxlength="8000" rows="4">${st.text || ''}</textarea></label>
        <label class="field"><span>Shown when the pointer rests on it</span><input type="text" id="pn-tip" maxlength="160" value="${st.tip || ''}"></label>
        <div class="grid2"><label class="field"><span>Opens a journal page</span><select id="pn-page"><option value="">None</option>${pages.map((j) => html`<option value="${j.id}" ${st.page === j.id ? 'selected' : ''}>${j.title || 'Untitled'}</option>`)}</select></label>
        <label class="field"><span>Leads to a scene (for you)</span><select id="pn-scene2"><option value="">None</option>${scenes.map((s) => html`<option value="${s.id}" ${st.scene2 === s.id ? 'selected' : ''}>${s.name}</option>`)}</select></label></div>
        <div class="field"><span>Color</span>${colorRow(st.color, 'c')}</div>
        <div class="grid2"><div class="field"><span>Shape</span><div class="seg">${[['round', 'Round'], ['square', 'Square'], ['diamond', 'Diamond']].map(([v, l]) => html`<button type="button" data-act="sh" data-v="${v}" aria-pressed="${st.sh === v}">${l}</button>`)}</div></div><label class="field"><span>Size</span><input type="range" id="pn-sz" min="0.5" max="3" step="0.25" value="${num(st.sz, 1)}"></label></div>
        <button type="button" class="chip" data-act="hid" aria-pressed="${!st.hid}">${st.hid ? 'Only you see it' : 'Everyone sees it'}</button>
        ${id && S.dm ? noteField('o-' + id) : ''}
        <div class="btn-row end">${id ? html`<button type="button" class="btn btn-danger" data-act="del">${ic('trash')} Remove</button>` : ''}<button type="submit" class="btn btn-primary">${id ? 'Save' : 'Place the pin'}</button></div></form>`,
      act(a, b, e, redraw) {
        if (a === 'c') st.color = b.dataset.c;
        if (a === 'sh') st.sh = b.dataset.v;
        if (a === 'hid') st.hid = st.hid ? 0 : 1;
        if (a === 'del') {
          Sheet.close(true);
          pick.clear();
          return change([{ p: 'objs/' + id, t: 'del' }], 'Remove pin');
        }
        redraw();
      },
      input(t) {
        if (t.id.startsWith('pn-')) st[t.id.slice(3)] = t.id === 'pn-sz' ? Number(t.value) : t.value;
      },
      change: saveNote,
      submit() {
        const d = { label: st.label, title: st.title, text: st.text, tip: st.tip, color: st.color, sh: st.sh, sz: st.sz, page: st.page, scene2: st.scene2, hid: st.hid ? 1 : 0 };
        if (id) change([{ p: 'objs/' + id, t: 'upd', d }], 'Pin');
        else add(Object.assign({ k: 'pin', x: r1(x), y: r1(y) }, d, { ly: 'fore' }));
        Sheet.close(true);
        if (!id) setTool('select');
      },
    });
  }

  /* ------------------------------------------------------------ traps */
  function openTrap(id) {
    const { html, Sheet, icon: ic } = K();
    Sheet.open({
      title: 'When a token steps in',
      live: ['objs'],
      render() {
        const o = S.objs.get(id);
        if (!o) return html`<p class="hint">It’s gone.</p>`;
        const doors = B.walls().filter((w) => Geo.isDoor(w.k));
        const hid = [...S.tokens.values()].filter((t) => t.scene === o.scene && t.hidden);
        const hidO = [...S.objs.values()].filter((x) => x.scene === o.scene && x.hid && x.id !== id);
        return html`<label class="field"><span>Name</span><input type="text" id="tr-name" maxlength="40" value="${o.name || ''}" placeholder="Pit trap"></label>
          <label class="field"><span>Say this in the chat</span><textarea id="tr-say" maxlength="500" placeholder="The floor gives way!">${o.say || ''}</textarea></label>
          <div class="grid2"><label class="field"><span>Roll</span><input type="text" id="tr-roll" maxlength="80" value="${o.roll || ''}" placeholder="2d6"></label><label class="field"><span>Save (tells the player)</span><input type="text" id="tr-save" maxlength="40" value="${o.save || ''}" placeholder="DC 13 Dexterity"></label></div>
          <div class="grid2"><label class="field"><span>Effect</span><select id="tr-fx"><option value="">None</option>${Object.entries(Fx.KINDS).filter(([k]) => !Fx.LINES.includes(k)).map(([k, n]) => html`<option value="${k}" ${o.fx === k ? 'selected' : ''}>${n}</option>`)}</select></label><label class="field"><span>Effect color</span><select id="tr-fxc">${Object.entries(Fx.COLORS).map(([k, c]) => html`<option value="${k}" ${(o.fxc || 'fire') === k ? 'selected' : ''}>${c[1]}</option>`)}</select></label></div>
          <label class="field"><span>Shows</span><select id="tr-show"><option value="">Nothing hidden</option>${hid.map((t) => html`<option value="t:${t.id}" ${o.show === 't:' + t.id ? 'selected' : ''}>Token: ${t.name || 'hero'}</option>`)}${hidO.map((x) => html`<option value="o:${x.id}" ${o.show === 'o:' + x.id ? 'selected' : ''}>${x.name || x.title || NAME[x.k]}</option>`)}<option value="gm" ${o.show === 'gm' ? 'selected' : ''}>This spot, marked on the map</option></select></label>
          ${doors.length ? html`<label class="field"><span>Doors</span><select id="tr-door"><option value="">Leave them</option>${doors.map((w, i) => html`<option value="${w.key}" ${o.door === w.key ? 'selected' : ''}>Open or close door ${i + 1} (${Geo.KINDS[w.k].toLowerCase()})</option>`)}</select></label>` : ''}
          <label class="field"><span>Goes off for</span><select id="tr-who"><option value="pc" ${o.who !== 'any' ? 'selected' : ''}>Heroes and players’ tokens</option><option value="any" ${o.who === 'any' ? 'selected' : ''}>Any token</option></select></label>
          <div class="btn-row"><button type="button" class="chip" data-act="once" aria-pressed="${!!o.once}">Only once</button><button type="button" class="chip" data-act="priv" aria-pressed="${!!o.priv}">Tell only me</button><button type="button" class="chip" data-act="armed" aria-pressed="${o.armed !== 0}">${o.armed === 0 ? 'Not set' : 'Set'}</button></div>
          ${noteField('o-' + id)}
          <p class="hint">It works while a DM has the table open.</p>
          <div class="btn-row end"><button type="button" class="btn btn-sm" data-act="test">Set it off now</button><button type="button" class="btn btn-danger btn-sm" data-act="del">${ic('trash')} Remove</button></div>`;
      },
      act(a) {
        const o = S.objs.get(id);
        if (!o) return;
        if (a === 'del') {
          Sheet.close(true);
          pick.clear();
          return change([{ p: 'objs/' + id, t: 'del' }], 'Remove trap');
        }
        if (a === 'test') return spring(o, null);
        Store.Act.patchObj(id, { [a]: a === 'armed' ? (o.armed === 0 ? 1 : 0) : o[a] ? 0 : 1 });
      },
      change(t) {
        saveNote(t);
        if (t.id.startsWith('tr-')) Store.Act.patchObj(id, { [t.id.slice(3)]: t.value });
      },
    });
  }
  function spring(o, t) {
    const who = t ? B.tokInfo(t).name : '';
    const priv = o.priv ? 1 : 0;
    const name = o.name || 'Something';
    const text = [who ? `${who} sets off ${o.name ? '“' + o.name + '”' : 'something'}.` : `${name} goes off.`, o.say, o.save ? `Save: ${o.save}.` : ''].filter(Boolean).join('\n');
    Store.Act.log({ kind: 'chat', who: name, text, priv, st: 'desc' });
    if (o.roll) {
      const r = Dice5.roll(o.roll);
      if (r) K().postRoll({ who: name, label: o.save ? `${name} (${o.save})` : name, rolls: [K().mk(r, 'Damage')], priv });
    }
    const [x, y] = t ? B.geo.tokenCenter(t) : [num(o.x) + num(o.w) / 2, num(o.y) + num(o.h) / 2];
    if (o.fx && Fx.KINDS[o.fx]) Fx.send({ k: o.fx, c: o.fxc || 'fire', x: Math.round(x), y: Math.round(y), s: 1 });
    if (o.show === 'gm') Store.Act.addObj({ scene: o.scene, k: 'shape', sh: 'rect', pat: 'plain', color: '#ff9d5c', x: o.x, y: o.y, w: o.w, h: o.h, ly: 'map', name });
    else if (o.show && o.show[1] === ':') {
      const shownId = o.show.slice(2);
      if (o.show[0] === 't' && S.tokens.has(shownId)) Store.Act.hideToken(shownId, false);
      else if (S.objs.has(shownId)) Store.Act.patchObj(shownId, { hid: 0 });
    }
    if (o.door) {
      const w = B.walls().find((q) => q.key === o.door);
      if (w) Store.Act.patchScene(o.scene, { open: { [o.door]: w.open ? 0 : 1 } });
    }
    if (o.once && t) Store.Act.patchObj(o.id, { armed: 0 });
  }
  // one DM's screen watches the traps (the first one, when several are open)
  const watcher = () => {
    if (!isDm()) return false;
    const dms = S.peers.filter((p) => p.presence && p.presence.dm === 1).map((p) => String(p.peer)).sort();
    const me = S.peers.find((p) => p.sameTab);
    return !me || !dms.length || dms[0] === String(me.peer);
  };
  const where = new Map();
  function watchTraps() {
    const traps = [...S.objs.values()].filter((o) => o.k === 'trap' && o.armed !== 0);
    const on = traps.length && watcher();
    S.tokens.forEach((t) => {
      const was = where.get(t.id);
      where.set(t.id, [t.scene, t.c, t.r]);
      if (!on || !was || was[0] !== t.scene || t.scene !== sid() || (was[1] === t.c && was[2] === t.r)) return;
      const now = B.geo.tokenCenter(t);
      const then = B.geo.tokenCenter(Object.assign({}, t, { c: was[1], r: was[2] }));
      const inside = (o, p) => p[0] > num(o.x) && p[0] < num(o.x) + num(o.w) && p[1] > num(o.y) && p[1] < num(o.y) + num(o.h);
      traps.forEach((o) => {
        if (o.scene !== t.scene || (o.who !== 'any' && t.kind !== 'pc' && !(Array.isArray(t.ctl) && t.ctl.length))) return;
        if (inside(o, now) && !inside(o, then)) spring(o, t);
      });
    });
    where.forEach((v, id) => !S.tokens.has(id) && where.delete(id));
  }

  /* -------------------------------------------------------- pictures */
  let shelf = null; // where the picture sheet was left, so the next one is a tap away
  function openPictures() {
    const { html, Sheet, icon: ic, toast, raw: rawHtml } = K();
    const st = (shelf = Object.assign(shelf || Pics.shelfState('art'), { q: '' }));
    const place = async (doc) => {
      const [x, y] = B.cellCenter(...Board.viewCenterCell());
      const g = B.grid.size;
      const k = doc.w0 && doc.h0 ? doc.h0 / doc.w0 : 1;
      const w = doc.cells ? doc.cells * g : g * 2;
      const d = Object.assign({ k: 'img', x: r1(x - w / 2), y: r1(y - (w * k) / 2), w: r1(w), h: r1(w * k) }, doc);
      delete d.cells;
      const id = await add(d);
      Sheet.close(true);
      setTool('select');
      if (UI.show) UI.show('table');
      O.ly = layerNow();
      setTimeout(() => setPick(['o:' + id]), 80);
    };
    ['scenery', 'pictures'].forEach((f) => Pics.need(f, true));
    const cur = Sheet.open({
      title: 'Pictures for the map',
      wide: true,
      live: ['files', 'maps'],
      render() {
        const q = st.q.trim();
        const lib = S.dm && S.files.size > 0;
        if (st.tab === 'lib' && !lib) st.tab = 'art';
        const files = lib && (q || st.tab === 'lib') ? Table.fileList('img', st.q).slice(0, 80) : [];
        return html`<div class="btn-row nowrap"><input type="search" id="picQ" value="${st.q}" placeholder="Search: tree, chest, wolf…" aria-label="Search the pictures" autocomplete="off"><label class="btn">${ic('upload')} Add your own<input type="file" id="picFile" accept="image/*" class="sr" multiple></label></div>
          ${q ? '' : html`<div class="seg full">${[['art', 'Things'], ['ic', 'Creatures'], ...(lib ? [['lib', 'My pictures']] : []), ['em', 'Symbols']].map(([k, l]) => html`<button type="button" data-act="tab" data-v="${k}" aria-pressed="${st.tab === k}">${l}</button>`)}</div>`}
          ${files.length ? html`<div class="pic-grid">${files.map((f) => html`<button type="button" class="pic" data-act="file" data-id="${f.id}" title="${f.name}">${picUrl(f) ? rawHtml(`<img alt="" src="${esc(picUrl(f))}">`) : ''}<span>${f.name}</span></button>`)}</div>` : ''}
          ${q || st.tab === 'art' || st.tab === 'ic' ? Pics.shelf(st) : ''}
          ${!q && st.tab === 'em' ? STICKERS.map(([n, list]) => html`<div><div class="label">${n}</div><div class="stk-row">${glyphs(list).map((e) => html`<button type="button" class="stk" data-act="em" data-e="${e}">${e}</button>`)}</div></div>`) : ''}
          ${st.tab === 'lib' && !q ? html`<p class="hint">Pictures you add are kept here for next time.</p>` : ''}`;
      },
      act(a, b, e, draw) {
        const id = Pics.shelfAct(a, b, st, draw);
        if (typeof id === 'string') return startStamp(id);
        if (id) return;
        if (a === 'tab') {
          st.tab = b.dataset.v;
          return draw();
        }
        if (a === 'em') return place({ em: b.dataset.e, cells: 1 });
        const f = a === 'file' && S.files.get(b.dataset.id);
        if (f) place({ ref: { mapId: f.mapId, chunks: f.chunks, mime: f.mime }, w0: f.w, h0: f.h, name: f.name });
      },
      input(t, redraw) {
        if (t.id !== 'picQ') return;
        st.q = t.value;
        redraw();
      },
      async change(t) {
        if (t.id !== 'picFile' || !t.files.length) return;
        const list = [...t.files].slice(0, 12);
        toast(list.length === 1 ? 'Adding the picture…' : `Adding ${list.length} pictures…`);
        for (const f of list) {
          try {
            const doc = await picDoc(f);
            if (f === list[list.length - 1]) await place(doc);
          } catch (er) {
            toast(er.message || 'That picture couldn’t be used.', 'warn');
          }
        }
      },
    });
    cur.unsubs.push(Store.on('pics', cur.draw)); // also while the search box has the cursor
  }

  /* ------------- ready-made things: every tap on the map puts one down */
  // id, name, size in squares, turn, how much bigger, kept to the grid, each one a bit different
  let stamp = null;
  let ghost = null; // where the mouse is
  const ALIGNED = ['hedge', 'log', 'pond', 'puddle']; // plants and rocks look better turned at random, these don't
  function startStamp(id) {
    const [w, h] = Pics.size(id);
    const wild = Pics.shelfOf(id) === 'nature' && !ALIGNED.includes(id.replace('pic:m-', ''));
    stamp = { id, n: Pics.label(id), w, h, rot: 0, k: 1, snap: !wild, mix: wild, ids: [] };
    nextStamp();
    K().Sheet.close(true);
    if (UI.show) UI.show('table');
    boxOpen = false;
    setPick([]);
    Board.selectTok(null);
    setTool('stamp');
  }
  function nextStamp() {
    stamp.mr = stamp.mix ? Math.floor(Math.random() * 360) : 0;
    stamp.mk = stamp.mix ? 0.85 + Math.random() * 0.3 : 1;
  }
  function stampBox(x, y) {
    const g = B.grid.size;
    const w = stamp.w * g * stamp.k * stamp.mk;
    const h = stamp.h * g * stamp.k * stamp.mk;
    const rot = (stamp.rot + stamp.mr) % 360;
    let [cx, cy] = [x, y];
    if (stamp.snap && B.geo.type !== 'sq') [cx, cy] = B.cellCenter(...B.cellOf(x, y));
    else if (stamp.snap) {
      // over an odd number of squares its middle is the middle of a square, over an even number a grid line;
      // something thin (a door, a fence) may lie on a line or in the middle
      const turned = rot % 180 === 90;
      const on = (v, len, i) => {
        const thin = len < g * 0.55;
        const off = !thin && Math.max(1, Math.round(len / g)) % 2 ? g / 2 : 0;
        return B.snapPoint(...(i ? [0, v - off] : [v - off, 0]), thin ? g / 2 : g)[i] + off;
      };
      cx = on(x, turned ? h : w, 0);
      cy = on(y, turned ? w : h, 1);
    }
    return { x: r1(cx - w / 2), y: r1(cy - h / 2), w: r1(w), h: r1(h), rot };
  }
  function putStamp(x, y) {
    const s = stamp;
    add(Object.assign({ k: 'img', src: s.id, name: s.n, w0: Math.round(s.w * 100), h0: Math.round(s.h * 100) }, stampBox(x, y))).then((id) => s.ids.push(id));
    nextStamp();
    B.renderFx();
  }
  const ghostSvg = () => {
    const u = stamp && ghost && tool() === 'stamp' && Pics.url(stamp.id);
    if (!u) return '';
    const b = stampBox(...ghost);
    return `<image href="${esc(u)}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" opacity="0.6" transform="rotate(${b.rot} ${r1(b.x + b.w / 2)} ${r1(b.y + b.h / 2)})"/>`;
  };
  function stampAct(a) {
    if (a === 'st-rot') stamp.rot = (stamp.rot + (stamp.mix ? 45 : 90)) % 360;
    else if (a === 'st-more') stamp.k = clamp(stamp.k * 1.25, 0.3, 6);
    else if (a === 'st-less') stamp.k = clamp(stamp.k / 1.25, 0.3, 6);
    else if (a === 'st-snap') stamp.snap = !stamp.snap;
    else if (a === 'st-mix') {
      stamp.mix = !stamp.mix;
      nextStamp();
    }
    B.renderFx();
  }
  // a picture from this device: DMs keep it in the art library, players' small ones travel inside the document
  async function picDoc(file) {
    if (S.dm) {
      const f = await Table.addFile(file, 'img');
      return { ref: { mapId: f.mapId, chunks: f.chunks, mime: f.mime }, w0: f.w, h0: f.h, name: f.name };
    }
    const p = await Store.preparePicture(file, 700, 110000);
    return { src: `data:${p.mime};base64,` + (await Store.blobToBase64(p.blob)), w0: p.w, h0: p.h, name: String(file.name || 'Picture').replace(/\.[a-z0-9]+$/i, '').slice(0, 40) };
  }
  async function dropFiles(list, wx, wy) {
    if (!mayDraw()) return;
    for (const f of [...list].slice(0, 12)) {
      if (!/^image\//.test(f.type)) continue;
      try {
        const doc = await picDoc(f);
        const w = B.grid.size * 2;
        const k = doc.h0 / doc.w0;
        await add(Object.assign({ k: 'img', x: r1(wx - w / 2), y: r1(wy - (w * k) / 2), w: r1(w), h: r1(w * k) }, doc));
      } catch (er) {
        K().toast(er.message || 'That picture couldn’t be used.', 'warn');
      }
    }
  }

  /* ---------------------------------------------------- token extras */
  const concOf = (t, info) => t.conc || (info.ch && info.ch.conc && info.ch.conc.n);
  // which of a token's signs are drawn already: the others get drawn when they are
  const signsHere = (t, info) => (info.conds.length || t.marks || concOf(t, info) ? info.conds.concat((Array.isArray(t.marks) ? t.marks : []).map((m) => String((m && m[0]) || '')), concOf(t, info) ? ['conc'] : []).map((k) => (Pics.mark(k) ? 1 : 0)).join('') : '');
  H.tokenSig = (t, info) => [pick.has('t:' + t.id), t.rot, t.tint, t.top, t.flip, t.elev, t.lock, t.tip, t.nmShow, info.secret, JSON.stringify([t.marks, t.bars, t.ref, t.side, t.bare]), info.conds.join(), signsHere(t, info), picUrl(faceOf(t)) || '', info.ac, B.dmEye(), t.fov, concOf(t, info), (S.game.opts || {}).acBadge].join('|');
  // the picture a token shows: one of its sides, its own picture, or none
  function faceOf(t) {
    if (Array.isArray(t.sides) && t.sides.length) return t.sides[clamp(Math.floor(num(t.side)), 0, t.sides.length - 1)];
    return t.ref || null;
  }
  H.face = faceOf;
  H.token = (t, el, info) => {
    const see = B.dmEye() || Board.ownsToken(t);
    el.classList.toggle('is-pick', pick.has('t:' + t.id));
    el.classList.toggle('is-top', !!t.top);
    el.classList.toggle('is-bloodied', !!info.max && info.hp > 0 && info.hp <= info.max / 2);
    el.classList.toggle('name-on', t.nmShow === 1);
    el.classList.toggle('name-off', t.nmShow === 0);
    const d = el.firstChild;
    const u = picUrl(faceOf(t));
    if (u) B.setFace(d, 'u' + u, u, '');
    el.classList.toggle('no-ring', !!t.bare && !!u);
    d.style.transform = `${num(t.rot) ? `rotate(${num(t.rot) % 360}deg)` : ''}${t.flip ? ' scaleX(-1)' : ''}`;
    d.style.setProperty('--tint', Board.safeColor(t.tint) || 'transparent');
    d.classList.toggle('tinted', !!Board.safeColor(t.tint));
    const names = (Store.Data.rules && Store.Data.rules.conditions) || {};
    const marks = info.conds.map((c) => [c, '', (names[c] && names[c].n) || c]).concat((Array.isArray(t.marks) ? t.marks : []).slice(0, 12).map((m) => [String((m && m[0]) || ''), String((m && m[1]) || '').slice(0, 3), Pics.markName(String((m && m[0]) || ''))]));
    const conc = concOf(t, info);
    if (conc) marks.push(['conc', '', 'Concentrating' + (typeof conc === 'string' ? ' on ' + conc : '')]);
    const bars = (Array.isArray(t.bars) ? t.bars : []).slice(0, 3).filter((b) => b && num(b.m) > 0 && (see || b.see));
    const h = (marks.length ? `<div class="tok-marks">${marks.slice(0, 6).map((m) => `<span title="${esc(m[2])}"${/^#[0-9a-f]{6}$/.test(m[0]) ? ` style="background:${m[0]}"` : ''}>${markHtml(m[0])}${m[1] ? `<b>${esc(m[1])}</b>` : ''}</span>`).join('')}${marks.length > 6 ? `<span class="more">+${marks.length - 6}</span>` : ''}</div>` : '') +
      (bars.length ? `<div class="tok-bars">${bars.map((b) => `<i style="--p:${Math.round(clamp(num(b.v) / num(b.m), 0, 1) * 100)}%;--bc:${col(b.c, '#93bbff')}" title="${esc(b.n || '')}"></i>`).join('')}</div>` : '') +
      (num(t.elev) ? `<div class="tok-elev">${num(t.elev) > 0 ? '▲' : '▼'}${Math.abs(num(t.elev))}</div>` : '') +
      (B.dmEye() && info.ac != null && (S.game.opts || {}).acBadge ? `<div class="tok-ac">${esc(info.ac)}</div>` : '') +
      (num(t.fov) > 0 && num(t.fov) < 360 && see ? `<div class="tok-face" style="transform:rotate(${num(t.rot) % 360}deg)"></div>` : '');
    let x = el.querySelector('.tok-x');
    if (!x && h) {
      x = document.createElement('div');
      x.className = 'tok-x';
      el.appendChild(x);
    }
    if (x && x._h !== h) {
      x._h = h;
      x.innerHTML = h;
    }
    const tip = t.tip && (see || t.tipSee !== 0) ? String(t.tip).slice(0, 200) : '';
    if (el.title !== tip) el.title = tip;
    // conditions show as pictures now, not just a number
    const old = el.querySelector('.tok-cond');
    if (old) old.remove();
  };
  H.dragging = (t, c0, r0, c, r) => {
    if (!t) {
      trail = null;
      return draw();
    }
    const s = Math.max(1, num(t.size, 1));
    trail = O.trail ? { pts: [B.geo.tokenCenter({ c: c0, r: r0, size: s }), B.geo.tokenCenter({ c, r, size: s })] } : null;
    B.renderFx();
  };
  H.moved = (t, from, to) => {
    past.push({ undo: [{ p: 'tokens/' + t.id, t: 'upd', d: from }], redo: [{ p: 'tokens/' + t.id, t: 'upd', d: to }], label: 'Move' });
    if (past.length > 80) past.shift();
    future.length = 0;
    draw();
  };
  H.selected = (id) => {
    if (id && pick.size) {
      pick.clear();
      draw();
    }
  };
  H.scene = () => {
    pick.clear();
    poly = null;
    draft = null;
    trail = null;
    wallSel = -1;
    dropRuler();
    Object.keys(shown).forEach((k) => (shown[k] = null));
  };
  H.objects = () => drawObjects();
  H.tool = () => {
    poly = null;
    draft = null;
    if (tool() !== 'walls') wallSel = -1;
    B.renderFx();
  };

  /* -------------------------------------------------- the keyboard */
  const KEYS = [
    ['V', 'Move and pick up'], ['M', 'Measure'], ['T', 'Spell area'], ['D', 'Draw'], ['X', 'Magic effect'], ['O', 'Pictures'], ['W', 'Walls and doors (DM)'], ['L', 'Lights (DM)'], ['F', 'Fog brush (DM)'], ['P', 'Pins (DM)'],
    ['1 to 4', 'Work on tokens, map, roofs, DM only (DM)'], ['Space + drag', 'Move the map'], ['+  −  0', 'Zoom in, out, fit'], ['Shift + tap', 'Add to what’s picked'], ['Shift + drag', 'Pick a whole area'], ['Ctrl + A', 'Pick everything on this layer'],
    ['Ctrl + C, X, V, D', 'Copy, cut, paste, copy beside'], ['Ctrl + Z, Ctrl + Y', 'Undo, redo'], ['Delete', 'Remove what’s picked'], ['Ctrl + G', 'Group or ungroup'], ['[  ]', 'Send to back, bring to front'], ['R, Shift + R', 'Turn right, left'], ['K', 'Lock or unlock'], ['H', 'Hide or show (DM)'], ['Tab', 'Next of your tokens'], ['N, Shift + N', 'Next turn, back (DM)'], ['Arrow keys', 'Move the token one square'], ['?', 'This list'],
  ];
  function keysSheet() {
    const { html, Sheet } = K();
    Sheet.open({
      title: 'Keyboard shortcuts',
      render: () => html`<button type="button" class="chip" data-act="k" aria-pressed="${!!O.keys}">${O.keys ? 'Shortcuts are on' : 'Shortcuts are off'}</button><div class="keys">${KEYS.map(([k, l]) => html`<div><kbd>${k}</kbd><span>${l}</span></div>`)}</div>`,
      act(a, b, e, redraw) {
        flip('keys');
        redraw();
      },
    });
  }
  H.key = (e) => {
    const g = B.G;
    if ((e.key === ' ' || e.key === 'w' || e.key === 'W') && g && g.mode === 'hook' && g.h.point) {
      g.h.point();
      return true;
    }
    if (e.key === 'Escape') {
      if (poly) {
        poly = null;
        B.renderFx();
        B.renderHud();
        return true;
      }
      if (pick.size) return setPick([]), true;
      if (wallSel >= 0) return pickWall(-1), true;
      if (ruler) dropRuler();
      if (boxOpen) {
        boxOpen = false;
        B.renderHud();
        return true;
      }
      return false;
    }
    if (!O.keys) return false;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (mod) {
      if (k === 'z') return e.shiftKey ? redo() : undo(), true;
      if (k === 'y') return redo(), true;
      if (k === 'c') return copy();
      if (k === 'x') return copy() && (removePicked(), true);
      if (k === 'v') return paste(), true;
      if (k === 'd') return copy() && (paste(), true);
      if (k === 'g') return group(), true;
      if (k === 'a') {
        const keys = O.ly === 'tok' ? B.sceneTokens().filter(B.canMove).map((t) => 't:' + t.id) : [];
        objList().forEach((o) => mine(o) && !o.lock && reachable(o) && o.k !== 'pin' && o.k !== 'light' && keys.push('o:' + o.id));
        Board.selectTok(null);
        setPick(keys);
        return true;
      }
      return false;
    }
    if (e.altKey) return false;
    const any = targets().length;
    const go = (ok, fn) => {
      if (!ok) return false;
      fn();
      return true;
    };
    switch (k) {
      case ' ':
        if (e.target.closest && e.target.closest('button')) return false;
        space = true;
        B.root.classList.add('space');
        return true;
      case 'v':
        return go(true, () => setTool('select'));
      case 'm':
        return go(true, () => pickTool('measure'));
      case 't':
        return go(true, () => UI.openTemplatePicker());
      case 'd':
        return go(mayDraw(), () => pickTool('draw'));
      case 'x':
        return go(true, () => pickTool('fx'));
      case 'o':
        return go(mayDraw(), openPictures);
      case 'w':
        return go(isDm(), () => pickTool('walls'));
      case 'l':
        return go(isDm(), () => pickTool('light'));
      case 'f':
        return go(isDm(), () => pickTool('fog'));
      case 'p':
        return go(isDm(), () => pickTool('pin'));
      case '1':
      case '2':
      case '3':
      case '4':
        return go(isDm(), () => H.act('ly', { dataset: { ly: LAYERS[Number(k) - 1][0] } }));
      case '+':
      case '=':
      case '-': {
        const r = B.rect();
        return go(true, () => B.zoomAt(r.width / 2, r.height / 2, B.V.z * (k === '-' ? 0.8 : 1.25)));
      }
      case '0':
        return go(true, () => Board.fit());
      case 'Delete':
      case 'Backspace':
        if (wallSel >= 0) return H.act('w-del', { dataset: {} });
        return go(any, removePicked);
      case ']':
        return go(any, () => order(true));
      case '[':
        return go(any, () => order(false));
      case 'r':
        return go(any, () => rotate(e.shiftKey ? -45 : 45));
      case 'k':
        return go(any, () => eachPicked((o) => ({ lock: o.lock ? 0 : 1 }), (t) => (S.dm ? { lock: t.lock ? 0 : 1 } : null), 'Lock'));
      case 'h':
        return go(any && isDm(), () => {
          targets().forEach((x) => x.t && Store.Act.hideToken(x.t.id, !x.t.hidden));
          eachPicked((o) => ({ hid: o.hid ? 0 : 1 }), null, 'Hide');
        });
      case 'Tab': {
        const toks = B.sceneTokens().filter((t) => Board.ownsToken(t) || (S.dm && t.kind === 'pc'));
        if (!toks.length || e.target !== document.body) return false;
        const i = toks.findIndex((t) => t.id === Board.selected());
        return go(true, () => Board.focusToken(toks[(i + (e.shiftKey ? toks.length - 1 : 1) + toks.length) % toks.length].id));
      }
      case 'n':
        return go(isDm() && S.game.combat, () => K().advance(e.shiftKey ? -1 : 1));
      case '?':
        return go(true, keysSheet);
    }
    return false;
  };

  /* ------------------------------------------------------------ start */
  H.init = (root) => {
    root.querySelectorAll('.layer-objs').forEach((el) => (elLayer[el.dataset.ly] = el));
    root.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') lastPointer = B.toWorld(e.clientX, e.clientY);
      if (tool() !== 'stamp') return;
      ghost = lastPointer && !e.target.closest('.hud, .toolbar, .toolbox, button') ? lastPointer : null;
      B.renderFx();
    }, { passive: true });
    root.addEventListener('pointerleave', () => {
      lastPointer = ghost = null;
      if (tool() === 'stamp') B.renderFx();
    });
    root.addEventListener('change', (e) => {
      const k = e.target.dataset && e.target.dataset.sel;
      if (!k) return;
      if (k === 'lamp') {
        const l = LAMPS[Number(e.target.value)];
        if (l) Object.assign(O, { b: l[1], d: l[2], lc: l[3], cone: l[4] || 0 });
      } else O[k] = e.target.value;
      saveO();
      B.renderHud();
    });
    const release = () => {
      space = false;
      root.classList.remove('space');
    };
    addEventListener('keyup', (e) => e.key === ' ' && release());
    addEventListener('blur', release);
    root.addEventListener('dragover', (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files') && e.preventDefault());
    root.addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      dropFiles(e.dataTransfer.files, ...B.toWorld(e.clientX, e.clientY));
    });
    // right-click or a long press on a token opens its menu
    root.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.tok');
      const t = el && S.tokens.get(el.dataset.id);
      if (!t || S.readOnly || !(S.dm || Board.ownsToken(t))) return;
      Board.selectTok(t.id);
      K().openTokenMore(t);
    });
    Store.on('objs', () => {
      [...pick].forEach((k) => k[0] === 'o' && !S.objs.has(k.slice(2)) && pick.delete(k));
      B.need('looks', 'objects', 'fx', 'hud'); // lights change what is seen
    });
    Store.on('tokens', () => {
      [...pick].forEach((k) => k[0] === 't' && !S.tokens.has(k.slice(2)) && pick.delete(k));
      watchTraps();
      draw();
    });
    Store.on('maps', draw);
    Store.on('scenes', draw);
    Store.on('peers', Fx.fromPeers);
  };

  return { change, undo, redo, setPick, picked, openPin, pinSheet, picUrl, faceOf, noteField, saveNote, keysSheet, openPictures, picDoc, toggleDoor, spring, glyphs, swatch, colorRow, opts: O, saveOpts: saveO, MARK_COL, LAMPS, COLORS, PATTERNS, fogReset, draw };
})();
