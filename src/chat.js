/* ===================================================================
   chat.js — the dice and chat panel: rolls, messages, whispers, slash
   commands, macros with questions and hero numbers, and the macro bar.
   =================================================================== */
const Chat = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const LS = Store.LS;
  const K = UI.kit;
  const { $, html, raw, esc, icon, toast, Sheet, plural, disc, initials, safeColor, listOf, md, confirmSheet } = K;
  const ST = Object.assign({ time: 1, ava: 1, bar: 1, enter: 1 }, LS.get('tt.chatset', {}));
  const saveST = (p) => {
    Object.assign(ST, p);
    LS.set('tt.chatset', ST);
  };
  const C = { mode: 'normal', expr: '', as: LS.get('tt.as', '') || '', self: 0, local: [], hist: [], hi: -1, reply: null, trayMore: false };
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9\u0080-\uffff]+/g, '');

  /* ---------------------------------------------------------- people */
  // everyone this table knows: id -> name
  function people() {
    const m = new Map();
    S.accounts.forEach((a, id) => m.set(id, a.name || 'Someone'));
    S.peers.forEach((p) => p.presence && p.presence.pk && !m.has(p.presence.pk) && m.set(p.presence.pk, p.presence.nm || 'Someone'));
    if (!m.has(S.me.pk)) m.set(S.me.pk, S.me.nick || 'Me');
    return m;
  }
  const nameOf = (pk) => (pk === 'dm' ? 'the DM' : pk === S.me.pk ? 'you' : people().get(pk) || 'someone');
  // "gm", "self", a person's name or the name of a hero (its player)
  function findPerson(n) {
    const w = norm(n);
    if (!w) return null;
    if (w === 'gm' || w === 'dm') return 'dm';
    if (w === 'self' || w === 'me' || w === 'myself') return S.me.pk;
    const list = [...people()].map(([id, nm]) => [id, norm(nm)]);
    const ch = [...S.chars.values()].filter((c) => c.owner).map((c) => [c.owner, norm(c.name)]);
    const all = list.concat(ch);
    const hit = all.find((x) => x[1] === w) || all.find((x) => x[1].startsWith(w)) || all.find((x) => x[1].includes(w));
    return hit ? hit[0] : null;
  }

  /* ---------------------------------------------------- speaking as */
  function speaker() {
    const id = C.as.slice(2);
    if (C.as[0] === 'c' && S.chars.has(id)) {
      const ch = S.chars.get(id);
      return { who: ch.name || 'Hero', ch: id, col: safeColor(ch.color) || S.me.color };
    }
    if (C.as[0] === 't' && S.dm && S.tokens.has(id)) {
      const t = S.tokens.get(id);
      const i = Board.tokInfo(t);
      return { who: i.name, col: safeColor(i.color) || S.me.color, mon: t.mon || undefined };
    }
    if (C.as[0] === 'n' && S.dm && id) return { who: id.slice(0, 40), col: S.me.color };
    return { who: S.me.nick || 'Someone', col: S.me.color, me: 1 };
  }
  const meName = () => S.me.nick || 'Someone';

  /* --------------------------------------------------------- entries */
  function canSee(e) {
    if (!e || e.kind === 'whisper') return false;
    if (Array.isArray(e.to)) return e.by === S.me.pk || e.to.includes(S.me.pk) || (S.dm && e.to.includes('dm'));
    return !e.priv || S.dm || e.by === S.me.pk;
  }
  // log entries come from everyone's browsers: anything that isn't the expected shape is skipped, never fatal
  function partsHtml(p) {
    let first = true;
    return listOf(p).map((x) => {
      if (!x || typeof x !== 'object') return '';
      if (x.tx !== undefined) {
        first = true;
        return x.x ? raw(`<s>${esc(x.tx)}</s>`) : String(x.tx);
      }
      const sg = x.s < 0 ? ' − ' : first ? '' : ' + ';
      first = false;
      if (x.v !== undefined) return sg + x.v;
      const has = (k) => new Set(listOf(x[k]));
      const [gone, hi, lo, boom, match] = ['x', 'c', 'f', 'b', 'm'].map(has);
      const dice = listOf(x.r).map((v, k) => {
        const t = x.d === 'F' ? (v > 0 ? '+' : v < 0 ? '−' : '0') : esc(v);
        const cls = [hi.has(k) ? 'hi' : '', lo.has(k) ? 'lo' : '', boom.has(k) ? 'boom' : '', match.has(k) ? 'same' : ''].filter(Boolean).join(' ');
        return gone.has(k) ? `<s>${t}</s>` : cls ? `<span class="${cls}">${t}</span>` : t;
      }).join(', ');
      return html`${sg}${x.n || listOf(x.r).length}d${x.d} (${raw(dice)})`;
    });
  }
  const totalTxt = (r) => (r.w && r.t === 0 ? '' : r.t) + (r.s ? (r.t === 1 ? ' success' : ' successes') : '');
  const wordsHtml = (r) => listOf(r.w).filter((w) => typeof w === 'string' || (w && w.t)).map((w) => html`<div class="tbl-word">${md(typeof w === 'string' ? w : w.t)}</div>`);
  // [[inline rolls]] inside a message: marks in the text point at the entry's rolls
  function inlineHtml(text, rolls) {
    return raw(String(text).replace(/\u0001(\d+)\u0002/g, (m, i) => {
      const r = listOf(rolls)[Number(i)];
      if (!r) return '';
      const cls = r.nat === 20 ? ' crit' : r.nat === 1 ? ' fumble' : '';
      const words = listOf(r.w).map((w) => (typeof w === 'string' ? w : (w && w.t) || '')).join(', ');
      return `<span class="ir${cls}" tabindex="0" title="${esc(String(r.e).slice(0, 200))}"><b>${esc(words && r.t === 0 ? words : r.t)}</b><span class="ir-d">${esc(r.e)} = ${partsHtml(r.p).map((x) => (x && x.__html != null ? x.__html : esc(x))).join('')}</span></span>`;
    }));
  }
  const body = (text, rolls) => inlineHtml(linkUp(md(text).__html), rolls);
  // [Page](page:Name) opens a journal page; [Label](~command) runs a macro, an ability or a slash command
  function linkUp(h) {
    return h.replace(/\[([^\]\n<>]{1,120})\]\((page:|~)([^()\n<>]{1,300})\)/g, (m, l, k, v) => `<button type="button" class="${k === '~' ? 'btn btn-sm' : 'linkish'}" data-link="${k === '~' ? 'cmd' : 'page'}" data-v="${v.replace(/<[^>]*>/g, '').replace(/"/g, '&quot;')}">${l}</button>`);
  }
  const rich = (text) => raw(linkUp(md(text).__html));
  // one formatter for all lines: making a new one for each takes longer than everything else in a line
  const format = (o) => {
    let f = null;
    return (d) => (f || (f = new Intl.DateTimeFormat([], o))).format(d);
  };
  const clock = format({ hour: 'numeric', minute: '2-digit' });
  const fullTime = format({ year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  function avatar(e) {
    if (!ST.ava) return '';
    const ch = e.ch && S.chars.get(e.ch);
    const img = (ch && ch.portrait) || (e.mon && (Store.monImg(e.mon) || Pics.auto(e.who))) || null;
    return disc(e.who || '?', safeColor(e.col) || '#85888c', img, 'sm');
  }
  function entryHtml(e) {
    const col = safeColor(e.col) || '#85888c';
    const time = new Date(e.ts || 0);
    const when = !ST.time || isNaN(time) ? '' : clock(time);
    const to = Array.isArray(e.to) ? (e.sec ? (e.by === S.me.pk && !S.dm ? 'secret, only the DM sees it' : 'secret roll') : e.by === S.me.pk ? 'whispered to ' + e.to.map(nameOf).join(', ') : 'whispers to ' + e.to.map(nameOf).join(', ')) : e.priv ? 'hidden from players' : e.mine ? 'only on your screen' : '';
    if (e.hid && !S.dm) return html`<div class="entry sys"><div><div class="lbl">A message was hidden.</div></div></div>`;
    const mayHide = e.id && !e.mine && (S.dm || e.by === S.me.pk) && !S.readOnly;
    const more = mayHide ? html`<button type="button" class="ent-x" data-act="msg-hide" data-id="${e.id}" title="${e.hid ? 'Show this message again' : 'Hide this message'}" aria-label="${e.hid ? 'Show this message again' : 'Hide this message'}">${icon(e.hid ? 'eye' : 'eye-off')}</button>` : '';
    const head = html`<div class="${ST.ava ? 'who' : 'who dot'}">${avatar(e)}<b>${e.who || 'Someone'}</b><span>${when}${to ? ` · ${to}` : ''}${e.ooc ? ' · out of character' : ''}</span>${more}</div>`;
    const cls = [e.priv || e.to || e.mine ? 'priv' : '', e.hid ? 'hid' : ''].join(' ');
    const wrap = (inner, k) => html`<div class="entry ${cls} ${k || ''}" style="--c:${col}"><div>${head}${inner}</div></div>`;
    switch (e.kind) {
      case 'chat':
        return wrap(html`<div class="chat">${body(e.text || '', e.rolls)}</div>`);
      case 'em':
        return html`<div class="entry em ${cls}" style="--c:${col}"><div class="chat">${more}${body(`**${String(e.who || 'Someone').replace(/\*/g, '')}** ${e.text || ''}`, e.rolls)}</div></div>`;
      case 'desc':
        return html`<div class="entry desc ${cls}"><div class="chat">${more}${body(e.text || '', e.rolls)}</div></div>`;
      case 'sys':
        return html`<div class="entry sys" style="--c:${col}"><div><div class="who"><span>${when}</span>${more}</div><div class="lbl">${e.label || ''}</div></div></div>`;
      case 'tpl':
        return wrap(html`<div class="tpl"><div class="tpl-h">${body(e.title || 'Roll', e.rolls)}</div>${listOf(e.rows).map((r) => html`<div class="tpl-r">${r[0] ? html`<b>${r[0]}</b>` : ''}<div>${body(r[1] || '', e.rolls)}</div></div>`)}${e.text ? html`<div class="tpl-r"><div>${body(e.text, e.rolls)}</div></div>` : ''}</div>`);
      case 'card':
        return wrap(html`<div class="lbl">${e.label || 'Plays a card'}</div>${Table.cardHtml(e.card, true)}`);
      case 'page':
        return wrap(html`<div class="lbl">${e.label || 'Shares a page'}</div><button type="button" class="btn btn-sm" data-link="pageid" data-v="${e.page || ''}">${icon('journal')} ${e.title || 'Open it'}</button>`);
    }
    if (e.sec === 2 && e.by === S.me.pk && !S.dm) return '';
    const list = e.sec && e.by === S.me.pk && !S.dm ? [] : listOf(e.rolls).filter((r) => r && typeof r === 'object');
    // one roll: its name stands in the box with it
    const one = list.length === 1;
    const rolls = list.map((r) => {
      const c = r.nat === 20 ? 'crit' : r.nat === 1 ? 'fumble' : '';
      return html`<div>${one && e.label && e.label !== r.e ? html`<div class="lbl">${e.label}</div>` : ''}<div class="small muted">${[r.l, r.ty && String(r.ty).toLowerCase(), r.nat === 20 ? 'natural 20' : r.nat === 1 ? 'natural 1' : ''].filter(Boolean).join(' · ')}</div>${totalTxt(r) !== '' ? html`<div class="tot ${c}">${totalTxt(r)}</div>` : ''}${wordsHtml(r)}<div class="det">${r.e}${listOf(r.p).length ? html` = ${partsHtml(r.p)}` : ''}</div></div>`;
    });
    return wrap(html`${one ? '' : html`<div class="lbl">${e.label || 'Roll'}</div>`}<div class="res">${rolls}</div>`);
  }
  const entries = () => {
    const from = LS.get('tt.logfrom.' + S.camp, 0) || 0;
    return S.log.filter((e) => canSee(e) && (e.ts || 0) > from).concat(C.local).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  };
  const plain = (e) => {
    const t = String(e.text || e.label || e.title || '').replace(/\u0001(\d+)\u0002/g, (m, i) => ((listOf(e.rolls)[i] || {}).t));
    const r = e.kind === 'roll' || !e.kind ? ': ' + listOf(e.rolls).map((x) => x && `${x.l ? x.l + ' ' : ''}${x.t} (${x.e})`).join(', ') : '';
    const rows = listOf(e.rows).map((x) => ` ${x[0]}: ${String(x[1] || '').replace(/\u0001(\d+)\u0002/g, (m, i) => ((listOf(e.rolls)[i] || {}).t))}`).join(';');
    return `${e.kind === 'desc' || e.kind === 'sys' ? '' : (e.who || 'Someone') + ': '}${t}${r}${rows}`;
  };

  /* ---------------------------------------------------------- the tray */
  const TO = [['all', 'Everyone'], ['dm', 'DM'], ['me', 'Just me']];
  function trayHtml() {
    const heroes = [...S.chars.values()].filter((c) => c.owner === S.me.pk || S.dm);
    const sel = S.dm && Board.selected() && S.tokens.get(Board.selected());
    const cur = C.as;
    return html`<div class="dice-tray">
      <div class="dice-row">${[4, 6, 8, 10, 12, 20, 100].map((s) => html`<button type="button" class="die-btn" data-act="die" data-s="${s}">d${s}</button>`)}</div>
      <div class="btn-row tray-row"><div class="seg">${['normal', 'adv', 'dis'].map((m) => html`<button type="button" data-act="dmode" data-m="${m}" aria-pressed="${C.mode === m}">${m === 'normal' ? 'Normal' : m === 'adv' ? 'Adv' : 'Dis'}</button>`)}</div><span class="small muted">for d20s</span></div>
      <div class="tray-two"><label class="minif"><span>Rolls to</span><select id="rollTo">${TO.map(([k, l]) => html`<option value="${k}" ${K.rollTo() === k ? 'selected' : ''}>${l}</option>`)}</select></label>
        <label class="minif"><span>Speak as</span><select id="speakAs"><option value="">${meName()}</option>${heroes.map((c) => html`<option value="c:${c.id}" ${cur === 'c:' + c.id ? 'selected' : ''}>${c.name || 'Hero'}</option>`)}${sel && sel.kind !== 'pc' ? html`<option value="t:${sel.id}" ${cur === 't:' + sel.id ? 'selected' : ''}>${Board.tokInfo(sel).name}</option>` : ''}${cur[0] === 't' && (!sel || cur !== 't:' + sel.id) && S.tokens.has(cur.slice(2)) ? html`<option value="${cur}" selected>${speaker().who}</option>` : ''}${cur[0] === 'n' ? html`<option value="${cur}" selected>${cur.slice(2)}</option>` : ''}${S.dm ? html`<option value="+">Another name…</option>` : ''}</select></label></div>
      ${C.self ? html`<div class="notice"><span>Talking to yourself: nobody else sees what you send.</span><button type="button" class="btn btn-sm" data-act="self-off">Stop</button></div>` : ''}
      <form class="expr-row" data-form="expr"><div class="sug-box"><div class="sug" id="chatSug" hidden></div><textarea id="diceExpr" rows="1" placeholder="Say or roll something…" autocomplete="off" aria-label="Dice or message">${C.expr}</textarea></div><button type="submit" class="btn btn-primary">Send</button></form></div>`;
  }
  function render() {
    return html`<div class="panel-head"><h2>Dice and chat</h2><div class="btn-row"><button type="button" class="btn btn-ghost btn-sm btn-icon" data-act="raise" title="Raise your hand" aria-label="Raise your hand">${icon('hand')}</button><button type="button" class="btn btn-ghost btn-sm btn-icon" data-act="help" title="What you can type" aria-label="What you can type">?</button><button type="button" class="btn btn-ghost btn-sm btn-icon" data-act="chat-set" aria-label="Chat settings">${icon('gear')}</button></div></div>
      <div class="log-list" id="logList" data-kept></div>
      <div class="chat-dock">${trayHtml()}</div>`;
  }
  // The list, line by line: a new message adds its line and the others stay as they are, also while someone is typing.
  // Whoever has scrolled up to read stays there, until they say something themselves
  const empty = html`<div class="empty"><h3>No rolls yet</h3><p class="hint">Every roll and message at the table lands here, with each die shown.</p></div>`;
  function fill() {
    const p = K.panels.log.el;
    const box = p.querySelector('#logList');
    if (!box) return;
    const was = box._lines || new Map();
    const rows = entries().map((e, i) => [e.id || 'n' + i, (entryHtml(e) || '').__html || '', e.by === S.me.pk]);
    if (!rows.length) rows.push(['', empty.__html, false]);
    const now = new Map(rows.map(([id, h]) => [id, was.has(id) && was.get(id).h === h ? was.get(id) : { h, el: null, made: false }]));
    const gone = [...was].filter(([id, l]) => now.get(id) !== l).map(([, l]) => l);
    const fresh = rows.filter(([id]) => !now.get(id).made);
    if (!gone.length && !fresh.length) return;
    // measured before anything changes
    const atEnd = !was.size || fresh.some(([id, , mine]) => mine && !was.has(id)) || p.scrollHeight - p.scrollTop - p.clientHeight < 160;
    gone.forEach((l) => l.el && l.el.remove());
    if (fresh.length) {
      const mk = document.createElement('template');
      mk.innerHTML = fresh.map(([, h]) => `<i>${h}</i>`).join('');
      fresh.forEach(([id], i) => {
        const l = now.get(id);
        l.made = true;
        l.el = mk.content.children[i].firstElementChild;
      });
    }
    let next = box.firstElementChild;
    now.forEach((l) => {
      if (!l.el) return;
      if (l.el === next) next = next.nextElementSibling;
      else box.insertBefore(l.el, next);
    });
    box._lines = now;
    if (atEnd) scroll();
  }
  function scroll() {
    const p = K.panels.log && K.panels.log.el;
    if (p) p.scrollTop = p.scrollHeight;
  }
  function act(a, b) {
    switch (a) {
      case 'die': {
        const s = Number(b.dataset.s);
        const w = speaker().who;
        if (s === 20) K.rollD20(w, 'd20', 0, C.mode);
        else K.rollExpr(w, 'd' + s, '1d' + s);
        C.mode = 'normal';
        return true;
      }
      case 'dmode':
        C.mode = b.dataset.m;
        return true;
      case 'self-off':
        C.self = 0;
        return true;
      case 'raise':
        raiseHand();
        return false;
      case 'help':
        helpSheet();
        return false;
      case 'chat-set':
        settingsSheet();
        return false;
      case 'msg-hide': {
        const e = S.log.find((x) => x.id === b.dataset.id);
        if (e) Store.Act.patch('log', e.id, { hid: e.hid ? 0 : 1 });
        return false;
      }
    }
    return false;
  }
  function change(t) {
    if (t.id === 'rollTo') K.rollTo(t.value);
    if (t.id === 'speakAs') {
      if (t.value === '+') return askName();
      setAs(t.value);
    }
  }
  function setAs(v) {
    C.as = v || '';
    LS.set('tt.as', C.as[0] === 't' ? '' : C.as);
    K.renderPanel('log', true);
  }
  function askName() {
    Sheet.open({
      title: 'Speak as someone else',
      render: () => html`<label class="field"><span>Name</span><input type="text" id="asName" maxlength="40" placeholder="The innkeeper"></label><div class="btn-row end"><button type="button" class="btn btn-primary" data-act="ok">Use this name</button></div>`,
      act() {
        const v = String($('#asName').value || '').trim();
        Sheet.close(true);
        setAs(v ? 'n:' + v : '');
      },
    });
  }
  function raiseHand() {
    Store.Act.log({ kind: 'sys', who: meName(), label: `${speaker().who} raises a hand.`, hand: 1 });
    toast('The table sees your raised hand.');
    if (window.Sound) Sound.blip('hand');
  }

  /* ------------------------------------------------- numbers by name */
  // @{Thorin|ac}, @{selected|hp}, @{str_mod}: what a name means for a hero or a token
  function heroValue(ch, name) {
    const d = Store.derived(ch);
    if (!d) return null;
    const R = D.rules;
    const parts = String(name).split('|').map((x) => x.trim());
    const max = /^max$/i.test(parts[1] || '');
    const n = norm(parts[0]);
    const hp = Store.heroHp(ch);
    const ab = Core.ABILS.find((a) => n.startsWith(a) || n.startsWith(norm(Core.ABIL_NAME[a])));
    const simple = {
      name: ch.name, charactername: ch.name, tokenname: ch.name, level: d.level, pb: d.pb, proficiency: d.pb, proficiencybonus: d.pb, ac: d.ac, armorclass: d.ac, initiative: d.init, init: d.init, initiativebonus: d.init, speed: d.speed,
      hp: max ? hp.max : hp.hp, hitpoints: max ? hp.max : hp.hp, bar1: max ? hp.max : hp.hp, hpmax: hp.max, maxhp: hp.max, temphp: hp.tmp || 0, hptemp: hp.tmp || 0, passiveperception: d.passive, passivewisdom: d.passive, class: d.cls && d.cls.n, race: d.raceName, background: d.bgName,
      spelldc: d.cast ? d.cast.dc : null, spellsavedc: d.cast ? d.cast.dc : null, spellattack: d.cast ? d.cast.atk : null, spellattackbonus: d.cast ? d.cast.atk : null, spellmod: d.cast ? d.cast.mod : null, xp: Number(ch.xp) || 0, exhaustion: d.exh || 0, inspiration: ch.insp ? 1 : 0,
    };
    if (Object.prototype.hasOwnProperty.call(simple, n)) return simple[n];
    if (ab) {
      const rest = n.slice(n.startsWith(norm(Core.ABIL_NAME[ab])) ? norm(Core.ABIL_NAME[ab]).length : 3);
      if (!rest || rest === 'score') return d.scores[ab];
      if (rest === 'mod' || rest === 'modifier' || rest === 'bonus') return d.mods[ab];
      if (rest === 'save' || rest === 'savebonus' || rest === 'savingthrow') return d.saves[ab].bonus;
    }
    const sk = Object.keys(d.skills).find((k) => norm(k) === n || norm((R && R.skills[k] && R.skills[k].n) || '') === n || norm(k) + 'bonus' === n);
    if (sk) return d.skills[sk].bonus;
    const res = d.resources.find((r) => norm(r.n) === n || norm(r.key) === n);
    if (res) return max ? res.max : Math.max(0, res.max - ((ch.res || {})[res.key] || 0));
    const cl = (d.classes || []).find((c) => norm(c.n) + 'level' === n || norm(c.id) + 'level' === n);
    return cl ? cl.level : null;
  }
  function tokenValue(t, name) {
    const parts = String(name).split('|').map((x) => x.trim());
    const n = norm(parts[0]);
    const max = /^max$/i.test(parts[1] || '');
    if (n === 'tokenid') return t.id;
    if (t.kind === 'pc' && S.chars.has(t.char)) return heroValue(S.chars.get(t.char), name);
    const i = Board.tokInfo(t);
    if (['name', 'tokenname', 'charactername'].includes(n)) return i.name;
    if (['hp', 'hitpoints', 'bar1'].includes(n)) return max ? i.max : i.hp;
    if (n === 'hpmax' || n === 'maxhp') return i.max;
    if (n === 'ac' || n === 'armorclass') return i.ac;
    const bar = /^bar([23])$/.exec(n);
    const bars = listOf(t.bars);
    if (bar) return bars[bar[1] - 2] ? (max ? bars[bar[1] - 2].m : bars[bar[1] - 2].v) : null;
    const m = i.mon;
    if (!m) return null;
    const k = Core.ABILS.findIndex((a) => n.startsWith(a) || n.startsWith(norm(Core.ABIL_NAME[a])));
    if (k >= 0) {
      const a = Core.ABILS[k];
      if (/save/.test(n)) return m.saves && m.saves[a] != null ? m.saves[a] : Core.abMod(m.abil[k]);
      if (/mod/.test(n)) return Core.abMod(m.abil[k]);
      return m.abil[k];
    }
    if (n === 'cr') return m.cr;
    if (n === 'pb' || n === 'proficiencybonus') return m.pb;
    if (n === 'initiative' || n === 'init') return Core.abMod(m.abil[1]);
    const sk = m.skills && Object.keys(m.skills).find((x) => norm(x) === n);
    return sk ? m.skills[sk] : null;
  }
  const heroNamed = (n) => [...S.chars.values()].find((c) => norm(c.name) === norm(n)) || S.chars.get(n) || null;
  const tokenNamed = (n) => [...S.tokens.values()].find((t) => t.id === n || norm(Board.tokInfo(t).name) === norm(n)) || null;
  function ownHero() {
    if (C.as[0] === 'c' && S.chars.has(C.as.slice(2))) return S.chars.get(C.as.slice(2));
    return K.myHero();
  }
  const selToken = () => (Board.selected() ? S.tokens.get(Board.selected()) : null);
  function lookup(ctx) {
    return (who, name) => {
      if (!who) {
        const h = ownHero();
        return h ? heroValue(h, name) : null;
      }
      const w = norm(who);
      if (w === 'selected') return ctx.sel ? tokenValue(ctx.sel, name) : null;
      if (w === 'target') {
        const p = String(name).split('|');
        const t = p.length > 1 && ctx.targets[norm(p[0])] ? ctx.targets[norm(p[0])] : ctx.targets[''];
        return t ? tokenValue(t, p.length > 1 && ctx.targets[norm(p[0])] ? p.slice(1).join('|') : name) : null;
      }
      if (w === 'tracker') {
        const e = [...S.init.values()].find((x) => norm(UI.initVisual(x).name) === norm(name));
        return e ? e.val : null;
      }
      const h = heroNamed(who);
      if (h) return heroValue(h, name);
      const t = tokenNamed(who);
      return t ? tokenValue(t, name) : null;
    };
  }

  /* ---------------------------------------------------------- macros */
  const macroList = () => [...S.macros.values()].filter((m) => m.by === S.me.pk || m.vis === 'all').sort((a, b) => (Number(a.ord) || 0) - (Number(b.ord) || 0) || String(a.name).localeCompare(String(b.name)));
  const macroNamed = (n) => {
    const l = macroList();
    return l.find((m) => norm(m.name) === norm(n) && m.by === S.me.pk) || l.find((m) => norm(m.name) === norm(n)) || null;
  };
  // %{Thorin|Longsword}, %{selected|Bite}, %Longsword: use something from a sheet or stat block
  function runAbility(who, name, ctx) {
    const w = norm(who);
    const n = norm(name);
    let t = null;
    let ch = null;
    if (!w) ch = ownHero();
    else if (w === 'selected') t = ctx.sel;
    else if (w === 'target') t = ctx.targets[''];
    else {
      ch = heroNamed(who);
      if (!ch) t = tokenNamed(who);
    }
    if (t && t.kind === 'pc') ch = S.chars.get(t.char);
    if (ch) {
      const d = Store.derived(ch);
      if (!d) return false;
      const at = d.attacks.find((x) => norm(x.n) === n) || d.attacks.find((x) => norm(x.n).startsWith(n));
      const who2 = ch.name || 'Hero';
      if (at) {
        K.rollAttack(who2, at.n, at.hit, [[at.dmg, at.ty], ...(at.extra || [])], null, Hero.rollMode(d, ['attack']), null, d.critMin, { adv: at.adv, gwf: at.gwf, brutal: at.brutal });
        return true;
      }
      const sv = Core.ABILS.find((a) => n === a + 'save' || n === norm(Core.ABIL_NAME[a]) + 'save');
      if (sv) return K.rollD20(who2, Core.ABIL_NAME[sv] + ' save', d.saves[sv].bonus, Hero.rollMode(d, Hero.KEYS.save(sv))), true;
      const v = heroValue(ch, name);
      if (n === 'initiative' || n === 'init') return K.rollD20(who2, 'Initiative', d.init, Hero.rollMode(d, Hero.KEYS.init())), true;
      if (typeof v === 'number') return K.rollD20(who2, name, /^(str|dex|con|int|wis|cha)$/.test(n) || Core.ABILS.some((a) => norm(Core.ABIL_NAME[a]) === n) ? Core.abMod(v) : v), true;
      return false;
    }
    if (t && (S.dm || Board.ownsToken(t))) {
      const m = Board.tokInfo(t).mon;
      const acts = m ? [].concat(m.actions || [], m.legend || [], m.react || [], m.traits || []) : [];
      const x = acts.find((y) => norm(y.n) === n) || acts.find((y) => norm(y.n).startsWith(n));
      if (!x) return false;
      const dmg = listOf(x.dmg).map((y) => [String(y[0]).replace(/\s+/g, ''), y[1]]);
      const nm = Board.tokInfo(t).name;
      if (x.hit != null) K.rollAttack(nm, x.n, x.hit, dmg);
      else if (dmg.length) K.postRoll({ who: nm, label: x.n + (x.dc ? ` · DC ${x.dc[1]} ${Core.ABIL_SHORT[x.dc[0]] || ''} save` : ''), rolls: dmg.map((y) => K.mk(Core.roll(y[0]), 'Damage', y[1])) });
      else Store.Act.log({ kind: 'chat', who: nm, col: S.me.color, text: `**${x.n}.** ${x.d || ''}`.slice(0, 1500) });
      return true;
    }
    return false;
  }

  /* --------------------------------------------- running what was typed */
  const table = (n) => {
    const t = [...S.rolltables.values()].find((x) => norm(x.name) === norm(n));
    if (!t) return null;
    const r = Dice5.pickRow(t.rows);
    return r ? { t: String(r.t || ''), v: Number(r.v) || 0 } : null;
  };
  const deepRoll = (x, why) => Dice5.roll(x, { table, why });
  // questions and targets first, all on one sheet
  function ask(qs, names) {
    return new Promise((res) => {
      const st = { v: Object.fromEntries(qs.map((q) => [q.name, q.def])), t: {} };
      const toks = names.length ? [...S.tokens.values()].filter((t) => t.scene === Store.activeScene().id && (S.dm || !t.hidden)) : [];
      let done = false;
      if (names.length && !toks.length) {
        toast('There is nobody on this map to target.', 'warn');
        return res(null);
      }
      names.forEach((n) => (st.t[n] = toks[0].id));
      Sheet.open({
        title: qs.length ? 'Before you roll' : 'Choose a target',
        render: () => html`${names.map((n) => html`<div class="field"><span>${n ? n : 'Target'}</span><div class="list">${toks.map((t) => {
          const i = Board.tokInfo(t);
          return html`<button type="button" class="row tap" data-act="tgt" data-n="${n}" data-id="${t.id}" aria-pressed="${st.t[n] === t.id}">${disc(i.name, i.color, i.img, 'sm')}<span class="main"><span class="title">${i.name}</span></span>${st.t[n] === t.id ? icon('check') : ''}</button>`;
        })}</div></div>`)}
          ${qs.map((q, i) => html`<label class="field"><span>${q.name}</span>${q.kind === 'pick' ? html`<select data-q="${i}" id="mq${i}">${q.opts.map((o) => html`<option value="${o.v}" ${st.v[q.name] === o.v ? 'selected' : ''}>${o.n}</option>`)}</select>` : html`<input type="text" data-q="${i}" id="mq${i}" value="${st.v[q.name]}">`}</label>`)}
          <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go">Go</button></div>`,
        act(a, b, e, draw) {
          if (a === 'tgt') {
            st.t[b.dataset.n] = b.dataset.id;
            return draw();
          }
          if (a === 'go') {
            done = true;
            Sheet.close(true);
            res(st);
          }
        },
        input(t) {
          if (t.dataset.q != null) st.v[qs[t.dataset.q].name] = t.value;
        },
        change(t) {
          if (t.dataset.q != null) st.v[qs[t.dataset.q].name] = t.value;
        },
        onClose: () => !done && res(null),
      });
    });
  }
  async function send(text, opt) {
    const o = opt || {};
    text = String(text || '').trim();
    if (!text) return true;
    if (S.readOnly) {
      toast('You can watch this table but not write to it.', 'warn');
      return false;
    }
    if (text[0] === '`') return say({ kind: 'chat', text: text.slice(1).slice(0, 2000) });
    const ctx = { sel: o.sel || selToken(), targets: {} };
    text = Dice5.macros(text, (n) => {
      const m = macroNamed(n);
      return m ? m.text || '' : null;
    });
    const qs = [];
    // questions inside answers are asked too, up to three deep
    let probe = text;
    for (let i = 0; i < 3; i++) {
      const more = Dice5.queries(probe).filter((q) => !qs.some((x) => x.name === q.name));
      if (!more.length) break;
      qs.push(...more);
      probe = more.map((q) => (q.opts || []).map((x) => x.v).join(' ')).join(' ');
    }
    const names = [];
    text.replace(/[@%]\{target\|([^{}]*)\}/gi, (all, b) => {
      const p = b.split('|');
      const n = all[0] === '@' && p.length > 1 && !/^max$/i.test(p[p.length - 1] === p[1] && p.length === 2 ? p[1] : '') ? p[0].trim() : '';
      if (!names.includes(n)) names.push(n);
    });
    if (qs.length || names.length) {
      const st = await ask(qs, names);
      if (!st) return false;
      for (let i = 0; i < 3; i++) text = Dice5.answer(text, st.v);
      names.forEach((n) => (ctx.targets[norm(n)] = S.tokens.get(st.t[n])));
      if (!ctx.targets[''] && names.length) ctx.targets[''] = ctx.targets[norm(names[0])];
    }
    const missing = [];
    const quiet = /&\{noerror\}/i.test(text);
    text = Dice5.attrs(text, lookup(ctx), missing).replace(/&\{noerror\}/gi, '').replace(/&amp;/g, '&').replace(/&#124;/g, '|').replace(/&#44;/g, ',').replace(/&#125;/g, '}');
    if (missing.length && !quiet) toast(`I couldn’t find ${missing.slice(0, 3).map((x) => '@{' + x + '}').join(', ')}${/selected/i.test(missing.join()) && !ctx.sel ? ' (select a token first)' : ''}. It counted as 0.`, 'warn');
    let ok = true;
    // a template may run over several lines: it is one message
    const lines = /&\{template:/.test(text) ? [text.replace(/\n+/g, ' ')] : text.split('\n');
    for (const l of lines.map((x) => x.trim()).filter(Boolean).slice(0, 30)) if ((await line(l, ctx)) === false) ok = false;
    return ok;
  }
  const NEED_DM = 'Only the DM can do that.';
  function say(e, extra) {
    const sp = e.ooc ? { who: meName(), col: S.me.color } : speaker();
    const doc = Object.assign({ who: sp.who, col: sp.col }, sp.ch ? { ch: sp.ch } : {}, sp.mon ? { mon: sp.mon } : {}, e, extra || {});
    if (C.self) {
      C.local.push(Object.assign({ id: Store.uid('x'), ts: Date.now(), by: S.me.pk, mine: 1 }, doc));
      K.schedule('log');
      return true;
    }
    if (JSON.stringify(doc).length > 60000) {
      toast('That message is too long.', 'warn');
      return false;
    }
    Store.Act.log(doc);
    return true;
  }
  // text with [[inline rolls]] and perhaps a template -> a message
  function compose(text, base) {
    const inl = Dice5.inline(text, { table });
    if (inl.err != null) {
      let w = '';
      deepRoll(inl.err, (m) => (w = m));
      toast(`I can’t read the roll [[${String(inl.err).slice(0, 60)}]]. ${w}`, 'warn');
      return null;
    }
    const rolls = inl.rolls.map((r) => K.mk(r, ''));
    const tp = Dice5.template(inl.text);
    if (tp) return Object.assign({}, base, { kind: 'tpl', title: tp.title, rows: tp.rows, rolls }, tp.rest ? { text: tp.rest } : {});
    return Object.assign({}, base, { text: inl.text.slice(0, 4000) }, rolls.length ? { rolls } : {});
  }
  function trackerSet(mode, total, ctx) {
    const t = ctx.sel;
    if (!t) return toast('Select a token first to change its place in the turn order.', 'warn');
    const e = [...S.init.values()].find((x) => x.tok === t.id || (t.kind === 'pc' && x.char === t.char));
    const v = mode === '+' && e ? (Number(e.val) || 0) + total : mode === '-' && e ? (Number(e.val) || 0) - total : total;
    if (e) return Store.Act.initPatch(e.id, { val: v });
    const i = Board.tokInfo(t);
    Store.Act.initSet(null, Object.assign({ name: i.name, val: v, dex: i.mon ? Core.abMod(i.mon.abil[1]) : 0, kind: t.kind === 'pc' ? 'pc' : 'monster', tok: t.id, hidden: t.hidden ? 1 : 0, ts: Date.now() }, t.kind === 'pc' ? { char: t.char } : {}));
  }
  async function line(text, ctx) {
    // an ability on a line of its own
    const ab = /^%\{([^{}|]*\|)?([^{}]+)\}$/.exec(text) || /^%()([A-Za-z0-9_' -]+)$/.exec(text);
    if (ab) {
      if (!runAbility((ab[1] || '').replace(/\|$/, ''), ab[2], ctx)) {
        toast(`Nothing called “${ab[2]}” there to use.`, 'warn');
        return false;
      }
      return true;
    }
    const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text);
    const cmd = m ? m[1].toLowerCase() : '';
    let arg = m ? (m[2] || '').trim() : text;
    // "Name with spaces" text
    const quoted = () => {
      const q = /^"([^"]+)"\s*([\s\S]*)$/.exec(arg) || /^(\S+)\s*([\s\S]*)$/.exec(arg);
      return q ? [q[1], q[2].trim()] : ['', ''];
    };
    const dice = (extra) => {
      let w = '';
      const tr = /&\{tracker(?::([+-]))?\}/i.exec(arg);
      const clean = arg.replace(/&\{tracker(?::[+-])?\}/gi, '').trim();
      // [[inline]] parts inside a roll become their totals
      const pre = Dice5.inline(clean, { table });
      const src = pre.err != null ? clean : pre.text.replace(/\u0001(\d+)\u0002/g, (x, i) => String(pre.rolls[i].t));
      const r = deepRoll(src, (x) => (w = x));
      if (!r) {
        toast(w ? w + '.' : 'That isn’t a roll I can read. Try 2d6+3.', 'warn');
        return false;
      }
      const sp = speaker();
      const e = Object.assign({ who: sp.who, col: sp.col, label: r.rest || r.e, rolls: [K.mk(r, '')] }, sp.ch ? { ch: sp.ch } : {}, extra || {});
      if (C.self) say(Object.assign({ kind: 'roll' }, e));
      else K.postRoll(e);
      if (tr) trackerSet(tr[1], r.t, ctx);
      return true;
    };
    switch (cmd) {
      case 'r': case 'roll':
        return dice();
      case 'gmroll': case 'gr': case 'dmroll':
        return dice({ priv: 1 });
      case 'sr': case 'secretroll':
        return dice({ to: ['dm'], sec: 1 }) && (S.dm || toast('Rolled in secret. Only the DM sees the result.'), true);
      case 'ssr': case 'supersecretroll':
        return dice({ to: ['dm'], sec: 2 }) && (S.dm || toast('Sent to the DM.'), true);
      case 'w': case 'whisper': case 'reply': {
        let who;
        if (cmd === 'reply') {
          who = C.reply;
          if (!who) return toast('Nobody has whispered to you yet.', 'warn'), false;
        } else {
          const [n, rest] = quoted();
          // names without quotes may have spaces: take the longest that fits
          who = null;
          if (arg[0] !== '"') {
            const ws = arg.split(/\s+/);
            for (let k = Math.min(4, ws.length - 1); k > 1 && !who; k--) {
              const nm = norm(ws.slice(0, k).join(' '));
              const hit = [...people()].find(([, v]) => norm(v) === nm) || [...S.chars.values()].filter((c) => c.owner && norm(c.name) === nm).map((c) => [c.owner])[0];
              if (hit) {
                who = hit[0];
                arg = ws.slice(k).join(' ');
              }
            }
          }
          if (!who) {
            who = findPerson(n);
            arg = rest;
          }
          if (!who) return toast(`I can’t find “${n}” to whisper to.`, 'warn'), false;
        }
        if (!arg) return toast('Type what to whisper after the name.', 'warn'), false;
        const rr = /^\/r(?:oll)?\s+([\s\S]+)$/i.exec(arg);
        if (rr) {
          arg = rr[1];
          return dice({ to: [who] });
        }
        const e = compose(arg, { kind: 'chat', to: [who] });
        return e ? say(e) : false;
      }
      case 'em': case 'me': case 'emote': {
        const e = compose(arg, { kind: 'em' });
        return e ? say(e) : false;
      }
      case 'ooc': case 'o': {
        const e = compose(arg, { kind: 'chat', ooc: 1 });
        return e ? say(e) : false;
      }
      case 'desc': {
        if (!S.dm) return toast(NEED_DM, 'warn'), false;
        const e = compose(arg, { kind: 'desc' });
        return e ? say(e) : false;
      }
      case 'as': case 'emas': {
        if (!S.dm) return toast(NEED_DM, 'warn'), false;
        const [n, rest] = quoted();
        if (!rest) return toast('Write /as "Name" and then the words.', 'warn'), false;
        const e = compose(rest, { kind: cmd === 'as' ? 'chat' : 'em' });
        return e ? say(e, { who: n.slice(0, 40), ch: null, mon: null }) : false;
      }
      case 'talktomyself':
        C.self = /^off$/i.test(arg) ? 0 : /^on$/i.test(arg) ? 1 : C.self ? 0 : 1;
        K.renderPanel('log', true);
        return true;
      case 'pausemovement': case 'resumemovement': case 'togglepausemovement': {
        if (!S.dm) return toast(NEED_DM, 'warn'), false;
        const on = cmd[0] === 'p' ? 1 : cmd[0] === 'r' ? 0 : S.game.pause ? 0 : 1;
        Store.Act.setGame({ pause: on });
        Store.Act.log({ kind: 'sys', who: meName(), label: on ? 'The DM paused movement.' : 'Movement is open again.' });
        return true;
      }
      case 'raisehand':
        raiseHand();
        return true;
      case 'fx': {
        const [name, ...ids] = arg.split(/\s+/);
        const [k, c] = String(name || '').toLowerCase().split('-');
        const mineN = Fx.own().findIndex((x) => norm(x.n) === norm(name));
        const kind = mineN >= 0 ? 'own:' + mineN : Object.keys(Fx.KINDS).find((x) => norm(x) === norm(k) || norm(Fx.KINDS[x]) === norm(k));
        if (!kind) return toast('Effects are: ' + Object.keys(Fx.KINDS).join(', ') + '.', 'warn'), false;
        const at = (id) => {
          const t = id && (S.tokens.get(id) || tokenNamed(id.replace(/_/g, ' ')));
          return t ? Board.x.geo.tokenCenter(t) : null;
        };
        const p = at(ids[0]) || (ctx.sel && Board.x.geo.tokenCenter(ctx.sel)) || Board.x.cellCenter(...Board.viewCenterCell());
        const q = at(ids[1]) || (ctx.targets[''] && Board.x.geo.tokenCenter(ctx.targets[''])) || [p[0] + 1, p[1]];
        Fx.send(Object.assign(Fx.pick(kind), { c: Fx.COLORS[c] ? c : 'fire', x: Math.round(p[0]), y: Math.round(p[1]), x2: Math.round(q[0]), y2: Math.round(q[1]), s: 1 }));
        return true;
      }
      case 'table': case 't': {
        const t = [...S.rolltables.values()].find((x) => norm(x.name) === norm(arg));
        if (!t) return toast(`There’s no roll table called “${arg}”.`, 'warn'), false;
        Table.rollTable(t);
        return true;
      }
      case 'deal': case 'draw':
        return Table.drawByName(arg);
      case 'help':
        helpSheet();
        return true;
      case '':
        break;
      default:
        toast(`“/${cmd}” isn’t a command here. Type /help to see them all.`, 'warn');
        return false;
    }
    // plain dice still roll without a command
    if (Core.parseDice(text) || (/\d*d(\d|f|\()|\dt\[/i.test(text) && Dice5.isRoll(text) && !(deepRoll(text) || { rest: 1 }).rest)) return dice();
    const e = compose(text, { kind: 'chat' });
    return e ? say(e) : false;
  }
  function submit(input) {
    const text = String(input.value || '');
    if (!text.trim()) return;
    hideSug();
    if (C.hist[0] !== text) C.hist = [text].concat(C.hist).slice(0, 50);
    C.hi = -1;
    input.value = '';
    C.expr = '';
    send(text).then((ok) => {
      // a command that couldn't be read comes back to be fixed
      if (ok === false && !Sheet.cur) {
        const i = $('#diceExpr');
        if (i && !i.value) {
          i.value = text;
          C.expr = text;
        }
      }
    });
  }

  /* ------------------------------------------------ typing: suggestions */
  const CMDS = [['/r 2d6+3', 'Roll dice'], ['/gmroll 1d20', 'Roll for you and the DM'], ['/sr 1d20', 'Roll in secret for the DM'], ['/w ', 'Whisper to someone'], ['/reply ', 'Answer the last whisper'], ['/em ', 'Do something, not say it'], ['/ooc ', 'Speak as yourself'], ['/fx explode-fire', 'Show an effect'], ['/table ', 'Roll on a table'], ['/draw ', 'Draw a card'], ['/raisehand', 'Raise your hand'], ['/talktomyself', 'Try things nobody else sees'], ['/help', 'Everything you can type']];
  const DM_CMDS = [['/desc ', 'Describe the scene'], ['/as "Name" ', 'Speak as anyone'], ['/emas "Name" ', 'Act as anyone'], ['/pausemovement', 'Stop players moving'], ['/resumemovement', 'Let players move'], ['/ssr 1d20', 'A roll only the DM sees']];
  let sug = { list: [], at: 0, from: 0 };
  function hideSug() {
    const el = $('#chatSug');
    if (el) el.hidden = true;
    sug.list = [];
  }
  function suggest(inp) {
    const pos = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
    const before = inp.value.slice(0, pos);
    let list = [];
    let from = 0;
    let m;
    if ((m = /^\/(?:w|whisper)\s+"?([^"\n]*)$/i.exec(before))) {
      from = before.length - m[1].length - (/"[^"]*$/.test(before) ? 1 : 0);
      const seen = new Set();
      list = [['gm', 'The DM']].concat([...people()].filter(([id]) => id !== S.me.pk).map(([, n]) => ['"' + n + '"', n])).filter(([v]) => !seen.has(v) && seen.add(v)).filter(([, n]) => !m[1] || norm(n).startsWith(norm(m[1]))).map(([v, n]) => [v + ' ', n]);
    } else if ((m = /(^|\n)(\/[a-z]*)$/i.exec(before))) {
      from = before.length - m[2].length;
      list = CMDS.concat(S.dm ? DM_CMDS : []).filter(([c]) => c.startsWith(m[2].toLowerCase()));
    } else if ((m = /#([A-Za-z0-9_-]*)$/.exec(before))) {
      from = before.length - m[0].length;
      list = macroList().filter((x) => norm(x.name).startsWith(norm(m[1]))).map((x) => [/^[A-Za-z0-9_-]+$/.test(x.name) ? '#' + x.name : '#{' + x.name + '}', 'Macro']);
    } else if ((m = /@\{([^{}|]*)$/.exec(before)) || (m = /@()$/.exec(before))) {
      from = before.length - m[0].length;
      const q = norm(m[1]);
      list = ['selected|', 'target|'].concat([...S.chars.values()].map((c) => (c.name || '') + '|'), ['str_mod', 'dex_mod', 'con_mod', 'int_mod', 'wis_mod', 'cha_mod', 'pb', 'level', 'ac', 'hp', 'spell_attack', 'spell_dc', 'initiative', 'perception', 'stealth', 'athletics'])
        .filter((x) => !q || norm(x).startsWith(q)).map((x) => ['@{' + x + (x.endsWith('|') ? '' : '}'), x.endsWith('|') ? 'Then a value, like ac' : 'Your hero']);
    } else if ((m = /@\{([^{}|]+)\|([^{}]*)$/.exec(before))) {
      from = before.length - m[2].length;
      list = ['name', 'ac', 'hp', 'hp|max', 'str_mod', 'dex_mod', 'con_mod', 'int_mod', 'wis_mod', 'cha_mod', 'str_save', 'dex_save', 'con_save', 'wis_save', 'pb', 'level', 'initiative', 'perception', 'stealth'].filter((x) => norm(x).startsWith(norm(m[2]))).map((x) => [x + '}', m[1]]);
    } else if ((m = /%\{?([A-Za-z0-9 '_-]*)$/.exec(before)) && !/\d\s*%$/.test(before)) {
      from = before.length - m[0].length;
      const h = ownHero();
      const d = h && Store.derived(h);
      list = (d ? d.attacks.map((x) => x.n).concat((D.rules ? Object.values(D.rules.skills) : []).map((x) => x.n), Core.ABILS.map((a) => Core.ABIL_NAME[a] + ' save')) : []).filter((x) => norm(x).startsWith(norm(m[1]))).map((x) => ['%{' + (h.name || '') + '|' + x + '}', 'From the sheet']);
    }
    const el = $('#chatSug');
    if (!el) return;
    sug = { list: list.slice(0, 8), at: 0, from };
    el.hidden = !sug.list.length;
    drawSug();
  }
  function drawSug() {
    const el = $('#chatSug');
    if (el && !el.hidden) el.innerHTML = sug.list.map(([v, n], i) => `<button type="button" data-sug="${i}" class="${i === sug.at ? 'on' : ''}"><b>${esc(v.trim())}</b><span>${esc(n)}</span></button>`).join('');
  }
  function takeSug(i, inp) {
    const s = sug.list[i];
    const el = inp || $('#diceExpr');
    if (!s || !el) return;
    const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
    el.value = el.value.slice(0, sug.from) + s[0] + el.value.slice(pos);
    C.expr = el.value;
    const p = sug.from + s[0].length;
    el.focus();
    el.setSelectionRange(p, p);
    hideSug();
    if (s[0].endsWith('|')) suggest(el);
  }
  function grow(t) {
    t.style.height = 'auto';
    t.style.height = Math.min(140, t.scrollHeight + 2) + 'px';
  }
  function input(t) {
    if (t.id !== 'diceExpr') return;
    C.expr = t.value;
    grow(t);
    suggest(t);
  }
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('[data-sug]');
    if (b) {
      e.preventDefault();
      takeSug(Number(b.dataset.sug));
    } else if (!(e.target.id === 'diceExpr')) hideSug();
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t || t.id !== 'diceExpr' || e.isComposing) return;
    const open = sug.list.length && !($('#chatSug') || {}).hidden;
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      sug.at = (sug.at + (e.key === 'ArrowDown' ? 1 : -1) + sug.list.length) % sug.list.length;
      return drawSug();
    }
    if (open && e.key === 'Tab') {
      e.preventDefault();
      return takeSug(sug.at, t);
    }
    if (open && e.key === 'Escape') {
      e.stopPropagation();
      return hideSug();
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const f = t.closest('form');
      if (f) f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return;
    }
    if ((e.key === 'ArrowUp' && (!t.value || C.hi >= 0)) || (e.key === 'ArrowDown' && C.hi >= 0)) {
      const n = Math.max(-1, Math.min(C.hist.length - 1, C.hi + (e.key === 'ArrowUp' ? 1 : -1)));
      if (n === C.hi) return;
      e.preventDefault();
      C.hi = n;
      t.value = n < 0 ? '' : C.hist[n];
      C.expr = t.value;
      grow(t);
    }
  }, true);

  // links and buttons inside messages, pages and notes
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-link]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const v = b.dataset.v;
    if (b.dataset.link === 'pageid') return Table.openPage(v);
    if (b.dataset.link === 'page') {
      const j = [...S.journal.values()].find((x) => norm(x.title) === norm(v));
      return j ? Table.openPage(j.id) : toast(`There’s no page called “${v}” that you can open.`, 'warn');
    }
    // ~Name: a macro, or something on a sheet as "Thorin|Longsword"; ~/w gm …: a command
    if (v[0] === '/') return send(v);
    const m = v.includes('|') ? null : macroNamed(v);
    send(m ? m.text : '%{' + v + '}');
  }, true);

  /* ---------------------------------------------------------- sheets */
  function helpSheet() {
    const row = (a, b) => html`<div class="kv"><code>${a}</code><span>${b}</span></div>`;
    Sheet.open({
      title: 'What you can type',
      wide: true,
      render: () => html`<div class="card"><h3>Dice</h3>${row('2d6+3', 'Rolls. /r before it works too.')}${row('4d6kh3 · 2d20kl1 · 4d6dl1', 'Keep or drop the highest or lowest')}${row('3d6! · 5d6!! · 5d6!p', 'Exploding dice, added together, or one less each time')}${row('2d6r1 · 2d6ro<2', 'Roll again: every time, or once')}${row('6d6>4 · 6d6>4f1', 'Count successes, take away failures')}${row('{4d6,3d8}kh1', 'Groups: keep the best one')}${row('4dF · 1d20cs>19 · 5d6s · 8d6m2', 'Fate dice, own critical range, sorted, matches')}${row('floor(7/2) · (2+3)*4 · 2**3 · 7%3', 'Sums')}${row('1t[Treasure]', 'A result from a roll table')}</div>
        <div class="card"><h3>Talking</h3>${row('/w "Name" hello', 'Whisper. /w gm goes to the DM, /reply answers.')}${row('/em waves', 'Do something')}${row('/ooc back in 5', 'Speak as yourself')}${S.dm ? html`${row('/desc The door creaks…', 'Describe the scene')}${row('/as "Innkeeper" Welcome!', 'Speak as anyone. /emas to act.')}` : ''}${row('**bold** *italic* `code`', 'Formatting. Links: [words](https://…)')}${row('It hits for [[2d6+3]]', 'A roll inside a sentence')}${row('[Map](page:Old mill)', 'A link to a journal page')}${row('[Attack](~Thorin|Longsword)', 'A button that rolls')}</div>
        <div class="card"><h3>Secret and special</h3>${row('/gmroll 1d20', 'Only you and the DM see it')}${row('/sr 1d20', 'Only the DM sees it. /ssr doesn’t even note it for you.')}${row('/fx explode-fire', 'An effect at the selected token')}${row('/table Weather · /draw Tarot', 'Roll on a table, draw a card')}${row('/raisehand', 'Raise your hand')}${row('/talktomyself', 'Try rolls out where nobody sees them')}${S.dm ? row('/pausemovement · /resumemovement', 'Stop players moving tokens') : ''}</div>
        <div class="card"><h3>Macros and numbers</h3>${row('#name · #{long name}', 'Run a saved macro')}${row('%{Thorin|Longsword}', 'Use an attack, skill or save from a sheet')}${row('@{str_mod} · @{Thorin|ac}', 'A number from a hero')}${row('@{selected|hp} · @{target|ac}', 'From the selected token, or one you pick')}${row('?{How many?|1}', 'Asks before rolling. ?{Weapon|Sword,1d8|Dagger,1d4} gives choices.')}${row('1d20+2 &{tracker}', 'Puts the result in the turn order')}${row('&{template:default} {{name=Axe}} {{Hit=[[1d20+5]]}}', 'A tidy box with rows')}<p class="hint">Shift+Enter makes a new line; each line runs by itself. The up arrow brings back what you sent before.</p></div>`,
    });
  }
  function settingsSheet() {
    const chip = (k, on, l) => html`<button type="button" class="chip" data-act="t" data-k="${k}" aria-pressed="${!!on}">${l}</button>`;
    const X = window.Sound ? Sound.set : {};
    Sheet.open({
      title: 'Chat, dice and sound',
      render: () => html`<div class="field"><span>Chat</span><div class="chips">${chip('time', ST.time, 'Times')}${chip('ava', ST.ava, 'Pictures')}${chip('bar', ST.bar, 'Macro bar on the map')}</div></div>
        <div class="field"><span>Dice and sounds on this device</span><div class="chips">${chip('dice3d', X.dice3d, '3D dice')}${chip('on', X.on, 'Table sounds')}${chip('mute', !X.mute, 'Music')}</div></div>
        <label class="field"><span>Sound volume</span><input type="range" id="sVol" min="0" max="1" step="0.05" value="${X.vol}"></label>
        <label class="field"><span>Music volume</span><input type="range" id="sMus" min="0" max="1" step="0.05" value="${X.music}"></label>
        <div class="btn-row"><button type="button" class="btn btn-sm" data-act="arch">${icon('scroll')} Everything said and rolled</button>${K.inClaude() ? '' : html`<button type="button" class="btn btn-sm" data-act="pop">Open chat in its own window</button>`}<button type="button" class="btn btn-sm btn-ghost" data-act="clear-me">Clear only my view</button>${S.dm ? html`<button type="button" class="btn btn-danger btn-sm" data-act="clear">Clear for everyone</button>` : ''}</div>`,
      act(a, b, e, draw) {
        if (a === 't') {
          const k = b.dataset.k;
          if (k in X) Sound.save({ [k]: X[k] ? 0 : 1 });
          else saveST({ [k]: ST[k] ? 0 : 1 });
          renderBar();
          K.renderPanel('log', true);
          return draw();
        }
        if (a === 'arch') return archive();
        if (a === 'pop') return UI.popOut('log');
        if (a === 'clear-me') {
          C.local = [];
          LS.set('tt.logfrom.' + S.camp, Date.now());
          Sheet.close(true);
          return K.renderPanel('log', true);
        }
        if (a === 'clear') return confirmSheet('Clear the dice log?', 'All rolls and messages disappear for everyone.', 'Clear log', () => Store.Act.clearLog());
      },
      input(t) {
        if (t.id === 'sVol') Sound.save({ vol: Number(t.value) });
        if (t.id === 'sMus') Sound.save({ music: Number(t.value) });
      },
    });
  }
  function archive() {
    const st = { list: null, q: '', n: 200 };
    Sheet.open({
      title: 'Everything said and rolled',
      wide: true,
      render() {
        if (!st.list) return html`<p class="hint">Gathering the log…</p>`;
        const q = st.q.toLowerCase();
        const list = st.list.filter((e) => !q || plain(e).toLowerCase().includes(q));
        return html`<div class="btn-row"><input type="search" id="arQ" value="${st.q}" placeholder="Search" aria-label="Search the log" style="flex:1"><button type="button" class="btn btn-sm" data-act="save">Save as text</button></div>
          <p class="hint">${plural(list.length, 'entry', 'entries')}${list.length > st.n ? `, the newest ${st.n} shown` : ''}.</p>
          <div class="log-list">${list.slice(-st.n).map((e) => html`<div>${html`<div class="small muted">${fullTime(new Date(e.ts || 0))}</div>`}${entryHtml(Object.assign({}, e, { id: null }))}</div>`)}</div>`;
      },
      act(a, b, e, draw) {
        if (a === 'save') K.saveFile(`tavern-table-chat-${K.stamp()}.txt`, st.list.map((x) => `[${fullTime(new Date(x.ts || 0))}] ${plain(x)}`).join('\n'));
        void draw;
      },
      input(t, draw) {
        if (t.id === 'arQ') {
          st.q = t.value;
          draw();
        }
      },
    });
    Store.allDocs('log').then((l) => {
      st.list = l.filter(canSee).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (Sheet.cur) Sheet.cur.draw();
    }).catch(() => {
      st.list = entries();
      if (Sheet.cur) Sheet.cur.draw();
    });
  }
  function openDice() {
    Sheet.open({
      title: 'Dice and chat',
      live: ['log'],
      render: () => html`<div class="log-list">${entries().slice(-6).map(entryHtml)}</div>${trayHtml()}`,
      act(a, b, e, draw) {
        if (act(a, b, e)) draw();
      },
      input,
      change,
      submit(form, draw) {
        const inp = form.querySelector('#diceExpr');
        if (!inp) return;
        submit(inp);
        if (Sheet.cur) Sheet.cur.typing = false;
        if (Sheet.cur) draw();
        const again = $('#diceExpr');
        if (again) again.focus();
      },
    });
  }

  /* -------------------------------------------------------- macro bar */
  function renderBar() {
    let el = $('#macroBar');
    if (!el) {
      const board = document.getElementById('board');
      if (!board) return;
      el = document.createElement('div');
      el.id = 'macroBar';
      el.setAttribute('role', 'toolbar');
      el.setAttribute('aria-label', 'Macros');
      board.appendChild(el);
      ['pointerdown', 'wheel', 'dblclick'].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()));
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        e.stopPropagation();
        const m = S.macros.get(b.dataset.m);
        if (!m) return;
        if (e.shiftKey) return Table.editMacro(m.id);
        send(m.text);
      });
    }
    const hide = LS.get('tt.barOff', []);
    const list = ST.bar && !S.readOnly ? macroList().filter((m) => m.bar && !hide.includes(m.id)).slice(0, 30) : [];
    el.hidden = !list.length;
    document.body.classList.toggle('has-macros', !!list.length);
    K.setHTML(el, list.map((m) => html`<button type="button" class="mbtn" data-m="${m.id}" style="--c:${safeColor(m.color) || '#e0a02f'}">${m.name || 'Macro'}</button>`));
    document.getElementById('board').classList.toggle('has-bar', !el.hidden);
  }
  // macros the person marked to show when a token is selected
  const tokenActions = (t) => (S.dm || Board.ownsToken(t) ? macroList().filter((m) => m.tok) : []);

  /* ------------------------------------------------------ new entries */
  function arrived(fresh, viewing) {
    let note = false;
    fresh.forEach((e) => {
      if (Date.now() - (e.ts || 0) > 60000 || !canSee(e)) return;
      if (e.by === S.me.pk) return;
      note = true;
      if (Array.isArray(e.to) && e.kind !== 'roll') {
        C.reply = e.by;
        if (window.Sound) Sound.blip('whisper');
        return toast(`${e.who || 'Someone'} whispers: ${plain(e).replace(/^[^:]*: /, '').slice(0, 140)}`, null, { color: '#93bbff', ms: 7000 });
      }
      if (e.hand && S.dm) {
        if (window.Sound) Sound.blip('hand');
        return toast(e.label, null, { ms: 6000 });
      }
      if (e.kind === 'page' && e.pop) return Table.shown(e);
      if (e.kind === 'roll') {
        const wait = window.Dice3D ? Dice3D.show(e) : 0;
        if (!viewing) setTimeout(() => K.rollToast(e), wait);
        return;
      }
      if (window.Sound && e.kind !== 'sys') Sound.blip(e.kind === 'card' ? 'card' : 'msg');
      if (!viewing && e.kind !== 'sys') toast(plain(e).slice(0, 140), null, { color: safeColor(e.col) || undefined });
    });
    return note;
  }

  return { ST, C, render, act, change, input, submit, scroll, fill, entryHtml, openDice, send, say, speaker, people, nameOf, macroList, macroNamed, renderBar, tokenActions, arrived, helpSheet, settingsSheet, rich, norm, canSee, plain, raiseHand, heroValue };
})();
window.Chat = Chat;
