/* ===================================================================
   music.js — the Music tab: what plays now, playlists, sound effects,
   and "Add music": a link (YouTube and others), the free shelf,
   Tabletop Audio, or files from this device. Reading links is tunes.js,
   playing them is jukebox.js.
   =================================================================== */
const Music = (() => {
  'use strict';
  const S = Store.S;
  const A = Store.Act;
  const K = UI.kit;
  const { $, html, icon, toast, Sheet, plural, confirmSheet, listOf } = K;
  const clock = Tunes.clock;
  const cut = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
  const MB = 1048576;
  const maxFile = () => (K.inClaude() ? 12 : 40);
  const ROOM = 200; // MB of uploaded sound one table keeps, so that a backup still fits in one file
  const all = () => [...S.music.values()];
  const rank = (m) => (m.o == null ? 1e6 : Number(m.o) || 0);
  const byOrder = (a, b) => rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true });
  const isFx = (m) => !!(m.mix && !m.loop && !m.syn && m.dur && m.dur <= 30); // a door, a scream: one tap on a button
  const inList = (name) => all().filter((m) => !m.syn && !isFx(m) && (m.list || '') === name).sort(byOrder);
  const lists = () => [...new Set(all().filter((m) => !m.syn).map((m) => m.list).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const isOn = (m) => !!(m && m.play && m.play.on) && !S.cold; // S.cold: an old copy, without a connection
  const playing = () => all().filter(isOn);
  const OFF = { on: 0, at: 0, pos: 0 };

  /* ------------------------------------------------- play, stop, next */
  const begin = (m) => Tunes.tuneOf(m).start || 0;
  const put = (id, play) => A.patch('music', id, { play });
  function where(m) {
    const p = Jukebox.posOf(m.id);
    return Math.round((p ? p.t : Tunes.spot(m, Number(m.dur) || 0, Jukebox.now())) || 0);
  }
  const stop = (id) => put(id, OFF);
  const pause = (id) => put(id, { on: 0, at: 0, pos: where(S.music.get(id)) });
  // playlists that go on by themselves: game.pl[key] = { mode: order | shuffle, seen: [ids] }, 0 when stopped (everyone is
  // sent this, so no names in it)
  function keyOf(name) {
    let h = 5381;
    for (const c of String(name || '')) h = (h * 33 + c.codePointAt(0)) >>> 0;
    return 'l' + h.toString(36);
  }
  const runOf = (m) => (m && m.list && S.game.pl && S.game.pl[keyOf(m.list)]) || null;
  const setRun = (name, run) => A.setGame({ pl: { [keyOf(name)]: run } });
  // One song at a time: what plays gives way, unless it's marked as playing along (rain, a crowd, a sound effect).
  // YouTube allows only one of its players at a time, so its videos always give way to each other.
  function giveWay(m, along) {
    const framed = Tunes.framed(m);
    playing().forEach((o) => {
      if (o.id === m.id || o.syn || !((framed && Tunes.framed(o)) || !(along || m.mix || m.syn || o.mix))) return;
      put(o.id, { on: 0, at: 0, pos: (Number(o.dur) || 0) > 900 ? where(o) : 0 }); // an hour of rain goes on later, a song starts again
      if (o.list && o.list !== m.list && runOf(o)) setRun(o.list, 0);
    });
  }
  function play(id, from, along) {
    const m = S.music.get(id);
    if (!m) return;
    giveWay(m, along);
    put(id, { on: 1, at: Jukebox.now(), pos: from == null ? Number((m.play || {}).pos) || begin(m) : from });
  }
  // a track of a playlist brings the next one along
  function inTurn(m, id) {
    const run = runOf(m);
    if (m.list && !m.mix) setRun(m.list, { mode: (run && run.mode) || 'order', seen: [id] });
  }
  function playIn(m, from) {
    inTurn(m, m.id);
    play(m.id, from);
  }
  function playList(name, mode) {
    const l = inList(name);
    if (!l.length) return;
    if (mode === 'all') {
      setRun(name, 0);
      let frame = false;
      return l.forEach((m) => {
        if (Tunes.framed(m) && frame) return;
        frame = frame || Tunes.framed(m);
        play(m.id, begin(m), true);
      });
    }
    const first = mode === 'shuffle' ? l[Core.rollDie(l.length) - 1] : l[0];
    setRun(name, { mode, seen: [first.id] });
    play(first.id, begin(first));
  }
  function stopList(name) {
    playing().forEach((m) => (name == null || (m.list || '') === name) && stop(m.id));
    if (name != null) return setRun(name, 0);
    const pl = {};
    Object.keys(S.game.pl || {}).forEach((k) => (pl[k] = 0));
    if (Object.keys(pl).length) A.setGame({ pl });
  }
  function step(id, dir) {
    const m = S.music.get(id);
    if (!m) return;
    const l = inList(m.list || '').map((x) => x.id);
    if (dir < 0 && (!m.list || where(m) > begin(m) + 5 || l.length < 2)) return play(id, begin(m)); // first tap: from the start
    const run = runOf(m) || { mode: 'order' };
    const nx = dir < 0 ? l[(l.indexOf(id) - 1 + l.length) % l.length] : Tunes.next(l, id, run.mode, listOf(run.seen), Core.rollDie);
    go(m, nx, run);
  }
  function go(m, nx, run) {
    if (!nx) return;
    const n = inList(m.list).length;
    const seen = listOf(run.seen).filter((x) => x !== nx).concat([nx]);
    setRun(m.list, { mode: run.mode || 'order', seen: seen.length >= n ? [nx] : seen });
    if (nx !== m.id) stop(m.id);
    play(nx, begin(S.music.get(nx)));
  }
  // the DM's page moves on when a track ends. With two DM pages open only the first one does (swap).
  let bad = 0; // tracks in a row that couldn't be played here
  Store.on('trackend', async (id) => {
    if (!S.dm || S.readOnly) return;
    const m = S.music.get(id);
    if (!m || !m.play || !m.play.on) return;
    const failed = Jukebox.state(id).s === 'err';
    const run = runOf(m);
    const goesOn = !!(run && run.mode);
    if (failed ? !goesOn : m.loop) return; // one track that this device can't play may still sound for the others
    const at = m.play.at;
    const won = await A.swap('music', id, (n) => (n.play && n.play.on && n.play.at === at ? { play: OFF } : null));
    if (!won || !goesOn) return;
    bad = failed ? bad + 1 : 0;
    if (bad > 4) {
      bad = 0;
      setRun(m.list, 0);
      return toast(`“${m.list}” stopped: none of its last tracks could be played.`, 'warn');
    }
    go(m, Tunes.next(inList(m.list).map((x) => x.id), id, run.mode, listOf(run.seen), Core.rollDie), run);
  });
  // what a scene plays when the players arrive: a track, or a playlist as "l:<name>"
  function arrive(v) {
    const name = /^l:/.test(v || '') ? v.slice(2) : null;
    const m = name == null ? S.music.get(v) : null;
    if (name != null ? !inList(name).length : !m) return;
    const on = (x) => x.play && x.play.on;
    if (name != null && inList(name).some(on)) return; // it plays already
    playing().forEach((x) => x.id !== v && stop(x.id));
    if (name != null) {
      const r = (S.game.pl || {})[keyOf(name)];
      return playList(name, (r && r.mode) || 'order');
    }
    if (!on(m)) playIn(m, begin(m));
  }
  const sceneOptions = (v) => html`${lists().length ? html`<optgroup label="Playlists">${lists().map((n) => html`<option value="l:${n}" ${v === 'l:' + n ? 'selected' : ''}>${n}</option>`)}</optgroup>` : ''}<optgroup label="Tracks">${all().sort(byOrder).map((m) => html`<option value="${m.id}" ${v === m.id ? 'selected' : ''}>${m.name}</option>`)}</optgroup>`;

  /* --------------------------------------------------------- the tab */
  const T = { q: '', edit: false };
  const ups = []; // files on their way up: { name, p, err }
  const credit = (m) => [m.who, m.lic].filter(Boolean).join(', ');
  const link = (u, text) => (/^https:\/\//.test(u || '') ? html`<a href="${u}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
  const btn = (act, ic, label, o) => html`<button type="button" class="btn btn-icon ${(o && o.cls) || ''}" data-act="${act}" data-id="${(o && o.id) || ''}" data-n="${(o && o.n) || ''}" data-m="${(o && o.m) || ''}" ${o && o.on != null ? html`aria-pressed="${!!o.on}"` : ''} aria-label="${label}" title="${label}">${icon(ic)}</button>`;
  const vol = (m) => html`<input type="range" class="vol" data-mv="${m.id}" id="mv-${m.id}" min="0" max="1" step="0.05" value="${m.vol == null ? 0.7 : m.vol}" aria-label="Volume of ${m.name} for everyone">`;

  function nowCard(m) {
    if (m.syn) return html`<div class="row" data-np="${m.id}"><span class="np-ic">${icon('music')}</span><span class="main"><span class="title">${m.name}</span><span class="sub np-note">Background sound</span></span>${S.dm ? html`${vol(m)}${btn('mu-play', 'stop', 'Stop ' + m.name, { id: m.id, cls: 'btn-sm' })}` : ''}</div>`;
    const sub = [credit(m) && link(m.page, credit(m)), Tunes.sourceOf(m), S.dm && m.list && `playlist ${m.list}`].filter(Boolean);
    return html`<div class="card np" data-np="${m.id}">
      <div class="np-top"><span class="np-ic">${icon('music')}</span><div class="main"><div class="np-name">${m.name}</div><div class="small muted">${sub.map((x, i) => html`${i ? ' · ' : ''}${x}`)}</div></div></div>
      <div class="np-line"><span class="num np-t"></span>${S.dm ? html`<input type="range" class="np-bar" data-seek="${m.id}" min="0" max="1000" step="1" value="0" aria-label="Where in the track">` : html`<span class="hpbar np-done"><i></i></span>`}<span class="num np-d"></span></div>
      <p class="hint np-note" hidden></p>
      ${S.dm ? html`<div class="btn-row np-btns">${btn('mu-prev', 'prev', 'From the start, or the one before', { id: m.id })}${btn('mu-play', 'pause', 'Pause', { id: m.id, cls: 'btn-primary' })}${m.list ? btn('mu-next', 'next', 'Next in the playlist', { id: m.id }) : ''}${btn('mu-end', 'stop', 'Stop', { id: m.id })}${btn('mu-loop', 'repeat', 'Repeat this one', { id: m.id, on: m.loop })}</div>
        <label class="field"><span>Volume for everyone</span>${vol(m)}</label>` : ''}</div>`;
  }
  const row = (m) => {
    const on = isOn(m);
    const left = !on && m.play && m.play.pos > begin(m) + 1 ? `from ${clock(m.play.pos)}` : '';
    return html`<div class="row"><button type="button" class="btn btn-icon btn-sm ${on ? 'btn-primary' : ''}" data-act="mu-play" data-id="${m.id}" aria-label="${on ? 'Pause' : 'Play'} ${m.name}">${icon(on ? 'pause' : 'play')}</button><button type="button" class="main bare" data-act="mu-edit" data-id="${m.id}"><span class="title wrap">${m.name || 'Track'}</span><span class="sub">${[Tunes.sourceOf(m), m.dur && clock(m.dur), left, m.loop && 'repeats', m.mix && 'plays along'].filter(Boolean).join(' · ')}</span></button>${vol(m)}</div>`;
  };
  function listCard(n, q) {
    const l = inList(n).filter((m) => !q || Tunes.hits(q, [m.name, m.who, n].join(' ')));
    if (!l.length) return '';
    if (!n) return html`<div class="list">${l.map(row)}</div>`;
    const on = l.some(isOn);
    const r = (S.game.pl || {})[keyOf(n)] || {};
    const time = l.reduce((a, m) => a + (Number(m.dur) || 0), 0);
    return html`<div class="card mu-list"><div class="np-top">${btn(on ? 'mu-lstop' : 'mu-list', on ? 'stop' : 'play', on ? `Stop ${n}` : `Play ${n}`, { n, m: 'order', cls: on ? 'btn-primary' : '' })}<div class="main"><h3>${n}</h3><div class="small muted">${plural(l.length, 'track')}${time > 60 ? ` · ${Math.round(time / 60)} min` : ''}${on && r.mode === 'shuffle' ? ' · shuffled' : ''}</div></div>${btn('mu-list', 'shuffle', `Shuffle ${n}`, { n, m: 'shuffle' })}</div>
      <details class="fold" data-fold="mu-${n}" ${q ? 'open' : ''}><summary>Tracks</summary><div class="fold-in"><div class="list">${l.map(row)}</div><div class="btn-row"><button type="button" class="btn btn-sm" data-act="mu-list" data-n="${n}" data-m="all">All together</button><button type="button" class="btn btn-sm btn-ghost" data-act="mu-ldel" data-n="${n}">${icon('trash')} Delete the playlist</button></div></div></details></div>`;
  }
  function panel() {
    const X = Sound.set;
    const on = playing().sort((a, b) => (a.syn ? 1 : 0) - (b.syn ? 1 : 0) || byOrder(a, b));
    const may = S.dm && !S.readOnly;
    const kept = all().filter((m) => !m.syn);
    const fx = kept.filter(isFx).sort(byOrder);
    const q = kept.length > 8 ? T.q : '';
    return html`<div id="npBox" class="stack">${on.map(nowCard)}${on.length ? '' : html`<p class="hint">${may ? 'Nothing is playing. What you play here, everyone at the table hears.' : 'Nothing is playing. The DM chooses the music.'}</p>`}</div>
      <div class="my-vol"><button type="button" class="btn btn-icon btn-sm" data-act="mu-mute" aria-pressed="${!!X.mute}" aria-label="${X.mute ? 'Music on for me' : 'Music off for me'}">${icon(X.mute ? 'mute' : 'vol')}</button>${Jukebox.fixedVol ? html`<span class="hint">Only for you. On iPhone and iPad the buttons on the side set how loud it is.</span>` : html`<label class="field grow"><span>${X.mute ? 'Off on this device' : 'Volume on this device'}</span><input type="range" id="muVol" min="0" max="1" step="0.05" value="${X.music}"></label>`}</div>
      ${!may && on.length ? html`<p class="hint">Only the DM controls the music. This is just how loud it is for you.</p>` : ''}
      ${may ? html`<div class="btn-row"><button type="button" class="btn btn-primary" data-act="mu-add">${icon('plus')} Add music</button>${on.length ? html`<button type="button" class="btn btn-ghost" data-act="mu-stop">Stop everything</button>` : ''}</div>
        ${ups.length ? html`<div class="list" aria-live="polite">${ups.map((u) => html`<div class="row"><span class="main"><span class="title">${u.name}</span><span class="sub">${u.err || `Adding… ${Math.round(u.p * 100)}%`}</span></span></div>`)}</div>` : ''}
        ${fx.length ? html`<div class="field"><span class="fx-head">Sound effects <button type="button" class="btn btn-ghost btn-sm" data-act="mu-fxedit" aria-pressed="${T.edit}">${T.edit ? 'Done' : 'Edit'}</button></span><div class="chips">${fx.map((m) => html`<button type="button" class="chip" data-act="${T.edit ? 'mu-edit' : 'mu-fx'}" data-id="${m.id}">${T.edit ? icon('edit') : ''} ${m.name}</button>`)}</div></div>` : ''}
        ${kept.length > 8 ? html`<input type="search" id="muQ" value="${T.q}" placeholder="Search your music" aria-label="Search your music">` : ''}
        ${lists().map((n) => listCard(n, q))}${listCard('', q)}
        ${q && !kept.some((m) => Tunes.hits(q, [m.name, m.who, m.list].join(' '))) ? html`<p class="hint">Nothing called that.</p>` : ''}
        <div class="field"><span>Background sounds, made by the app</span><div class="chips">${Object.entries(Sound.AMB).map(([k, l]) => html`<button type="button" class="chip" data-act="mu-amb" data-k="${k}" aria-pressed="${on.some((m) => m.syn === k)}">${l}</button>`)}</div></div>` : ''}`;
  }
  // times and messages change all the time: only those parts are touched, twice a second, while the tab is in sight
  const SAY = { tap: 'Tap anywhere to hear it.', paused: 'Paused in the video window, only for you.', over: 'It’s over.', mute: 'Music is off on this device.', other: 'It plays in your other window.' };
  function tick() {
    const box = $('#npBox');
    if (!box || !box.offsetParent) return;
    box.querySelectorAll('[data-np]').forEach((el) => {
      const st = Jukebox.state(el.dataset.np);
      const note = el.querySelector('.np-note');
      const text = st.s === 'err' ? 'Not on this device: ' + (st.note || 'it couldn’t be played.') : st.s === 'load' ? (st.p ? `Loading… ${Math.round(st.p * 100)}%` : 'Loading…') : SAY[st.s] || (st.fix && S.dm ? 'This site only plays it from the start.' : '');
      const act = { closed: ['mu-show', 'You closed the window. Open it again'], other: ['mu-here', 'It plays in your other window. Play it here'] }[st.s];
      const key = text + (act || '');
      if (note && note._k !== key && (el.classList.contains('np') || text)) {
        note._k = key;
        note.hidden = !key;
        note.textContent = act ? '' : text;
        if (act) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-sm';
          Object.assign(b.dataset, { act: act[0], id: el.dataset.np });
          b.textContent = act[1];
          note.append(b);
        }
      }
      const t = el.querySelector('.np-t');
      if (!t) return;
      const bar = el.querySelector('.np-bar');
      const part = st.d ? Math.min(1, st.t / st.d) : 0;
      if (!(bar && bar.matches(':active'))) {
        t.textContent = clock(st.t);
        if (bar) bar.value = Math.round(part * 1000);
      }
      if (bar) bar.disabled = !st.d || !!st.fix;
      else el.querySelector('.np-done i').style.width = part * 100 + '%';
      el.querySelector('.np-d').textContent = st.d ? clock(st.d) : '';
    });
  }
  setInterval(tick, 500);

  function act(a, b) {
    const id = b.dataset.id;
    const m = S.music.get(id);
    switch (a) {
      case 'mu-mute': return Sound.save({ mute: Sound.set.mute ? 0 : 1 }), K.renderPanel('tools', true);
      case 'mu-show': return Jukebox.show(id), tick();
      case 'mu-here': return Jukebox.claim();
    }
    if (!S.dm || S.readOnly) return;
    switch (a) {
      case 'mu-add': return addSheet();
      case 'mu-edit': return m && trackSheet(id);
      case 'mu-play':
        if (!m) return;
        if (m.play && m.play.on) return m.syn ? stop(id) : pause(id);
        return m.list ? playIn(m) : play(id);
      case 'mu-fx': return m && play(id, begin(m));
      case 'mu-fxedit':
        T.edit = !T.edit;
        return K.renderPanel('tools', true);
      case 'mu-end':
        if (runOf(m)) setRun(m.list, 0);
        return stop(id);
      case 'mu-next': return step(id, 1);
      case 'mu-prev': return step(id, -1);
      case 'mu-loop': return A.patch('music', id, { loop: m.loop ? 0 : 1 });
      case 'mu-stop': return stopList(null);
      case 'mu-list': return playList(b.dataset.n, b.dataset.m);
      case 'mu-lstop': return stopList(b.dataset.n);
      case 'mu-ldel': {
        const l = all().filter((x) => (x.list || '') === b.dataset.n);
        return confirmSheet(`Delete “${b.dataset.n}”?`, `${plural(l.length, 'track')} go away for everyone.`, 'Delete', () => l.forEach(drop));
      }
      case 'mu-amb': {
        const k = b.dataset.k;
        const s = all().find((x) => x.syn === k);
        if (!s) return A.put('music', null, { name: Sound.AMB[k], syn: k, vol: 0.6, loop: 1, play: { on: 1, at: Jukebox.now(), pos: 0 } });
        return s.play && s.play.on ? stop(s.id) : play(s.id, 0);
      }
    }
  }
  function input(t) {
    if (t.id === 'muVol') Sound.save({ music: Number(t.value) }); // moving it turns the sound on again, see change
    if (t.id === 'muQ') {
      T.q = t.value;
      K.refreshPick('tools');
    }
    if (t.dataset.seek) {
      const st = Jukebox.state(t.dataset.seek);
      t.closest('[data-np]').querySelector('.np-t').textContent = clock((t.value / 1000) * st.d);
    }
  }
  function change(t) {
    if (t.dataset.mv) A.patch('music', t.dataset.mv, { vol: Number(t.value) });
    else if (t.dataset.seek) {
      const st = Jukebox.state(t.dataset.seek);
      if (st.d) play(t.dataset.seek, Math.round((t.value / 1000) * st.d), true);
    } else if (t.id === 'muVol' && Sound.set.mute) {
      Sound.save({ mute: 0 });
      K.renderPanel('tools', true);
    } else return false;
    return true;
  }
  function drop(m) {
    if (m.ref) Store.dropBlob(m.ref);
    A.remove('music', m.id);
  }

  /* -------------------------------------------------- adding things */
  const same = (u) => all().find((m) => m.url && m.url === u);
  // items: { name, url | ref, dur?, who?, lic?, page?, loop?, mix? }; o: { list, loop, mix, now: start the first one }
  function add(items, o) {
    const list = cut(o && o.list, 40);
    let n = Math.max(-1, ...inList(list).map((m) => (m.o == null ? -1 : m.o)));
    return items.map((x, i) => {
      const doc = { name: cut(x.name, 60) || 'Track', vol: 0.7, loop: (o && o.loop) || x.loop ? 1 : 0, mix: (o && o.mix) || x.mix ? 1 : 0, list, play: OFF };
      if (list && items.length > 1) doc.o = ++n;
      if (x.ref) doc.ref = x.ref;
      else doc.url = cut(x.url, 600);
      if (x.dur) doc.dur = x.dur;
      ['who', 'lic', 'page'].forEach((k) => x[k] && (doc[k] = cut(x[k], k === 'page' ? 300 : 60)));
      const now = o && o.now && !i;
      if (now) {
        giveWay(doc);
        doc.play = { on: 1, at: Jukebox.now(), pos: begin(doc) };
      }
      const id = A.put('music', null, doc);
      if (now) inTurn(doc, id);
      return id;
    });
  }
  let index = null; // data/tunes.json: the free shelf and Tabletop Audio's list
  const loadIndex = () => (index ? Promise.resolve(index) : Store.loadData('tunes', true).then((d) => (index = d)));

  async function addFiles(files, o) {
    const ok = [...files].filter((f) => isSound(f));
    if (!ok.length) return toast('Those aren’t sound files. MP3, OGG, WAV, M4A and FLAC work.', 'warn');
    await loadIndex().catch(() => {});
    let used = all().reduce((a, m) => a + (Number((m.ref || {}).size) || 0), 0);
    const jobs = ok.slice(0, 60).map((f) => {
      const u = { name: cut(f.name, 60), p: 0, err: '' };
      if (f.size > maxFile() * MB) u.err = `Too big: ${Math.round(f.size / MB)} MB. Up to ${maxFile()} MB works. Longer music is better as a link.`;
      else if (!K.inClaude() && used + f.size > ROOM * MB) u.err = `This table already keeps ${Math.round(used / MB)} MB of sound. Delete some first, or use links.`;
      else if (!f.size) u.err = 'This file is empty.';
      else used += f.size;
      ups.push(u);
      return [f, u];
    });
    const draw = () => {
      K.renderPanel('tools');
      if (o && o.draw) o.draw();
    };
    draw();
    const done = [];
    let drawn = 0;
    for (const [f, u] of jobs) {
      if (u.err) continue;
      try {
        const mime = /^audio\//.test(f.type) ? f.type : /\.(ogg|oga|opus)$/i.test(f.name) ? 'audio/ogg' : /\.(m4a|m4b|aac)$/i.test(f.name) ? 'audio/mp4' : /\.(webm|weba)$/i.test(f.name) ? 'audio/webm' : /\.wav$/i.test(f.name) ? 'audio/wav' : /\.flac$/i.test(f.name) ? 'audio/flac' : 'audio/mpeg';
        const url = URL.createObjectURL(f);
        const p = await Jukebox.probe(url, 8000);
        URL.revokeObjectURL(url);
        const ref = await Store.storeBlob(f, (k) => {
          u.p = k;
          if (Date.now() - drawn < 300) return;
          drawn = Date.now();
          draw();
        }, mime);
        const from = Tunes.ttaFile(index && index.tta, f.name);
        const x = Object.assign({ name: Tunes.bare(f.name), ref, dur: p.dur || 0 }, from);
        if (p.dur && p.dur <= 20) x.mix = 1; // short ones become sound effects
        done.push(add([x], o)[0]);
        ups.splice(ups.indexOf(u), 1);
        if (!p.ok && !p.slow) toast(`“${x.name}” is added, but this device can’t play it. MP3 works everywhere.`, 'warn');
      } catch (er) {
        u.err = (er && er.message) || 'That didn’t work.';
      }
      draw();
    }
    if (done.length) toast(`${plural(done.length, 'track')} added.`);
    const left = ups.filter((u) => u.err);
    left.forEach((u) => !(o && o.draw) && toast(`${u.name}: ${u.err}`, 'warn'));
    setTimeout(() => {
      left.forEach((u) => ups.includes(u) && ups.splice(ups.indexOf(u), 1));
      draw();
    }, 12000);
    return done;
  }
  const isSound = (f) => /^audio\//.test(f.type) || Tunes.EXT.test(f.name || '');

  const TABS = [['link', 'Link'], ['free', 'Free music'], ['tta', 'Tabletop Audio'], ['files', 'My files']];
  const TTA_TAGS = ['tavern', 'battle', 'forest', 'city', 'dungeon', 'village', 'ocean', 'horror', 'magic', 'ritual', 'desert', 'winter', 'rain', 'castle', 'temple', 'scifi'];
  function addSheet(tab, text) {
    const claude = K.inClaude();
    const st = { tab: claude ? 'files' : tab || 'link', list: '', text: '', r: null, n: 0, name: '', loop: 0, mix: 0, no: new Set(), q: '', mood: '', tq: '', more: 40, hear: '', hs: '', busy: '', noTta: false, ia: null, show: [], just: '' };
    let cur = null;
    let draw = () => {};
    const open = () => Sheet.cur === cur;
    const peek = document.createElement('div'); // a player to look at first. Outside the part that is redrawn: a frame that is moved starts over
    peek.className = 'tune-peek';
    peek.hidden = true;
    const unpeek = () => {
      peek.replaceChildren();
      peek.hidden = true;
      Jukebox.quiet(false);
    };
    const target = () => cut(st.list, 40) || (st.tab === 'free' && st.mood ? (Tunes.MOODS.find((m) => m[0] === st.mood) || [])[1] : '');

    /* ---- a link */
    const set = (n, o) => {
      if (st.n !== n || !open()) return false;
      Object.assign(st.r, o);
      draw();
      return true;
    };
    async function look(text) {
      const n = ++st.n;
      Jukebox.stopPreview();
      unpeek();
      Object.assign(st, { text, r: null, name: '', no: new Set(), loop: 0, mix: 0, just: '' });
      if (!text.trim()) return draw();
      const r = Tunes.read(text);
      st.r = Object.assign({ s: 'busy' }, r);
      st.name = r.name || '';
      st.loop = r.loop ? 1 : 0;
      if (r.k === 'bad' || r.k === 'no') return set(n, { s: r.k });
      draw();
      if (r.k === 'tta') {
        st.tab = 'tta';
        return showTab();
      }
      if (r.k === 'yt') {
        const x = (await Jukebox.aboutVideo(r.id)) || {};
        if (st.n !== n) return;
        st.name = x.name || 'YouTube video';
        return set(n, x.bad ? { s: 'no', why: x.bad } : { s: 'ok', who: x.who || '' });
      }
      if (r.k === 'sc') return set(n, { s: 'ok' });
      if (r.k === 'ytl') return readList(n, r.list);
      if (r.k === 'ia') {
        const it = await getJson(Tunes.iaMeta(r.id)).then(Tunes.iaTracks, () => null);
        const only = it && r.file ? it.tracks.filter((t) => t.file === r.file || t.file.replace(/\.\w+$/, '') === r.file.replace(/\.\w+$/, '')) : [];
        if (!it || !it.tracks.length) return set(n, { s: 'no', why: it ? 'There are no sounds in that item.' : 'The Internet Archive didn’t answer. Try again in a moment.' });
        return many(n, only.length ? Object.assign(it, { tracks: only }) : it);
      }
      const p = await Jukebox.probe(r.url);
      if (st.n !== n) return;
      if (p.ok) return set(n, { s: 'ok', k: 'file', dur: p.dur, live: !p.dur });
      if (r.k === 'file' && p.slow) return set(n, { s: 'ok', warn: 'It hasn’t answered yet, so I can’t say if it plays.' });
      if (r.k === 'file') return r.who === 'Tabletop Audio' ? ttaNo(r) : set(n, { s: 'no', why: 'That address didn’t give a sound this page may play. Some sites only allow it on their own pages. Save the file, then add it under “My files”.' });
      // a page: the table's own server can look for the sounds on it; a page in a browser may not
      if (S.server && S.conn) {
        const f = await S.conn.post('api/sounds', { url: r.url }).catch((e) => ({ err: (e && e.message) || '' }));
        if (st.n !== n) return;
        const l = Tunes.found(f.sounds, f.base);
        const title = f.title ? new DOMParser().parseFromString(String(f.title), 'text/html').documentElement.textContent : '';
        if (l.length) return many(n, { name: cut(title, 60) || r.name, page: r.url, tracks: l });
        if (f.err) return set(n, { s: 'no', why: f.err });
      }
      set(n, { s: 'no', page: r.url, why: 'I found no sound there. If the site has a Download button, save the file and add it under “My files”. Or copy the address of the sound itself, ending in .mp3 or .ogg.' });
    }
    // several tracks from one place: all are on, a tap leaves one out
    const many = (n, it) => {
      if (st.n !== n) return;
      if (it.tracks.length === 1) {
        st.name = it.tracks[0].name;
        return set(n, Object.assign({ s: 'ok', k: 'file', who: it.who, lic: it.lic, page: it.page }, it.tracks[0]));
      }
      st.list = st.list || cut(it.name, 40);
      return set(n, { s: 'many', items: it.tracks.slice(0, 100).map((t) => ({ name: t.name, url: t.url, dur: t.dur, who: it.who, lic: it.lic, page: it.page })), cut: it.tracks.length > 100 ? it.tracks.length : 0 });
    };
    async function readList(n, list) {
      set(n, { s: 'busy', note: 'Reading the playlist…' });
      peek.hidden = false;
      let ids = [];
      try {
        ids = await Jukebox.readList(list, peek);
      } catch (e) {
        unpeek();
        return set(n, { s: 'no', why: e.message });
      }
      if (st.n !== n || !open()) return;
      const items = ids.slice(0, 100).map((id, i) => ({ id, name: `Video ${i + 1}`, url: `https://www.youtube.com/watch?v=${id}` }));
      st.list = st.list || 'YouTube';
      set(n, { s: 'many', k: 'ytl', items, cut: ids.length > 100 ? ids.length : 0, note: 'Reading the titles…', gone: 0 });
      let i = 0;
      let at = Date.now();
      const worker = async () => {
        while (i < items.length && st.n === n && open()) {
          const x = items[i++];
          const v = await Jukebox.aboutVideo(x.id);
          if (v && v.bad) x.bad = 1;
          else if (v && v.name) Object.assign(x, { name: v.name, who: v.who });
          if (Date.now() - at > 400) {
            at = Date.now();
            set(n, {});
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker(), worker()]);
      const good = items.filter((x) => !x.bad);
      set(n, { items: good, gone: items.length - good.length, note: '' });
    }
    const getJson = (u) => fetch(u, { credentials: 'omit' }).then((r) => {
      if (!r.ok) throw new Error('no answer');
      return r.json();
    });
    const chosen = () => st.r.items.filter((x, i) => !st.no.has(i));
    const optChips = () => html`<div class="chips"><button type="button" class="chip" data-act="loop" aria-pressed="${!!st.loop}">Repeats</button><button type="button" class="chip" data-act="mix" aria-pressed="${!!st.mix}">Plays along with other music</button></div>`;
    const listField = (hint) => html`<label class="field"><span>Playlist (you can leave this empty)</span><input type="text" id="maL" maxlength="40" value="${st.list}" list="maLs" placeholder="${hint || 'Battle'}"><datalist id="maLs">${lists().map((x) => html`<option value="${x}"></option>`)}</datalist></label>`;
    function linkTab() {
      const r = st.r;
      const words = r && r.k === 'bad' ? st.text.trim() : '';
      return html`<label class="field"><span>Paste a link, or type what you’re looking for</span><input type="text" id="maU" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" value="${st.text}" placeholder="https://www.youtube.com/watch?v=…"></label>
        ${navigator.clipboard && navigator.clipboard.readText ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="paste">${icon('copy')} Paste</button></div>` : ''}
        ${st.just ? html`<p class="hint">${icon('check')} ${st.just}</p>` : ''}
        ${!r ? html`<ul class="plain-list"><li><b>YouTube</b>: a video or a whole playlist</li><li><b>SoundCloud</b>, the <b>Internet Archive</b>, <b>Dropbox</b></li><li>Any sound file on the web, and most internet radio stations</li>${S.server ? html`<li>Other free sites: paste the page, I’ll look for its sounds</li>` : ''}</ul>` : ''}
        ${words ? html`<div class="card"><p class="hint">That isn’t a link. Look for “${words}”:</p><div class="btn-row"><a class="btn" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/results?search_query=${encodeURIComponent(words)}">On YouTube</a><button type="button" class="btn" data-act="find" data-v="free">In free music</button><button type="button" class="btn" data-act="find" data-v="tta">On Tabletop Audio</button></div><p class="hint">YouTube opens in a new tab. Pick a video there, copy its address and paste it here.</p></div>` : ''}
        ${r && r.s === 'busy' ? html`<p class="hint" aria-live="polite">${r.note || 'Looking…'}</p>` : ''}
        ${r && r.s === 'no' ? html`<div class="card"><h3>${r.site ? r.site + ' doesn’t work here' : 'This one doesn’t work'}</h3><p>${r.why}</p><div class="btn-row"><button type="button" class="btn btn-sm" data-act="tab" data-v="files">Go to “My files”</button></div></div>` : ''}
        ${r && r.s === 'ok' ? html`<div class="card"><div class="np-top"><span class="np-ic">${icon('music')}</span><div class="main"><div class="np-name">${st.name}</div><div class="small muted">${[Tunes.sourceOf({ url: r.url }), r.who, r.dur && clock(r.dur), r.live && 'live radio', r.start && 'starts at ' + clock(r.start)].filter(Boolean).join(' · ')}</div></div>${btn('hear', st.hear === r.url ? 'stop' : 'play', 'Listen first, only you')}</div>
            ${r.warn ? html`<p class="hint">${r.warn}</p>` : ''}${st.hs === 'err' && st.hear === r.url ? html`<p class="err">It didn’t play here.</p>` : ''}
            ${r.list ? html`<p class="hint">This video is part of a playlist. <button type="button" class="btn btn-sm" data-act="whole">Take the whole playlist</button></p>` : ''}
            <label class="field"><span>Name</span><input type="text" id="maN" maxlength="60" value="${st.name}"></label>${listField()}${optChips()}
            <div class="btn-row end"><button type="button" class="btn" data-act="add">${icon('plus')} Add</button><button type="button" class="btn btn-primary" data-act="addplay">${icon('play')} Add and play now</button></div></div>` : ''}
        ${r && r.s === 'many' ? html`<div class="card"><p class="small muted">${plural(r.items.length, r.k === 'ytl' ? 'video' : 'track')}${r.cut ? ` (the first of ${r.cut})` : ''}. Tap one to leave it out.${r.gone ? ` ${plural(r.gone, 'video')} can’t be played on other sites and ${r.gone === 1 ? 'was' : 'were'} left out.` : ''}</p>${r.note ? html`<p class="hint">${r.note}</p>` : ''}
            <div class="list pick-tracks">${r.items.map((x, i) => html`<div class="row"><button type="button" class="main bare" data-act="skip" data-i="${i}" aria-pressed="${!st.no.has(i)}"><span class="title">${x.name}</span><span class="sub">${[x.dur && clock(x.dur), x.who].filter(Boolean).join(' · ')}</span></button>${x.dur != null || r.k !== 'ytl' ? btn('hearI', st.hear === x.url ? 'stop' : 'play', `Listen to ${x.name}`, { n: String(i), cls: 'btn-sm' }) : ''}<span class="tick">${st.no.has(i) ? '' : icon('check')}</span></div>`)}</div>
            ${listField()}<div class="btn-row end"><button type="button" class="btn btn-primary" data-act="addmany" ${chosen().length ? '' : 'disabled'}>${icon('plus')} Add ${chosen().length}</button></div></div>` : ''}`;
    }

    /* ---- the shelves */
    const shelfRow = (x, i) => {
      const got = same(x.url);
      return html`<div class="row">${btn('hearS', st.hear === x.url ? 'stop' : 'play', `Listen to ${x.name}, only you`, { n: String(i), cls: 'btn-sm' })}<div class="main"><div class="title wrap">${x.name}</div><div class="sub">${st.hear === x.url && st.hs === 'load' ? 'Loading…' : st.hear === x.url && st.hs === 'err' ? 'It didn’t play here.' : [x.dur && clock(x.dur), x.tags].filter(Boolean).join(' · ')}</div></div><button type="button" class="btn btn-sm ${got ? 'btn-ghost' : ''}" data-act="add1" data-n="${i}" ${got || st.busy === x.url ? 'disabled' : ''}>${got ? html`${icon('check')} Added` : st.busy === x.url ? '…' : 'Add'}</button></div>`;
    };
    const rows = (l) => {
      st.show = l;
      return html`<div class="list">${l.slice(0, st.more).map(shelfRow)}</div>${l.length > st.more ? html`<button type="button" class="btn btn-sm" data-act="more">Show more (${l.length - st.more})</button>` : ''}`;
    };
    function freeTab() {
      if (!index) return wait();
      const l = Tunes.shelf(index.km, st.q ? '' : st.mood, st.q);
      const mood = (Tunes.MOODS.find((m) => m[0] === st.mood) || [])[1];
      const left = mood && !st.q ? l.filter((x) => !same(x.url)).length : 0;
      return html`<input type="search" id="maQ" value="${st.q}" placeholder="Search: goblin, tavern, sad" aria-label="Search free music">
        ${st.q ? '' : html`<div class="chips">${Tunes.MOODS.map(([k, t]) => html`<button type="button" class="chip" data-act="mood" data-k="${k}" aria-pressed="${st.mood === k}">${t}</button>`)}</div>`}
        ${st.ia ? iaPart() : st.q || st.mood ? html`${!mood || st.q ? '' : left ? html`<div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="addmood">${icon('plus')} ${left < l.length ? `Add the other ${left} to` : `Add all ${left} as`} the playlist “${target()}”</button></div>` : html`<p class="hint">${icon('check')} You have all ${l.length} of these.</p>`}
          ${l.length ? rows(l) : html`<p class="hint">Nothing here is called that.</p>`}
          ${st.q ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="ia">Search the Internet Archive for “${st.q}”</button></div>` : ''}` : html`<p class="hint">${index.km.t.length} pieces to use right away. Pick a mood.</p>`}
        ${st.q || st.mood ? listField(mood) : ''}
        <p class="hint">Music by ${link(index.km.page, 'Kevin MacLeod')} (incompetech.com), ${index.km.lic}, played from the Internet Archive.</p>`;
    }
    function iaPart() {
      const r = st.ia;
      if (r.s) return html`<p class="hint" aria-live="polite">${r.s}</p><div class="btn-row"><button type="button" class="btn btn-sm" data-act="iaback">${icon('back')} Back</button></div>`;
      if (r.it) return html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="iaup">${icon('back')} Back to the results</button></div><h3>${r.it.name}</h3><p class="hint">${[r.it.who, r.it.lic].filter(Boolean).join(' · ')} · ${link(r.it.page, 'Open its page')}</p>${rows(r.it.tracks)}`;
      return html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="iaback">${icon('back')} Back</button></div><p class="hint">Free recordings from the Internet Archive. Anyone can put things there, so listen first.</p>
        <div class="list">${r.l.map((x) => html`<button type="button" class="row tap" data-act="iaopen" data-v="${x.id}"><span class="main"><span class="title">${x.name}</span><span class="sub">${[x.who, x.lic].filter(Boolean).join(' · ')}</span></span></button>`)}</div>
        ${r.l.length === 25 * r.page ? html`<button type="button" class="btn btn-sm" data-act="iamore">Show more</button>` : ''}`;
    }
    async function iaFind(page) {
      const q = st.q;
      const old = st.ia && st.ia.l && page > 1 ? st.ia.l : [];
      st.ia = { s: 'Searching…' };
      draw();
      let l = null;
      try {
        l = Tunes.iaFound(await getJson(Tunes.iaSearch(q, page)));
        if (page === 1 && l.length < 5) l = l.concat(Tunes.iaFound(await getJson(Tunes.iaSearch(q, 1, true))).filter((x) => !l.some((y) => y.id === x.id))).slice(0, 24);
      } catch (e) { /* said below */ }
      if (!open() || st.q !== q) return;
      st.ia = !l ? { s: 'The Internet Archive didn’t answer. Try again in a moment.' } : old.length + l.length ? { q, page, l: old.concat(l) } : { s: 'It has nothing free with those words.' };
      draw();
    }
    function ttaTab() {
      if (!index) return wait();
      const l = Tunes.ambiences(index.tta, st.tq);
      return html`${st.noTta ? html`<div class="card"><h3>Three steps for this one</h3><p>Tabletop Audio doesn’t let this page play its sounds directly.</p><ol class="app-steps"><li>Open Tabletop Audio and look for “${st.noTta}”.</li><li>Press Save there. The file goes to your downloads.</li><li>Choose that file here. Its name and credit come along.</li></ol><div class="btn-row"><a class="btn" target="_blank" rel="noopener noreferrer" href="${index.tta.page}">1. Open Tabletop Audio</a><button type="button" class="btn btn-primary" data-act="pick">2. Choose the saved file</button></div></div>` : ''}
        <input type="search" id="maT" value="${st.tq}" placeholder="Search: swamp, market, dragon" aria-label="Search Tabletop Audio">
        <div class="chips">${TTA_TAGS.map((t) => html`<button type="button" class="chip" data-act="tag" data-k="${t}" aria-pressed="${st.tq === t}">${t === 'scifi' ? 'Sci-fi' : K.titleCase(t)}</button>`)}</div>
        ${l.length ? rows(l) : html`<p class="hint">Nothing there with those words.</p>`}${listField('Ambience')}
        <p class="hint">Ten-minute ambiences by ${link(index.tta.page, 'Tabletop Audio')}, ${index.tta.lic}. They’re free, and paid for by donations.</p>`;
    }
    function ttaNo(x) {
      if (!open()) return;
      st.noTta = x.name;
      st.busy = '';
      st.hear = st.hs = '';
      st.tab = 'tta';
      showTab();
      cur.body.scrollTop = 0;
    }
    function filesTab() {
      return html`${claude ? html`<p class="hint">Inside Claude only your own files and the app’s background sounds can play. On the table’s own website, links and YouTube work too.</p>` : ''}
        <label class="drop"><input type="file" id="maF" accept="audio/*,.mp3,.ogg,.oga,.opus,.wav,.m4a,.aac,.flac,.weba" multiple class="sr">${icon('upload')}<b>Choose sound files</b><span class="hint">${matchMedia('(hover: hover)').matches ? 'Or drop them here. ' : ''}MP3 works on every device. Up to ${maxFile()} MB each.</span></label>
        ${listField()}
        ${ups.length ? html`<div class="list" aria-live="polite">${ups.map((u) => html`<div class="row"><span class="main"><span class="title">${u.name}</span><span class="sub ${u.err ? 'wrap' : ''}">${u.err || `Adding… ${Math.round(u.p * 100)}%`}</span></span></div>`)}</div>` : ''}
        <p class="hint">Short sounds of up to 20 seconds become sound effects: one tap plays them. Only use music you’re allowed to.</p>`;
    }
    const wait = () => html`<p class="hint">${st.dead ? 'The list couldn’t be loaded. Check your connection.' : 'Loading the list…'}</p>`;
    function showTab() {
      Jukebox.stopPreview();
      unpeek();
      st.more = 40;
      draw();
      if (st.tab === 'free' || st.tab === 'tta') loadIndex().then(draw, () => {
        st.dead = true;
        draw();
      });
    }
    // listen first: a file plays here, a video shows its own player
    function hear(x) {
      const again = st.hear === x.url && st.hs !== 'err';
      Jukebox.stopPreview();
      unpeek();
      st.hear = st.hs = '';
      if (again) return draw();
      const t = Tunes.tuneOf(x);
      st.hear = x.url;
      if (t.k === 'yt' || t.k === 'sc') {
        const f = document.createElement('iframe');
        Object.assign(f, { referrerPolicy: 'strict-origin-when-cross-origin', allow: 'autoplay; encrypted-media', title: x.name || 'Preview', src: Tunes.frameUrl(t, { origin: location.origin, start: t.start, cue: Jukebox.framed() }) }); // two videos must not start by themselves on one page
        peek.replaceChildren(f);
        peek.hidden = false;
        Jukebox.quiet(true);
        return draw();
      }
      st.hs = 'load';
      draw();
      Jukebox.preview(x.url, (ev) => {
        if (st.hear !== x.url) return;
        if (ev === 'err' && x.who === 'Tabletop Audio') return ttaNo(x);
        if (ev === 'end' && st.hs !== 'err') st.hear = st.hs = '';
        else if (ev !== 'end') st.hs = ev;
        draw();
      });
    }
    const said = (n, l) => `${n} added${l ? ` to “${l}”` : ''}.`;
    const act = {
      tab: (b) => ((st.tab = b.dataset.v), showTab()),
      find: (b) => {
        st.tab = b.dataset.v;
        st[b.dataset.v === 'tta' ? 'tq' : 'q'] = st.text.trim();
        st.ia = null;
        showTab();
      },
      paste: () => navigator.clipboard.readText().then((t) => look(cut(t, 2000)), () => toast('Your browser didn’t allow that. Press and hold the field, then paste.', 'warn')),
      loop: () => ((st.loop = st.loop ? 0 : 1), draw()),
      mix: () => ((st.mix = st.mix ? 0 : 1), draw()),
      whole: () => {
        const list = st.r.list;
        look('https://www.youtube.com/playlist?list=' + list);
      },
      hear: () => hear(Object.assign({}, st.r, { name: st.name })),
      hearI: (b) => hear(st.r.items[Number(b.dataset.n)]),
      hearS: (b) => hear(st.show[Number(b.dataset.n)]),
      skip: (b) => {
        const i = Number(b.dataset.i);
        if (!st.no.delete(i)) st.no.add(i);
        draw();
      },
      add: () => {
        add([Object.assign({}, st.r, { name: st.name })], { list: st.list, loop: st.loop, mix: st.mix });
        const m = said(`“${cut(st.name, 60) || 'Track'}”`, cut(st.list, 40));
        look('');
        st.just = m;
        draw();
      },
      addplay: () => {
        add([Object.assign({}, st.r, { name: st.name })], { list: st.list, loop: st.loop, mix: st.mix, now: 1 });
        Sheet.close();
      },
      addmany: () => {
        const l = chosen();
        add(l, { list: st.list });
        const m = said(plural(l.length, 'track'), cut(st.list, 40));
        look('');
        st.just = m;
        draw();
      },
      mood: (b) => {
        st.mood = st.mood === b.dataset.k ? '' : b.dataset.k;
        st.ia = null;
        st.more = 40;
        Jukebox.stopPreview();
        draw();
      },
      tag: (b) => {
        st.tq = st.tq === b.dataset.k ? '' : b.dataset.k;
        st.more = 40;
        draw();
      },
      more: () => ((st.more += 60), draw()),
      addmood: () => {
        add(Tunes.shelf(index.km, st.mood).filter((x) => !same(x.url)), { list: target() });
        draw();
      },
      add1: async (b) => {
        const x = st.show[Number(b.dataset.n)];
        if (x.who === 'Tabletop Audio' && !st.okTta) {
          st.busy = x.url;
          draw();
          const p = await Jukebox.probe(x.url);
          if (!open() || st.busy !== x.url) return;
          st.busy = '';
          if (!p.ok && !p.slow) return ttaNo(x);
          st.okTta = p.ok;
          if (p.dur) x.dur = p.dur;
        }
        const it = st.ia && st.ia.it;
        add([it ? Object.assign({ who: it.who, lic: it.lic, page: it.page }, x) : x], { list: target() });
        draw(); // its button says "Added" now
      },
      ia: () => iaFind(1),
      iamore: () => iaFind(st.ia.page + 1),
      iaback: () => ((st.ia = null), draw()),
      iaup: () => {
        Jukebox.stopPreview();
        st.ia = st.ia.from;
        draw();
      },
      iaopen: async (b) => {
        const from = st.ia;
        st.ia = { s: 'Opening…' };
        draw();
        const it = await getJson(Tunes.iaMeta(b.dataset.v)).then(Tunes.iaTracks, () => null);
        if (!open() || !st.ia || st.ia.s !== 'Opening…') return;
        st.more = 40;
        st.ia = it && it.tracks.length ? { it, from } : from;
        if (!st.ia.it) toast('No sounds came back from there.', 'warn');
        draw();
      },
      pick: () => K.pickFile('audio/*,.mp3').then((f) => f && addFiles([f], { list: st.list, draw: () => open() && draw() }).then((d) => {
        if (d && d.length && open()) {
          st.noTta = false;
          draw();
        }
      })),
    };
    let later = 0;
    cur = Sheet.open({
      title: 'Add music',
      wide: true,
      live: ['music'],
      render: () => html`${claude ? '' : html`<div class="seg full ma-tabs">${TABS.map(([k, l]) => html`<button type="button" data-act="tab" data-v="${k}" aria-pressed="${st.tab === k}">${l}</button>`)}</div>`}${{ link: linkTab, free: freeTab, tta: ttaTab, files: filesTab }[st.tab]()}`,
      act(a, b, e, redraw) {
        draw = redraw;
        if (act[a]) act[a](b);
      },
      input(t, redraw) {
        draw = redraw;
        const keep = { maL: 'list', maN: 'name' }[t.id];
        if (keep) return (st[keep] = t.value);
        if (t.id === 'maU') {
          st.text = t.value;
          clearTimeout(later);
          later = setTimeout(() => open() && st.tab === 'link' && look(t.value), 450);
        }
        if (t.id === 'maQ' || t.id === 'maT') {
          st[t.id === 'maQ' ? 'q' : 'tq'] = t.value.slice(0, 60);
          st.ia = null;
          st.more = 40;
          clearTimeout(later);
          later = setTimeout(() => open() && draw(), 200);
        }
      },
      change(t, redraw) {
        draw = redraw;
        if (t.id === 'maF' && t.files.length) addFiles(t.files, { list: st.list, draw: () => open() && draw() });
      },
      onClose() {
        st.n++;
        clearTimeout(later);
        Jukebox.stopPreview();
        Jukebox.quiet(false);
      },
    });
    draw = cur.draw;
    cur.dropped = (files) => {
      st.tab = 'files';
      showTab();
      addFiles(files, { list: st.list, draw: () => open() && draw() });
    };
    cur.wrap.querySelector('.sheet-head').after(peek);
    if (st.tab === 'link' && text) look(text);
    else showTab();
    if (st.tab === 'link' && K.isWide()) setTimeout(() => $('#maU') && $('#maU').focus(), 60);
  }

  function trackSheet(id) {
    const m0 = S.music.get(id);
    const st = Object.assign({ name: '', url: '', loop: 0, mix: 0, list: '' }, m0);
    const keep = () => ['name', 'list', 'url'].forEach((k) => {
      const e = $('#tk-' + k);
      if (e) st[k] = e.value;
    });
    Sheet.open({
      title: 'Track',
      render() {
        const l = inList(st.list || '');
        const i = l.findIndex((x) => x.id === id);
        return html`<label class="field"><span>Name</span><input type="text" id="tk-name" maxlength="60" value="${st.name}"></label>
          ${m0.url ? html`<label class="field"><span>Link</span><input type="text" id="tk-url" inputmode="url" maxlength="600" value="${st.url}"></label>` : ''}
          <label class="field"><span>Playlist</span><input type="text" id="tk-list" maxlength="40" value="${st.list || ''}" list="tkLs" placeholder="Battle"><datalist id="tkLs">${lists().map((x) => html`<option value="${x}"></option>`)}</datalist></label>
          <div class="chips"><button type="button" class="chip" data-act="loop" aria-pressed="${!!st.loop}">Repeats</button><button type="button" class="chip" data-act="mix" aria-pressed="${!!st.mix}">Plays along with other music</button></div>
          ${l.length > 1 && i >= 0 && st.list ? html`<div class="btn-row"><span class="small muted">Place ${i + 1} of ${l.length}</span><button type="button" class="btn btn-sm" data-act="up" ${i ? '' : 'disabled'}>Earlier</button><button type="button" class="btn btn-sm" data-act="down" ${i < l.length - 1 ? '' : 'disabled'}>Later</button></div>` : ''}
          <p class="hint">${[Tunes.sourceOf(m0), m0.dur && clock(m0.dur), credit(m0), m0.ref && m0.ref.size && `${(m0.ref.size / MB).toFixed(1)} MB`].filter(Boolean).join(' · ')}${m0.page || m0.url ? html` · ${link(m0.page || m0.url, 'Open its page')}` : ''}</p>
          <div class="btn-row end"><button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete</button><button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save</button></div>`;
      },
      act(a, b, e, redraw) {
        keep();
        if (a === 'loop' || a === 'mix') {
          st[a] = st[a] ? 0 : 1;
          return redraw();
        }
        if (a === 'up' || a === 'down') {
          const l = inList(st.list || '');
          const i = l.findIndex((x) => x.id === id);
          const j = i + (a === 'up' ? -1 : 1);
          if (!l[j]) return;
          l.splice(j, 0, l.splice(i, 1)[0]);
          l.forEach((x, n) => x.o !== n && A.patch('music', x.id, { o: n }));
          return redraw();
        }
        if (a === 'del') return confirmSheet(`Delete “${m0.name}”?`, 'The track goes away for everyone.', 'Delete', () => drop(m0));
        const doc = { name: cut(st.name, 60) || 'Track', list: cut(st.list, 40), loop: st.loop ? 1 : 0, mix: st.mix ? 1 : 0 };
        if (m0.url && st.url.trim() !== m0.url) {
          const r = Tunes.read(st.url);
          if (!/^(yt|sc|file|page)$/.test(r.k)) return toast(r.why || 'That needs to be the link of one song or video.', 'warn');
          Object.assign(doc, { url: r.url, dur: 0, who: r.who || '', lic: r.lic || '', page: '', play: OFF });
        }
        A.patch('music', id, doc);
        Sheet.close(true);
      },
    });
  }

  /* ----------------------------------------------- drop and paste */
  const inSight = () => !!($('#npBox') && $('#npBox').offsetParent);
  const dragged = (e, type) => !!e.dataTransfer && [...e.dataTransfer.types].includes(type);
  document.addEventListener('dragover', (e) => (dragged(e, 'Files') || (inSight() && dragged(e, 'text/uri-list'))) && e.preventDefault());
  // sounds dropped anywhere are added; and a file that lands next to its field must not replace the whole page
  document.addEventListener('drop', (e) => {
    const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
    if (files.length) {
      e.preventDefault();
      const snd = files.filter(isSound);
      if (!snd.length || !S.dm || S.readOnly) return;
      return Sheet.cur && Sheet.cur.dropped ? Sheet.cur.dropped(snd) : addFiles(snd);
    }
    const u = e.dataTransfer && e.dataTransfer.getData('text/uri-list');
    if (!u || !inSight() || !S.dm || S.readOnly || Sheet.cur || e.target.closest('input, textarea')) return;
    e.preventDefault();
    addSheet('link', u.split('\n')[0]);
  });
  document.addEventListener('paste', (e) => {
    if (!inSight() || !S.dm || S.readOnly || Sheet.cur || e.target.closest('input, textarea, [contenteditable]')) return;
    const t = e.clipboardData && e.clipboardData.getData('text/plain');
    if (t && Tunes.addressIn(t)) addSheet('link', t);
  });

  return { panel, act, input, change, tick, play, stop, playList, stopList, arrive, sceneOptions, addSheet, addFiles, inList, playing };
})();
window.Music = Music;
