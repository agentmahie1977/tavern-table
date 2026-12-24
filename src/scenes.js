/* ===================================================================
   scenes.js — the DM's scenes: folders, order, copies, maps from
   pictures and Universal VTT files, everything a scene can be set to,
   and sending players to different places.
   =================================================================== */
const Scenes = (() => {
  'use strict';
  const S = Store.S;
  const A = Store.Act;
  const K = UI.kit;
  const { $, html, icon, toast, Sheet, plural, safeColor, confirmSheet } = K;
  const st = { q: '', arch: false, open: '', up: null };
  const GR = { size: 70, ox: 0, oy: 0, show: true, color: '#000000', alpha: 0.3 };
  const gridOf = (s) => Object.assign({}, GR, s.grid || {});
  const sorted = () => [...S.scenes.values()].sort((a, b) => (Number(a.ord) || Number(a.created) || 0) - (Number(b.ord) || Number(b.created) || 0));
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);
  const redraw = () => Sheet.cur && Sheet.cur.draw();

  /* ------------------------------------------------------------- list */
  function open(startUpload) {
    st.open = '';
    Sheet.open({
      title: 'Scenes and maps',
      wide: true,
      live: ['scenes', 'game', 'maps'],
      render() {
        const q = st.q.toLowerCase().trim();
        const list = sorted().filter((s) => !!s.arch === st.arch && (!q || [s.name, s.folder].join(' ').toLowerCase().includes(q)));
        const folders = [...new Set(list.map((s) => s.folder || ''))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
        const here = Store.activeScene().id;
        const apart = S.game.split && typeof S.game.split === 'object' ? Object.entries(S.game.split).filter(([, v]) => v) : [];
        const row = (s) => {
          const guests = apart.filter(([, v]) => v === s.id).map(([p]) => Chat.nameOf(p));
          return html`<div class="row scene-row">${s.mapId ? html`<span class="mini-pic">${Table.picImg(s)}</span>` : html`<span class="mini-pic">${icon('grid')}</span>`}
            <button type="button" class="main bare" data-act="go" data-id="${s.id}"><span class="title">${s.name || 'Untitled'}</span><span class="sub">${s.mapId ? 'Map' : `Blank grid ${s.cols}×${s.rows}`}${here === s.id ? ' · you’re here' : ''}${guests.length ? ' · ' + guests.join(', ') : ''}</span></button>
            ${s.id === S.game.scene ? html`<span class="badge brass">Players here</span>` : html`<button type="button" class="btn btn-sm" data-act="show" data-id="${s.id}">Bring players</button>`}
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="more" data-id="${s.id}" aria-label="More about ${s.name}">${icon('more')}</button>
            ${st.open === s.id ? html`<div class="btn-row" style="flex-basis:100%"><button type="button" class="btn btn-sm" data-act="set" data-id="${s.id}">${icon('gear')} Settings</button><button type="button" class="btn btn-sm" data-act="dup" data-id="${s.id}">${icon('copy')} Copy</button><button type="button" class="btn btn-sm" data-act="up" data-id="${s.id}">↑</button><button type="button" class="btn btn-sm" data-act="down" data-id="${s.id}">↓</button><button type="button" class="btn btn-sm" data-act="arch" data-id="${s.id}">${s.arch ? 'Bring back' : 'Put away'}</button><button type="button" class="btn btn-sm btn-danger" data-act="del" data-id="${s.id}">${icon('trash')} Delete</button></div>` : ''}</div>`;
        };
        return html`${st.up ? html`<div class="card"><div class="small">${st.up.label}</div><div class="progress"><i style="width:${Math.round(st.up.p * 100)}%"></i></div></div>` : ''}
          <div class="btn-row"><label class="btn btn-primary">${icon('upload')} Upload a map<input type="file" id="mapFile" accept="image/png,image/jpeg,image/webp,.dd2vtt,.uvtt,.df2vtt,.json" class="sr"></label>
            <button type="button" class="btn" data-act="blank">${icon('grid')} Blank grid</button><button type="button" class="btn" data-act="sample">${icon('sparkle')} Random dungeon</button><button type="button" class="btn" data-act="zones">No map, just zones</button></div>
          <p class="hint">Pictures are shrunk to fit if needed (3000 px on the long side). Universal VTT files (.dd2vtt, .uvtt) bring their walls, doors and lights along.</p>
          ${S.scenes.size > 6 || q ? html`<input type="search" id="scQ" value="${st.q}" placeholder="Search scenes" aria-label="Search scenes">` : ''}
          <div class="btn-row"><button type="button" class="btn btn-sm" data-act="set" data-id="${here}">${icon('gear')} Settings for “${Store.activeScene().name || 'this scene'}”</button><button type="button" class="btn btn-sm" data-act="split">${icon('users')} Split the party${apart.length ? ` (${apart.length})` : ''}</button><button type="button" class="chip" data-act="putaway" aria-pressed="${st.arch}">Put away</button></div>
          ${list.length ? folders.map((f) => (f ? html`<details class="fold" data-fold="sc-${f}" ${q ? 'open' : ''}><summary>${f} <span class="small muted">${list.filter((s) => s.folder === f).length}</span></summary><div class="fold-in"><div class="list">${list.filter((s) => s.folder === f).map(row)}</div></div></details>` : html`<div class="list">${list.filter((s) => !s.folder).map(row)}</div>`)) : html`<p class="hint">${st.arch ? 'Nothing is put away.' : 'No saved scenes. The table is on a blank grid.'}</p>`}
          <p class="hint">Tap a scene to look at it by yourself. Players stay where they are until you bring them.</p>`;
      },
      async act(a, b, e, draw) {
        const id = b.dataset.id;
        const s = id && S.scenes.get(id);
        switch (a) {
          case 'go':
            Store.setView(id);
            Sheet.close(true);
            return K.show('table');
          case 'show':
            bring(id);
            return;
          case 'more':
            st.open = st.open === id ? '' : id;
            return draw();
          case 'set': return sceneSettings(id);
          case 'split': return splitSheet();
          case 'putaway':
            st.arch = !st.arch;
            return draw();
          case 'dup': return duplicate(s);
          case 'arch': return A.patchScene(id, { arch: s.arch ? 0 : 1 });
          case 'up': case 'down': {
            const l = sorted().filter((x) => (x.folder || '') === (s.folder || '') && !!x.arch === !!s.arch);
            const i = l.findIndex((x) => x.id === id);
            const j = i + (a === 'up' ? -1 : 1);
            if (!l[j]) return;
            const o = (x) => Number(x.ord) || Number(x.created) || 0;
            const [p, q] = [o(l[j]), o(l[i])];
            A.patchScene(id, { ord: p === q ? p + (a === 'up' ? -1 : 1) : p });
            if (p !== q) A.patchScene(l[j].id, { ord: q });
            return;
          }
          case 'del':
            return confirmSheet(`Delete “${s ? s.name : 'scene'}”?`, 'Its map, tokens, drawings and areas are removed for everyone. Heroes stay.', 'Delete scene', () => A.deleteScene(id).then(() => open()));
          case 'sample':
            Sheet.close(true);
            return K.makeSampleDungeon();
          case 'blank':
            return A.newBlankScene(30, 20, 'Blank grid ' + (S.scenes.size + 1)).then((n) => sceneSettings(n));
          case 'zones': return zones();
        }
      },
      input(t, draw) {
        if (t.id === 'scQ') {
          st.q = t.value;
          draw();
        }
      },
      change(t) {
        if (t.id === 'mapFile' && t.files && t.files[0]) return upload(t.files[0]);
      },
    });
    if (startUpload) setTimeout(() => {
      const f = $('#mapFile');
      if (f) f.click();
    }, 150);
  }
  // everyone who isn't sent somewhere else goes to this scene; its music starts if it has any
  function bring(id) {
    const s = S.scenes.get(id);
    A.setGame({ scene: id });
    Store.setView(null);
    if (!s) return;
    if (s.track && S.music.has(s.track)) {
      S.music.forEach((m) => m.play && m.play.on && m.id !== s.track && Table.stopTrack(m.id));
      const m = S.music.get(s.track);
      if (!(m.play && m.play.on)) Table.startTrack(s.track);
    }
    toast(`Players are now in “${s.name}”.`);
  }
  async function duplicate(s) {
    const d = Store.clone(s);
    delete d.id;
    d.name = cut((s.name || 'Scene') + ' (copy)', 60);
    d.created = Date.now();
    delete d.ord;
    if (d.fog) delete d.fog.explored;
    const id = A.put('scenes', null, d);
    let n = 0;
    S.objs.forEach((o) => {
      if (o.scene !== s.id) return;
      const c = Store.clone(o);
      delete c.id;
      c.scene = id;
      A.addObj(c);
      n++;
    });
    S.tokens.forEach((t) => {
      if (t.scene !== s.id || t.kind === 'pc') return;
      const c = Store.clone(t);
      delete c.id;
      c.scene = id;
      A.addToken(c);
      n++;
    });
    toast(`Copied, with ${plural(n, 'thing')} on it. Heroes weren’t copied.`);
  }
  // for fights and scenes told without a map: four labelled places to drop tokens in
  async function zones() {
    const id = await A.newBlankScene(24, 14, 'Zones');
    await A.patchScene(id, { grid: { size: 70, ox: 0, oy: 0, show: false, color: '#e9e2cf', alpha: 0.16 } });
    const Z = [['In the thick of it', '#e2654f', 0], ['Close by', '#d9a647', 1], ['Far off', '#7fb2ff', 2], ['Out of sight', '#8c8f94', 3]];
    Z.forEach(([n, c, i]) => {
      const x = 35 + i * 413;
      A.addObj({ scene: id, k: 'draw', sh: 'rect', x, y: 90, w: 385, h: 820, stroke: c, fill: c, fop: 0.12, sw: 4, ly: 'map' });
      A.addObj({ scene: id, k: 'text', text: n, x: x + 10, y: 36, w: Math.round(n.length * 19), h: 44, fs: 34, stroke: c, ly: 'map' });
    });
    Sheet.close(true);
    K.show('table');
    toast('Drop heroes and monsters into the zones. No squares needed.');
  }

  /* ----------------------------------------------------------- upload */
  async function upload(file) {
    const isVtt = /\.(dd2vtt|uvtt|df2vtt|json)$/i.test(file.name);
    if (!isVtt && !/^image\//.test(file.type)) return toast('Choose a PNG, JPEG or WebP picture, or a Universal VTT file.', 'warn');
    const note = (label, p) => {
      st.up = { label, p };
      redraw();
    };
    note('Preparing ' + file.name + '…', 0.05);
    try {
      let id;
      let extra = '';
      if (isVtt) {
        let v;
        try {
          v = Geo.fromUvtt(JSON.parse(await file.text()));
        } catch (er) {
          throw new Error('That file isn’t a Universal VTT map.');
        }
        if (!v.image) throw new Error('That file has no picture inside. Upload the map’s picture instead.');
        const b64 = v.image.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : 'image/webp';
        const pic = new File([bytes], file.name.replace(/\.[a-z0-9]+$/i, '') + '.' + type.slice(6), { type });
        id = await A.uploadMap(pic, (p) => note('Saving the map to the table…', 0.1 + p * 0.8));
        const sc = S.scenes.get(id) || (await Store.sleep(400), S.scenes.get(id));
        const k = (sc ? sc.w : v.w) / v.w; // the picture may have been shrunk
        const r = (n) => Math.round(n * k * 10) / 10;
        await A.patchScene(id, {
          grid: Object.assign({}, GR, { size: Math.round(v.size * k * 100) / 100 }),
          walls: v.walls.slice(0, 4000).map((w) => [r(w[0]), r(w[1]), r(w[2]), r(w[3])].concat(w.slice(4))),
          block: 1,
        });
        v.lights.slice(0, 200).forEach((l) => A.addObj({ scene: id, k: 'light', x: r(l.x), y: r(l.y), b: l.b, d: l.d, color: l.color, ly: 'gm' }));
        extra = ` with ${plural(v.walls.length, 'wall')} and ${plural(v.lights.length, 'light')}`;
      } else id = await A.uploadMap(file, (p) => note('Saving the map to the table…', 0.1 + p * 0.9));
      st.up = null;
      Sheet.close(true);
      K.show('table');
      toast(`The map is up${extra}.${isVtt ? '' : ' Line up its grid in the settings.'}`);
      if (!isVtt) setTimeout(() => sceneSettings(id), 600);
    } catch (e) {
      st.up = null;
      redraw();
      toast(e && e.message ? e.message : 'The map upload didn’t finish.', 'warn');
    }
  }

  /* --------------------------------------------------------- settings */
  const UNITS = [['ft', 5, 'Feet (5 ft a square)'], ['m', 1.5, 'Metres (1.5 m a square)'], ['squares', 1, 'Squares'], ['mi', 1, 'Miles (1 a square)'], ['km', 1, 'Kilometres (1 a square)']];
  function sceneSettings(id) {
    const cur = () => S.scenes.get(id) || (Store.activeScene().id === id ? Store.activeScene() : null);
    const s0 = cur();
    if (!s0) return setTimeout(() => S.scenes.has(id) && sceneSettings(id), 300);
    if (Store.activeScene().id !== id) Store.setView(id);
    const acr = (s, g) => (s.mapId ? Math.round((s.w / g.size) * 10) / 10 : s.cols || 30);
    const chip = (a, on, l) => html`<button type="button" class="chip" data-act="${a}" aria-pressed="${!!on}">${l}</button>`;
    Sheet.open({
      title: 'Scene settings',
      wide: true,
      live: ['scenes', 'game', 'music', 'dmdocs'],
      render() {
        const s = cur();
        if (!s) return html`<p class="hint">This scene is gone.</p>`;
        const g = gridOf(s);
        const f = s.fog || {};
        const L = s.light || {};
        const type = g.type || 'sq';
        const unit = UNITS.find((u) => u[0] === (g.unit || 'ft') && u[1] === (Number(g.per) || 5));
        const note = S.dmdocs.get('s-' + id);
        return html`<div class="grid2"><label class="field"><span>Name</span><input type="text" id="scName" value="${s.name || ''}" maxlength="60"></label><label class="field"><span>Folder</span><input type="text" id="scFolder" value="${s.folder || ''}" maxlength="40" list="scFs"><datalist id="scFs">${[...new Set([...S.scenes.values()].map((x) => x.folder).filter(Boolean))].map((x) => html`<option value="${x}"></option>`)}</datalist></label></div>
          <details class="fold" data-fold="ss-grid" open><summary>Grid and size</summary><div class="fold-in">
            <div class="field"><span>Grid</span><div class="seg wrap">${Geo.GRID_TYPES.map(([k, l]) => html`<button type="button" data-act="gtype" data-v="${k}" aria-pressed="${type === k}">${l}</button>`)}</div></div>
            ${s.mapId ? html`<div class="grid2"><label class="field"><span>Squares across the map</span><input type="number" id="gAcross" value="${acr(s, g)}" min="2" max="300" step="0.5" inputmode="decimal"></label><label class="field"><span>Square size (px)</span><input type="number" id="gSize" value="${Math.round(g.size * 100) / 100}" min="8" max="400" step="0.25" inputmode="decimal"></label></div>
              <input type="range" id="gSizeR" min="10" max="300" step="0.25" value="${g.size}" aria-label="Square size">
              <div class="grid2"><label class="field"><span>Shift right (px)</span><input type="range" id="gOx" min="0" max="${Math.round(g.size)}" step="0.5" value="${((g.ox % g.size) + g.size) % g.size}"></label><label class="field"><span>Shift down (px)</span><input type="range" id="gOy" min="0" max="${Math.round(g.size)}" step="0.5" value="${((g.oy % g.size) + g.size) % g.size}"></label></div>
              <div class="btn-row"><button type="button" class="btn btn-sm" data-act="align">${icon('grid')} Line it up on the map by drawing 3 squares</button></div>
              <p class="hint">Most battle maps list their size, like “30×20”. Enter the first number in Squares across, or draw over 3 by 3 squares on the map.</p>`
              : html`<div class="grid2"><label class="field"><span>Columns</span><input type="number" id="gCols" value="${s.cols || 30}" min="4" max="120" inputmode="numeric"></label><label class="field"><span>Rows</span><input type="number" id="gRows" value="${s.rows || 20}" min="4" max="120" inputmode="numeric"></label></div>`}
            <div class="chips">${chip('gshow', g.show, g.show ? 'Grid shown' : 'Grid hidden')}${chip('gdash', g.dash, 'Dashed lines')}${chip('glabels', g.labels, 'Letters and numbers')}</div>
            <div class="grid2"><label class="field"><span>Line color</span><input type="color" id="gColor" value="${/^#[0-9a-f]{6}$/i.test(g.color) ? g.color : '#000000'}"></label><label class="field"><span>Line strength</span><input type="range" id="gAlpha" min="0.05" max="0.9" step="0.05" value="${g.alpha}"></label></div>
            <div class="grid2"><label class="field"><span>Distances in</span><select id="gUnit">${UNITS.map((u, i) => html`<option value="${i}" ${unit === u ? 'selected' : ''}>${u[2]}</option>`)}${unit ? '' : html`<option value="x" selected>${g.per} ${g.unit} a square</option>`}</select></label><label class="field"><span>One square is</span><input type="number" id="gPer" min="0.1" max="1000" step="0.1" value="${Number(g.per) || 5}"></label></div>
            <div class="field"><span>Diagonal movement, for every scene</span><div class="seg wrap">${Geo.DIAG_RULES.map(([k, l]) => html`<button type="button" data-act="diag" data-v="${k}" aria-pressed="${(S.game.diag || '5') === k}">${l}</button>`)}</div></div>
          </div></details>
          <details class="fold" data-fold="ss-look"><summary>Colors and light</summary><div class="fold-in">
            <div class="grid2">${s.mapId ? '' : html`<label class="field"><span>Floor</span><input type="color" id="scBg" value="${/^#[0-9a-f]{6}$/i.test(s.bg) ? s.bg : '#1b2a26'}"></label>`}<label class="field"><span>Around the map</span><input type="color" id="scBoard" value="${/^#[0-9a-f]{6}$/i.test(s.board) ? s.board : '#0f1f1b'}"></label></div>
            <label class="field"><span>Darken the map (a look only)</span><input type="range" id="scShade" min="0" max="0.8" step="0.05" value="${Number(L.shade) || 0}"></label>
            <div class="field"><span>Light in this place</span><div class="seg">${[['day', 'Bright'], ['dim', 'Dim'], ['dark', 'Dark']].map(([k, l]) => html`<button type="button" data-act="light" data-v="${k}" aria-pressed="${(L.mode || 'day') === k}">${l}</button>`)}</div></div>
            <p class="hint">With fog on, in dim or dark places heroes see by lights, carried torches and their darkvision.</p></div></details>
          <details class="fold" data-fold="ss-fog"><summary>Fog, sight and movement</summary><div class="fold-in">
            <div class="chips">${chip('fog', f.enabled, f.enabled ? 'Fog on' : 'Fog off')}${chip('fogmem', f.memory !== 0, 'Explored places stay visible')}${chip('fogown', f.own, 'Each player sees only through their own heroes')}${chip('block', s.block, 'Walls and doors stop movement')}</div>
            <label class="field"><span>Heroes see (ft)</span><input type="number" id="fogVision" value="${f.vision || 60}" min="5" max="1000" step="5" inputmode="numeric"></label>
            <button type="button" class="btn btn-ghost btn-sm" data-act="fog-reset">Cover what was explored</button>
            <p class="hint">Walls, doors, lights and a brush to show or cover places by hand are in the map’s toolbox. A token’s own sight is under its More button.</p></div></details>
          <details class="fold" data-fold="ss-more"><summary>Music and notes</summary><div class="fold-in">
            <label class="field"><span>Play when players arrive</span><select id="scTrack"><option value="">Nothing</option>${[...S.music.values()].map((m) => html`<option value="${m.id}" ${s.track === m.id ? 'selected' : ''}>${m.name}</option>`)}</select></label>
            <label class="field"><span>Notes only the DM sees</span><textarea id="scNote" rows="4" maxlength="20000">${(note && note.body) || ''}</textarea></label></div></details>
          <div class="btn-row"><button type="button" class="btn btn-sm" data-act="list">${icon('map')} All scenes</button>${S.game.scene === id ? '' : html`<button type="button" class="btn btn-primary btn-sm" data-act="show">Bring players here</button>`}</div>`;
      },
      act(a, b) {
        const s = cur();
        if (!s) return;
        const g = gridOf(s);
        const grid = (p) => A.patchScene(id, { grid: Object.assign({}, g, p) });
        const f = s.fog || {};
        switch (a) {
          case 'gtype': return grid({ type: b.dataset.v });
          case 'gshow': return grid({ show: !g.show });
          case 'gdash': return grid({ dash: g.dash ? 0 : 1 });
          case 'glabels': return grid({ labels: g.labels ? 0 : 1 });
          case 'diag': return A.setGame({ diag: b.dataset.v });
          case 'align':
            Sheet.close(true);
            K.show('table');
            return Board.setTool('align');
          case 'light': return A.patchScene(id, { light: { mode: b.dataset.v } });
          case 'fog': return A.patchScene(id, { fog: { enabled: !f.enabled } });
          case 'fogmem': return A.patchScene(id, { fog: { memory: f.memory === 0 ? 1 : 0 } });
          case 'fogown': return A.patchScene(id, { fog: { own: f.own ? 0 : 1 } });
          case 'block': return A.patchScene(id, { block: s.block ? 0 : 1 });
          case 'fog-reset': return confirmSheet('Cover the whole map again?', 'Players forget what they explored here and see only what their heroes see right now.', 'Cover it', () => {
            Layers.fogReset();
            toast('Covered again.');
          });
          case 'list': return open();
          case 'show': return bring(id);
        }
      },
      input(t) {
        const s = cur();
        if (!s) return;
        const g = gridOf(s);
        const pv = (p) => Board.previewGrid(Object.assign({}, g, p));
        if (t.id === 'gSizeR') {
          pv({ size: Number(t.value) });
          const n = $('#gSize');
          if (n) n.value = t.value;
        }
        if (t.id === 'gOx') pv({ ox: Number(t.value) });
        if (t.id === 'gOy') pv({ oy: Number(t.value) });
        if (t.id === 'gAlpha') pv({ alpha: Number(t.value) });
      },
      change(t) {
        const s = cur();
        if (!s) return;
        const g = gridOf(s);
        const grid = (p) => {
          Board.previewGrid(null);
          return A.patchScene(id, { grid: Object.assign({}, g, p) });
        };
        const n = Number(t.value);
        const col = safeColor(t.value);
        switch (t.id) {
          case 'scName': return A.patchScene(id, { name: cut(t.value.trim(), 60) || s.name });
          case 'scFolder': return A.patchScene(id, { folder: cut(t.value.trim(), 40) });
          case 'gAcross': return n >= 2 && s.w ? grid({ size: Math.round((s.w / n) * 100) / 100 }) : null;
          case 'gSize': case 'gSizeR': return n >= 8 ? grid({ size: n }) : null;
          case 'gOx': return grid({ ox: n });
          case 'gOy': return grid({ oy: n });
          case 'gAlpha': return grid({ alpha: n });
          case 'gColor': return col && grid({ color: col });
          case 'gUnit': return UNITS[n] && grid({ unit: UNITS[n][0], per: UNITS[n][1] });
          case 'gPer': return n > 0 && grid({ per: n, unit: g.unit || 'ft' });
          case 'gCols': case 'gRows': {
            const v = Math.max(4, Math.min(120, Math.floor(n || 0)));
            return A.patchScene(id, t.id === 'gCols' ? { cols: v } : { rows: v });
          }
          case 'scBg': return col && A.patchScene(id, { bg: col });
          case 'scBoard': return col && A.patchScene(id, { board: col });
          case 'scShade': return A.patchScene(id, { light: { shade: n } });
          case 'fogVision': return A.patchScene(id, { fog: { vision: Math.max(5, Math.min(1000, n || 60)) } });
          case 'scTrack': return A.patchScene(id, { track: t.value });
          case 'scNote': return A.dmNote('s-' + id, { body: cut(t.value, 20000) });
        }
      },
      onClose: () => Board.previewGrid(null),
    });
  }

  /* ------------------------------------------------------ split party */
  function splitSheet() {
    Sheet.open({
      title: 'Split the party',
      live: ['game', 'scenes', 'peers', 'accounts'],
      render() {
        const sp = S.game.split || {};
        const ppl = [...Chat.people()].filter(([p]) => p !== S.me.pk);
        return html`<p class="hint">Send people to different scenes. Whoever has no place of their own follows the rest of the players.</p>
          ${ppl.length ? ppl.map(([p, n]) => html`<label class="field"><span>${n}</span><select data-p="${p}" id="sp-${p}"><option value="">With the others</option>${sorted().filter((s) => !s.arch).map((s) => html`<option value="${s.id}" ${sp[p] === s.id ? 'selected' : ''}>${s.name}</option>`)}</select></label>`) : html`<p class="hint">Nobody else has joined this table yet.</p>`}
          <div class="btn-row"><button type="button" class="btn" data-act="all">Bring everyone together</button><button type="button" class="btn btn-ghost" data-act="list">All scenes</button></div>`;
      },
      act(a) {
        if (a === 'list') return open();
        const off = {};
        Object.keys(S.game.split || {}).forEach((k) => (off[k] = 0));
        A.setGame({ split: off });
        toast('Everyone is together again.');
      },
      change(t) {
        if (t.dataset.p) A.setGame({ split: Object.assign({}, S.game.split, { [t.dataset.p]: t.value || 0 }) });
      },
    });
  }

  return { open, sceneSettings, bring, zones };
})();
window.Scenes = Scenes;
