/* ===================================================================
   token.js — everything one token can be: its look, bars, markers,
   auras, light, sight, who moves it, and the DM's notes about it.
   =================================================================== */
const Tokens = (() => {
  'use strict';
  const S = Store.S;
  const A = Store.Act;
  const K = UI.kit;
  const { html, raw, icon, toast, Sheet, disc, safeColor, listOf } = K;
  const num = (x, d) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : d || 0);
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);
  const SIZES = [[0.5, 'Tiny'], [1, 'Small/Med'], [2, 'Large'], [3, 'Huge'], [4, 'Garg.'], [6, '6×6']];
  const BAR_COL = ['#93bbff', '#b98ee0', '#e8b84d'];
  // what a monster's tokens start with, kept with its picture
  const DEF = ['size', 'tint', 'aura', 'bars', 'light', 'nmShow', 'bare', 'vision', 'dv', 'elev', 'tip', 'marks', 'color'];

  // where the picture chooser opens for this token
  const shelfFor = (t) => {
    const m = t.mon && Store.Data.monstersById && Store.Data.monstersById.get(t.mon);
    const own = (t.ref && Pics.shelfOf(t.ref.mapId)) || Pics.shelfOf(Pics.forName(t.name) || (m && Pics.forName(m.n)) || '');
    return own || (m ? Pics.groupFor(m.type) : 'people');
  };
  // a monster under another name: its picture would give it away, so it is only offered to the DM
  const hint = (t, info) => (!t.ref && info.mon && Pics.on() && !Store.monImg(t.mon) && Pics.forName(info.mon.n) !== Pics.forName(t.name) ? Pics.forName(info.mon.n) : null);

  // the signs to choose from, and any older ones (emoji) this token still has
  const markers = (t) => {
    const l = Pics.marks().concat(Layers.MARK_COL, ['!', '?']);
    return l.concat(listOf(t.marks).map((m) => String((m && m[0]) || '')).filter((m) => m && !l.includes(m)));
  };

  function sheet(t0) {
    const id = t0.id;
    const cur = () => S.tokens.get(id);
    const set = (p) => A.patchToken(id, p);
    Sheet.open({
      title: 'Token options',
      wide: true,
      live: ['tokens', 'art', 'maps', 'files', 'dmdocs', 'pics'],
      render() {
        const t = cur();
        if (!t) return html`<p class="hint">This token is gone.</p>`;
        const info = Board.tokInfo(t);
        const pc = t.kind === 'pc';
        const chip = (a, on, l) => html`<button type="button" class="chip" data-act="${a}" aria-pressed="${!!on}">${l}</button>`;
        const n = (k, l, v, o) => html`<label class="field"><span>${l}</span><input type="number" id="tk-${k}" data-n="${k}" value="${v == null ? '' : v}" ${raw(o || '')} inputmode="numeric"></label>`;
        const bars = listOf(t.bars);
        const auras = listOf(t.aura);
        const L = t.light || {};
        const sides = listOf(t.sides);
        const ppl = [...Chat.people()];
        const ctl = listOf(t.ctl);
        return html`<div class="btn-row">${S.dm ? html`<button type="button" class="btn btn-sm" data-act="hide">${icon(t.hidden ? 'eye' : 'eye-off')} ${t.hidden ? 'Reveal to players' : 'Hide from players'}</button>` : ''}${pc ? '' : html`<button type="button" class="btn btn-sm" data-act="dup">${icon('copy')} Duplicate</button>`}<button type="button" class="btn btn-danger btn-sm" data-act="remove">${icon('trash')} Remove from map</button></div>
          <details class="fold" data-fold="tk-look" open><summary>Look</summary><div class="fold-in">
            ${pc ? html`<p class="hint">${info.name}’s name, color and portrait come from their hero sheet.</p>` : html`<label class="field"><span>Name</span><input type="text" id="tkName" value="${t.name || ''}" maxlength="40"></label>`}
            <div class="field"><span>Name on the map</span><div class="seg">${[['', 'As set'], ['1', 'Always'], ['0', 'Never']].map(([v, l]) => html`<button type="button" data-act="nm" data-v="${v}" aria-pressed="${(t.nmShow == null ? '' : String(t.nmShow)) === v}">${l}</button>`)}</div></div>
            <div class="field"><span>Size</span><div class="seg wrap">${SIZES.map(([s, l]) => html`<button type="button" data-act="size" data-s="${s}" aria-pressed="${num(t.size, 1) === s}">${l}</button>`)}</div></div>
            <div class="grid2"><label class="field"><span>Turned (degrees)</span><input type="range" id="tkRot" min="0" max="345" step="15" value="${num(t.rot) % 360}"></label>${n('elev', 'Height above ground (ft)', t.elev || '', 'step="5" min="-9999" max="9999"')}</div>
            <div class="chips">${chip('flip', t.flip, 'Mirrored')}${S.dm ? chip('top', t.top, 'Always on top') : ''}${S.dm ? chip('lock', t.lock, 'Locked in place') : ''}${t.ref || sides.length ? chip('bare', t.bare, 'No round frame') : ''}</div>
            ${pc ? '' : html`<div class="field"><span>Color</span><div class="swatches">${['#d9483a', '#c9b48a', ...Store.PALETTE].map((c) => html`<button type="button" class="swatch" style="--c:${c}" data-act="color" data-c="${c}" aria-pressed="${t.color === c}" aria-label="Color ${c}"></button>`)}</div></div>`}
            <div class="field"><span>Tint over the picture</span><div class="swatches"><button type="button" class="chip" data-act="tint" data-c="" aria-pressed="${!t.tint}">None</button>${['#ff3b30', '#34c759', '#3b82f6', '#a855f7', '#111111', '#ffffff'].map((c) => html`<button type="button" class="swatch" style="--c:${c}" data-act="tint" data-c="${c}" aria-pressed="${t.tint === c}" aria-label="Tint ${c}"></button>`)}</div></div>
            <div class="field"><span>Picture of this token</span><div class="btn-row">${t.ref ? html`<span class="mini-pic">${Table.picImg(t.ref)}</span>` : ''}${S.dm ? html`<button type="button" class="btn btn-sm" data-act="pic">${icon('image')} ${t.ref ? 'Change' : 'Choose'}</button>${t.ref ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="pic-x">Remove</button>` : ''}${hint(t, info) ? html`<button type="button" class="btn btn-sm" data-act="pic-as">Show it as ${info.mon.n}</button>` : ''}${!t.ref && (t.letters || Pics.auto(t.name)) ? chip('letters', t.letters, 'Letters, no picture') : ''}` : html`<span class="small muted">The DM sets token pictures.</span>`}</div></div>
            ${S.dm ? html`<div class="field"><span>Several faces (a disguise, a shapechanger, a door open and shut)</span><div class="btn-row">${sides.map((s, i) => html`<button type="button" class="mini-pic ${num(t.side) === i ? 'on' : ''}" data-act="side" data-i="${i}" aria-label="Face ${i + 1}">${Table.picImg(s)}</button>`)}<button type="button" class="btn btn-sm" data-act="side-add">${icon('plus')} Add a face</button>${sides.length > 1 ? html`<button type="button" class="btn btn-sm" data-act="side-rnd">Random</button>` : ''}${sides.length ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="side-x">Remove this face</button>` : ''}</div></div>` : ''}
            ${t.mon && S.dm ? html`<div class="field"><span>Picture for every ${(info.mon && info.mon.n) || 'monster'}</span><div class="btn-row">${Store.monPic(info.mon) ? disc(info.mon.n, info.color, Store.monPic(info.mon), 'lg monster') : ''}<button type="button" class="btn btn-sm" data-act="img-pick">${icon('image')} Choose</button><label class="btn btn-sm">${icon('upload')} Add your own<input type="file" id="tkImg" accept="image/*" class="sr"></label>${(S.art.get(t.mon) || {}).img ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="img-clear">Remove</button>` : ''}</div></div>` : ''}
          </div></details>
          <details class="fold" data-fold="tk-num"><summary>Bars and markers</summary><div class="fold-in">
            ${pc ? '' : html`<div class="grid2">${n('max', 'Max HP', t.max || '', 'min="0" max="99999"')}${n('ac', 'AC', t.ac || '', 'min="0" max="40"')}</div>`}
            ${bars.map((b, i) => html`<div class="bar-row"><input type="text" data-b="${i}.n" id="tb${i}n" maxlength="20" value="${b.n || ''}" placeholder="Name" aria-label="Bar name"><input type="number" data-b="${i}.v" id="tb${i}v" value="${b.v}" aria-label="Now"><span>/</span><input type="number" data-b="${i}.m" id="tb${i}m" value="${b.m}" aria-label="Most"><input type="color" data-b="${i}.c" id="tb${i}c" value="${/^#[0-9a-f]{6}$/i.test(b.c) ? b.c : BAR_COL[i]}" aria-label="Color"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="bar-see" data-i="${i}" title="${b.see ? 'Everyone sees this bar' : 'Only its owner and the DM see it'}" aria-label="${b.see ? 'Everyone sees it' : 'Hidden from others'}">${icon(b.see ? 'eye' : 'eye-off')}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="bar-x" data-i="${i}" aria-label="Remove this bar">${icon('x')}</button></div>`)}
            ${bars.length < 3 ? html`<button type="button" class="btn btn-sm" data-act="bar-add">${icon('plus')} Add a bar</button><p class="hint">Hit points already have their own bar. Use these for shields, poison build-up, loyalty…</p>` : ''}
            <div class="field"><span>Markers (tap to add, tap again to count up)</span><div class="stk-row">${markers(t).map((m) => {
              const has = listOf(t.marks).find((x) => x && x[0] === m);
              const nm = Pics.markName(m);
              return html`<button type="button" class="stk ${has ? 'on' : ''}" data-act="mark" data-m="${m}" aria-pressed="${!!has}" ${nm ? raw(`title="${nm}" aria-label="${nm}"`) : ''}>${nm ? raw(Pics.svg('pic:k-' + m).replace(' fill="#fff"', '')) : m[0] === '#' ? html`<i class="mk-col" style="background:${m}"></i>` : m}${has && has[1] ? html`<b>${has[1]}</b>` : ''}</button>`;
            })}</div>${listOf(t.marks).length ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="mark-x">Clear markers</button>` : ''}</div>
            <label class="field"><span>Words shown when someone points at it</span><input type="text" id="tkTip" maxlength="200" value="${t.tip || ''}"></label>
          </div></details>
          <details class="fold" data-fold="tk-aura"><summary>Auras${auras.length ? html` <span class="small muted">${auras.length}</span>` : ''}</summary><div class="fold-in">
            ${auras.map((a, i) => html`<div class="bar-row"><input type="number" data-a="${i}.r" id="ta${i}r" min="0" max="500" step="5" value="${a.r}" aria-label="Reach in feet"><span>ft</span><input type="color" data-a="${i}.c" id="ta${i}c" value="${/^#[0-9a-f]{6}$/i.test(a.c) ? a.c : '#e0a02f'}" aria-label="Color"><select data-a="${i}.sh" id="ta${i}s" aria-label="Shape"><option value="">Circle</option><option value="sq" ${a.sh === 'sq' ? 'selected' : ''}>Square</option><option value="hex" ${a.sh === 'hex' ? 'selected' : ''}>Hexagon</option></select><button type="button" class="chip" data-act="aura-line" data-i="${i}" aria-pressed="${!!a.line}">Outline</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="aura-see" data-i="${i}" aria-label="${a.see === 0 ? 'Hidden from others' : 'Everyone sees it'}">${icon(a.see === 0 ? 'eye-off' : 'eye')}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="aura-x" data-i="${i}" aria-label="Remove this aura">${icon('x')}</button></div>`)}
            ${auras.length < 2 ? html`<button type="button" class="btn btn-sm" data-act="aura-add">${icon('plus')} Add an aura</button>` : ''}</div></details>
          <details class="fold" data-fold="tk-sight"><summary>Light and sight</summary><div class="fold-in">
            <div class="field"><span>Carries a light</span><div class="chips"><button type="button" class="chip" data-act="lamp" data-i="" aria-pressed="${!num(L.b) && !num(L.d)}">None</button>${Layers.LAMPS.map((l, i) => html`<button type="button" class="chip" data-act="lamp" data-i="${i}" aria-pressed="${L.b === l[1] && L.d === l[2] && L.color === l[3]}">${l[0]}</button>`)}</div></div>
            ${num(L.b) || num(L.d) ? html`<div class="grid3"><label class="field"><span>Bright (ft)</span><input type="number" data-l="b" id="tlb" value="${num(L.b)}" min="0" max="500" step="5"></label><label class="field"><span>Dim beyond (ft)</span><input type="number" data-l="d" id="tld" value="${num(L.d)}" min="0" max="500" step="5"></label><label class="field"><span>Cone (degrees)</span><input type="number" data-l="cone" id="tlc" value="${num(L.cone)}" min="0" max="360" step="15"></label></div>${chip('lit', L.on !== 0, L.on === 0 ? 'Out' : 'Lit')}` : ''}
            <div class="grid3">${n('vision', 'Sees (ft)', t.vision, 'min="0" max="1000" step="5" placeholder="scene"')}${n('dv', 'Darkvision (ft)', t.dv, `min="0" max="1000" step="5" placeholder="${pc ? 'sheet' : '0'}"`)}${n('fov', 'Field of view (°)', t.fov || '', 'min="0" max="360" step="15" placeholder="all round"')}</div>
            <div class="chips">${chip('blind', t.blind, 'Can’t see')}${S.dm && !pc ? chip('sees', t.sees, 'Players see through it') : ''}</div></div></details>
          ${S.dm ? html`<details class="fold" data-fold="tk-ctl"><summary>Who moves it</summary><div class="fold-in">${pc ? html`<p class="hint">Its player can always move it. Others you choose can too.</p>` : ''}<div class="chips">${ppl.filter(([p]) => p !== S.me.pk).map(([p, nm]) => html`<button type="button" class="chip" data-act="ctl" data-p="${p}" aria-pressed="${ctl.includes(p)}">${nm}</button>`)}${ppl.length < 2 ? html`<span class="hint">Nobody else has joined yet.</span>` : ''}</div></div></details>
          <details class="fold" data-fold="tk-note"><summary>Notes only the DM sees</summary><div class="fold-in"><textarea id="tkNote" rows="4" maxlength="8000" aria-label="Notes only the DM sees">${(S.dmdocs.get('t-' + id) || {}).body || ''}</textarea></div></details>
          ${t.mon ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="def">Make this the start for every new ${(info.mon && info.mon.n) || 'monster'}</button>${(S.art.get(t.mon) || {}).def ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="def-x">Forget that</button>` : ''}</div>` : ''}` : ''}`;
      },
      act(a, b) {
        const t = cur();
        if (!t) return;
        const i = Number(b.dataset.i);
        const arr = (k) => Store.clone(listOf(t[k]));
        const flip = (k) => set({ [k]: t[k] ? 0 : 1 });
        switch (a) {
          case 'hide': return A.hideToken(id, !t.hidden);
          case 'dup': return duplicate(t);
          case 'remove':
            Sheet.close(true);
            Board.selectTok(null);
            return A.removeToken(id);
          case 'nm': return set({ nmShow: b.dataset.v === '' ? null : Number(b.dataset.v) });
          case 'size': return set({ size: Number(b.dataset.s) });
          case 'color': return set({ color: b.dataset.c });
          case 'tint': return set({ tint: b.dataset.c });
          case 'flip': case 'top': case 'lock': case 'bare': case 'letters': case 'blind': case 'sees': return flip(a);
          case 'pic': return Table.choosePicture((ref) => {
            set({ ref: ref ? { mapId: ref.mapId, chunks: ref.chunks, mime: ref.mime || null } : null });
            sheet(t);
          }, { tab: 'ic', group: shelfFor(t) });
          case 'pic-as': return set({ ref: { mapId: hint(t, Board.tokInfo(t)), chunks: 0 } });
          case 'img-pick': return Table.readyPicture({ group: shelfFor(t) }, (img) => {
            Store.W.set('art/' + t.mon, Object.assign({}, bareArt(t.mon), { img, by: S.me.pk, ts: Date.now() }));
            toast('Picture set for every token of this monster.');
            sheet(t);
          });
          case 'pic-x': return set({ ref: null, bare: 0 });
          case 'side-add': return Table.choosePicture((ref) => {
            if (ref) {
              const l = arr('sides');
              if (!l.length && t.ref) l.push(t.ref);
              l.push({ mapId: ref.mapId, chunks: ref.chunks, mime: ref.mime || null });
              set({ sides: l.slice(0, 20), side: l.length - 1 });
            }
            sheet(t);
          });
          case 'side': return set({ side: i });
          case 'side-rnd': return set({ side: Core.rollDie(listOf(t.sides).length) - 1 });
          case 'side-x': return set({ sides: arr('sides').filter((_, k) => k !== num(t.side)), side: 0 });
          case 'img-clear': return A.patch('art', t.mon, { img: '' });
          case 'bar-add': return set({ bars: arr('bars').concat([{ n: '', v: 10, m: 10, c: BAR_COL[listOf(t.bars).length] || BAR_COL[0], see: 0 }]) });
          case 'bar-x': return set({ bars: arr('bars').filter((_, k) => k !== i) });
          case 'bar-see': {
            const l = arr('bars');
            l[i].see = l[i].see ? 0 : 1;
            return set({ bars: l });
          }
          case 'mark': {
            const l = arr('marks');
            const m = l.find((x) => x && x[0] === b.dataset.m);
            if (!m) l.push([b.dataset.m, '']);
            else if (num(m[1]) >= 9) l.splice(l.indexOf(m), 1);
            else m[1] = String((num(m[1]) || 1) + 1);
            return set({ marks: l.slice(0, 12) });
          }
          case 'mark-x': return set({ marks: [] });
          case 'aura-add': return set({ aura: arr('aura').concat([{ r: 10, c: listOf(t.aura).length ? '#93bbff' : '#e0a02f' }]) });
          case 'aura-x': return set({ aura: arr('aura').filter((_, k) => k !== i) });
          case 'aura-line': case 'aura-see': {
            const l = arr('aura');
            if (a === 'aura-line') l[i].line = l[i].line ? 0 : 1;
            else l[i].see = l[i].see === 0 ? 1 : 0;
            return set({ aura: l });
          }
          case 'lamp': {
            const l = Layers.LAMPS[i];
            return set({ light: b.dataset.i !== '' && l ? { b: l[1], d: l[2], color: l[3], cone: l[4] || 0, on: 1 } : { b: 0, d: 0 } });
          }
          case 'lit': return set({ light: { on: (t.light || {}).on === 0 ? 1 : 0 } });
          case 'ctl': return set({ ctl: K.toggleIn(listOf(t.ctl), b.dataset.p) });
          case 'def': {
            const d = {};
            DEF.forEach((k) => t[k] != null && t[k] !== '' && (d[k] = Store.clone(t[k])));
            Store.W.set('art/' + t.mon, Object.assign({}, bareArt(t.mon), { def: d, by: S.me.pk, ts: Date.now() }));
            return toast('New ones start like this from now on.');
          }
          case 'def-x': {
            const o = bareArt(t.mon);
            delete o.def;
            if (o.img) Store.W.set('art/' + t.mon, o);
            else Store.W.del('art/' + t.mon);
            return toast('New ones start plain again.');
          }
        }
      },
      change(tg) {
        const t = cur();
        if (!t) return;
        const v = tg.value;
        if (tg.id === 'tkName') return set({ name: cut(v.trim(), 40) || t.name });
        if (tg.id === 'tkRot') return set({ rot: num(v) });
        if (tg.id === 'tkTip') return set({ tip: cut(v.trim(), 200) });
        if (tg.id === 'tkNote') return A.dmNote('t-' + id, { body: cut(v, 8000) });
        if (tg.id === 'tkImg' && tg.files && tg.files[0] && t.mon) return K.makePortrait(tg.files[0]).then((url) => Store.W.set('art/' + t.mon, Object.assign({}, bareArt(t.mon), { img: url, by: S.me.pk, ts: Date.now() }))).then(() => toast('Picture set for every token of this monster.')).catch((er) => toast(er.message || 'That picture couldn’t be used.', 'warn'));
        const k = tg.dataset.n;
        if (k === 'max') {
          const mx = lim(Math.floor(num(v)), 0, 99999);
          return set({ max: mx, hp: Math.min(t.hp == null ? mx : t.hp, mx) });
        }
        if (k === 'ac') return set({ ac: lim(Math.floor(num(v)), 0, 40) });
        if (k === 'elev') return set({ elev: lim(num(v), -9999, 9999) });
        if (k === 'fov') return set({ fov: lim(num(v), 0, 360) });
        if (k) return set({ [k]: v === '' ? null : lim(num(v), 0, 1000) });
        if (tg.dataset.l) return set({ light: { [tg.dataset.l]: lim(num(v), 0, 500), on: 1 } });
        for (const [key, field] of [['b', 'bars'], ['a', 'aura']]) {
          if (!tg.dataset[key]) continue;
          const [i, p] = tg.dataset[key].split('.');
          const l = Store.clone(listOf(t[field]));
          if (!l[i]) return;
          l[i][p] = p === 'n' ? cut(v, 20) : p === 'c' ? safeColor(v) || '#93bbff' : p === 'sh' ? v : num(v);
          return set({ [field]: l });
        }
      },
    });
  }
  const bareArt = (mon) => {
    const o = Object.assign({}, S.art.get(mon));
    delete o.id;
    return o;
  };
  function duplicate(t) {
    const spot = Board.freeSpot(t.size);
    const c = Object.assign({}, Store.clone(t), { c: spot.c, r: spot.r, ts: Date.now(), hp: t.max, conds: [] });
    delete c.id;
    // "Goblin 2" becomes the next free number
    const m = /^(.*?)\s+(\d+)$/.exec(t.name || '');
    if (m) {
      const nums = [...S.tokens.values()].filter((x) => x.scene === t.scene).map((x) => /^(.*?)\s+(\d+)$/.exec(x.name || '')).filter((x) => x && x[1] === m[1]).map((x) => Number(x[2]));
      c.num = Math.max(...nums, 0) + 1;
      c.name = `${m[1]} ${c.num}`;
    }
    const id = A.addToken(c);
    toast('Duplicated.');
    return id;
  }
  // what a new token of this monster starts with
  const defaults = (mon) => {
    const d = (S.art.get(mon) || {}).def;
    const out = {};
    if (d && typeof d === 'object') DEF.forEach((k) => d[k] != null && (out[k] = Store.clone(d[k])));
    return out;
  };
  return { sheet, duplicate, defaults };
})();
window.Tokens = Tokens;
