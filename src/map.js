/* ===================================================================
   map.js — the battle map: pan/zoom, grid, live tokens, area
   templates, ruler, pings, and the floating table controls.
   =================================================================== */
const Board = (() => {
  'use strict';
  const S = Store.S;
  let root, world, mapImg, blank, svg, gGrid, gTpl, gFx, gWalls, tokLayer, fxLayer, ghost, distTag;
  let rail, initStrip, bottom, msg, zoomTag, fab, fogCanvas;
  let fog = null; // current fog state for this scene (null when fog is off)
  let fogSaveT = 0;
  let shownDims = '';
  const V = { z: 1, tx: 0, ty: 0 };
  let scene = null;
  let sceneId = null;
  let W = 2100;
  let H = 1400;
  let grid = { size: 70, ox: 0, oy: 0, show: true, color: '#e9e2cf', alpha: 0.16 };
  let gridPreview = null;
  let tool = 'select';
  let sel = null;
  let aim = null;
  let fitted = false;
  let dismissedMsg = false;
  const tokEls = new Map();
  const pendingMoves = new Map();
  const remoteDrag = new Map();
  const peerDragId = new Map();
  const pointers = new Map();
  let G = null;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null);
  // a picture that travels inside a document, or a ready-made one (null until it is drawn, then everything redraws)
  const safeImg = (u) => (typeof u !== 'string' ? null : /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(u) || Pics.ours.has(u) ? u : Pics.url(u));
  const initials = (n) => {
    const w = String(n || '?').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '?';
    // by character, not by UTF-16 unit, so an emoji or accented letter isn't cut in half
    const first = (s) => [...s][0] || '';
    if (w.length === 1) return [...w[0]].slice(0, 2).join('');
    const last = w[w.length - 1];
    return (first(w[0]) + (/^\d+$/.test(last) ? w[1] ? first(w[1]) : '' : first(last))).toUpperCase();
  };
  const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  /* -------------------------------------------------------- coords */
  let rectHold = null; // the board's rectangle, held while a finger or mouse button is down
  const rect = () => rectHold || root.getBoundingClientRect();
  function toWorld(cx, cy) {
    const r = rect();
    return [(cx - r.left - V.tx) / V.z, (cy - r.top - V.ty) / V.z];
  }
  const g = () => grid.size;
  let geo = Geo.make(grid); // the grid's shape: squares, hexes or diamonds
  let geoFor = '';
  const cellOf = (x, y) => geo.at(x, y);
  const cellCenter = (c, r) => geo.center(c, r);
  const snapPoint = (x, y, step) => {
    if (geo.type !== 'sq') {
      // the nearest corner or middle of a cell
      const [c, r] = geo.at(x, y);
      return geo.poly(c, r).concat([geo.center(c, r)]).reduce((a, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(a[0] - x, a[1] - y) ? p : a));
    }
    const s = step || grid.size;
    return [grid.ox + Math.round((x - grid.ox) / s) * s, grid.oy + Math.round((y - grid.oy) / s) * s];
  };
  const diagRule = () => (S.game && S.game.diag) || '5';
  // layers.js adds drawing, pictures, lights, doors and the rest through these
  const hooks = {};
  const hook = (name, ...a) => (hooks[name] ? hooks[name](...a) : undefined);
  let preview = null; // DM: look at the table as the players do ('*') or as one token (its id)
  const dmEye = () => S.dm && !preview;

  /* -------------------------------------------------- when to draw */
  // News from the table often comes in bundles (a whole campaign when the page opens): it is drawn once, with the next
  // picture on the screen. Whoever asks the board something before that makes it catch up first (settle).
  const due = new Set(); // scene, tokens (which changed is seen by their documents), looks (all tokens anew), tpls, objects, fx, hud, peers
  let dueRaf = 0;
  let dueT = 0;
  let settling = false;
  let checkSel = false;
  function need(...what) {
    what.forEach((w) => due.add(w));
    if (dueRaf || dueT) return;
    // a page nobody sees isn't drawn by the browser, but the explored area still has to be kept
    if (document.hidden) dueT = setTimeout(settle, 250);
    else dueRaf = requestAnimationFrame(settle);
  }
  function settle() {
    if (!due.size || settling) return;
    cancelAnimationFrame(dueRaf);
    clearTimeout(dueT);
    dueRaf = dueT = 0;
    const d = new Set(due);
    due.clear();
    settling = true;
    checkSel = d.has('tokens');
    try {
      if (d.has('peers')) onPeers(d);
      if (d.has('scene')) applyScene();
      else {
        if (d.has('looks')) renderTokens();
        else if (d.has('tokens')) renderTokens(true);
        if (d.has('objects')) hook('objects');
        if (d.has('tpls')) renderTemplates();
        if (d.has('fx')) renderFx();
        if (d.has('hud')) renderHud();
      }
    } finally {
      settling = false;
    }
    measured();
  }
  document.addEventListener('visibilitychange', settle);
  // what has to measure the page waits until everything is written, so the browser works the layout out once
  const later = new Map();
  function measured() {
    if (!later.size) return;
    const l = [...later.values()];
    later.clear();
    l.forEach((fn) => fn());
  }

  /* ---------------------------------------------------------- init */
  function init(el) {
    root = el;
    root.innerHTML = `
      <div class="world" id="world">
        <div class="blankmap" hidden></div>
        <img class="mapimg" alt="" hidden draggable="false">
        <svg class="layer-objs" data-ly="map" xmlns="http://www.w3.org/2000/svg"></svg>
        <svg class="layer-grid" xmlns="http://www.w3.org/2000/svg"><path class="grid-path" fill="none"/><g class="grid-labels"></g></svg>
        <div class="shade-layer" hidden></div>
        <svg class="layer-objs" data-ly="light" xmlns="http://www.w3.org/2000/svg"></svg>
        <svg class="layer-tpl" xmlns="http://www.w3.org/2000/svg"><g class="tpls"></g></svg>
        <svg class="layer-objs" data-ly="tok" xmlns="http://www.w3.org/2000/svg"></svg>
        <canvas class="fog-layer" aria-hidden="true" hidden></canvas>
        <div class="tokens"></div>
        <svg class="layer-objs" data-ly="fore" xmlns="http://www.w3.org/2000/svg"></svg>
        <svg class="layer-objs" data-ly="gm" xmlns="http://www.w3.org/2000/svg"></svg>
        <svg class="layer-fx" xmlns="http://www.w3.org/2000/svg"><g class="walls"></g><g class="fx"></g></svg>
        <div class="fxdom"><div class="ghost" hidden></div><div class="dist-tag" hidden></div></div>
      </div>
      <div class="initstrip" data-hud hidden></div>
      <div class="rail" data-hud role="toolbar" aria-label="Table tools"></div>
      <div class="toolbox" data-hud hidden></div>
      <div class="board-msg" data-hud hidden></div>
      <div class="zoom-tag num" data-hud></div>
      <button class="fab-dice" data-hud data-act="dice" aria-label="Roll dice" title="Roll dice"><svg viewBox="0 0 62 68" aria-hidden="true"><path d="M31 1 59.6 17.5v33L31 67 2.4 50.5v-33z" fill="#17181a"/><path d="M31 4v13L5 19z" fill="#dd5448"/><path d="M31 4v13l26 2z" fill="#cb3b30"/><path d="m5 19 26-2-15.5 27z" fill="#c4352a"/><path d="m57 19-26-2 15.5 27z" fill="#a8261d"/><path d="m5 19 10.5 25L5 49z" fill="#ab281f"/><path d="M57 19 46.5 44 57 49z" fill="#8a1a13"/><path d="m5 49 10.5-5L31 64z" fill="#8a1a13"/><path d="m57 49-10.5-5L31 64z" fill="#6d120d"/><path d="M15.5 44h31L31 64z" fill="#9b2018"/><path d="m31 17 15.5 27h-31z" fill="#d9433a"/><text x="31" y="40" text-anchor="middle" font-size="15.5" font-weight="800" fill="#fff" style="font-family:var(--font-ui);letter-spacing:-.04em">20</text></svg></button>
      <div class="board-bottom" data-hud></div>`;
    world = root.querySelector('.world');
    blank = root.querySelector('.blankmap');
    mapImg = root.querySelector('.mapimg');
    svg = [...root.querySelectorAll('.world svg')];
    gGrid = root.querySelector('.grid-path');
    gTpl = root.querySelector('.tpls');
    gFx = root.querySelector('.fx');
    gWalls = root.querySelector('.walls');
    tokLayer = root.querySelector('.tokens');
    fogCanvas = root.querySelector('.fog-layer');
    fxLayer = root.querySelector('.fxdom');
    ghost = root.querySelector('.ghost');
    distTag = root.querySelector('.dist-tag');
    rail = root.querySelector('.rail');
    initStrip = root.querySelector('.initstrip');
    bottom = root.querySelector('.board-bottom');
    msg = root.querySelector('.board-msg');
    zoomTag = root.querySelector('.zoom-tag');
    fab = root.querySelector('.fab-dice');
    mapImg.addEventListener('load', () => renderHud());

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('lostpointercapture', (e) => {
      if (pointers.has(e.pointerId)) onUp(e);
    });
    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('contextmenu', (e) => {
      if (!e.target.closest('[data-hud]')) e.preventDefault();
    });
    root.addEventListener('click', onHudClick);
    root.addEventListener('keydown', onHudKey);
    document.addEventListener('keydown', onKey);
    if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(root);
    else addEventListener('resize', onResize);

    ['scenes', 'game', 'maps'].forEach((k) => Store.on(k, () => need('scene')));
    // the server refused a move: the token goes back where it is
    Store.on('denied', (p) => {
      if (typeof p === 'string' && p.startsWith('tokens/')) {
        pendingMoves.delete(p.slice(7));
        need('tokens');
      }
    });
    Store.on('tokens', () => need('tokens', 'tpls', 'hud'));
    Store.on('art', () => need('looks'));
    Store.on('tpls', () => need('tpls'));
    ['chars', 'init', 'me', 'data'].forEach((k) => Store.on(k, () => need('looks', 'hud')));
    Store.on('peers', () => need('peers'));
    Store.on('ping', (p) => {
      settle();
      onPing(p);
    });
    Store.on('relay', () => need('hud'));
    applyScene();
    hook('init', root);
  }

  let lastSize = null;
  function onResize() {
    if (rectHold) rectHold = root.getBoundingClientRect();
    const r = rect();
    if (r.width < 10 || r.height < 10) return;
    if (!fitted) fit();
    else if (lastSize) {
      // keep the same point in the middle
      V.tx += (r.width - lastSize[0]) / 2;
      V.ty += (r.height - lastSize[1]) / 2;
      applyView();
    }
    lastSize = [r.width, r.height];
  }

  /* --------------------------------------------------------- scene */
  function sceneDims(sc, gr) {
    if (sc.mapId) return [sc.w || 2000, sc.h || 1400];
    const c = sc.cols || 30;
    const r = sc.rows || 20;
    const g = gr.size;
    if (gr.type === 'hexr') return [Math.ceil((c + 0.5) * g), Math.ceil((g / Math.sqrt(3)) * (1.5 * r + 0.5))];
    if (gr.type === 'hexc') return [Math.ceil((g / Math.sqrt(3)) * (1.5 * c + 0.5)), Math.ceil((r + 0.5) * g)];
    if (gr.type === 'iso') return [((c + r) * g) / 2, ((c + r) * g) / 4];
    return [c * g, r * g];
  }
  function applyScene() {
    const sc = Store.activeScene();
    const changed = sc.id !== sceneId;
    if (changed) {
      sel = null;
      if (aim) {
        // an area being placed belongs to the old scene: drop it for everyone, not just this screen
        aim = null;
        Store.pushPresence({ aim: null });
        if (tool === 'template') tool = 'select';
      }
      fitted = false;
      gridPreview = null;
      dismissedMsg = false;
      preview = null;
      hook('scene', sc.id);
    }
    scene = sc;
    sceneId = sc.id;
    grid = Object.assign({ size: 70, ox: 0, oy: 0, show: true, color: '#e9e2cf', alpha: 0.16 }, sc.grid || {}, gridPreview || {});
    grid.size = Core.clamp(Number(grid.size) || 70, 4, 1000);
    grid.ox = Number(grid.ox) || 0;
    grid.oy = Number(grid.oy) || 0;
    grid.size = Math.max(8, Number(grid.size) || 70);
    if (grid.type === 'iso' && !sc.mapId) {
      grid.ox = ((sc.rows || 20) * grid.size) / 2;
      grid.oy = 0;
    }
    const shape = [grid.type, grid.size, grid.ox, grid.oy].join();
    if (shape !== geoFor) {
      geoFor = shape;
      geo = Geo.make(grid);
    }
    [W, H] = sceneDims(sc, grid);
    const dimKey = W + 'x' + H + 'g' + grid.size;
    if (dimKey !== shownDims) {
      shownDims = dimKey;
      world.style.width = W + 'px';
      world.style.height = H + 'px';
      world.style.setProperty('--g', grid.size);
      svg.forEach((s) => {
        s.setAttribute('width', W);
        s.setAttribute('height', H);
        s.setAttribute('viewBox', `0 0 ${W} ${H}`);
      });
      mapImg.style.width = W + 'px';
      mapImg.style.height = H + 'px';
      blank.style.width = W + 'px';
      blank.style.height = H + 'px';
    }
    if (sc.mapId) {
      blank.hidden = true;
      let m = S.maps.get(sc.mapId);
      if (!m || m.status === 'error' && !m.retried) {
        if (m) m.retried = true;
        Store.fetchMap(sc);
        m = S.maps.get(sc.mapId);
      }
      if (m && m.status === 'ready') {
        if (mapImg.getAttribute('src') !== m.url) mapImg.setAttribute('src', m.url);
        mapImg.hidden = false;
      } else mapImg.hidden = true;
    } else {
      mapImg.hidden = true;
      blank.hidden = false;
    }
    const look = [safeColor(sc.bg) || '', safeColor(sc.board) || '', sc.light && Number(sc.light.shade) > 0 ? Math.min(0.85, Number(sc.light.shade)) : 0].join('|');
    if (look !== shownLook) {
      shownLook = look;
      const [bg, board, shade] = look.split('|');
      blank.style.background = bg || '';
      root.style.backgroundColor = board || '';
      const sh = root.querySelector('.shade-layer');
      sh.hidden = !Number(shade);
      sh.style.background = `rgba(8, 12, 32, ${shade})`;
    }
    renderGrid();
    if (!fitted) fit();
    renderAll();
  }
  function previewGrid(gp) {
    gridPreview = gp;
    applyScene();
  }

  /* ---------------------------------------------------------- view */
  const clampZoom = (z) => Math.max(0.04, Math.min(6, z));
  function applyView() {
    world.style.transform = `translate(${V.tx}px, ${V.ty}px) scale(${V.z})`;
    if (V.z === shownZoom) return;
    const first = !shownZoom;
    shownZoom = V.z;
    const pct = Math.round(V.z * 100) + '%';
    if (zoomTag.textContent !== pct) zoomTag.textContent = pct;
    // while it goes on everything just grows with the map; the widths of lines and the size of labels follow at the end
    clearTimeout(zoomTimer);
    if (first) zoomEnd();
    else {
      if (hook('zoomed') || S.peers.some((p) => p.presence && p.presence.ru)) renderFx();
      zoomTimer = setTimeout(zoomEnd, 120);
    }
  }
  let shownZoom = 0;
  let zoomTimer = 0; // a zoom is going on
  function zoomEnd() {
    zoomTimer = 0;
    gGrid.setAttribute('stroke-width', String(Math.max(0.6, 1.1 / V.z)));
    renderTemplates();
    renderFx();
    hook('zoomEnd');
  }
  function fit() {
    const r = rect();
    if (r.width < 10 || r.height < 10) return;
    const pad = r.width < 700 ? 0.96 : 0.9;
    const z = clampZoom(Math.min(r.width / W, r.height / H) * pad);
    V.z = z;
    V.tx = (r.width - W * z) / 2;
    V.ty = (r.height - H * z) / 2;
    fitted = true;
    lastSize = [r.width, r.height];
    applyView();
  }
  function zoomAt(sx, sy, z) {
    z = clampZoom(z);
    const wx = (sx - V.tx) / V.z;
    const wy = (sy - V.ty) / V.z;
    V.z = z;
    V.tx = sx - wx * z;
    V.ty = sy - wy * z;
    applyView();
  }
  function centerOn(x, y) {
    const r = rect();
    V.tx = r.width / 2 - x * V.z;
    V.ty = r.height / 2 - y * V.z;
    applyView();
  }
  function viewCenterCell() {
    const r = rect();
    const w = r.width > 10 ? toWorld(r.left + r.width / 2, r.top + r.height / 2) : [W / 2, H / 2];
    const [c, rr] = cellOf(Math.min(Math.max(w[0], 0), W - 1), Math.min(Math.max(w[1], 0), H - 1));
    return [c, rr];
  }

  /* ---------------------------------------------------------- grid */
  let shownLook = '||0';
  let shownGrid = '';
  function renderGrid() {
    const gk = [grid.show ? 1 : 0, grid.size, grid.ox, grid.oy, W, H, grid.color, grid.alpha, geo.type, grid.labels ? 1 : 0, grid.dash ? 1 : 0].join('|');
    if (gk === shownGrid) return;
    shownGrid = gk;
    renderLabels();
    gGrid.setAttribute('stroke-dasharray', grid.dash ? `${grid.size * 0.08} ${grid.size * 0.08}` : 'none');
    if (!grid.show) {
      gGrid.setAttribute('d', '');
      return;
    }
    const s = grid.size;
    const x0 = ((grid.ox % s) + s) % s;
    const y0 = ((grid.oy % s) + s) % s;
    let d = '';
    if (geo.type !== 'sq') {
      const f = (v) => v.toFixed(1);
      const half = Math.ceil(geo.poly(0, 0).length / 2); // each side is shared: half of every cell's sides draws them all
      geo.within(-grid.size, -grid.size, W + grid.size, H + grid.size).forEach(([c, r]) => {
        const p = geo.poly(c, r);
        d += 'M' + p.slice(0, half + 1).map((q) => f(q[0]) + ' ' + f(q[1])).join('L');
      });
    } else {
    for (let x = x0; x <= W + 0.5; x += s) d += `M${x.toFixed(2)} 0V${H}`;
    for (let y = y0; y <= H + 0.5; y += s) d += `M0 ${y.toFixed(2)}H${W}`;
    }
    gGrid.setAttribute('d', d);
    gGrid.setAttribute('stroke', safeColor(grid.color) || '#000000');
    gGrid.setAttribute('stroke-opacity', String(Math.max(0.05, Math.min(1, Number(grid.alpha) || 0.3))));
  }

  // A, B, C… across and 1, 2, 3… down
  function colName(n) {
    let out = '';
    for (let k = n + 1; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(65 + ((k - 1) % 26)) + out;
    return out;
  }
  function renderLabels() {
    const el = root.querySelector('.grid-labels');
    if (!grid.labels || geo.type === 'iso') {
      el.innerHTML = '';
      return;
    }
    const fs = grid.size * 0.24;
    const col = safeColor(grid.color) || '#000000';
    let h = '';
    const [c1, r1] = geo.at(W - 1, H - 1);
    const [c0, r0] = geo.at(1, 1);
    for (let c = Math.max(0, c0); c <= Math.min(c1, 300); c++) {
      const [x] = geo.center(c, 0);
      h += `<text x="${x}" y="${fs}" text-anchor="middle">${colName(c)}</text>`;
    }
    for (let r = Math.max(0, r0); r <= Math.min(r1, 300); r++) {
      const [, y] = geo.center(0, r);
      h += `<text x="${fs * 0.25}" y="${y + fs * 0.35}">${r + 1}</text>`;
    }
    el.innerHTML = `<g fill="${col}" fill-opacity="0.75" font-size="${fs}" font-weight="700">${h}</g>`;
  }

  /* ---------------------------------------------------- fog of war */
  // walls are [x1,y1,x2,y2] or [x1,y1,x2,y2,kind] in map pixels on the scene; fog settings in scene.fog
  let wallsFor = null;
  let wallsKey = '';
  let wallsList = [];
  // the same list while the walls stay the same, even when other parts of the scene change
  // (the explored area saved every few moves): sight is only worked out again when it must be
  function sceneWalls() {
    if (wallsFor !== scene) {
      wallsFor = scene;
      const raw = Array.isArray(scene && scene.walls) ? scene.walls : [];
      const key = raw.length + ':' + raw.join(';') + JSON.stringify((scene && scene.open) || {});
      if (key !== wallsKey) {
        wallsKey = key;
        wallsList = Geo.walls(scene);
      }
    }
    return wallsList;
  }
  const fogOn = () => !!(scene && scene.fog && scene.fog.enabled);
  const lightMode = () => (scene && scene.light && ['dim', 'dark'].includes(scene.light.mode) ? scene.light.mode : 'day');
  const sightMemo = new WeakMap(); // token -> its eyes at each distance, reused until it moves or the walls near it change
  const lightMemo = new Map(); // light (as text) -> squares it lights
  function eyeOf(t, ft) {
    const walls = sceneWalls();
    const rule = diagRule();
    const key = [geo.type, grid.size, grid.ox, grid.oy, rule, t.fov || 0, t.fov ? t.rot || 0 : 0].join(',');
    let m = sightMemo.get(t);
    if (!m || m.key !== key) sightMemo.set(t, (m = { key, at: new Map() }));
    let e = m.at.get(ft);
    // a door opened or closed somewhere: does that matter from here?
    if (e && e.walls !== walls) {
      if (Geo.sameWalls(e.eye.near, Geo.eyeNear(t, geo, walls, ft, rule))) e.walls = walls;
      else e = null;
    }
    if (!e) m.at.set(ft, (e = { walls, eye: Geo.eye(t, geo, walls, { ft, rule, arc: Number(t.fov) || 0, facing: (Number(t.rot) || 0) - 90 }), cells: null }));
    return e;
  }
  const sightOf = (t, ft) => {
    const e = eyeOf(t, ft);
    return e.cells || (e.cells = e.eye.cells());
  };
  const num0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  // everything that shines here: lights placed on the map and lights tokens carry
  function lightSources() {
    const out = [];
    S.objs.forEach((o) => {
      if (o.k === 'light' && o.scene === sceneId && o.on !== 0) out.push({ x: num0(o.x), y: num0(o.y), b: num0(o.b), d: num0(o.d), color: o.color, cone: num0(o.cone), rot: num0(o.rot) - 90 });
    });
    S.tokens.forEach((t) => {
      if (t.scene !== sceneId || !t.light || !(num0(t.light.b) + num0(t.light.d)) || t.light.on === 0) return;
      const [x, y] = geo.tokenCenter(t);
      out.push({ x, y, b: num0(t.light.b), d: num0(t.light.d), color: t.light.color, cone: num0(t.light.cone), rot: num0(t.rot) - 90 });
    });
    return out;
  }
  const darkvisionOf = (t) => {
    if (t.dv != null) return num0(t.dv);
    const ch = t.kind === 'pc' && S.chars.get(t.char);
    const d = ch && Store.derived(ch);
    return d && d.senses ? num0(d.senses.darkvision) : 0;
  };
  // whose eyes this screen looks through
  function eyes() {
    const out = [];
    const own = scene.fog && scene.fog.own && !S.dm;
    S.tokens.forEach((t) => {
      if (t.scene !== sceneId) return;
      if (preview && preview !== '*') return t.id === preview && out.push(t);
      if (t.kind !== 'pc' && !t.sees && !(Array.isArray(t.ctl) && t.ctl.length && t.kind !== 'monster')) return;
      if (own && !ownsToken(t)) return;
      out.push(t);
    });
    return out;
  }
  const ownKey = () => 'tt.seen.' + S.camp + '.' + sceneId;
  function updateFog() {
    if (!fogOn()) {
      if (fog) {
        fog = null;
        drawFog();
      }
      return;
    }
    const f = scene.fog || {};
    const pcs = eyes();
    const walls = sceneWalls();
    const mode = lightMode();
    const lights = lightSources();
    // nothing that fog depends on changed (heroes' squares, vision, walls, lights, settings): keep the last result
    const key = [dmEye() ? 1 : 0, preview || '', geo.type, grid.size, grid.ox, grid.oy, W, H, diagRule(), mode, JSON.stringify(lights), pcs.map((t) => [t.id, t.c, t.r, t.size, t.vision, darkvisionOf(t), t.fov, t.fov ? t.rot : 0, t.blind].join(':')).join('|')].join(';');
    if (fog && fog.sceneRef === scene && fog.key === key) return;
    const mine = !S.dm && f.own; // everyone remembers only what their own heroes saw
    const memory = f.memory !== 0;
    // "Reset explored area" bumps the epoch: forget what this device remembered too
    let prevExplored = fog && fog.sceneId === sceneId && fog.epoch === (f.epoch || 0) && !preview && !fog.preview ? fog.explored : {};
    if (mine && !fog) {
      const kept = Store.LS.get(ownKey(), null);
      if (kept && kept.e === (f.epoch || 0) && kept.c) prevExplored = kept.c;
    }
    if (lightMemo.size > 200) lightMemo.clear();
    const lit = mode === 'day' ? [] : lights.map((L) => {
      const k = [geo.type, grid.size, grid.ox, grid.oy, diagRule(), JSON.stringify(L)].join('|');
      let e = lightMemo.get(k);
      if (e && e.walls !== walls) {
        if (Geo.sameWalls(e.cells.near, Geo.litNear(L, geo, walls, diagRule()))) e.walls = walls;
        else e = null;
      }
      if (!e) lightMemo.set(k, (e = { walls, cells: Geo.lit(L, geo, walls, diagRule()) }));
      return e.cells;
    });
    const far = Math.min(300, Math.ceil(Math.hypot(W, H) / grid.size) * 5);
    const on = (m) => {
      const out = {};
      Object.keys(m || {}).forEach((k) => m[k] && (out[k] = 1));
      return out;
    };
    const st = Core.createFogState({ explored: Object.assign({}, memory && !(preview && preview !== '*') ? (mine ? {} : f.explored || {}) : {}, memory ? prevExplored : {}), ManualReveal: on(f.reveal), ManualHide: on(f.hide) });
    st.level = {};
    const src = new Map();
    const seen = Geo.vision(pcs.map((t) => {
      const p = { c: t.c, r: t.r, size: t.size, vision: t.vision, dv: darkvisionOf(t), blind: t.blind };
      src.set(p, t);
      return p;
    }), { mode, ft: Number(f.vision) > 0 ? Number(f.vision) : 60, far, lights: lit, sight: (p, ft) => sightOf(src.get(p), ft), sees: (p, ft) => eyeOf(src.get(p), ft).eye.sees });
    Object.keys(seen).forEach((k) => {
      if (st.ManualHide[k]) return;
      st.visible[k] = true;
      st.explored[k] = true;
      if (seen[k] !== 2) st.level[k] = seen[k];
    });
    Object.keys(st.ManualReveal).forEach((k) => {
      st.visible[k] = true;
      st.explored[k] = true;
    });
    if (f.open) st.all = true; // the DM lifted the fog from the whole map
    st.sceneId = sceneId;
    st.sceneRef = scene;
    st.key = key;
    st.epoch = f.epoch || 0;
    st.preview = preview;
    st.memory = memory;
    fog = st;
    if (mine && memory) Store.LS.set(ownKey(), { e: st.epoch, c: st.explored });
    // the DM's device keeps the explored area with the scene
    if (S.dm && !S.readOnly && !preview && memory) {
      const saved = f.explored || {};
      const add = {};
      Object.keys(st.explored).forEach((k) => !saved[k] && (add[k] = 1));
      if (Object.keys(add).length) {
        clearTimeout(fogSaveT);
        const id = sceneId;
        fogSaveT = setTimeout(() => Store.Act.patchScene(id, { fog: { explored: add } }), 800);
      }
    }
    drawFog();
  }
  const cellSeen = (c, r) => !fog || fog.all || !!fog.visible[c + ',' + r];
  const cellKnown = (c, r) => !fog || fog.all || !!fog.explored[c + ',' + r];
  // One canvas pixel per grid square, stretched over the map: tiny to draw and to keep in memory
  function drawFog() {
    if (!fogCanvas) return;
    if (!fog || fog.all) {
      fogCanvas.hidden = true;
      return;
    }
    fogCanvas.hidden = false;
    // players: black where unexplored (or mist), dim where explored; the DM: a light shade where players can't see
    const dmv = dmEye();
    const mist = scene.fog.tone === 'mist';
    const deep = dmv ? 0 : mist ? [126, 136, 146, 255] : [8, 10, 12, 255];
    const unseen = deep || [10, 14, 20, 89];
    const remembered = dmv ? [10, 14, 20, 46] : mist ? [126, 136, 146, 170] : [8, 10, 12, 153];
    const levels = { 1: dmv ? [8, 10, 24, 20] : [8, 10, 24, 82], 3: dmv ? [20, 24, 40, 30] : [20, 24, 40, 112] };
    const shadeOf = (k) => (fog.visible[k] ? levels[fog.level[k]] || null : fog.explored[k] && fog.memory ? remembered : unseen);
    if (geo.type !== 'sq') return drawFogCells(shadeOf);
    const g = grid.size;
    const c0 = Math.floor(-grid.ox / g) - 1;
    const r0 = Math.floor(-grid.oy / g) - 1;
    const cols = Math.ceil((W - grid.ox) / g) - c0 + 1;
    const rows = Math.ceil((H - grid.oy) / g) - r0 + 1;
    if (fogCanvas.width !== cols || fogCanvas.height !== rows) {
      fogCanvas.width = cols;
      fogCanvas.height = rows;
    }
    fogCanvas.style.left = grid.ox + c0 * g + 'px';
    fogCanvas.style.top = grid.oy + r0 * g + 'px';
    fogCanvas.style.width = cols * g + 'px';
    fogCanvas.style.height = rows * g + 'px';
    const cx = fogCanvas.getContext('2d');
    // one pixel per square, written in one go
    const img = cx.createImageData(cols, rows);
    const px = img.data;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = c + c0 + ',' + (r + r0);
        const col = shadeOf(k);
        if (!col) continue;
        const i = (r * cols + c) * 4;
        px[i] = col[0];
        px[i + 1] = col[1];
        px[i + 2] = col[2];
        px[i + 3] = col[3];
      }
    }
    cx.putImageData(img, 0, 0);
  }
  // hexes and diamonds: each cell drawn in its own shape, at a size that stays small in memory
  function drawFogCells(shadeOf) {
    const k = Math.min(1, 24 / grid.size, 1600 / Math.max(W, H));
    const w = Math.ceil(W * k);
    const h = Math.ceil(H * k);
    if (fogCanvas.width !== w || fogCanvas.height !== h) {
      fogCanvas.width = w;
      fogCanvas.height = h;
    }
    Object.assign(fogCanvas.style, { left: '0px', top: '0px', width: W + 'px', height: H + 'px' });
    const cx = fogCanvas.getContext('2d');
    cx.clearRect(0, 0, w, h);
    const byShade = new Map();
    geo.within(-grid.size, -grid.size, W + grid.size, H + grid.size).forEach(([c, r]) => {
      const s = shadeOf(c + ',' + r);
      if (!s) return;
      const key = `rgba(${s[0]}, ${s[1]}, ${s[2]}, ${s[3] / 255})`;
      if (!byShade.has(key)) byShade.set(key, []);
      byShade.get(key).push([c, r]);
    });
    byShade.forEach((cells, col) => {
      cx.fillStyle = col;
      cx.beginPath();
      cells.forEach(([c, r]) => geo.poly(c, r).forEach(([x, y], i) => (i ? cx.lineTo(x * k, y * k) : cx.moveTo(x * k, y * k))));
      cx.fill();
    });
  }
  function sceneTokens() {
    const out = [];
    S.tokens.forEach((t) => {
      if (t.scene !== sceneId) return;
      if (dmEye()) return out.push(t);
      if (t.hidden && !(ownsToken(t) && !S.dm)) return;
      if (!fog || fog.all || (!S.dm && ownsToken(t)) || t.id === preview || (t.kind === 'pc' && !scene.fog.own) || geo.cells(t).some(([c, r]) => fog.visible[c + ',' + r])) out.push(t);
    });
    return out;
  }
  function tokInfo(t) {
    if (t.kind === 'pc') {
      const ch = S.chars.get(t.char);
      const hp = ch ? Store.heroHp(ch) : { hp: null, max: null };
      const d = ch ? Store.derived(ch) : null;
      return {
        name: ch ? ch.name || 'Hero' : 'Missing hero', color: safeColor(ch && ch.color) || '#a3a6a9', img: safeImg(ch && ch.portrait),
        hp: hp.hp, max: hp.max, tmp: hp.tmp, ac: d ? d.ac : null, conds: (ch && ch.conds) || [], showHp: t.hpSee !== 'dm' || S.dm || ownsToken(t), ch, d,
      };
    }
    const mon = t.mon && Store.Data.monstersById ? Store.Data.monstersById.get(t.mon) : null;
    // a creature whose name the DM keeps to themselves
    const secret = t.nmSee === 'dm' && !dmEye() && !ownsToken(t);
    const name = t.name || (mon && mon.n) || 'Token';
    const face = hook('face', t);
    return {
      secret, name: secret ? 'Unknown creature' : name, color: safeColor(t.color) || (t.kind === 'monster' ? '#d9483a' : '#c9b48a'), img: secret && !t.pic ? null : safeImg(t.pic) || (face && safeImg(face.mapId)) || safeImg(Store.monImg(t.mon)) || (t.letters ? null : safeImg(Pics.auto(name))),
      hp: t.hp, max: t.max, ac: t.ac, conds: t.conds || [], showHp: dmEye() || ownsToken(t) || (t.hpSee ? t.hpSee === 'all' : t.kind !== 'monster'), mon,
    };
  }
  function ownsToken(t) {
    if (!t) return false;
    if (t.owner && t.owner === S.me.pk) return true;
    if (Array.isArray(t.ctl) && t.ctl.includes(S.me.pk)) return true;
    if (t.kind === 'pc') {
      const ch = S.chars.get(t.char);
      return !!ch && ch.owner === S.me.pk;
    }
    return false;
  }
  const canMove = (t) => !!t && !S.readOnly && !t.lock && (S.dm || (ownsToken(t) && !S.game.pause));
  function turnTokenId() {
    if (!S.game.combat || !S.game.turn) return null;
    const e = S.init.get(S.game.turn);
    if (!e) return null;
    if (e.tok && S.tokens.has(e.tok)) return e.tok;
    if (e.char) {
      for (const t of S.tokens.values()) if (t.char === e.char && t.scene === sceneId) return t.id;
    }
    return null;
  }
  function hpClass(hp, max) {
    if (!max) return '';
    const r = hp / max;
    return r <= 0.25 ? 'low' : r <= 0.5 ? 'mid' : '';
  }
  // quick: only the tokens' own documents changed, or where they are. A token that is still the same is left alone.
  let looks = 0; // counts everything else a token's look can depend on
  function renderTokens(quick) {
    if (!tokLayer) return;
    updateFog();
    const list = sceneTokens();
    // a token that was hidden or fogged since it was picked is no longer the player's to hold
    if (checkSel && sel && !list.some((t) => t.id === sel)) sel = null;
    checkSel = false;
    const seen = new Set();
    const turn = turnTokenId();
    const now = Date.now();
    if (quick !== true) looks++;
    for (const t of list) {
      seen.add(t.id);
      let el = tokEls.get(t.id);
      const still = !pendingMoves.has(t.id) && !remoteDrag.has(t.id) && !(G && G.mode === 'tok' && G.id === t.id);
      if (el && still && el._doc === t && el._looks === looks && el._on === (sel === t.id) && el._turn === (turn === t.id)) continue;
      if (!el) {
        el = document.createElement('div');
        el.className = 'tok';
        el.dataset.id = t.id;
        el.innerHTML = '<div class="tok-disc"></div><div class="tok-name"></div>';
        tokLayer.appendChild(el);
        tokEls.set(t.id, el);
      }
      el._doc = still ? t : null;
      el._looks = looks;
      el._on = sel === t.id;
      el._turn = turn === t.id;
      const info = tokInfo(t);
      const size = Number(t.size) || 1;
      const s = size < 1 ? 1 : size;
      let c = t.c || 0;
      let r = t.r || 0;
      const pm = pendingMoves.get(t.id);
      if (pm) {
        if ((pm.c === t.c && pm.r === t.r) || (now - pm.t > 6000 && !Store.saving('tokens/' + t.id))) pendingMoves.delete(t.id);
        else {
          c = pm.c;
          r = pm.r;
        }
      }
      let [x, y] = geo.box(c, r, s);
      let remote = false;
      const rd = remoteDrag.get(t.id);
      if (rd) {
        if (rd.active || (now < rd.until && rd.c0 === t.c && rd.r0 === t.r)) {
          x = rd.x;
          y = rd.y;
          remote = true;
        } else remoteDrag.delete(t.id);
      }
      const dragging = G && G.mode === 'tok' && G.id === t.id;
      const down0 = info.max && info.hp != null && info.hp <= 0;
      const at = `translate(${x}px, ${y}px)`;
      if (!dragging && el._at !== at) {
        el._at = at;
        el.style.transform = at;
      }
      const sig = [s, grid.size, t.kind, sel === t.id, turn === t.id, !!t.hidden, down0, size < 1, canMove(t), remote, dragging, info.color,
        info.img ? info.img.length + info.img.slice(-24) : '', info.name, t.num || '', info.conds.length, info.showHp ? info.hp + '/' + info.max : '', hook('tokenSig', t, info) || ''].join('\u0001');
      if (el._sig === sig) continue;
      el._sig = sig;
      el.style.width = el.style.height = s * grid.size + 'px';
      el.style.setProperty('--s', String(s));
      const down = info.max && info.hp != null && info.hp <= 0;
      el._far = remote; // on its way on somebody else's screen
      if (remote && S.conn && S.conn.poll && !root.classList.contains('polled')) root.classList.add('polled');
      el.className = 'tok kind-' + (t.kind || 'npc') + (sel === t.id ? ' is-sel' : '') + (turn === t.id ? ' is-turn' : '') + (t.hidden ? ' is-hidden' : '') +
        (down ? ' is-down' : '') + (size < 1 ? ' small-disc' : '') + (canMove(t) ? '' : ' no-move') + (remote ? ' remote' : '') + (dragging ? ' dragging' : '');
      const disc = el.firstChild;
      disc.style.setProperty('--tc', info.color);
      setFace(disc, info.img ? 'i' + info.img.length + info.img.slice(-24) : 't' + initials(info.name), info.img, initials(info.name));
      const nm = el.children[1];
      if (nm.textContent !== info.name) nm.textContent = info.name;
      // number badge for monsters
      setPart(el, 'tok-num', t.num ? String(t.num) : null);
      setPart(el, 'tok-cond', info.conds.length ? String(info.conds.length) : null);
      let bar = el.querySelector('.tok-bar');
      if (info.showHp && info.max) {
        if (!bar) {
          bar = document.createElement('div');
          el.appendChild(bar);
        }
        const w = Math.round(Math.max(0, Math.min(1, (info.hp == null ? info.max : info.hp) / info.max)) * 100) + '%';
        const hc = 'tok-bar ' + hpClass(info.hp, info.max);
        if (bar._w !== w) bar.style.setProperty('--p', (bar._w = w));
        if (bar.className !== hc) bar.className = hc;
      } else if (bar) bar.remove();
      if (el.getAttribute('aria-label') !== info.name) el.setAttribute('aria-label', info.name);
      hook('token', t, el, info);
    }
    tokEls.forEach((el, id) => {
      if (!seen.has(id)) {
        el.remove();
        tokEls.delete(id);
      }
    });
  }
  // a token that was moved or changed by hand (a drag) gets drawn from scratch the next time
  function byHand(el) {
    el._doc = el._at = el._sig = null;
    return el;
  }
  // the picture is the disc's background: a picture element in each disc costs the browser a clipping box per token
  function setFace(disc, key, url, letters) {
    if (disc._k === key) return;
    disc._k = key;
    disc.classList.toggle('has-pic', !!url);
    disc.style.backgroundImage = url ? `url("${url}")` : '';
    disc.textContent = url ? '' : letters;
  }
  function setPart(el, cls, text) {
    let p = el.querySelector('.' + cls);
    if (text == null) {
      if (p) p.remove();
      return;
    }
    if (!p) {
      p = document.createElement('div');
      p.className = cls;
      el.appendChild(p);
    }
    if (p.textContent !== text) p.textContent = text;
  }
  function tokenRectPx(t) {
    const s = Math.max(1, Number(t.size) || 1);
    const [x, y] = geo.box(t.c || 0, t.r || 0, s);
    return { x, y, s: s * grid.size };
  }
  function focusToken(id, select = true) {
    const t = S.tokens.get(id);
    if (!t) return false;
    if (t.scene !== sceneId) {
      // only the DM moves the whole table to another scene
      if (!S.dm) return false;
      Store.setView(t.scene);
      settle();
    } else if (!S.dm && !sceneTokens().some((x) => x.id === id)) return false;
    const rr = tokenRectPx(t);
    centerOn(rr.x + rr.s / 2, rr.y + rr.s / 2);
    if (select) selectTok(id);
    return true;
  }
  function selectTok(id) {
    if (id && !S.dm && !sceneTokens().some((t) => t.id === id)) return;
    sel = id;
    hook('selected', id);
    renderTokens();
    renderHud();
  }

  // a free spot near the middle of the view, for new tokens
  function freeSpot(size, taken) {
    const s = Math.max(1, Math.round(size || 1));
    const occ = new Set(taken || []);
    S.tokens.forEach((t) => {
      if (t.scene !== sceneId) return;
      geo.cells(t).forEach(([c, r]) => occ.add(c + ',' + r));
    });
    const [c0, r0] = viewCenterCell();
    const fits = (c, r) => {
      const [x, y] = geo.box(c, r, s);
      if (x < -1 || y < -1 || x + s * grid.size > W + 1 || y + s * grid.size > H + 1) return false;
      return !geo.cells({ c, r, size: s }).some(([a, b]) => occ.has(a + ',' + b));
    };
    for (let rad = 0; rad < 40; rad++) {
      for (let dc = -rad; dc <= rad; dc++) {
        for (let dr = -rad; dr <= rad; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
          const c = c0 + dc;
          const r = r0 + dr;
          if (fits(c, r)) {
            geo.cells({ c, r, size: s }).forEach(([a, b]) => occ.add(a + ',' + b));
            return { c, r, cells: [...occ] };
          }
        }
      }
    }
    return { c: Math.max(0, c0), r: Math.max(0, r0), cells: [...occ] };
  }

  /* ----------------------------------------------------- templates */
  function aimOrigin(a) {
    if (a.anchor && S.tokens.has(a.anchor)) {
      const rr = tokenRectPx(S.tokens.get(a.anchor));
      const cx = rr.x + rr.s / 2;
      const cy = rr.y + rr.s / 2;
      if (a.shape === 'cone' || a.shape === 'line') return Core.edgePoint(cx, cy, rr.s, a.angle || 0);
      return [cx, cy];
    }
    return [a.x, a.y];
  }
  function aimGeom() {
    if (!aim) return null;
    const [x, y] = aimOrigin(aim);
    return { shape: aim.shape, size: aim.size, width: aim.width || 5, x, y, angle: aim.angle || 0, color: aim.color, label: aim.label || '' };
  }
  function tplLabel(t) {
    const kind = t.shape === 'circle' ? 'radius' : t.shape === 'cube' ? 'cube' : t.shape === 'cone' ? 'cone' : 'line';
    return `${t.label ? t.label + ' · ' : ''}${t.size}-ft ${kind}`;
  }
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  let shownTpl = '';
  let shownFx = '';
  const tplMemo = new WeakMap(); // saved area -> its drawing, until the grid or zoom changes
  function tplSvg(t0, opts) {
    const mk = opts.handle ? [geo.type, grid.size, grid.ox, grid.oy, V.z, opts.handle].join('|') : null;
    if (mk) {
      const m = tplMemo.get(t0);
      if (m && m.k === mk) return m.svg;
      const svgText = tplSvgDraw(t0, opts);
      tplMemo.set(t0, { k: mk, svg: svgText });
      return svgText;
    }
    return tplSvgDraw(t0, opts);
  }
  function tplSvgDraw(t0, opts) {
    // shared docs and other people's presence: numbers only, since they go into markup
    const t = Object.assign({}, t0, { x: num(t0.x, 0), y: num(t0.y, 0), size: Core.clamp(num(t0.size, 5), 0, 2000), width: num(t0.width, 5), angle: num(t0.angle, 0) });
    const s = grid.size;
    const col = safeColor(t.color) || '#e0a02f';
    const cells = Geo.templateCells(t, geo);
    let cd = '';
    if (geo.type !== 'sq') cells.forEach(([c, r]) => (cd += 'M' + geo.poly(c, r).map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'z'));
    else for (const [c, r] of cells) cd += `M${(grid.ox + c * s).toFixed(1)} ${(grid.oy + r * s).toFixed(1)}h${s}v${s}h${-s}z`;
    const L = (t.size / 5) * s;
    let shape = '';
    if (t.shape === 'circle') shape = `<circle cx="${t.x}" cy="${t.y}" r="${L}"/>`;
    else if (t.shape === 'cube') shape = `<rect x="${t.x}" y="${t.y}" width="${L}" height="${L}"/>`;
    else shape = `<polygon points="${Core.templateCorners(t, s).map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`;
    const dash = opts.preview ? ' stroke-dasharray="8 6"' : '';
    // labels stay readable when zoomed out
    const fs = Math.max(11, s * 0.24, 13 / V.z);
    const [lx, ly] = t.shape === 'cube' ? [t.x + L / 2, t.y + L / 2] : t.shape === 'circle' ? [t.x, t.y - L - fs * 0.4] : [t.x, t.y - s * 0.4];
    let out = `<g class="tpl">`;
    out += `<path d="${cd}" fill="${col}" fill-opacity="${opts.preview ? 0.26 : 0.32}"/>`;
    out += `<g fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="${Math.max(1.5, 2.2 / V.z)}"${dash}>${shape}</g>`;
    if (opts.label !== false) {
      out += `<text x="${lx}" y="${ly}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#fff" stroke="#17181a" stroke-width="${fs * 0.22}" paint-order="stroke">${esc(tplLabel(t))}</text>`;
    }
    if (opts.handle) {
      const [hx, hy] = t.shape === 'cube' ? [t.x + L / 2, t.y + L / 2] : [t.x, t.y];
      out += `<circle data-tpl="${esc(opts.handle)}" cx="${hx}" cy="${hy}" r="${s * 0.3}" fill="${col}" fill-opacity="0.9" stroke="#17181a" stroke-width="${s * 0.06}"/>`;
    }
    if (opts.origin) out += `<circle cx="${t.x}" cy="${t.y}" r="${s * 0.16}" fill="#fff" stroke="${col}" stroke-width="${s * 0.06}"/>`;
    return out + '</g>';
  }
  function renderTemplates() {
    if (!gTpl) return;
    let html = '';
    S.tpls.forEach((t) => {
      if (t.scene !== sceneId) return;
      if (aim && aim.id === t.id) return;
      html += tplSvg(t, { handle: t.id });
    });
    S.peers.forEach((p) => {
      const a = p.presence && p.presence.aim;
      if (!p.sameTab && a && a.sc === sceneId && typeof a.x === 'number') {
        html += tplSvg({ shape: a.shape, size: Math.min(400, a.size || 5), width: a.width, x: a.x, y: a.y, angle: a.angle, color: p.presence.col, label: a.label }, { preview: true });
      }
    });
    if (aim) html += tplSvg(aimGeom(), { preview: true, origin: aim.shape === 'cone' || aim.shape === 'line' });
    if (html === shownTpl) return;
    shownTpl = html;
    gTpl.innerHTML = html;
  }
  function tokensInTemplate(t) {
    const cells = Geo.templateCells(t, geo);
    const set = new Set(cells.map((p) => p.join(',')));
    const out = sceneTokens().filter((tok) => geo.cells(tok).some((p) => set.has(p.join(','))));
    return { cells, tokens: out };
  }

  // spec: {shape, size, width, color, label, self, caster (token id), id (existing)}
  function startAim(spec) {
    const s = grid.size;
    const a = {
      shape: spec.shape, size: Math.max(5, Math.min(400, Number(spec.size) || 5)), width: Number(spec.width) || 5,
      color: safeColor(spec.color) || S.me.color, label: spec.label || '', angle: spec.angle || 0, snap: true, id: spec.id || null, anchor: null,
      spell: spec.spell || null,
    };
    const L = (a.size / 5) * s;
    const caster = spec.caster && S.tokens.get(spec.caster);
    if (spec.x !== undefined) {
      a.x = spec.x;
      a.y = spec.y;
    } else if (caster && caster.scene === sceneId) {
      const rr = tokenRectPx(caster);
      const cx = rr.x + rr.s / 2;
      const cy = rr.y + rr.s / 2;
      if (a.shape === 'cone' || a.shape === 'line') a.anchor = caster.id;
      else if (a.shape === 'circle') {
        a.x = cx;
        a.y = cy;
      } else {
        a.x = rr.x + rr.s;
        a.y = snapPoint(rr.x, cy - L / 2)[1];
      }
      if (a.anchor) {
        a.x = cx;
        a.y = cy;
      }
    } else {
      const [c, r] = viewCenterCell();
      let [x, y] = [grid.ox + c * s, grid.oy + r * s];
      if (a.shape === 'cube') [x, y] = snapPoint(x - L / 2, y - L / 2);
      a.x = x;
      a.y = y;
    }
    aim = a;
    sel = null;
    setTool('template', true);
    renderTemplates();
    renderTokens();
    renderHud();
    Store.pushPresence({ aim: aimPresence() });
  }
  function aimPresence() {
    const a = aimGeom();
    if (!a) return null;
    return { shape: a.shape, size: a.size, width: a.width, x: Math.round(a.x), y: Math.round(a.y), angle: Math.round(a.angle * 1000) / 1000, label: String(a.label || '').slice(0, 40), sc: sceneId };
  }
  function editTemplate(id) {
    const t = S.tpls.get(id);
    if (!t) return;
    startAim({ shape: t.shape, size: t.size, width: t.width, color: t.color, label: t.label, angle: t.angle, x: t.x, y: t.y, id });
  }
  function aimPointer(wx, wy, isDown) {
    const s = grid.size;
    if (aim.shape === 'circle') {
      [aim.x, aim.y] = aim.snap ? snapPoint(wx, wy) : [wx, wy];
      aim.anchor = null;
    } else if (aim.shape === 'cube') {
      const L = (aim.size / 5) * s;
      let x = wx - L / 2;
      let y = wy - L / 2;
      if (aim.snap) [x, y] = snapPoint(x, y);
      aim.x = x;
      aim.y = y;
      aim.anchor = null;
    } else {
      const [ox, oy] = aimOrigin(aim);
      if (isDown) G.aimMode = !aim.anchor && Math.hypot(wx - ox, wy - oy) < s * 0.6 ? 'move' : 'dir';
      if (G.aimMode === 'move') {
        [aim.x, aim.y] = aim.snap ? snapPoint(wx, wy, s / 2) : [wx, wy];
      } else if (Math.hypot(wx - ox, wy - oy) > s * 0.2) {
        aim.angle = Math.atan2(wy - oy, wx - ox);
      }
    }
    renderTemplates();
    renderHud();
    Store.pushPresence({ aim: aimPresence() });
  }
  function placeAim() {
    if (!aim) return;
    const geo = aimGeom();
    const doc = { scene: sceneId, shape: geo.shape, size: geo.size, width: geo.width, x: Math.round(geo.x * 10) / 10, y: Math.round(geo.y * 10) / 10, angle: geo.angle, color: geo.color, label: String(geo.label || '').slice(0, 60), owner: S.me.pk, ts: Date.now() };
    // a spell or breath weapon remembers its damage and save for the area sheet
    const sp = aim.spell;
    if (sp) {
      if (sp.roll && Core.parseDice(sp.roll)) doc.roll = String(sp.roll).slice(0, 40);
      if (sp.dc) doc.dc = Number(sp.dc);
      if (sp.save) doc.save = sp.save;
      if (sp.half) doc.half = 1;
    }
    const editId = aim.id;
    aim = null;
    Store.pushPresence({ aim: null });
    setTool('select');
    renderTemplates();
    renderHud();
    Store.Act.ensureScene().then((sid) => {
      if (editId && S.tpls.has(editId)) Store.Act.patchTemplate(editId, { x: doc.x, y: doc.y, angle: doc.angle, size: doc.size, width: doc.width });
      else Store.Act.addTemplate(Object.assign({}, doc, { scene: sid }));
      const hit = tokensInTemplate(doc);
      if (hit.tokens.length && window.UI) UI.toast(`${tplLabel(doc)} covers ${hit.tokens.length === 1 ? '1 token' : hit.tokens.length + ' tokens'}. Tap its dot to apply damage.`);
    });
  }
  function cancelAim() {
    aim = null;
    Store.pushPresence({ aim: null });
    setTool('select');
    renderTemplates();
    renderHud();
  }

  /* ----------------------------------------------------------- fx */
  let shownWalls = '';
  function renderFx() {
    if (!gFx) return;
    const walls = zoomTimer ? shownWalls : hook('walls') || '';
    if (walls !== shownWalls) {
      shownWalls = walls;
      gWalls.innerHTML = walls;
    }
    const html = hook('fx') || '';
    if (html === shownFx) return;
    shownFx = html;
    gFx.innerHTML = html;
  }
  function onPing(p) {
    if (!p || p.sc !== sceneId || typeof p.x !== 'number') return;
    const el = document.createElement('div');
    el.className = 'ping';
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
    const sz = grid.size * 1.1;
    el.style.width = el.style.height = sz + 'px';
    el.style.margin = `${-sz / 2}px 0 0 ${-sz / 2}px`;
    el.style.setProperty('--c', safeColor(p.col) || '#ffd23e');
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 3200);
    if (!p.mine || p.pull) {
      const r = rect();
      const sx = p.x * V.z + V.tx;
      const sy = p.y * V.z + V.ty;
      if (p.pull || sx < 0 || sy < 0 || sx > r.width || sy > r.height) centerOn(p.x, p.y);
    }
  }
  let shownAims = '';
  // d: what is going to be drawn anyway; this adds what really changed on other people's screens (not what comes back from our own)
  function onPeers(d) {
    const now = Date.now();
    const activeIds = new Set();
    const moved = new Set();
    const aims = [];
    S.peers.forEach((p) => {
      if (p.sameTab || !p.presence) return;
      const { dr, aim: a, ru } = p.presence;
      if (a || ru) aims.push([p.peer, p.presence.col, a, ru]);
      const prevId = peerDragId.get(p.peer);
      if (dr && dr.sc === sceneId && S.tokens.has(dr.id) && typeof dr.x === 'number') {
        const t = S.tokens.get(dr.id);
        const cur = remoteDrag.get(dr.id);
        if (!cur || !cur.active || cur.x !== dr.x || cur.y !== dr.y) moved.add(dr.id);
        remoteDrag.set(dr.id, { x: dr.x, y: dr.y, active: true, c0: cur && cur.active ? cur.c0 : t.c, r0: cur && cur.active ? cur.r0 : t.r, until: 0 });
        activeIds.add(dr.id);
        peerDragId.set(p.peer, dr.id);
      } else if (prevId) {
        const cur = remoteDrag.get(prevId);
        if (cur) letGo(cur, prevId, moved, now);
        peerDragId.delete(p.peer);
      }
    });
    remoteDrag.forEach((v, id) => v.active && !activeIds.has(id) && letGo(v, id, moved, now));
    const k = JSON.stringify(aims);
    if (k !== shownAims) {
      shownAims = k;
      d.add('tpls').add('fx');
    }
    if (!moved.size || d.has('scene') || d.has('looks') || d.has('tokens')) return;
    // only a token on its way: move the picture, that's all
    if ([...moved].every((id) => {
      const el = tokEls.get(id);
      const v = remoteDrag.get(id);
      if (!el || !el._far || !v || !v.active) return false;
      const at = `translate(${v.x}px, ${v.y}px)`;
      if (el._at !== at) {
        el._at = at;
        el.style.transform = at;
      }
      return true;
    })) return;
    d.add('tokens');
  }
  // a token somebody let go of stays where they dropped it until the news of the move is here
  function letGo(v, id, moved, now) {
    v.active = false;
    v.until = now + 2500;
    moved.add(id);
    setTimeout(() => need('tokens'), 2600);
  }

  /* ----------------------------------------------------- gestures */
  function onDown(e) {
    settle();
    if (e.target.closest('[data-hud]')) return;
    rectHold = null;
    rectHold = root.getBoundingClientRect();
    if (e.pointerType === 'mouse' && e.button !== 0) {
      if (e.button === 1 || e.button === 2) {
        try {
          root.setPointerCapture(e.pointerId);
        } catch (er) { /* ignore */ }
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        G = { mode: 'pan', id0: e.pointerId, sx: e.clientX, sy: e.clientY, vx: V.tx, vy: V.ty, moved: true };
        root.classList.add('panning');
      }
      return;
    }
    try {
      root.setPointerCapture(e.pointerId);
    } catch (er) { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      cancelGesture();
      startPinch();
      return;
    }
    if (pointers.size > 2) return;
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    const tokEl = e.target.closest('.tok');
    const tplEl = e.target.closest('[data-tpl]');
    G = { id0: e.pointerId, sx: e.clientX, sy: e.clientY, wx, wy, moved: false, vx: V.tx, vy: V.ty };
    if (aim) {
      G.mode = 'aim';
      aimPointer(wx, wy, true);
      return;
    }
    // drawing, walls, measuring, picking up things on the map: layers.js takes the gesture and answers with { move, up }
    const h = hook('down', { e, wx, wy, tokEl, tplEl, tool, touch: e.pointerType === 'touch' });
    if (h) {
      G.mode = 'hook';
      G.h = h;
      return;
    }
    if (tool === 'ping') {
      G.mode = 'none';
      Store.Act.ping(wx, wy, e.shiftKey);
      return;
    }
    if (tokEl && S.tokens.has(tokEl.dataset.id)) {
      const t = S.tokens.get(tokEl.dataset.id);
      const rr = tokenRectPx(t);
      Object.assign(G, { mode: 'press-tok', id: t.id, canMove: canMove(t), offX: wx - rr.x, offY: wy - rr.y, c0: t.c, r0: t.r });
      return;
    }
    if (tplEl) {
      G.mode = 'press-tpl';
      G.tpl = tplEl.dataset.tpl;
      return;
    }
    G.mode = 'press-empty';
    G.lp = setTimeout(() => {
      if (G && G.mode === 'press-empty' && !G.moved) {
        Store.Act.ping(wx, wy);
        G.mode = 'none';
      }
    }, 600);
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    if (due.has('scene')) settle();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G && G.mode === 'pinch') {
      pinchMove();
      return;
    }
    if (!G || e.pointerId !== G.id0) return;
    const dx = e.clientX - G.sx;
    const dy = e.clientY - G.sy;
    if (!G.moved && Math.hypot(dx, dy) > 7) G.moved = true;
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    switch (G.mode) {
      case 'press-tok':
        if (G.moved) {
          if (G.canMove) beginTokDrag(wx, wy);
          else startPanFromPress();
        }
        break;
      case 'tok':
        moveTokDrag(wx, wy);
        break;
      case 'press-empty':
      case 'press-tpl':
        if (G.moved) startPanFromPress();
        break;
      case 'pan':
        V.tx = G.vx + dx;
        V.ty = G.vy + dy;
        applyView();
        break;
      case 'hook':
        if (G.h.move) G.h.move(wx, wy, e, G.moved);
        break;
      case 'aim':
        aimPointer(wx, wy, false);
        break;
    }
  }
  function startPanFromPress() {
    clearTimeout(G.lp);
    G.mode = 'pan';
    root.classList.add('panning');
  }
  function onUp(e) {
    settle();
    const wasPinch = G && G.mode === 'pinch';
    pointers.delete(e.pointerId);
    if (!pointers.size) rectHold = null;
    if (wasPinch) {
      if (pointers.size < 2) G = { mode: 'none', id0: -1 };
      return;
    }
    if (!G || e.pointerId !== G.id0) return;
    clearTimeout(G.lp);
    root.classList.remove('panning');
    const mode = G.mode;
    if (mode === 'press-tok') {
      selectTok(sel === G.id ? null : G.id);
    } else if (mode === 'tok') {
      endTokDrag(e.type === 'pointercancel');
    } else if (mode === 'press-tpl') {
      if (window.UI) UI.openTemplateSheet(G.tpl);
    } else if (mode === 'press-empty') {
      if (sel) selectTok(null);
    } else if (mode === 'hook') {
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const h = G.h;
      const moved = G.moved;
      G = null;
      if (h.up) h.up(wx, wy, e, moved, e.type === 'pointercancel');
      return;
    }
    G = null;
  }
  function cancelGesture() {
    if (!G) return;
    clearTimeout(G.lp);
    if (G.mode === 'tok') endTokDrag(true);
    // a second finger turns a half-drawn line into a pinch: nothing is left stuck on the map
    if (G.mode === 'hook' && G.h.up) G.h.up(G.wx, G.wy, null, false, true);
    root.classList.remove('panning');
    G = null;
  }
  function startPinch() {
    const [p1, p2] = [...pointers.values()];
    G = { mode: 'pinch', id0: -1, d0: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, m0: [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2], z0: V.z, tx0: V.tx, ty0: V.ty };
  }
  function pinchMove() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return;
    const [p1, p2] = pts;
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const m = [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2];
    const r = rect();
    const z = clampZoom((G.z0 * d) / G.d0);
    const wx = (G.m0[0] - r.left - G.tx0) / G.z0;
    const wy = (G.m0[1] - r.top - G.ty0) / G.z0;
    V.z = z;
    V.tx = m[0] - r.left - wx * z;
    V.ty = m[1] - r.top - wy * z;
    applyView();
  }
  let wheelT = 0;
  function onWheel(e) {
    if (e.target.closest('[data-hud]')) return;
    e.preventDefault();
    // where the board is gets measured once, not at every step of the wheel
    if (!rectHold) rectHold = root.getBoundingClientRect();
    clearTimeout(wheelT);
    wheelT = setTimeout(() => !pointers.size && (rectHold = null), 200);
    const r = rectHold;
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016));
    zoomAt(e.clientX - r.left, e.clientY - r.top, V.z * k);
  }

  /* ------------------------------------------------------ token drag */
  function beginTokDrag(wx, wy) {
    G.mode = 'tok';
    if (sel !== G.id) {
      sel = G.id;
      renderHud();
    }
    const el = tokEls.get(G.id);
    if (el) byHand(el).classList.add('dragging', 'is-sel');
    ghost.hidden = false;
    distTag.hidden = false;
    moveTokDrag(wx, wy);
  }
  function moveTokDrag(wx, wy) {
    const t = S.tokens.get(G.id);
    if (!t) return;
    const s = Math.max(1, Number(t.size) || 1) * grid.size;
    const x = wx - G.offX;
    const y = wy - G.offY;
    const el = tokEls.get(G.id);
    if (el) el.style.transform = `translate(${x}px, ${y}px)`;
    let [c, r] = geo.drop(x, y, Math.max(1, Number(t.size) || 1));
    if (G.c === undefined) {
      G.c = G.c0;
      G.r = G.r0;
    }
    // walls and closed doors stop the players' tokens when the scene says so
    if ((c !== G.c || r !== G.r) && blocked(t, G.c, G.r, c, r)) {
      c = G.c;
      r = G.r;
      if (!G.told && window.UI) UI.toast('Something is in the way.');
      G.told = true;
    }
    G.c = c;
    G.r = r;
    const [gx, gy] = geo.box(c, r, Math.max(1, Number(t.size) || 1));
    ghost.style.transform = `translate(${gx}px, ${gy}px)`;
    ghost.style.width = ghost.style.height = s + 'px';
    const ft = geo.feet(G.c0, G.r0, c, r, diagRule());
    distTag.textContent = Geo.fmtDist(ft, grid);
    hook('dragging', t, G.c0, G.r0, c, r);
    distTag.style.transform = `translate(${gx + s / 2}px, ${gy}px) translate(-50%, -125%) scale(${1 / V.z})`;
    distTag.style.transformOrigin = '50% 100%';
    if (t.hidden) return; // nobody else hears about a hidden token moving
    drPending = { id: t.id, x: Math.round(x), y: Math.round(y), sc: sceneId };
    if (!drRaf) drRaf = requestAnimationFrame(() => {
      drRaf = 0;
      if (drPending) Store.pushPresence({ dr: drPending });
      drPending = null;
    });
  }
  // can't this token go straight from one cell to the other? (only where the scene has walls stop movement)
  function blocked(t, c0, r0, c1, r1) {
    if (!scene || !scene.block || (S.dm && scene.block !== 'all')) return false;
    const s = Math.max(1, Number(t.size) || 1);
    return !Geo.pathClear(geo.tokenCenter({ c: c0, r: r0, size: s }), geo.tokenCenter({ c: c1, r: r1, size: s }), sceneWalls());
  }
  let drPending = null;
  let drRaf = 0;
  function endTokDrag(cancel) {
    const id = G.id;
    const el = tokEls.get(id);
    if (el) byHand(el).classList.remove('dragging');
    ghost.hidden = true;
    distTag.hidden = true;
    drPending = null;
    Store.pushPresence({ dr: null });
    const t = S.tokens.get(id);
    G.mode = 'none';
    if (!cancel && t && G.c !== undefined && (G.c !== t.c || G.r !== t.r)) {
      moveToken(t, G.c, G.r);
    }
    hook('dragging', null);
    renderTokens();
  }

  function moveToken(t, c, r) {
    const from = pendingMoves.get(t.id) || t;
    pendingMoves.set(t.id, { c, r, t: Date.now() });
    setTimeout(() => pendingMoves.has(t.id) && need('tokens'), 6100); // nobody confirmed it: back to where it really is
    Store.Act.patchToken(t.id, { c, r });
    hook('moved', t, { c: from.c, r: from.r }, { c, r });
  }

  /* -------------------------------------------------------- keyboard */
  function onKey(e) {
    settle();
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    // arrow keys move a token only while the map (or nothing in particular) has the focus
    if (e.key !== 'Escape' && !(e.target === document.body || root.contains(e.target))) return;
    if (document.querySelector('.sheet') || document.body.classList.contains('camps-on')) return;
    if (hook('key', e)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (aim) cancelAim();
      else if (sel) selectTok(null);
      else if (tool !== 'select') setTool('select');
      return;
    }
    if (!sel) return;
    const t = S.tokens.get(sel);
    if (!t || !canMove(t)) return;
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (d) {
      e.preventDefault();
      const at = pendingMoves.get(sel) || t;
      const c = at.c + d[0];
      const r = at.r + d[1];
      if (blocked(t, at.c, at.r, c, r)) return;
      moveToken(t, c, r);
      renderTokens();
    }
  }

  /* ------------------------------------------------------------- HUD */
  function setTool(t, keepAim) {
    tool = t;
    if (!keepAim && aim && t !== 'template') cancelAim();
    root.classList.toggle('tool-measure', t === 'measure');
    root.classList.toggle('tool-ping', t === 'ping');
    hook('tool', t);
    if (scene && scene.virtual) renderMsg(); // the "Set up the table" card would be in the way of a tool
    renderHud();
  }
  function onHudClick(e) {
    settle();
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b)) return;
    const act = b.dataset.act;
    const UIx = window.UI;
    if (hook('act', act, b, e)) return;
    switch (act) {
      case 'tool': {
        const t = b.dataset.tool;
        if (t === 'template') {
          if (UIx) UIx.openTemplatePicker();
          return;
        }
        setTool(tool === t ? 'select' : t);
        if (t === 'ping' && tool === 'ping' && UIx) UIx.toast('Tap the map to ping. With the normal pointer, a long press on an empty spot pings too.' + (S.dm ? ' Hold Shift to bring everyone’s view there.' : ''));
        break;
      }
      case 'fog-toggle':
        if (!S.dm || !scene) break;
        Store.Act.patchScene(scene.id, { fog: { enabled: !fogOn() } });
        if (UIx) UIx.toast(fogOn() ? 'Fog of war off.' : 'Fog of war on. Players see only what their heroes can see. Walls, doors, lights and the fog brush are in Map tools.');
        break;
      case 'fit':
        fit();
        break;
      case 'scenes':
        if (UIx) UIx.openScenes();
        break;
      case 'dice':
        if (UIx) UIx.openDice();
        break;
      case 'aim-cancel':
        cancelAim();
        break;
      case 'aim-place':
        placeAim();
        break;
      case 'aim-snap':
        if (aim) {
          aim.snap = !aim.snap;
          renderHud();
        }
        break;
      case 'aim-size': {
        if (!aim) return;
        aim.size = Math.max(5, Math.min(400, aim.size + Number(b.dataset.d)));
        renderTemplates();
        renderHud();
        Store.pushPresence({ aim: aimPresence() });
        break;
      }
      case 'init-focus':
        if (b.dataset.tok) focusToken(b.dataset.tok, true);
        break;
      case 'msg-dismiss':
        dismissedMsg = true;
        renderHud();
        break;
      case 'map-retry': {
        const m = scene && scene.mapId && S.maps.get(scene.mapId);
        if (m) S.maps.delete(scene.mapId);
        applyScene();
        break;
      }
      default:
        if (UIx && UIx.boardAct) UIx.boardAct(act, b, sel);
    }
  }
  function onHudKey(e) {
    if (e.key === 'Enter' && e.target.id === 'selHp') {
      e.preventDefault();
      if (window.UI) UI.boardAct('sel-dmg', e.target, sel);
    }
  }
  let shownRail = '';
  let shownInit = '';
  let shownTurn = '';
  let shownMsg = '';
  function renderHud() {
    if (!rail) return;
    const r = (t, ic, label) => `<button type="button" data-act="tool" data-tool="${t}" aria-pressed="${tool === t}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;
    const railHtml = r('select', 'move', 'Move and select') + r('measure', 'ruler', 'Measure distance') +
      `<button type="button" data-act="tool" data-tool="template" aria-pressed="${!!aim}" aria-label="Spell area" title="Spell area">${icon('area')}</button>` +
      r('ping', 'ping', 'Ping a spot') + (S.dm ? `<button type="button" data-act="fog-toggle" aria-pressed="${fogOn()}" aria-label="Fog of war ${fogOn() ? 'on' : 'off'}" title="Fog of war: ${fogOn() ? 'on' : 'off'}">${icon('fog')}</button>` : '') +
      `<button type="button" data-act="toolbox" aria-pressed="${!!hook('toolboxOpen')}" aria-label="Map tools" title="Map tools: draw, pictures, walls, lights, fog, effects">${icon('brush')}</button>` + '<div class="rsep"></div>' +
      `<button type="button" data-act="fit" aria-label="Fit map to screen" title="Fit map to screen">${icon('fit')}</button>` +
      (S.dm ? `<button type="button" data-act="scenes" aria-label="Scenes and maps" title="Scenes and maps">${icon('map')}</button>` : '');
    if (railHtml !== shownRail) {
      shownRail = railHtml;
      rail.innerHTML = railHtml;
    }
    renderInitStrip();
    renderBottom();
    renderMsg();
    hook('hud');
  }
  function renderInitStrip() {
    const UIx = window.UI;
    if (!S.game.combat || !UIx) {
      initStrip.hidden = true;
      return;
    }
    const list = UIx.initOrder(true);
    if (!list.length) {
      initStrip.hidden = true;
      return;
    }
    initStrip.hidden = false;
    let html = `<span class="round-chip">Round ${esc(S.game.round || 1)}</span>`;
    for (const e of list) {
      const tokId = e.tok || (e.char ? ([...S.tokens.values()].find((t) => t.char === e.char && t.scene === sceneId) || {}).id : null);
      const v = UIx.initVisual(e);
      const img = safeImg(v.img);
      html += `<button type="button" class="init-chip" data-act="init-focus" data-e="${esc(e.id)}" data-tok="${esc(tokId || '')}">
        <span class="disc sm${v.monster ? ' monster' : ''}" style="--c:${v.color}">${img ? `<img alt="" src="${esc(img)}">` : esc(initials(v.name))}</span><span>${esc(v.name)}</span><b>${esc(e.val)}</b></button>`;
    }
    const turn = S.game.turn || '';
    if (html === shownInit && turn === shownTurn) return;
    if (html !== shownInit) initStrip.innerHTML = html;
    shownInit = html;
    shownTurn = turn;
    // whose turn it is, is only a mark: the pictures stay as they are
    let now = null;
    initStrip.querySelectorAll('.init-chip').forEach((b) => {
      const on = b.dataset.e === turn;
      b.classList.toggle('now', on);
      if (on) now = b;
    });
    if (now) {
      later.set('strip', () => now.isConnected && initStrip.scrollTo({ left: now.offsetLeft - (initStrip.clientWidth - now.offsetWidth) / 2 }));
      if (!settling) need('measure');
    }
  }
  let bottomHtml = '';
  function setBottom(h) {
    if (h === bottomHtml) return;
    bottomHtml = h;
    // keep a half-typed amount and focus through a refresh
    const a = document.activeElement;
    const keep = a && bottom.contains(a) && a.id ? { id: a.id, v: a.value } : null;
    bottom.innerHTML = h;
    if (keep) {
      const n = document.getElementById(keep.id);
      if (n) {
        n.value = keep.v;
        n.focus({ preventScroll: true });
      }
    }
  }
  function renderBottom() {
    const UIx = window.UI;
    if (aim) {
      const geo = aimGeom();
      const hit = tokensInTemplate(geo);
      const names = hit.tokens.map((t) => tokInfo(t).name);
      const how = aim.shape === 'cone' || aim.shape === 'line' ? (aim.anchor ? 'Drag to aim from the caster.' : 'Drag to aim. Drag the white dot to move it.') : 'Drag to place it.';
      setBottom(`<div class="aimbar">
        <div class="main"><div class="title">${esc(tplLabel(geo))}</div>
        <div class="small muted">${how} ${hit.cells.length} squares${names.length ? ' · ' + esc(names.slice(0, 4).join(', ')) + (names.length > 4 ? ' +' + (names.length - 4) : '') : ''}</div></div>
        <div class="btn-row"><button type="button" class="btn btn-sm btn-icon" data-act="aim-size" data-d="-5" aria-label="Smaller">${icon('minus')}</button>
        <button type="button" class="btn btn-sm btn-icon" data-act="aim-size" data-d="5" aria-label="Larger">${icon('plus')}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="aim-snap" aria-pressed="${aim.snap}">${aim.snap ? 'Snap on' : 'Snap off'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="aim-cancel">Cancel</button>
        <button type="button" class="btn btn-primary btn-sm" data-act="aim-place">${aim.id ? 'Move here' : 'Place'}</button></div></div>`);
      return;
    }
    const extra = hook('bottom');
    if (extra) return setBottom(extra);
    if (sel && S.tokens.has(sel) && UIx) {
      setBottom(UIx.selCardHtml(S.tokens.get(sel), tokInfo(S.tokens.get(sel))));
      return;
    }
    const pending = Store.relayPending();
    if (S.relay && (pending || !S.executorPresent)) {
      setBottom(`<div class="aimbar"><div class="main small">${S.executorPresent ? 'Sending your moves through the DM’s table…' : 'Your moves will appear once someone with edit access opens the table.'}</div></div>`);
      return;
    }
    setBottom('');
  }
  function renderMsg() {
    if (!msg) return;
    let html = '';
    const m = scene && scene.mapId ? S.maps.get(scene.mapId) : null;
    if (scene && scene.mapId && m && m.status === 'loading') {
      html = `<h3>Loading the map</h3><div class="progress"><i style="width:${Math.round((m.progress || 0) * 100)}%"></i></div><p class="hint">Large maps take a while the first time.</p>`;
    } else if (scene && scene.mapId && m && m.status === 'error') {
      html = `<h3>This map didn’t load</h3><p class="hint">Part of the image is missing or the connection dropped.</p><div class="btn-row"><button class="btn btn-primary" data-act="map-retry">Try again</button></div>`;
    } else if (scene && scene.virtual && !dismissedMsg && S.loaded !== false && tool === 'select' && !sceneTokens().length) {
      if (S.dm) {
        html = `<h3>Set up the table</h3><p class="hint">Upload a battle map, or start on this blank grid. You can line the grid up with your map’s squares.</p>
          <div class="btn-row"><button class="btn btn-primary" data-act="scene-upload">${icon('upload')} Upload a map</button>
          <button class="btn" data-act="scene-sample">${icon('dice')} Sample dungeon</button>
          <button class="btn btn-ghost" data-act="msg-dismiss">Use blank grid</button></div>`;
      } else {
        html = `<h3>Waiting for a map</h3><p class="hint">The DM hasn’t added one yet. You can still make your hero and put a token on this grid.</p>
          <div class="btn-row"><button class="btn btn-primary" data-act="go-heroes">Make a hero</button><button class="btn btn-ghost" data-act="msg-dismiss">Close</button></div>`;
      }
    }
    if (html === shownMsg) return;
    shownMsg = html;
    msg.hidden = !html;
    if (html) msg.innerHTML = html;
  }

  function renderAll() {
    renderTokens();
    hook('objects');
    renderTemplates();
    renderFx();
    renderHud();
  }

  // the same function, after the board has caught up with the news it hasn't drawn yet
  const now = (fn) => (...a) => {
    if (due.size) settle();
    return fn(...a);
  };
  return {
    // for layers.js
    hooks,
    x: {
      V, toWorld: (a, b) => toWorld(a, b), cellOf: now(cellOf), cellCenter: now(cellCenter), snapPoint: now(snapPoint), canMove, tokInfo, sceneTokens: now(sceneTokens), moveToken: now(moveToken),
      blocked: now(blocked), lightSources: now(lightSources), walls: now(sceneWalls), fogOn: now(fogOn), lightMode: now(lightMode), cellSeen: now(cellSeen), cellKnown: now(cellKnown), dmEye, applyView,
      centerOn: now(centerOn), tokenRectPx: now(tokenRectPx), need, renderFx, renderHud, renderTokens, renderTemplates, diagRule, zoomAt, rect,
      get geo() { return now(() => geo)(); },
      get grid() { return now(() => grid)(); },
      get scene() { return now(() => scene)(); },
      get tool() { return tool; },
      get fog() { return now(() => fog)(); },
      get W() { return now(() => W)(); },
      get H() { return now(() => H)(); },
      get root() { return root; },
      get G() { return G; },
      get preview() { return preview; },
      set preview(v) {
        preview = v;
        if (fog) fog.key = '';
        applyScene();
      },
      setFace,
      byHand,
      tokEl: (id) => tokEls.get(id),
      pendingMove: (id) => pendingMoves.get(id),
    },
    init, refresh: () => need('scene'), setTool: now(setTool), startAim: now(startAim), editTemplate: now(editTemplate), cancelAim: now(cancelAim), focusToken: now(focusToken), selectTok: now(selectTok),
    freeSpot: now(freeSpot), viewCenterCell: now(viewCenterCell), previewGrid: now(previewGrid), tokInfo, canMove, ownsToken, tokensInTemplate: now(tokensInTemplate), tplLabel, fit: now(fit),
    selected: now(() => sel),
    sceneId: now(() => sceneId),
    grid: now(() => grid),
    dims: now(() => [W, H]),
    getView: now(() => ({ z: V.z, tx: V.tx, ty: V.ty, sc: sceneId })),
    setView(v) {
      settle();
      if (v && v.sc === sceneId && v.z) {
        V.z = v.z;
        V.tx = v.tx;
        V.ty = v.ty;
        fitted = true;
        applyView();
      }
    },
    initials, safeColor, safeImg,
  };
})();
