/* ===================================================================
   encounter.js — the Encounters tab, for the DM. First the fights that
   are ready, then the builder: monsters on one side, the fight on the
   other, and how hard it is always in sight. The numbers come from
   core.js; K.deployMonsters (ui.js) puts a fight on the map.
   =================================================================== */
const Encounters = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const LS = Store.LS;
  const A = Store.Act;
  const K = UI.kit;
  const { $, html, icon, Sheet, toast, confirmSheet, plural, disc, titleCase, setHTML, listOf, isWide } = K;

  const CRS = [0, 0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 30];
  // the word for each result of Core.encounter, and what it means at the table
  const SAY = {
    Empty: ['No monsters yet', 'Add some, and you see how hard the fight is.'],
    Trivial: ['Very easy', 'Hardly a fight.'],
    Easy: ['Easy', 'A warm-up. The heroes win without much trouble.'],
    Medium: ['Medium', 'A fair fight. Someone may need healing.'],
    Hard: ['Hard', 'Dangerous. A hero could go down.'],
    Deadly: ['Deadly', 'A hero could die. Leave them a way out.'],
  };
  const STEPS = ['Very easy', 'Easy', 'Medium', 'Hard', 'Deadly'];
  const SHAPES = [['', 'Surprise me'], ['one', 'One strong enemy'], ['lead', 'A leader with helpers'], ['group', 'A group'], ['many', 'A crowd']];

  // the fight on the workbench, and how this DM likes to build
  const EMPTY = { name: '', sum: '', note: '', mons: [], loaded: null, ran: 0 };
  const FIRST = Object.assign({ hpMode: 'avg', hidden: true, group: true, partyMode: 'heroes', exclude: [], count: 4, level: 3, type: '', crMin: '', crMax: '', fits: true, own: false, sort: 'up', hard: 1, kind: '', shape: '' }, EMPTY);
  let E = Object.assign({}, FIRST);
  let at = null; // where E is kept
  let view = ''; // 'list' or 'build'; '' until the first look
  let part = 'add'; // on a narrow screen: choosing monsters, or the fight
  const find = { mon: '', saved: '', limit: 60 };
  let sideTop = 0; // how far the fight is scrolled, when it stands beside the monsters
  let side = null; // and the part of the page it stands in
  let loading = '';
  let filters = false; // the rest of the filters are open

  const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.floor(Number(n) || 0)));
  const rows = (l) => listOf(l).filter((m) => m && m.i).map((m) => Object.assign({ i: m.i, n: clamp(m.n, 1, 40) }, Number(m.hp) > 0 ? { hp: clamp(m.hp, 1, 99999) } : {}));
  // The workbench stays on this device, apart for each campaign and each friend's table.
  function ready() {
    const k = 'tt.enc' + (S.p2p && S.p2p.role === 'guest' ? '@' + S.p2p.code : S.camp === 'main' ? '' : ':' + S.camp);
    if (k === at) return;
    at = k;
    E = Object.assign({}, FIRST, LS.get(k, null));
    E.mons = rows(E.mons);
    E.exclude = listOf(E.exclude);
    view = '';
  }
  const keep = () => LS.set(at, E);
  const redraw = () => K.renderPanel('encounter', true);
  const toTop = () => {
    sideTop = 0;
    if (side) side.scrollTop = 0;
    const el = $('#p-encounter');
    if (el) el.scrollTop = 0;
  };

  /* --------------------------------------------------- the numbers */
  // who the fight is rated for: the heroes who play, or a party made up here
  function party() {
    const all = [...S.chars.values()];
    if (E.partyMode === 'manual' || !all.length) return { made: true, none: !all.length, who: [], lv: Array(clamp(E.count, 1, 12)).fill(clamp(E.level, 1, 20)) };
    const who = all.filter((c) => !E.exclude.includes(c.id));
    return { who, lv: who.map((c) => clamp(c.level || 1, 1, 20)) };
  }
  function partyLine(p) {
    if (!p.lv.length) return 'Nobody plays, so it can’t be rated.';
    const [a, b] = [Math.min(...p.lv), Math.max(...p.lv)];
    const all = S.chars.size;
    return `${p.none ? 'No heroes here yet. ' : ''}For ${p.made || p.lv.length === all ? plural(p.lv.length, 'hero', 'heroes') : `${p.lv.length} of ${all} heroes`}, ${a === b ? 'level ' + a : `levels ${a} to ${b}`}.`;
  }
  const groupOf = (mons) => rows(mons).map((r) => Object.assign(r, { m: D.monstersById.get(r.i) }));
  const rate = (p, grp) => Core.encounter(p.lv, grp.filter((g) => g.m).map((g) => ({ xp: g.m.xp, count: g.n })));
  const line = (grp) => grp.map((g) => `${g.n}× ${g.m ? g.m.n : 'a monster that isn’t in the list any more'}`).join(', ');
  const many = (grp) => grp.reduce((n, g) => n + g.n, 0);
  function say(p, ev) {
    if (!p.lv.length) return ['Not rated', 'Pick who plays, and you see how hard it is.'];
    return ev.count && ev.adjusted >= ev.thresholds[3] * 2 ? ['Deadly', 'Far too much for this party.'] : SAY[ev.label];
  }
  // five steps of the same width, and a mark on the way from one to the next
  function scale(p, ev) {
    const t = ev.thresholds;
    const i = ev.level + 1;
    const from = i ? t[i - 1] : 0;
    const to = i < 4 ? t[i] : t[3] * 2;
    const far = Math.max(0.05, Math.min(0.95, (ev.adjusted - from) / Math.max(1, to - from)));
    const on = ev.count > 0 && p.lv.length > 0;
    return html`<div class="enc-scale" role="img" aria-label="${on ? 'On a scale from very easy to deadly: ' + STEPS[i] : 'A scale from very easy to deadly'}">${STEPS.map((s, k) => html`<span class="${on && k === i ? 'on' : ''}">${s}</span>`)}${on ? html`<i style="left:${((i + far) * 20).toFixed(1)}%"></i>` : ''}</div>`;
  }

  /* ------------------------------------------- the workbench's content */
  const pure = (e) => JSON.stringify([e.name || '', e.sum || '', e.note || '', rows(e.mons)]);
  const saved = () => (E.loaded && S.encs.get(E.loaded)) || null;
  // something here that would be lost
  const dirty = () => (saved() ? pure(saved()) !== pure(E) : E.mons.length > 0 || !!(E.name + E.sum + E.note).trim());
  const take = (e) => Object.assign(E, EMPTY, e ? { name: e.name || '', sum: e.sum || '', note: e.note || '', mons: rows(e.mons), loaded: e.id } : { mons: [] });
  // "Goblin and Ogre", for a fight nobody named
  const nameFor = (mons) => groupOf(mons).filter((g) => g.m).slice(0, 2).map((g) => g.m.n).join(' and ').slice(0, 50) || 'Encounter ' + (S.encs.size + 1);
  function save(asNew) {
    const old = asNew ? null : saved();
    E.name = E.name.trim().slice(0, 50) || nameFor(E.mons);
    E.loaded = A.saveEncounter(old && old.id, Object.assign({ name: E.name, sum: E.sum, note: E.note, mons: rows(E.mons) }, (old && old.played) || E.ran ? { played: Math.max((old && old.played) || 0, E.ran) } : {}));
    keep();
    toast(`Saved “${E.name}”.`);
  }
  // before something else comes onto the workbench: what about changes that aren't saved?
  function make(then) {
    const go = () => {
      then();
      keep();
      toTop();
      redraw();
    };
    if (!dirty()) return go();
    Sheet.open({
      title: E.name ? `Keep “${E.name}”?` : 'Keep the fight you were making?',
      render: () => html`<p class="prose">${line(groupOf(E.mons)) || 'It has no monsters yet'}. ${saved() ? 'You changed it, and the changes aren’t saved.' : 'It isn’t saved yet.'}</p>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-act="no">Throw ${saved() ? 'the changes' : 'it'} away</button><button type="button" class="btn btn-primary" data-act="yes">${icon('check')} Save it</button></div>`,
      act(a) {
        Sheet.close(true);
        if (a === 'yes') save();
        go();
      },
    });
  }
  function undoToast(text, was) {
    const n = document.createElement('div');
    n.className = 't-main';
    setHTML(n, html`${text} <button type="button" class="linkish">Undo</button>`);
    const t = toast('', '', { node: n, ms: 8000 });
    n.querySelector('button').addEventListener('click', () => {
      const w = JSON.parse(was);
      part = w.part;
      delete w.part;
      Object.assign(E, w);
      keep();
      if (t) t.remove();
      redraw();
    });
  }
  const snapshot = () => JSON.stringify({ part, name: E.name, sum: E.sum, note: E.note, mons: E.mons, loaded: E.loaded, ran: E.ran });

  function add(i, n) {
    ready();
    const row = E.mons.find((m) => m.i === i);
    if (row) row.n = clamp(row.n + (n || 1), 0, 40);
    else if ((n || 1) > 0) E.mons.push({ i, n: 1 });
    E.mons = E.mons.filter((m) => m.n > 0);
    keep();
  }
  // from a stat block that's open somewhere else
  function addOne(m) {
    add(m.i);
    const p = party();
    toast(`${m.n} added.${p.lv.length ? ` The fight is now ${say(p, rate(p, groupOf(E.mons)))[0].toLowerCase()}.` : ''}`);
    K.schedule('encounter');
  }

  /* -------------------------------------------------------- the pages */
  const face = (m, cls) => disc(m ? m.n : '?', '#d9483a', m && Store.monPic(m), 'monster ' + (cls || 'sm'));
  const faces = (grp) => html`<span class="enc-faces">${grp.slice(0, 5).map((g) => face(g.m))}${grp.length > 5 ? html`<small>+${grp.length - 5}</small>` : ''}</span>`;
  const stepper = (i, n, name) => html`<div class="stepper"><button type="button" data-act="cnt" data-i="${i}" data-d="-1" aria-label="${n > 1 ? 'One fewer' : 'Take it out'}: ${name}">−</button><span class="val num">${n}</span><button type="button" data-act="cnt" data-i="${i}" data-d="1" aria-label="One more: ${name}">+</button></div>`;
  const partyRow = (p) => html`<p class="hint enc-party">${partyLine(p)} <button type="button" class="linkish" data-act="party">Change</button></p>`;
  const day = (t) => {
    const d = new Date(t);
    return new Date().toDateString() === d.toDateString() ? 'today' : 'on ' + d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  };

  function render() {
    if (!S.dm) return html`<div class="empty"><h3>Encounters are for the DM</h3><p class="hint">The DM of this campaign builds the fights. A DM can make you one too, on the campaign’s page.</p></div>`;
    ready();
    if (!D.monstersById) {
      if (!loading) {
        loading = 'on';
        Store.loadData('monsters').then(() => {
          loading = '';
          K.schedule('encounter');
        }, () => {
          loading = 'no';
          redraw();
        });
      }
      return html`<div class="panel-head"><h2>Encounters</h2></div>${loading === 'no' ? html`<div class="empty"><h3>The monsters didn’t load</h3><p class="hint">Check your connection.</p><button type="button" class="btn" data-act="reload">Try again</button></div>` : html`<div class="empty"><h3>Gathering the bestiary…</h3><p class="hint">Loading 334 monsters.</p></div>`}`;
    }
    if (!view) view = S.encs.size ? 'list' : 'build';
    return view === 'list' ? listHtml() : buildHtml();
  }
  const building = () => !!(S.dm && D.monstersById && view === 'build');

  // 1. what's ready
  function listHtml() {
    const p = party();
    const q = find.saved.trim().toLowerCase();
    const all = [...S.encs.values()];
    const text = (e) => [e.name, e.sum, line(groupOf(e.mons))].join(' ').toLowerCase();
    const list = all.filter((e) => !q || text(e).includes(q));
    const next = list.filter((e) => !e.played).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const past = list.filter((e) => e.played).sort((a, b) => b.played - a.played);
    const lost = dirty() && !saved();
    const card = (e) => {
      const grp = groupOf(e.mons);
      const ev = rate(p, grp);
      const open = E.loaded === e.id && dirty();
      return html`<article class="card enc-card"><button type="button" class="enc-open" data-act="open" data-id="${e.id}">${grp.length ? faces(grp) : ''}<span class="title">${e.name || 'Without a name'}</span>${e.sum ? html`<span>${e.sum}</span>` : ''}<span class="sub">${line(grp) || 'No monsters yet'}</span>${open ? html`<span class="sub diff-Hard">You changed it, and the changes aren’t saved.</span>` : ''}${e.played ? html`<span class="sub">Played ${day(e.played)}</span>` : ''}</button>
        ${p.lv.length && ev.count ? html`<span class="enc-tag diff-${ev.label}">${say(p, ev)[0]}</span>` : ''}
        <div class="btn-row">${ev.count ? html`<button type="button" class="btn btn-sm" data-act="start" data-id="${e.id}">${icon('swords')} Start</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="open" data-id="${e.id}">${icon('edit')} Change</button><span class="grow"></span>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="dup" data-id="${e.id}" aria-label="Copy ${e.name}">${icon('copy')}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="del" data-id="${e.id}" aria-label="Delete ${e.name}">${icon('trash')}</button></div></article>`;
    };
    return html`<div class="panel-head"><h2>Encounters</h2><button type="button" class="btn btn-primary" data-act="new">${icon('plus')} New encounter</button></div>
      ${lost ? html`<article class="card enc-card lost"><button type="button" class="enc-open" data-act="resume">${E.mons.length ? faces(groupOf(E.mons)) : ''}<span class="title">${E.name || 'The fight you were making'}</span><span class="sub">${line(groupOf(E.mons)) || 'No monsters yet'}</span><span class="sub diff-Hard">Not saved yet${E.ran ? `, played ${day(E.ran)}` : ''}</span></button>
        <div class="btn-row"><button type="button" class="btn btn-sm btn-primary" data-act="resume">Go on</button><button type="button" class="btn btn-sm" data-act="save-lost">${icon('check')} Save it</button><button type="button" class="btn btn-ghost btn-sm" data-act="drop">Throw it away</button></div></article>` : ''}
      ${all.length ? partyRow(p) : html`<div class="empty"><h3>No saved encounters</h3><p class="hint">Prepare a fight before the game, save it, and start it when the party gets there.</p></div>`}
      ${all.length > 5 ? html`<input type="search" id="encSQ" value="${find.saved}" placeholder="Search your encounters" aria-label="Search your encounters" autocomplete="off">` : ''}
      ${next.map(card)}
      ${past.length ? html`<h3 class="enc-past">Played</h3>${past.map(card)}` : ''}
      ${q && !list.length ? html`<p class="hint">Nothing with “${find.saved.trim()}” in it.</p>` : ''}`;
  }

  // 2. the builder
  function buildHtml() {
    const p = party();
    const grp = groupOf(E.mons);
    const ev = rate(p, grp);
    const [word, means] = say(p, ev);
    const n = many(grp);
    return html`<div class="enc-head">${S.encs.size > 0 || dirty() ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="list">${icon('back')} All encounters</button>` : html`<h2>New encounter</h2>`}<button type="button" class="btn btn-sm" data-act="fill">${icon('dice')} Fill it for me</button></div>
      <div class="enc-cols" data-part="${part}">
        <div class="enc-side">
          <input type="text" id="encName" class="enc-name" value="${E.name}" maxlength="50" placeholder="Name this fight" aria-label="Name of this fight" autocomplete="off">
          <div class="enc-stick"><div class="enc-now"><b class="diff-label diff-${p.lv.length ? ev.label : 'Empty'}">${word}</b><span>${means}</span></div>${scale(p, ev)}
            <div class="seg enc-parts"><button type="button" data-act="part" data-v="add" aria-pressed="${part === 'add'}">Add monsters</button><button type="button" data-act="part" data-v="fight" aria-pressed="${part === 'fight'}">The fight${n ? ` · ${n}` : ''}</button></div></div>
          ${partyRow(p)}
          <section class="enc-fight" aria-label="The fight">${fightHtml(p, grp, ev, n)}</section>
        </div>
        <section class="enc-add" aria-label="Add monsters">${addHtml(p, grp)}</section>
      </div>`;
  }
  function fightHtml(p, grp, ev, n) {
    if (!grp.length) {
      return html`<div class="empty"><h3>Who do the heroes meet?</h3><p class="hint">Tap + next to a monster to put it in the fight. Or tap “Fill it for me”.</p></div>`;
    }
    const s = saved();
    const each = (g) => (g.hp ? `${g.hp} HP, yours` : `${g.m.hp} HP`);
    const how = [E.hidden ? 'hidden' : 'in sight', E.hpMode === 'roll' ? 'rolled HP' : 'average HP'].join(', ');
    return html`<div class="list">${grp.map((g) => (g.m ? html`<div class="row enc-mon">${face(g.m)}<button type="button" class="main" data-act="sb" data-i="${g.i}"><span class="title">${g.m.n}</span><span class="sub">AC ${g.m.ac} · ${each(g)}</span></button>${stepper(g.i, g.n, g.m.n)}</div>`
      : html`<div class="row enc-mon">${face(null)}<span class="main"><span class="title">Not in the list any more</span><span class="sub">Its homebrew entry was deleted.</span></span><button type="button" class="btn btn-sm" data-act="cnt" data-i="${g.i}" data-d="-40">Take it out</button></div>`))}</div>
      ${ev.count ? html`<p class="hint">${plural(n, 'monster')}, ${ev.xp.toLocaleString()} XP together${p.lv.length ? `. Each hero earns ${ev.perPlayer.toLocaleString()} XP` : ''}.</p>
      <button type="button" class="btn btn-primary btn-lg" data-act="deploy-init">${icon('swords')} Start the fight</button>
      <p class="hint">${E.ran ? `You put it on the map ${day(E.ran)}. Starting it again adds the monsters once more.` : 'Puts the monsters on the map and rolls their initiative.'}</p>` : ''}
      <div class="btn-row">${s && !dirty() ? html`<span class="btn btn-ghost enc-ok">${icon('check')} Saved</span>` : html`<button type="button" class="btn" data-act="save-enc">${icon('check')} ${s ? 'Save changes' : 'Save for later'}</button>`}${ev.count ? html`<button type="button" class="btn" data-act="deploy">${icon('target')} Put on the map</button>` : ''}</div>
      <details class="fold" data-fold="enc-how"><summary>How they start <span class="small muted">${how}</span></summary><div class="fold-in">
        <label class="check"><input type="checkbox" data-opt="hidden" ${E.hidden ? 'checked' : ''}><span>Hidden from the players until you show them</span></label>
        <label class="check"><input type="checkbox" data-opt="group" ${E.group ? 'checked' : ''}><span>Monsters of one kind share their initiative</span></label>
        <div class="field"><span>Hit points</span><div class="seg"><button type="button" data-act="hp" data-v="avg" aria-pressed="${E.hpMode !== 'roll'}">Average</button><button type="button" data-act="hp" data-v="roll" aria-pressed="${E.hpMode === 'roll'}">Rolled</button></div></div>
        <p class="hint">Or give them your own, for each one of a kind:</p>
        ${grp.filter((g) => g.m).map((g) => html`<label class="enc-hp"><span>${g.m.n}</span><input type="number" class="hp-own" data-ehp="${g.i}" id="ehp-${g.i}" min="1" max="99999" inputmode="numeric" value="${g.hp || ''}" placeholder="${g.m.hp}"></label>`)}</div></details>
      <details class="fold" data-fold="enc-note"><summary>Story and notes ${E.sum || E.note ? html`<span class="small muted">written</span>` : ''}</summary><div class="fold-in">
        <label class="field"><span>In one line</span><input type="text" id="encSum" value="${E.sum}" maxlength="160" placeholder="They wait by the old bridge"></label>
        <label class="field"><span>Your notes: place, tactics, treasure</span><textarea id="encNote" rows="5" maxlength="8000">${E.note}</textarea></label></div></details>
      ${ev.count && p.lv.length ? html`<details class="fold" data-fold="enc-math"><summary>How this is worked out</summary><div class="fold-in"><p class="hint">The monsters are worth ${ev.xp.toLocaleString()} XP. ${ev.mult === 1 ? 'It counts as it is' : `For ${plural(n, 'monster')} against ${plural(p.lv.length, 'hero', 'heroes')} that counts ×${ev.mult}`}: ${ev.adjusted.toLocaleString()} XP.</p>
        <p class="hint">For this party a fight is easy from ${ev.thresholds[0].toLocaleString()} XP, medium from ${ev.thresholds[1].toLocaleString()}, hard from ${ev.thresholds[2].toLocaleString()} and deadly from ${ev.thresholds[3].toLocaleString()}.</p></div></details>` : ''}
      <div class="btn-row">${s && dirty() ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="save-new">Save as a new one</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="clear">Take all monsters out</button></div>`;
  }
  function pool(p) {
    const q = find.mon.trim().toLowerCase();
    const lo = E.crMin === '' ? -1 : Number(E.crMin);
    const hi = E.crMax === '' ? 99 : Number(E.crMax);
    // who types a name wants that monster, whether it suits the party or not
    const fits = E.fits && !q && p.lv.length;
    const list = D.monsters.filter((m) => (!q || (m.n + ' ' + (m.sub || '') + ' ' + m.type).toLowerCase().includes(q)) && (!E.type || m.type === E.type) && m.cr >= lo && m.cr <= hi && (!E.own || m.hb) && (!fits || Core.fitsParty(p.lv, m.xp)));
    const first = (m) => (q && m.n.toLowerCase().startsWith(q) ? 0 : q && m.n.toLowerCase().includes(q) ? 1 : 2);
    return list.sort((a, b) => first(a) - first(b) || (E.sort === 'az' ? 0 : E.sort === 'down' ? b.cr - a.cr : a.cr - b.cr) || a.n.localeCompare(b.n));
  }
  const kinds = () => [...new Set(D.monsters.map((m) => m.type))].sort((a, b) => a.localeCompare(b));
  const kindName = (t) => titleCase(t).replace(/ Of /, ' of ');
  function addHtml(p, grp) {
    const list = pool(p);
    const q = find.mon.trim();
    const heads = !q && E.sort !== 'az';
    const more = (E.crMin !== '') + (E.crMax !== '') + (E.sort !== 'up') + !!E.own;
    const base = grp.filter((g) => g.m).map((g) => ({ xp: g.m.xp, count: g.n }));
    const crOpt = (v, cur) => html`<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${v === '' ? 'Any' : Core.crLabel(v)}</option>`;
    let last = null;
    const row = (m) => {
      const have = E.mons.find((r) => r.i === m.i);
      const then = p.lv.length && !have ? Core.encounter(p.lv, base.concat({ xp: m.xp, count: 1 })).label : '';
      const head = heads && m.cr !== last;
      last = m.cr;
      return html`${head ? html`<h4 class="enc-cr">CR ${Core.crLabel(m.cr)} <span>${m.xp.toLocaleString()} XP each</span></h4>` : ''}<div class="row enc-mon">${face(m)}<button type="button" class="main" data-act="sb" data-i="${m.i}"><span class="title">${m.n}</span><span class="sub">${heads ? '' : `CR ${Core.crLabel(m.cr)} · `}AC ${m.ac} · ${m.hp} HP</span></button>${then ? html`<span class="enc-then diff-${then}">${SAY[then][0]}</span>` : ''}${have ? stepper(m.i, have.n, m.n) : html`<button type="button" class="btn btn-icon enc-plus" data-act="add" data-i="${m.i}" aria-label="Add ${m.n}">${icon('plus')}</button>`}</div>`;
    };
    return html`<input type="search" id="monQ" value="${find.mon}" placeholder="Search ${D.monsters.length} monsters" aria-label="Search monsters" autocomplete="off">
      <div class="enc-filter"><select id="monType" aria-label="Kind of monster"><option value="">All kinds</option>${kinds().map((t) => html`<option value="${t}" ${E.type === t ? 'selected' : ''}>${kindName(t)}</option>`)}</select>
        <button type="button" class="chip" data-act="fits" aria-pressed="${E.fits}" ${p.lv.length ? '' : 'disabled'}>Fits the party</button>
        <button type="button" class="btn btn-icon" data-act="filters" aria-expanded="${filters}" aria-label="More filters${more ? `, ${more} in use` : ''}" title="More filters">${icon('filter')}${more ? html`<b class="enc-dot">${more}</b>` : ''}</button></div>
      ${filters ? html`<div class="card">
        <div class="grid3"><label class="field"><span>CR from</span><select id="crMin">${['', ...CRS].map((v) => crOpt(v, E.crMin))}</select></label><label class="field"><span>CR to</span><select id="crMax">${['', ...CRS].map((v) => crOpt(v, E.crMax))}</select></label>
          <label class="field"><span>Order</span><select id="monSort"><option value="up">Weak first</option><option value="down" ${E.sort === 'down' ? 'selected' : ''}>Strong first</option><option value="az" ${E.sort === 'az' ? 'selected' : ''}>By name</option></select></label></div>
        <label class="check"><input type="checkbox" data-opt="own" ${E.own ? 'checked' : ''}><span>Only homebrew monsters</span></label></div>` : ''}
      ${list.length ? html`<div class="enc-cap"><span>${plural(list.length, 'monster')}</span>${p.lv.length ? html`<span>${grp.length ? 'One more makes it' : 'One makes it'}</span>` : ''}</div><div class="list">${list.slice(0, find.limit).map(row)}</div>`
        : html`<div class="empty"><h3>No monster like that</h3><button type="button" class="btn" data-act="all">Look at all monsters</button></div>`}
      ${list.length > find.limit ? html`<button type="button" class="btn btn-ghost" data-act="more-mons">Show ${Math.min(60, list.length - find.limit)} more</button>` : ''}
      <details class="fold" data-fold="enc-own"><summary>Somebody who isn’t in the list</summary><div class="fold-in"><p class="hint">A quick token with a name and hit points. For a monster with attacks, make one in Homebrew.</p>
        <div class="grid2"><label class="field"><span>Name</span><input type="text" id="ctName" maxlength="40" placeholder="Captain Vex"></label><label class="field"><span>Size</span><select id="ctSize"><option value="1">Small/Medium</option><option value="2">Large</option><option value="3">Huge</option><option value="4">Gargantuan</option><option value="0.5">Tiny</option></select></label></div>
        <div class="grid2"><label class="field"><span>Hit points</span><input type="number" id="ctHp" min="0" max="9999" inputmode="numeric" placeholder="22"></label><label class="field"><span>AC</span><input type="number" id="ctAc" min="0" max="40" inputmode="numeric" placeholder="14"></label></div>
        <div class="btn-row end"><button type="button" class="btn" data-act="custom-token">${icon('target')} Put on the map</button></div></div></details>`;
  }

  /* --------------------------------------------------------- the sheets */
  function partySheet() {
    const step = (k, name, n) => html`<div class="field"><span>${name}</span><div class="stepper"><button type="button" data-act="step" data-k="${k}" data-d="-1" aria-label="${name}: one fewer">−</button><span class="val num">${n}</span><button type="button" data-act="step" data-k="${k}" data-d="1" aria-label="${name}: one more">+</button></div></div>`;
    Sheet.open({
      title: 'Who is the fight for?',
      live: ['chars'],
      render() {
        const all = [...S.chars.values()];
        const p = party();
        return html`<p class="hint">This changes how hard fights are rated, nothing else.</p>
          ${all.length ? html`<div class="seg"><button type="button" data-act="mode" data-v="heroes" aria-pressed="${!p.made}">Our heroes</button><button type="button" data-act="mode" data-v="manual" aria-pressed="${!!p.made}">Another party</button></div>` : ''}
          ${p.made ? html`<div class="grid2">${step('count', 'Heroes', p.lv.length)}${step('level', 'Level', p.lv[0])}</div>` : html`<p class="hint">Tick everyone who plays.</p><div class="list">${all.map((c) => html`<label class="row tap enc-who"><input type="checkbox" data-who="${c.id}" ${E.exclude.includes(c.id) ? '' : 'checked'}>${disc(c.name, c.color, c.portrait, 'sm')}<span class="main"><span class="title">${c.name || 'Without a name'}</span><span class="sub">Level ${clamp(c.level || 1, 1, 20)}</span></span></label>`)}</div>`}
          <div class="btn-row end"><button type="button" class="btn btn-primary" data-close>Done</button></div>`;
      },
      act(a, b, e, draw) {
        if (a === 'mode') E.partyMode = b.dataset.v;
        else if (a === 'step') E[b.dataset.k] = clamp(clamp(E[b.dataset.k], 1, 20) + Number(b.dataset.d), 1, b.dataset.k === 'count' ? 12 : 20);
        else return;
        keep();
        draw();
        redraw();
      },
      change(t, draw) {
        if (!t.dataset.who) return;
        E.exclude = E.exclude.filter((x) => x !== t.dataset.who).concat(t.checked ? [] : [t.dataset.who]);
        keep();
        draw();
        redraw();
      },
    });
  }

  function fillSheet() {
    const p = party();
    if (!p.lv.length) {
      toast('First pick who plays.', 'warn');
      return partySheet();
    }
    let got = null;
    const roll = () => {
      const was = JSON.stringify(got);
      // not the same one twice in a row, if there's another
      for (let i = 0; i < 6 && (!i || JSON.stringify(got) === was); i++) got = Core.fillEncounter(p.lv, D.monsters.filter((m) => !E.kind || m.type === E.kind), E.hard, E.shape);
    };
    roll();
    Sheet.open({
      title: 'Fill it for me',
      render() {
        const grp = got && groupOf(got);
        const ev = grp && rate(p, grp);
        return html`<p class="hint">${partyLine(p)}</p>
          <div class="field"><span>How hard?</span><div class="seg enc-hard">${STEPS.slice(1).map((s, i) => html`<button type="button" data-act="hard" data-v="${i}" aria-pressed="${E.hard === i}">${s}</button>`)}</div></div>
          <div class="grid2"><label class="field"><span>What kind?</span><select id="fillKind"><option value="">Any kind</option>${kinds().map((t) => html`<option value="${t}" ${E.kind === t ? 'selected' : ''}>${kindName(t)}</option>`)}</select></label>
            <label class="field"><span>How many?</span><select id="fillShape">${SHAPES.map(([k, n]) => html`<option value="${k}" ${E.shape === k ? 'selected' : ''}>${n}</option>`)}</select></label></div>
          ${grp ? html`<div class="card"><div class="enc-now"><b class="diff-label diff-${ev.label}">${SAY[ev.label][0]}</b><span>${SAY[ev.label][1]}</span></div><div class="list">${grp.map((g) => html`<div class="row enc-mon">${face(g.m)}<span class="main"><span class="title">${g.n}× ${g.m.n}</span><span class="sub">CR ${Core.crLabel(g.m.cr)} · AC ${g.m.ac} · ${g.m.hp} HP</span></span></div>`)}</div></div>`
            : html`<div class="empty"><h3>Nothing fits</h3><p class="hint">No fight like that is right for this party. Try another kind, or another number.</p></div>`}
          <div class="btn-row end"><button type="button" class="btn" data-act="again">${icon('dice')} Another one</button>${grp ? html`<button type="button" class="btn btn-primary" data-act="use">${icon('check')} Use this</button>` : ''}</div>
          ${grp && E.mons.length ? html`<p class="hint">It takes the place of the monsters you have now.</p>` : ''}`;
      },
      act(a, b, e, draw) {
        if (a === 'use') {
          const was = snapshot();
          const had = E.mons.length;
          E.mons = rows(got);
          E.ran = 0;
          part = 'fight';
          keep();
          Sheet.close(true);
          if (had) undoToast('Your monsters were replaced.', was);
          return redraw();
        }
        if (a === 'hard') E.hard = Number(b.dataset.v);
        else if (a !== 'again') return;
        keep();
        roll();
        draw();
      },
      change(t, draw) {
        if (t.id === 'fillKind') E.kind = t.value;
        else if (t.id === 'fillShape') E.shape = t.value;
        else return;
        keep();
        roll();
        draw();
      },
    });
  }

  // from the list: say what will happen before monsters land on the map
  function startSheet(e) {
    const grp = groupOf(e.mons).filter((g) => g.m);
    Sheet.open({
      title: `Start “${e.name || 'encounter'}”?`,
      live: ['scenes', 'game'],
      render: () => html`${faces(grp)}<p class="prose">${line(grp)} on the map “${(Store.activeScene() || {}).name || 'Blank grid'}”.</p>
        <label class="check"><input type="checkbox" data-opt="hidden" ${E.hidden ? 'checked' : ''}><span>Hidden from the players until you show them</span></label>
        <div class="btn-row"><button type="button" class="btn btn-primary btn-lg" data-act="go">${icon('swords')} Start the fight</button><button type="button" class="btn" data-act="put">${icon('target')} Put on the map</button></div>
        <p class="hint">Starting also rolls initiative for the monsters.</p>`,
      act(a) {
        Sheet.close(true);
        putOnMap(e.mons, a === 'go', e.id);
      },
      change(t) {
        if (t.dataset.opt === 'hidden') E.hidden = t.checked;
        keep();
      },
    });
  }
  function putOnMap(mons, init, id) {
    K.deployMonsters(rows(mons), { hidden: E.hidden, hpMode: E.hpMode, rollInit: init, group: E.group });
    if (id && S.encs.has(id)) A.patch('encounters', id, { played: Date.now() });
    // next time the list comes first; what isn't saved waits there. Another fight on the workbench isn't touched
    if (E.loaded === (id || null)) {
      if (dirty()) E.ran = Date.now();
      else take(null);
    }
    keep();
    view = '';
    // on a wide screen the turn order stands beside the map
    K.show(init && isWide() ? 'combat' : 'table');
  }

  /* ---------------------------------------------------------- the taps */
  function act(a, b) {
    ready();
    const e = b.dataset.id && S.encs.get(b.dataset.id);
    switch (a) {
      case 'reload':
        loading = '';
        return redraw();
      case 'list':
        if (!dirty()) take(null); // a saved one goes back on the shelf
        view = 'list';
        keep();
        toTop();
        return redraw();
      case 'new':
        return make(() => {
          take(null);
          view = 'build';
          part = 'add';
          find.mon = '';
          find.limit = 60;
        });
      case 'open':
        if (!e) return;
        if (E.loaded === e.id && dirty()) return act('resume', b); // with its changes
        return make(() => {
          take(e);
          view = 'build';
          part = 'fight';
        });
      case 'resume':
        view = 'build';
        part = E.mons.length ? 'fight' : 'add';
        toTop();
        return redraw();
      case 'save-lost':
        save();
        take(null);
        break;
      case 'drop': {
        const was = snapshot();
        take(null);
        undoToast('Thrown away.', was);
        break;
      }
      case 'start':
        if (!e) return;
        return E.loaded === e.id && dirty() ? act('resume', b) : startSheet(e);
      case 'dup': {
        if (!e) return;
        const d = Object.assign({}, e, { name: String((e.name || 'Encounter') + ' (copy)').slice(0, 50) });
        delete d.id;
        delete d.played;
        A.saveEncounter(null, d);
        toast('Copied.');
        return;
      }
      case 'del':
        if (!e) return;
        return confirmSheet(`Delete “${e.name || 'encounter'}”?`, 'The saved encounter goes away for good. Monsters already on the map stay.', 'Delete', () => {
          if (E.loaded === e.id) take(null);
          keep();
          A.deleteEncounter(e.id);
          redraw();
        });
      case 'party':
        return partySheet();
      case 'fill':
        return fillSheet();
      case 'part':
        part = b.dataset.v;
        return redraw();
      case 'filters':
        filters = !filters;
        break;
      case 'fits':
        E.fits = !E.fits;
        find.limit = 60;
        break;
      case 'all':
        Object.assign(E, { type: '', crMin: '', crMax: '', own: false, fits: false });
        find.mon = '';
        find.limit = 60;
        break;
      case 'more-mons':
        find.limit += 60;
        break;
      case 'add':
        add(b.dataset.i);
        break;
      case 'cnt':
        add(b.dataset.i, Number(b.dataset.d));
        break;
      case 'sb':
        return K.openStatBlock(b.dataset.i);
      case 'hp':
        E.hpMode = b.dataset.v;
        break;
      case 'clear': {
        const was = snapshot();
        E.mons = [];
        E.ran = 0;
        part = 'add';
        undoToast('All monsters are out.', was);
        break;
      }
      case 'save-enc':
      case 'save-new':
        save(a === 'save-new');
        break;
      case 'deploy':
      case 'deploy-init':
        return putOnMap(E.mons, a === 'deploy-init', E.loaded);
      case 'custom-token':
        return customToken();
      default:
        return;
    }
    keep();
    redraw();
  }
  function customToken() {
    const num = (id) => Math.max(0, Math.floor(Number($(id).value) || 0));
    const name = ($('#ctName').value || '').trim().slice(0, 40) || 'Token';
    const size = Number($('#ctSize').value) || 1;
    const hp = num('#ctHp');
    const ac = num('#ctAc');
    A.ensureScene().then((sid) => {
      const spot = Board.freeSpot(size);
      const id = A.addToken({ scene: sid, kind: 'npc', name, size, c: spot.c, r: spot.r, hp: hp || null, max: hp || null, ac: ac || null, color: '#c9b48a', conds: [], hidden: 0, owner: S.me.pk, ts: Date.now() });
      K.show('table');
      setTimeout(() => Board.focusToken(id), 60);
    });
  }
  function input(t) {
    ready();
    if (t.id === 'monQ' || t.id === 'encSQ') {
      if (t.id === 'monQ') {
        find.mon = t.value;
        find.limit = 60;
      } else find.saved = t.value;
      return K.refreshPick('encounter');
    }
    const own = { encName: ['name', 50], encSum: ['sum', 160], encNote: ['note', 8000] }[t.id];
    if (!own) return;
    E[own[0]] = t.value.slice(0, own[1]);
    keep();
  }
  function change(t) {
    ready();
    const own = { crMin: 'crMin', crMax: 'crMax', monType: 'type', monSort: 'sort' }[t.id];
    if (t.dataset.ehp) {
      const row = E.mons.find((m) => m.i === t.dataset.ehp);
      if (row) {
        if (Number(t.value) > 0) row.hp = clamp(t.value, 1, 99999);
        else delete row.hp;
      }
    } else if (own) {
      E[own] = t.value;
      find.limit = 60;
    } else if (t.dataset.opt) E[t.dataset.opt] = t.checked;
    else return;
    keep();
    redraw();
  }
  // when this part of the panel is new, the fight is back at its top: it scrolls by itself
  function after() {
    const x = $('#p-encounter .enc-side');
    if (!x || x === side) return;
    side = x;
    x.scrollTop = sideTop;
    x.addEventListener('scroll', () => (sideTop = x.scrollTop), { passive: true });
  }

  return {
    render, act, input, change, after, building, addOne,
    how: () => {
      ready();
      return { hidden: E.hidden, hpMode: E.hpMode };
    },
  };
})();
