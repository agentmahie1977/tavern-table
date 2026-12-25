/* ===================================================================
   camps.js — the Campaigns section: pages of its own over the table.
   First the list ("My campaigns"), then a page for each campaign: what
   it's about, its heroes and players, the next game, notes and the
   invite link. The page is always about the open campaign; another one
   is opened first (which reloads the app), then its page shows.
   =================================================================== */
const Camps = (() => {
  'use strict';
  const S = Store.S;
  const LS = Store.LS;
  const A = Store.Act;
  const K = UI.kit;
  const { $, html, icon, md, Sheet, toast, confirmSheet, plural, disc, hpBar, safeImg, safeColor, setHTML, listOf } = K;
  const LAND = 'tt.campPage'; // "show its page once it's open"
  const DAY = 864e5;

  let el = null;
  let on = false; // the section is open
  let view = 'list'; // or 'page': the open campaign
  let list = null; // every campaign here
  let sums = {}; // who plays in the others, their dates, when they last played
  let failed = false;
  let off = () => {};
  let left = false; // just left this campaign: don't put it back in the person's list

  /* --------------------------------------------------------- pictures */
  const EMBLEMS = ['dragon', 'wizard', 'knight', 'skeleton', 'treant', 'ghost', 'griffon', 'kraken', 'crown', 'giant', 'raven', 'angel'];
  const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  // a campaign without a picture gets one from its name, or simply one that stays the same
  function picOf(c) {
    if (c.pic) return c.pic;
    const own = Pics.forName(c.name);
    const h = hash(c.id + c.name);
    return own || 'pic:' + EMBLEMS[h % EMBLEMS.length] + '.' + Pics.COLORS[(h >>> 5) % Pics.COLORS.length];
  }
  function cover(c, cls) {
    const p = picOf(c);
    const im = safeImg(p);
    const photo = /^data:/.test(p);
    return html`<span class="camp-pic ${cls || ''} ${photo ? 'photo' : ''}" style="--c:${safeColor(Pics.tint(p)) || '#4b5157'}" aria-hidden="true">${im ? html`<img alt="" src="${im}">` : ''}</span>`;
  }
  // the photo someone chose, cut to the shape of the cover and small enough to be sent to everyone
  async function makeCover(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = () => rej(new Error('That file isn’t an image this browser can open.'));
        img.src = url;
      });
      for (const [w, q] of [[720, 0.78], [640, 0.68], [520, 0.62], [400, 0.55], [300, 0.5]]) {
        const h = Math.round(w * 0.42);
        const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d');
        g.fillStyle = '#2c2e31'; // behind see-through pictures
        g.fillRect(0, 0, w, h);
        g.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        const out = cv.toDataURL('image/jpeg', q);
        if (out.length < 58000) return out;
      }
      throw new Error('That picture couldn’t be made small enough. Try another one.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* ------------------------------------------------------------ words */
  const days = (t) => Math.round((new Date(Date.now()).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY);
  function ago(t) {
    const n = days(t);
    return n < 1 ? 'today' : n < 2 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : n < 365 ? `${Math.round(n / 30)} months ago` : n < 730 ? 'a year ago' : `${Math.floor(n / 365)} years ago`;
  }
  const nextOf = (sum) => Math.min(...listOf(sum && sum.dates).map((d) => Core.nextGame(d, Date.now())).filter(Boolean), Infinity);
  const acct = () => (S.me.acct && S.accounts.get(S.me.acct)) || null;
  const guest = () => !!(S.p2p && S.p2p.role === 'guest');
  const hosting = () => !!(S.p2p && S.p2p.role === 'host');
  const alone = () => S.mode === 'local' && !S.p2p;
  // others are at this table right now, through this browser
  const friendsOn = () => hosting() && S.peers.some((p) => !p.isMe && p.kind === 'viewer');
  const mayStart = () => !S.readOnly && !S.cold && S.canWrite !== false && !guest();
  const runs = (c) => (c.id === S.camp ? S.dm : c.dm.length ? c.dm.includes(S.me.pk) : Store.tableDm());
  const owner = () => (S.accountsMode ? !!S.me.isOwner : false);
  const mayRun = () => S.dm && !S.readOnly;
  const nameOf = (id) => (S.accounts.get(id) || {}).name || (Chat.people().get(id) || '');
  function dmNames(c) {
    const ids = c.dm.length ? c.dm : S.accountsMode ? [...S.accounts.entries()].filter(([, a]) => a.dm).map(([id]) => id) : [];
    return ids.map((id) => (id === S.me.pk ? 'you' : nameOf(id))).filter(Boolean);
  }
  const names = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);

  /* ------------------------------------------------- the list's content */
  let asking = 0;
  async function load() {
    const n = ++asking;
    try {
      const l = await Store.campaigns();
      if (n !== asking) return;
      list = l;
      draw();
      const s = await Store.campaignSums();
      if (n !== asking) return;
      sums = s;
      failed = false;
    } catch (e) {
      if (n !== asking) return;
      failed = true;
    }
    draw();
  }
  let loadT = 0;
  const loadSoon = () => {
    clearTimeout(loadT);
    loadT = setTimeout(() => on && load(), 500);
  };
  const sumFor = (id) => (id === S.camp ? Store.campaignSumHere() : sums[id]);
  // is it one of this person's own campaigns, or just one that is here too?
  function mine(c, all) {
    const a = acct();
    if (!a || alone() || hosting() || all.length < 2) return true;
    const p = (a.playing || {})[c.id];
    if (p === null) return runs(c);
    return p !== undefined || runs(c) || (c.id === S.camp && !left && view === 'page') || listOf((sumFor(c.id) || {}).heroes).some((h) => h.owner === S.me.pk);
  }

  function faces(heroes) {
    const l = heroes.slice().sort((a, b) => (b.owner === S.me.pk) - (a.owner === S.me.pk));
    return html`<span class="camp-faces">${l.slice(0, 6).map((h) => html`<span title="${h.name || 'Hero'}">${disc(h.name, h.color, h.portrait, 'sm')}</span>`)}${l.length > 6 ? html`<span class="disc sm more">+${l.length - 6}</span>` : ''}</span>`;
  }
  // o: { id (what the buttons carry), role, sum, dm, when: [lines], acts }
  function card(c, o) {
    const sum = o.sum;
    const heroes = listOf(sum && sum.heroes);
    const own = heroes.filter((h) => h.owner === S.me.pk && h.name).map((h) => h.name);
    const next = nextOf(sum);
    return html`<article class="camp-card ${o.open ? 'open' : ''}">
      <button type="button" class="camp-top" data-act="${o.tap || 'page'}" data-id="${o.id || c.id}">${cover(c)}<span class="camp-name">${c.name}</span>${o.role || o.open ? html`<span class="camp-badges">${o.role ? html`<span class="badge ${o.role === 'DM' ? 'brass' : ''}">${o.role}</span>` : ''}${o.open ? html`<span class="badge green">Open now</span>` : ''}</span>` : ''}</button>
      <div class="camp-in">
        ${c.desc ? html`<p class="camp-desc">${c.desc.replace(/\s+/g, ' ')}</p>` : ''}
        <ul class="camp-facts">
          ${o.dm ? html`<li>${icon('crown')}<span>DM: ${o.dm}</span></li>` : ''}
          ${sum ? html`<li>${icon('helm')}${heroes.length ? html`${faces(heroes)}<span>${own.length && o.role !== 'DM' ? 'You play ' + names(own.slice(0, 2)) : plural(heroes.length, 'hero', 'heroes')}</span>` : html`<span>No heroes yet</span>`}</li>` : o.hero ? html`<li>${icon('helm')}<span>You play ${o.hero}</span></li>` : ''}
          ${isFinite(next) ? html`<li class="soon">${icon('calendar')}<span>${Dates.longDay(next)}, ${Dates.clock(next)} <span class="muted">· ${Dates.away(next)}</span></span></li>` : ''}
          ${o.last || (sum && sum.last) ? html`<li>${icon('hourglass')}<span>Last played ${ago(o.last || sum.last)}</span></li>` : ''}
        </ul>
        <div class="btn-row">${o.acts}</div>
      </div></article>`;
  }
  // who runs it, unless it's just this person (the badge says that)
  const others = (c) => {
    const l = dmNames(c);
    return l.length === 1 && l[0] === 'you' ? '' : names(l);
  };
  const own = (c) => {
    const open = c.id === S.camp;
    return card(c, {
      open, sum: sumFor(c.id), role: runs(c) ? 'DM' : 'Player', dm: others(c),
      acts: html`<button type="button" class="btn btn-primary" data-act="play" data-id="${c.id}">${icon('play')} Play</button><button type="button" class="btn" data-act="page" data-id="${c.id}">Campaign page</button>`,
    });
  };
  const other = (c) => card(c, { sum: sumFor(c.id), dm: others(c), tap: 'join', acts: html`<button type="button" class="btn btn-primary" data-act="join" data-id="${c.id}">Join</button>` });
  const table = (t) => card({ id: t.code, name: String(t.name || 'Online table'), desc: String(t.desc || ''), pic: String(t.pic || '') }, {
    dm: t.dm, hero: t.hero, last: Number(t.at) || 0, tap: 'table', id: t.code,
    acts: html`<button type="button" class="btn btn-primary" data-act="table" data-id="${t.code}">Join again</button><button type="button" class="btn btn-ghost" data-act="forget" data-id="${t.code}">Remove</button>`,
  });
  const grid = (cards) => html`<div class="camp-grid">${cards}</div>`;
  // what happened last comes first; the open one before everything
  const byUse = (l) => l.slice().sort((a, b) => (b.id === S.camp) - (a.id === S.camp) || ((sumFor(b.id) || {}).last || b.created || 0) - ((sumFor(a.id) || {}).last || a.created || 0));

  function listHtml() {
    const online = S.server || K.inClaude() ? [] : Store.joinedTables().filter((t) => !(guest() && t.code === S.p2p.code));
    const here = guest() ? Store.deviceCampaigns() : [];
    const all = (list || []).map(Store.campOf);
    const shown = byUse(all.filter((c) => !c.arch));
    const my = shown.filter((c) => mine(c, all));
    const others = shown.filter((c) => !my.includes(c));
    const away = all.filter((c) => c.arch && mine(c, all));
    return html`<div class="camps-head"><h1>My campaigns</h1>
        <div class="btn-row">${mayStart() ? html`<button type="button" class="btn btn-primary" data-act="new">${icon('plus')} Start a campaign</button>` : ''}${K.inClaude() ? '' : html`<button type="button" class="btn" data-act="paste">${icon('link')} Join with a link</button>`}</div></div>
      ${!list ? html`<p class="hint">Opening your campaigns…</p>` : ''}
      ${failed ? html`<p class="hint">Couldn’t look into the other campaigns just now. <button type="button" class="linkish" data-act="again">Try again</button></p>` : ''}
      ${my.length ? grid(my.map(own)) : list ? html`<div class="empty"><h3>You’re not in a campaign yet</h3><p class="hint">Join one below, open a link your DM sent you, or start your own. In your own campaign you’re the DM.</p></div>` : ''}
      ${online.length ? html`<h2>Friends’ online tables</h2><p class="hint">Tables you joined with a link. They’re open while the DM’s page is open.</p>${grid(online.map(table))}` : ''}
      ${here.length ? html`<h2>On this device</h2><p class="hint">Your own campaigns, kept in this browser.</p>${grid(here.filter((c) => !c.arch).map((c) => card(c, { sum: c.sum, role: 'DM', tap: 'own', acts: html`<button type="button" class="btn btn-primary" data-act="own" data-id="${c.id}">${icon('play')} Play</button>` })))}` : ''}
      ${others.length ? html`<h2>Other campaigns here</h2><p class="hint">Your friends’ campaigns. Join one to make a hero for it.</p>${grid(others.map(other))}` : ''}
      ${away.length ? html`<details class="fold" data-fold="camp-away"><summary>Put away <span class="small muted">${away.length}</span></summary><div class="fold-in"><p class="hint">Finished or resting campaigns. Nothing in them is lost.</p>${grid(away.map(own))}</div></details>` : ''}
      <p class="hint camp-foot">${where()} Homebrew${S.server || S.mode === 'remote' ? ' and accounts are' : ' is'} shared by all of them; maps, heroes, encounters, chat and dates belong to one campaign.</p>`;
  }
  const where = () => (guest() ? 'This campaign is kept on the DM’s device.' : S.server ? 'Campaigns are kept on this table’s server.' : K.inClaude() ? 'Campaigns are kept with this shared page.' : 'Campaigns are kept in this browser, on this device.');

  /* ------------------------------------------------ one campaign's page */
  function facts(c) {
    const n = S.chars.size;
    const dm = others(c);
    return [dm ? 'DM: ' + dm : '', n ? plural(n, 'hero', 'heroes') : '', c.created > 1e12 ? 'Started ' + new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(c.created) : ''].filter(Boolean).join(' · ');
  }
  function pageHtml() {
    if (!S.loaded && !S.stale) return html`<p class="hint">Opening the campaign…</p>`;
    const c = Store.campaignInfo();
    c.name = Store.campaignName();
    const more = !S.cold && (mayRun() || (owner() && c.id !== 'main') || (acct() && !S.dm));
    return html`<header class="camp-banner">${cover(c, 'big')}<div class="camp-title"><span class="badge ${S.dm ? 'brass' : ''}">${S.dm ? 'You’re the DM' : 'You’re a player'}</span><h1>${c.name}</h1><p>${facts(c)}</p></div></header>
      <div class="btn-row camp-acts"><button type="button" class="btn btn-primary btn-lg" data-act="table-open">${icon('map')} Go to the table</button>
        ${alone() && K.inClaude() ? '' : html`<button type="button" class="btn" data-act="invite">${icon('users')} ${alone() ? 'Play online' : 'Invite players'}</button>`}
        ${mayRun() ? html`<button type="button" class="btn" data-act="edit">${icon('edit')} Edit</button>` : ''}
        ${more ? html`<button type="button" class="btn btn-icon" data-act="more" aria-label="More">${icon('more')}</button>` : ''}</div>
      ${c.arch ? html`<p class="camp-note">This campaign is put away. ${mayRun() ? html`<button type="button" class="linkish" data-act="back">Bring it back</button>` : ''}</p>` : ''}
      ${c.desc ? html`<div class="prose md camp-about">${md(c.desc)}</div>` : mayRun() ? html`<p class="hint">Tell your players what this campaign is about. <button type="button" class="linkish" data-act="edit">Write a few lines</button></p>` : ''}
      <div class="camp-cols"><div class="camp-main">${stepsHtml(c)}${heroesHtml()}${notesHtml()}</div>
      <div class="camp-side">${nextHtml()}${playersHtml(c)}${linksHtml()}<div id="campInvite" class="o-invite">${K.inviteCard()}</div></div></div>`;
  }

  // the first things to do in a new campaign, until they're done
  function stepsHtml(c) {
    const fresh = c.created > Date.now() - 45 * DAY || !(S.chars.size + S.scenes.size + S.encs.size);
    if (!mayRun() || S.cold || !fresh || listOf(LS.get('tt.campSteps', [])).includes(c.id)) return '';
    const others = [...S.chars.values()].some((h) => h.owner !== S.me.pk) || S.peers.some((p) => !p.isMe && p.kind === 'viewer') || c.dm.length > 1;
    const steps = [
      alone() && K.inClaude() ? null : [others, 'invite', 'Invite your players', alone() ? 'Put this table online and send the link.' : 'Send them the link below.'],
      [S.chars.size > 0, 'hero-new', 'Make the first hero', 'Players can make their own.'],
      [[...S.scenes.values()].some((s) => s.mapId), 'maps', 'Add a map', 'Upload one, or draw on the blank grid.'],
      [S.dates.size > 0, 'dates', 'Set the first date', 'Everyone says if they can come.'],
      [S.encs.size > 0, 'encounters', 'Plan a fight', 'The encounter builder tells you how hard it is.'],
    ].filter(Boolean);
    const todo = steps.filter((x) => !x[0]);
    if (!todo.length) return '';
    return html`<section class="card o-steps"><div class="card-title"><h3>First steps</h3><span class="small muted">${steps.length - todo.length} of ${steps.length} done</span><button type="button" class="btn btn-ghost btn-sm" data-act="steps-off">Hide</button></div>
      <div class="list">${todo.map(([, act, t, d]) => html`<button type="button" class="row tap" data-act="${act}"><span class="step-dot"></span><span class="main"><span class="title">${t}</span><span class="sub">${d}</span></span></button>`)}</div></section>`;
  }

  function heroCard(ch) {
    const own = ch.owner === S.me.pk;
    const free = !!ch.claim && !ch.owner;
    const d = Store.Data.rules ? Store.derived(ch) : null;
    const hp = Store.heroHp(ch);
    const who = own ? 'Yours' : free ? 'Waiting for a player' : nameOf(ch.owner) || (ch.owner ? 'A player' : 'Nobody’s');
    const may = !S.readOnly && (S.dm || own);
    return html`<div class="hero-card ${S.myChar === ch.id ? 'me' : ''} ${free && !S.readOnly ? 'free' : ''}"><button type="button" class="hero-open" data-act="hero" data-id="${ch.id}">${disc(ch.name, ch.color, ch.portrait, 'lg')}
        <span class="main"><span class="title">${ch.name || 'Hero'}</span><span class="sub">${K.heroLine(ch)}</span><span class="sub">${who}${d && d.ac ? ` · AC ${d.ac}` : ''}${hp && hp.max ? ` · HP ${hp.hp}/${hp.max}` : ''}</span>${hp && hp.max ? hpBar(hp.hp, hp.max) : ''}</span></button>
      ${free && !S.readOnly ? html`<button type="button" class="btn btn-sm btn-primary" data-act="hero-take" data-id="${ch.id}">Take this hero</button>` : ''}
      ${may ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm hero-more" data-act="hero-more" data-id="${ch.id}" aria-label="More about ${ch.name || 'this hero'}">${icon('more')}</button>` : ''}</div>`;
  }
  function heroesHtml() {
    const all = [...S.chars.values()].sort((a, b) => (b.owner === S.me.pk) - (a.owner === S.me.pk) || String(a.name || '').localeCompare(String(b.name || '')));
    const free = all.filter((c) => c.claim && !c.owner);
    const rest = all.filter((c) => !free.includes(c));
    return html`<section class="card o-heroes"><div class="card-title"><h3>Heroes</h3>${S.readOnly ? '' : html`<button type="button" class="btn btn-sm btn-primary" data-act="add">${icon('plus')} Add a hero</button>`}</div>
      ${rest.length ? html`<div class="hero-cards">${rest.map(heroCard)}</div>` : free.length ? '' : html`<p class="hint">No heroes yet. ${S.readOnly ? '' : 'Make a new one, bring one from another campaign, or open a hero file.'}</p>`}
      ${free.length ? html`<h4>Waiting for a player</h4><div class="hero-cards">${free.map(heroCard)}</div>` : ''}</section>`;
  }

  const noteText = (all) => String((all ? S.about.notes : (S.dmdocs.get('about') || {}).notes) || '');
  function notesHtml() {
    const box = (all, title, empty) => {
      const t = noteText(all);
      if (!t && !mayRun()) return '';
      return html`<section class="card o-notes"><div class="card-title"><h3>${title}</h3>${mayRun() ? html`<button type="button" class="btn btn-sm" data-act="note" data-v="${all ? 'all' : 'dm'}">${icon('edit')} ${t ? 'Edit' : 'Write'}</button>` : ''}</div>
        ${t ? html`<div class="prose md camp-text">${md(t)}</div>` : html`<p class="hint">${empty}</p>`}</section>`;
    };
    return html`${box(true, 'Notes for everyone', 'House rules, the story so far, who brings the snacks: everyone in the campaign can read this.')}${S.dm ? box(false, 'Notes only for the DM', 'Secrets, plans, who the villain is. Players never see this.') : ''}`;
  }

  function nextHtml() {
    const l = Dates.list();
    const x = l[0];
    if (!x && !S.dm) return '';
    const n = x ? Dates.count(x) : null;
    const me = x ? Dates.answer(x.d, S.me.pk, x.at) : '';
    return html`<section class="card o-next"><div class="card-title"><h3>Next game</h3>${x ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="dates">${l.length > 1 ? 'All dates' : 'More'}</button>` : ''}</div>
      ${x ? html`<p class="camp-when"><b>${Dates.longDay(x.at)}</b><span>${Dates.clock(x.at)} · ${Dates.away(x.at)}</span></p>${x.d.note ? html`<p class="hint">${x.d.note}</p>` : ''}
        ${S.readOnly ? '' : html`<div class="seg full" role="group" aria-label="Can you come?">${Dates.ANS.map(([k, , s]) => html`<button type="button" data-act="ans" data-v="${k}" data-id="${x.d.id}" data-at="${x.at}" aria-pressed="${me === k}">${{ y: 'I can come', m: 'Maybe', n: 'I can’t' }[k] || s}</button>`)}</div>`}
        <p class="small muted">${[n.y ? n.y + ' coming' : '', n.m ? n.m + ' maybe' : '', n.n ? n.n + ' can’t' : '', n.open ? n.open + ' not answered' : ''].filter(Boolean).join(' · ')}</p>`
        : html`<p class="hint">No date yet. Set one, and everyone says if they can come.</p>${S.readOnly ? '' : html`<div class="btn-row"><button type="button" class="btn" data-act="dates">${icon('calendar')} Set a date</button></div>`}`}</section>`;
  }

  // everyone in this campaign: who runs it, who has a hero in it or joined it, and who is here now
  function players(c) {
    const m = new Map();
    const at = (id) => {
      if (!m.has(id)) m.set(id, { id, name: nameOf(id), color: (S.accounts.get(id) || {}).color, heroes: [], here: false, dm: c.dm.length ? c.dm.includes(id) : S.accountsMode && !!(S.accounts.get(id) || {}).dm });
      return m.get(id);
    };
    S.accounts.forEach((a, id) => ((a.playing || {})[S.camp] != null || c.dm.includes(id) || (!c.dm.length && S.accountsMode && a.dm)) && at(id));
    c.dm.forEach(at);
    S.chars.forEach((h) => h.owner && ((S.accounts.get(h.owner) || {}).playing || {})[S.camp] !== null && at(h.owner).heroes.push(h.name || 'Hero'));
    S.peers.forEach((p) => {
      const pr = p.presence || {};
      if (p.kind !== 'viewer' || !pr.pk) return;
      const x = at(pr.pk);
      x.here = true;
      x.name = x.name || pr.nm || '';
      x.color = pr.col || x.color;
      if (!c.dm.length && !S.accountsMode) x.dm = pr.dm === 1;
    });
    if (S.me.pk) Object.assign(at(S.me.pk), { me: true, here: !S.cold, name: S.me.nick || nameOf(S.me.pk), color: S.me.color, dm: S.dm });
    return [...m.values()].map((x) => Object.assign(x, { name: x.name || x.heroes[0] || 'Someone' })).sort((a, b) => b.dm - a.dm || b.here - a.here || a.name.localeCompare(b.name));
  }
  function playersHtml(c) {
    if (alone()) return '';
    const l = players(c);
    const dms = l.filter((x) => x.dm).length;
    return html`<section class="card o-players"><div class="card-title"><h3>Players</h3><span class="small muted">${l.length}</span></div>
      <div class="list">${l.map((x) => html`<div class="row"><span class="camp-face ${x.here ? 'here' : ''}" title="${x.here ? 'Here now' : ''}">${disc(x.name, x.color, null, 'sm')}</span>
        <span class="main"><span class="title">${x.name}${x.me ? ' (you)' : ''}</span><span class="sub">${[x.dm ? 'DM' : '', x.heroes.length ? 'plays ' + names(x.heroes) : '', x.here ? 'here now' : ''].filter(Boolean).join(' · ') || 'No hero yet'}</span></span>
        ${mayRun() && !S.cold && (!x.dm || dms > 1) ? html`<button type="button" class="btn btn-sm" data-act="${x.dm ? 'dm-off' : 'dm-on'}" data-id="${x.id}">${x.dm ? 'Make player' : 'Make DM'}</button>` : ''}</div>`)}</div></section>`;
  }

  function linksHtml() {
    const usedHere = [...S.hb.values()].filter((f) => Store.hbIn(f, S.camp)).length;
    const pages = [...S.journal.values()].filter((j) => S.dm || j.see === 'all' || j.by === S.me.pk || listOf(j.see).includes(S.me.pk)).length;
    const rows = [
      S.dm && ['encounters', 'swords', 'Encounters', S.encs.size, 'Plan fights and see how hard they are'],
      S.dm && ['maps', 'map', 'Maps', S.scenes.size, 'Scenes, walls, light'],
      ['journal', 'journal', 'Journal', pages, 'Handouts and notes with pictures'],
      ['log', 'scroll', 'Chat', null, 'Everything said and rolled'],
      ['homebrew', 'stein', 'Homebrew', usedHere, 'Your own classes, items, monsters…'],
    ].filter(Boolean);
    return html`<section class="card o-links"><div class="card-title"><h3>In this campaign</h3></div><div class="list">${rows.map(([a, i, t, n, d]) => html`<button type="button" class="row tap" data-act="${a}">${icon(i)}<span class="main"><span class="title">${t}</span><span class="sub">${d}</span></span>${n ? html`<span class="badge">${n}</span>` : ''}</button>`)}</div></section>`;
  }

  /* ---------------------------------------------------- opening, closing */
  function shell() {
    return html`<div class="camps-bar">${view === 'page' ? html`<button type="button" class="btn btn-ghost" data-act="list">${icon('back')} All campaigns</button>` : html`<span class="camps-mark"><svg class="brand-mark" aria-hidden="true"><use href="#i-sign"/></svg>Tavern Table</span>`}<span class="top-spacer"></span>
      <button type="button" class="btn ${view === 'page' ? 'btn-ghost' : ''}" data-act="table-open">${view === 'page' ? icon('x') : ''} Back to the table</button></div>
      <div class="camps-body" id="campsBody"><div class="camps-in ${view}"></div></div>`;
  }
  let drawT = 0;
  function draw(now) {
    if (!on) return;
    if (now !== true) {
      if (!drawT) drawT = setTimeout(() => draw(true), 60);
      return;
    }
    clearTimeout(drawT);
    drawT = 0;
    const box = el.querySelector('.camps-in');
    setHTML(box, view === 'page' ? pageHtml() : listHtml());
    box.querySelectorAll('details[data-fold]').forEach((x) => K.folds.has(x.dataset.fold) && (x.open = K.folds.get(x.dataset.fold)));
  }
  function show(v) {
    view = v;
    el._html = null;
    setHTML(el, shell());
    draw(true);
    watchBack();
    el.focus({ preventScroll: true });
    if (v === 'list') load();
    else {
      left = false;
      Store.enterCampaign(true);
      // the invite code comes with the overview; only a DM gets one
      if (S.accountsMode && S.dm && !S.invite && !S.cold) load();
    }
  }
  function open(v) {
    if (Store.WATCH || K.POP || !el) return;
    if (!on) {
      on = true;
      el.hidden = false;
      document.getElementById('app').inert = true;
      document.body.classList.add('camps-on');
      LS.set('tt.campSeen', 1);
      Pics.need('pictures', true); // the covers, right away
    }
    show(v === 'page' ? 'page' : 'list');
    mark();
  }
  function close(tab) {
    if (on) {
      on = false;
      off();
      el.hidden = true;
      el.innerHTML = '';
      document.getElementById('app').inert = false;
      document.body.classList.remove('camps-on');
      LS.set('tt.campaign', S.camp); // this device has chosen
      left = false;
      Store.enterCampaign(true);
      const b = $('#campBtn');
      if (b && !tab) b.focus({ preventScroll: true });
    }
    if (tab) K.show(tab);
  }
  // back on a phone: from a campaign to the list, from the list to the table
  function watchBack() {
    off();
    off = K.onBack(() => {
      off = () => {};
      if (view === 'page') show('list');
      else close();
    });
  }
  // open another campaign: the app starts again with it
  function go(id, land) {
    const start = () => {
      LS.set(LAND, land ? Date.now() : null);
      Store.switchCampaign(id);
    };
    if (id === S.camp) return land ? show('page') : close();
    if (friendsOn()) return confirmSheet('Open another campaign?', 'You’re hosting online. Friends who are at the table now are disconnected; every campaign has an invite link of its own.', 'Open it', start, false);
    start();
  }

  /* ---------------------------------------------------------- the sheets */
  // starting one, or changing what it's about
  function editSheet(c) {
    const st = { name: c ? c.name : '', desc: c ? c.desc : '', pic: c ? c.pic : '', shelf: null, busy: false, err: '' };
    const keep = () => {
      st.name = ($('#cpName') || {}).value || '';
      st.desc = ($('#cpDesc') || {}).value || '';
    };
    Sheet.open({
      title: c ? 'About this campaign' : 'Start a campaign',
      wide: true,
      live: [],
      render() {
        if (st.shelf) return html`<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="shelf-off">${icon('back')} Back</button><div class="seg"><button type="button" data-act="tab" data-v="ic" aria-pressed="${st.shelf.tab === 'ic'}">Creatures</button><button type="button" data-act="tab" data-v="art" aria-pressed="${st.shelf.tab === 'art'}">Places and things</button></div></div>
          <input type="search" id="cpPicQ" value="${st.shelf.q}" placeholder="Search pictures: dragon, tree, ship…" aria-label="Search pictures" autocomplete="off">${Pics.shelf(st.shelf)}`;
        return html`<form data-form="camp" class="stack"><label class="field"><span>Name</span><input type="text" id="cpName" value="${st.name}" maxlength="60" placeholder="The Lost Mine" autocomplete="off" required></label>
          <label class="field"><span>What it’s about</span><textarea id="cpDesc" maxlength="2000" rows="4" placeholder="A few lines for your players: the world, the mood, how to start.">${st.desc}</textarea></label>
          <div class="field"><span>Picture</span><div class="camp-pick">${cover({ id: c ? c.id : 'new', name: st.name || 'Campaign', pic: st.pic })}<div class="btn-row"><button type="button" class="btn btn-sm" data-act="shelf">Choose a picture</button><button type="button" class="btn btn-sm" data-act="photo">${icon('upload')} Your own</button>${st.pic ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="nopic">Take it away</button>` : ''}</div></div></div>
          ${!c ? html`<p class="hint">You’re the DM of a campaign you start.${friendsOn() ? ' Friends at the table now are disconnected when the new one opens; it has an invite link of its own.' : ''}</p>` : ''}
          ${st.err ? html`<p class="err">${st.err}</p>` : ''}
          <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary" ${st.busy ? 'disabled' : ''}>${c ? 'Save' : 'Start it'}</button></div></form>`;
      },
      act(a, b, e, redraw) {
        if (st.shelf) {
          if (a === 'shelf-off') st.shelf = null;
          else if (a === 'tab') Object.assign(st.shelf, { tab: b.dataset.v, q: '' });
          else {
            const r = Pics.shelfAct(a, b, st.shelf, redraw);
            if (typeof r !== 'string') return;
            st.pic = r;
            st.shelf = null;
          }
          return redraw();
        }
        keep();
        if (a === 'shelf') st.shelf = Pics.shelfState('ic', 'monsters');
        if (a === 'nopic') st.pic = '';
        if (a === 'photo') {
          return K.pickFile('image/*').then((f) => f && makeCover(f)).then((url) => {
            if (!url) return;
            keep();
            st.pic = url;
            redraw();
          }).catch((er) => toast(er.message || 'That picture couldn’t be used.', 'warn'));
        }
        redraw();
      },
      input(t, redraw) {
        if (t.id !== 'cpPicQ' || !st.shelf) return;
        st.shelf.q = t.value;
        redraw();
      },
      submit(form, redraw) {
        keep();
        const name = st.name.trim();
        if (!name || st.busy) return;
        st.busy = true;
        st.err = '';
        redraw();
        const fail = (er) => {
          st.busy = false;
          st.err = er && er.code === 'quota_exceeded' ? 'That’s as many campaigns as fit here. Delete one you don’t need any more.' : 'That didn’t save. Check the connection and try again.';
          redraw();
        };
        if (!c) {
          return Store.createCampaign({ name, desc: st.desc, pic: st.pic }).then((id) => {
            Sheet.close(true);
            LS.set(LAND, Date.now());
            Store.switchCampaign(id);
          }).catch(fail);
        }
        const patch = {};
        if (st.desc.trim() !== c.desc) patch.desc = st.desc.trim();
        if (st.pic !== c.pic) patch.pic = st.pic;
        (Object.keys(patch).length ? Store.saveCampaign(c.id, patch) : Promise.resolve()).then(() => name !== c.name && Store.renameCampaign(c.id, name)).then(() => {
          Sheet.close(true);
          toast('Saved.');
          draw();
        }).catch(fail);
      },
    });
    if (!c) setTimeout(() => ($('#cpName') || el).focus(), 60);
  }

  // a link someone sent
  function pasteSheet() {
    const st = { err: '' };
    Sheet.open({
      title: 'Join with a link',
      render: () => html`<form data-form="link" class="stack"><p class="prose">Paste the link your DM sent you.</p><input type="text" id="cpLink" placeholder="https://…" aria-label="Invite link" autocomplete="off" autocapitalize="off" spellcheck="false">
        ${st.err ? html`<p class="err">${st.err}</p>` : ''}<div class="btn-row end"><button type="submit" class="btn btn-primary">Join</button></div></form>`,
      submit(form, redraw) {
        const v = form.querySelector('#cpLink').value;
        const r = Core.inviteFrom(v, location.href);
        const known = r && r.camp && (list || []).find((c) => c.id === r.camp);
        if (r && r.join) return Store.openTable(r.join, r.q);
        if (known) return go(known.id, true);
        if (r && r.url) {
          location.href = r.url;
          return;
        }
        st.err = r && r.camp ? 'That campaign isn’t here any more. Ask your DM for a new link.' : 'That doesn’t look like an invite link. It starts with https:// and your DM finds it on the campaign’s page.';
        redraw();
        $('#cpLink').value = v;
      },
    });
    setTimeout(() => $('#cpLink') && $('#cpLink').focus(), 60);
  }

  function moreSheet() {
    const c = Store.campaignInfo();
    const mayDelete = c.id !== 'main' && !S.readOnly && (S.dm || owner());
    Sheet.open({
      title: Store.campaignName(),
      render: () => html`<div class="stack">
        ${mayRun() ? html`<button type="button" class="btn" data-act="arch">${c.arch ? 'Bring it back to the list' : 'Put it away'}</button><p class="hint">${c.arch ? '' : 'For a campaign that’s over or resting. It moves to “Put away” in the list; nothing is lost.'}</p>` : ''}
        ${acct() && !S.dm && !guest() ? html`<button type="button" class="btn" data-act="leave">Leave this campaign</button><p class="hint">It goes out of your list. Your heroes stay in it, and you can join again.</p>` : ''}
        ${mayDelete ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete this campaign</button>` : ''}</div>`,
      act(a) {
        if (a === 'arch') {
          Sheet.close(true);
          return Store.saveCampaign(c.id, { arch: c.arch ? 0 : Date.now() }).then(() => toast(c.arch ? 'It’s back in your list.' : 'Put away. You find it at the end of the list.')).catch(() => toast('That didn’t save. Check the connection and try again.', 'warn'));
        }
        if (a === 'leave') {
          Sheet.close(true);
          left = true;
          Store.enterCampaign(false);
          LS.set('tt.campaign', null);
          view = 'list';
          show('list');
          return toast(`You left ${c.name}.`);
        }
        if (a === 'del') deleteSheet(c);
      },
    });
  }
  function deleteSheet(c) {
    const st = { sure: false, busy: false };
    const n = [[S.chars.size, 'hero', 'heroes'], [S.scenes.size, 'map'], [S.encs.size, 'encounter'], [S.journal.size, 'journal page'], [S.shops.size, 'shop']].filter((x) => x[0]).map(([k, a, b]) => plural(k, a, b));
    Sheet.open({
      title: 'Delete this campaign?',
      render: () => html`<p class="prose"><b>${c.name}</b> and everything in it is deleted${alone() ? '' : ' for everyone'}${n.length ? `: ${names(n)}` : ''}, with its chat and notes. ${S.server || S.mode === 'remote' ? 'Homebrew and accounts stay.' : 'Homebrew stays.'}</p>
        <p class="hint">Want to keep a copy? Download a backup first, in People and settings.</p>
        <label class="check"><input type="checkbox" id="cpSure" ${st.sure ? 'checked' : ''}> <span>Yes, delete everything in it</span></label>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Keep it</button><button type="button" class="btn btn-danger" data-act="ok" ${st.sure && !st.busy ? '' : 'disabled'}>Delete it</button></div>`,
      change(t, redraw) {
        if (t.id === 'cpSure') st.sure = t.checked;
        redraw();
      },
      act(a, b, e, redraw) {
        if (a !== 'ok' || !st.sure || st.busy) return;
        st.busy = true;
        redraw();
        LS.set(LAND, null);
        Store.deleteCampaign(c.id).then(() => toast('Deleted.')).catch(() => {
          st.busy = false;
          redraw();
          toast('That didn’t work. Check the connection and try again.', 'warn');
        });
      },
    });
  }

  function noteSheet(all) {
    const was = noteText(all);
    Sheet.open({
      title: all ? 'Notes for everyone' : 'Notes only for the DM',
      wide: true,
      render: () => html`<form data-form="note" class="stack"><textarea id="cpNote" rows="14" maxlength="20000" aria-label="Notes">${was}</textarea>
        <p class="hint">**bold**, *slanted*, # a heading, - a list${all ? '. Everyone in the campaign can read this.' : '. Players never see this.'}</p>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Save</button></div></form>`,
      submit(form) {
        const notes = form.querySelector('#cpNote').value.trim().slice(0, 20000);
        Sheet.close(true);
        if (notes === was) return;
        Promise.resolve(all ? A.saveAbout({ notes }) : A.dmNote('about', { notes })).then((ok) => ok !== false && toast('Saved.'));
      },
    });
    setTimeout(() => $('#cpNote') && $('#cpNote').focus(), 60);
  }

  /* -------------------------------------------------------------- heroes */
  function addSheet() {
    const st = { from: null, busy: '' };
    Sheet.open({
      title: 'Add a hero',
      render() {
        const rows = st.from || [];
        return html`<div class="stack"><button type="button" class="btn btn-primary" data-act="new">${icon('plus')} Make a new hero</button>
          <button type="button" class="btn" data-act="file">${icon('upload')} Open a hero file</button>
          ${guest() ? '' : html`<div class="card"><div class="card-title"><h3>Bring one from another campaign</h3></div>
            ${!st.from ? html`<p class="hint">Looking for your heroes…</p>` : rows.length ? html`<p class="hint">A copy comes here. The hero in the other campaign stays as it is.</p><div class="list">${rows.map((h) => html`<button type="button" class="row tap" data-act="bring" data-c="${h.camp}" data-id="${h.id}" ${st.busy ? 'disabled' : ''}>${disc(h.name, h.color, h.portrait, 'sm')}<span class="main"><span class="title">${h.name || 'Hero'}</span><span class="sub">${K.heroLine(h)} · ${h.at}</span></span>${st.busy === h.id ? html`<span class="small muted">Copying…</span>` : ''}</button>`)}</div>`
              : html`<p class="hint">You have no heroes in other campaigns.</p>`}</div>`}</div>`;
      },
      act(a, b, e, redraw) {
        if (a === 'new' || a === 'file') {
          Sheet.close(true);
          if (a === 'file') return Hero.importHero(() => close('heroes'));
          close();
          return Builder.start();
        }
        if (a !== 'bring' || st.busy) return;
        st.busy = b.dataset.id;
        redraw();
        bring(b.dataset.c, b.dataset.id).then((name) => {
          Sheet.close(true);
          toast(`${name} is here.`);
        }).catch(() => {
          st.busy = '';
          redraw();
          toast('That hero couldn’t be copied. Check the connection and try again.', 'warn');
        });
      },
    });
    const cur = Sheet.cur;
    if (guest()) return;
    Promise.all([Store.campaigns(), Store.campaignSums()]).then(([l, s]) => {
      list = l;
      sums = s;
      st.from = l.filter((c) => c.id !== S.camp).flatMap((c) => listOf((s[c.id] || {}).heroes).filter((h) => h.owner === S.me.pk || alone() || hosting()).map((h) => Object.assign({}, h, { camp: c.id, at: c.name })));
    }).catch(() => (st.from = [])).then(() => cur.draw());
  }
  // a copy of a hero from another campaign, with the homebrew it uses
  async function bring(cid, id) {
    const doc = await Store.heroIn(cid, id);
    if (!doc) throw new Error('gone');
    const c = Store.clone(doc);
    ['id', 'claim', 'conds', 'conc'].forEach((k) => delete c[k]);
    c.owner = S.me.pk;
    let closed = 0;
    // homebrew that was only for the other campaign is now for this one too, if it's this person's own
    Store.hbOf(c).forEach((h) => {
      const f = S.hb.get(h);
      if (!f || Store.hbIn(f, S.camp)) return;
      if (f.by === S.me.pk || !S.accountsMode) A.patch('homebrew', h, { camps: listOf(f.camps).concat(S.camp) });
      else closed++;
    });
    const at = A.saveChar(null, c);
    if (!S.myChar) Store.setMyChar(at);
    if (closed) toast('Some homebrew this hero uses is only for the other campaign. Whoever made it can add it here.', 'warn');
    return c.name || 'The hero';
  }
  function heroSheet(id) {
    const st = { who: null };
    Sheet.open({
      title: (S.chars.get(id) || {}).name || 'Hero',
      live: ['chars', 'accounts'],
      render() {
        const ch = S.chars.get(id);
        if (!ch) return html`<p class="hint">This hero is gone.</p>`;
        const ppl = players(Store.campaignInfo()).filter((p) => p.id !== ch.owner);
        const now = ch.owner === S.me.pk ? 'You' : ch.owner ? nameOf(ch.owner) || 'A player' : 'Nobody';
        return html`<div class="stack"><button type="button" class="btn btn-primary" data-act="sheet">${icon('helm')} Open the sheet</button>
          ${ch.owner === S.me.pk && S.myChar !== id ? html`<button type="button" class="btn" data-act="me">Play this hero now</button>` : ''}
          ${S.dm && !alone() ? html`<label class="field"><span>Whose hero is it?</span><select id="cpWho"><option value="">${now}</option>${ppl.map((p) => html`<option value="${p.id}">${p.name}${p.me ? ' (you)' : ''}</option>`)}</select></label>` : ''}
          ${!alone() && (S.dm || S.accountsMode) ? html`<button type="button" class="btn" data-act="offer">${ch.claim ? 'Stop offering it' : 'Let a player take it'}</button><p class="hint">${ch.claim ? 'Players see “Take this hero” next to it.' : 'Nobody plays it until a player takes it from this page.'}</p>` : ''}</div>`;
      },
      act(a) {
        const ch = S.chars.get(id);
        if (!ch) return;
        if (a === 'offer') return A.patchChar(id, ch.claim ? { claim: 0, owner: S.me.pk } : { claim: 1, owner: '' });
        Sheet.close(true);
        if (a === 'me') {
          Store.setMyChar(id);
          return toast(`You play ${ch.name || 'this hero'}.`);
        }
        if (a === 'sheet') openHero(id);
      },
      change(t) {
        if (t.id !== 'cpWho' || !t.value) return;
        const ch = S.chars.get(id);
        A.patchChar(id, { owner: t.value, claim: 0 });
        Sheet.close(true);
        toast(`${(ch && ch.name) || 'The hero'} belongs to ${t.value === S.me.pk ? 'you' : nameOf(t.value) || 'them'} now.`);
      },
    });
    return st;
  }
  function openHero(id) {
    K.H.view = 'sheet';
    K.H.id = id;
    K.H.mode = 'normal';
    K.loadSpells();
    Store.loadData('features').catch(() => {});
    close('heroes');
  }

  /* ----------------------------------------------------------- who runs it */
  function setDm(id, make) {
    const c = Store.campaignInfo();
    // a campaign that named nobody so far: whoever runs it now stays
    const now = c.dm.length ? c.dm : S.accountsMode ? [...S.accounts.entries()].filter(([, a]) => a.dm).map(([k]) => k) : players(c).filter((x) => x.dm).map((x) => x.id);
    const next = [...new Set(make ? now.concat(id) : now.filter((x) => x !== id))].slice(0, 10);
    if (!next.length) return toast('Someone has to be the DM.', 'warn');
    const nm = nameOf(id) || 'They';
    const save = () => Store.saveCampaign(c.id, { dm: next }).then(() => toast(id === S.me.pk ? 'You’re a player here now.' : make ? `${nm} is a DM here now.` : `${nm} is a player here now.`)).catch(() => toast('That didn’t save. Check the connection and try again.', 'warn'));
    if (id === S.me.pk && !make) return confirmSheet('Stop being the DM here?', `${names(next.map((x) => nameOf(x) || 'Someone'))} can make you a DM again.`, 'Be a player', save, false);
    if (make) return confirmSheet(`Make ${nm === 'They' ? 'them' : nm} a DM here?`, 'They see everything the DM sees: hidden monsters, notes, encounters. They can change it all, too.', 'Make DM', save, false);
    save();
  }

  /* ---------------------------------------------------------------- taps */
  function act(a, b) {
    const id = b.dataset.id;
    if (K.inviteAct(a)) return;
    if (a === 'table-open') return close();
    if (a === 'list') return show('list');
    if (a === 'again') return load();
    if (a === 'play') return go(id);
    if (a === 'own') return Store.switchCampaign(id); // from a friend's table to one on this device
    if (a === 'page' || a === 'join') return go(id, true);
    if (a === 'new') return editSheet(null);
    if (a === 'edit') return editSheet(Object.assign(Store.campaignInfo(), { name: Store.campaignName() }));
    if (a === 'paste') return pasteSheet();
    if (a === 'table') {
      const t = Store.joinedTables().find((x) => x.code === id);
      return t && Store.openTable(t.code, t.q);
    }
    if (a === 'forget') return confirmSheet('Remove it from your list?', 'The table itself stays. With the link you can always come back.', 'Remove', () => {
      Store.forgetTable(id);
      draw();
    }, false);
    if (a === 'more') return moreSheet();
    if (a === 'back') return Store.saveCampaign(S.camp, { arch: 0 }).catch(() => toast('That didn’t save. Check the connection and try again.', 'warn'));
    if (a === 'invite') {
      const x = $('#campInvite');
      if (x) x.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const i = x && x.querySelector('.btn-primary, button');
      if (i) i.focus({ preventScroll: true });
      return;
    }
    if (a === 'steps-off') {
      LS.set('tt.campSteps', listOf(LS.get('tt.campSteps', [])).concat(S.camp).slice(-50));
      return draw(true);
    }
    if (a === 'note') return noteSheet(b.dataset.v === 'all');
    if (a === 'dates') return Dates.open();
    if (a === 'ans') return Dates.say(id, b.dataset.v, Number(b.dataset.at));
    if (a === 'add') return addSheet();
    if (a === 'hero') return openHero(id);
    if (a === 'hero-more') return void heroSheet(id);
    if (a === 'hero-take') return Hero.take(id);
    if (a === 'hero-new') {
      close();
      return Builder.start();
    }
    if (a === 'dm-on' || a === 'dm-off') return setDm(id, a === 'dm-on');
    if (a === 'maps') {
      close();
      return Scenes.open();
    }
    if (a === 'encounters') return close('encounter');
    if (['journal', 'log', 'homebrew'].includes(a)) return close(a);
  }

  /* -------------------------------------------------------------- start */
  // the button in the top bar: the campaign's picture and name
  function mark() {
    const name = Store.campaignName();
    const n = $('.brand-name');
    if (n && n.textContent !== name) n.textContent = name;
    const b = $('#campBtn');
    if (!b) return;
    const label = `Campaigns. Open now: ${name}`;
    if (b.title !== label) {
      b.title = label;
      b.setAttribute('aria-label', label);
    }
    b.classList.toggle('new', !LS.get('tt.campSeen', 0));
    const pic = (S.camps.get(S.camp) || {}).pic;
    const im = pic ? safeImg(pic) : null;
    const box = $('#campPic');
    box.hidden = !im;
    setHTML(box, im ? html`<img alt="" src="${im}">` : '');
    const mk = b.querySelector('.brand-mark');
    if (mk) mk.style.display = im ? 'none' : '';
  }
  function init() {
    el = $('#camps');
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b && el.contains(b) && !b.disabled) act(b.dataset.act, b);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (view === 'page') show('list');
      else close();
    });
    $('#campBtn').addEventListener('click', () => open('list'));
    ['me', 'game', 'about', 'dmdocs', 'chars', 'dates', 'peers', 'accounts', 'pics', 'data', 'loaded', 'journal', 'scenes', 'encs', 'homebrew', 'log'].forEach((ev) => Store.on(ev, draw));
    Store.on('camps', () => {
      mark();
      draw();
      loadSoon();
    });
    Store.on('pics', mark);
  }
  // Once the table knows where it is: straight to the table, as always. The list comes first when someone asked for it,
  // and on a device that never chose while there are several to choose from.
  function start() {
    if (Store.WATCH || K.POP) return;
    const land = Number(LS.get(LAND, 0)) || 0;
    LS.set(LAND, null);
    const asked = /^#campaigns$/.test(location.hash);
    if (asked) history.replaceState(null, '', location.pathname + location.search);
    if (land > Date.now() - 120000) return open('page');
    if (asked) return open('list');
    const enter = () => !on && Store.enterCampaign(true);
    if (S.chosen !== false || guest() || alone() || (navigator.webdriver && !/[?&]acct\b/.test(location.search))) {
      if (S.loaded) enter();
      else Store.on('loaded', enter);
      return;
    }
    const pick = () => Store.campaigns().then((l) => {
      if (on || Sheet.cur || l.filter((c) => !c.arch).length < 2) return enter();
      open('list');
    });
    if (S.loaded) pick();
    else {
      let once = false;
      Store.on('loaded', () => {
        if (!once) pick();
        once = true;
      });
    }
  }
  return { init, start, open, close, mark, isOpen: () => on, cover, picOf };
})();
window.Camps = Camps;
