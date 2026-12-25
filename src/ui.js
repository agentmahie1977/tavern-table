/* ===================================================================
   ui.js — panels, sheets and rolls: heroes (builder + sheet), the
   encounter builder, combat tracker, dice log, scenes, settings.
   =================================================================== */
const UI = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const $ = (q, el) => (el || document).querySelector(q);

  /* ------------------------------------------------------ html utils */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // trusted markup is a Raw; a plain object from shared data that merely has an __html key is escaped like any other text
  class Raw {
    constructor(s) {
      this.__html = String(s);
    }
  }
  const raw = (s) => new Raw(s);
  const listOf = (v) => (Array.isArray(v) ? v : []);
  const val = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Raw ? v.__html : esc(v));
  function html(strings, ...vals) {
    let out = strings[0];
    for (let i = 0; i < vals.length; i++) out += val(vals[i]) + strings[i + 1];
    return raw(out);
  }
  // only touches the page when the markup really changed (tabs and the people dots are redrawn very often)
  const setHTML = (el, h) => {
    const str = typeof h === 'string' ? h : val(h);
    if (el._html === str) return;
    el._html = str;
    el.innerHTML = str;
  };
  const setText = (el, t) => {
    if (el && el.textContent !== t) el.textContent = t;
  };
  const icon = (id) => raw(`<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`);
  const initials = Board.initials;
  const safeColor = Board.safeColor;
  const safeImg = Board.safeImg;
  const fmtMod = Core.fmtMod;
  const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b || a + 's');
  const isWide = () => window.matchMedia('(min-width: 960px)').matches;
  const titleCase = (s) => String(s || '').replace(/\b[a-z]/g, (c) => c.toUpperCase());

  function disc(name, color, img, cls) {
    const im = safeImg(img);
    return html`<span class="disc ${cls || ''}" style="--c:${safeColor(color) || '#8fb0a5'}">${im ? raw(`<img alt="" src="${esc(im)}">`) : initials(name)}</span>`;
  }
  function hpBar(hp, max) {
    if (!max) return '';
    const r = Math.max(0, Math.min(1, hp / max));
    return html`<div class="hpbar"><i class="${r <= 0.25 ? 'low' : r <= 0.5 ? 'mid' : ''}" style="width:${Math.round(r * 100)}%"></i></div>`;
  }
  function healthWord(hp, max) {
    if (!max) return '';
    if (hp <= 0) return 'Down';
    const r = hp / max;
    return r >= 1 ? 'Unhurt' : r > 0.5 ? 'Hurt' : 'Bloodied';
  }

  /* ------------------------------------------------------- formatted text */
  // a small, safe markdown: everything is escaped first, and only https links come through
  function mdLine(t) {
    const code = [];
    let s = esc(t).replace(/`([^`]+)`/g, (m, c) => '\u0001' + (code.push(c) - 1) + '\u0001');
    s = s.replace(/\[([^\]\n]{1,200})\]\((https:\/\/[^\s()<>]{1,600})\)/g, (m, l, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${l}</a>`);
    s = s.replace(/\*\*\*(\S(?:[^*]*\S)?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(\S(?:[^*]*\S)?)\*\*/g, '<b>$1</b>').replace(/(^|[^\w*])\*(\S(?:[^*]*\S)?)\*(?![\w*])/g, '$1<i>$2</i>').replace(/(^|[^\w_])_(\S(?:[^_]*\S)?)_(?!\w)/g, '$1<i>$2</i>').replace(/~~(\S(?:[^~]*\S)?)~~/g, '<s>$1</s>');
    return s.replace(/\u0001(\d+)\u0001/g, (m, i) => `<code>${code[i]}</code>`);
  }
  function md(text) {
    const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    const out = [];
    let para = [];
    let list = null;
    const flush = () => {
      if (para.length) out.push('<p>' + para.map(mdLine).join('<br>') + '</p>');
      para = [];
      if (list) out.push(`<${list.t}>${list.i.map((x) => '<li>' + mdLine(x) + '</li>').join('')}</${list.t}>`);
      list = null;
    };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      let m;
      if (!l.trim()) flush();
      else if ((m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(l))) {
        flush();
        out.push(`<h4 class="md-h${Math.min(3, m[1].length)}">${mdLine(m[2])}</h4>`);
      } else if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] || '') && /-/.test(lines[i + 1])) {
        flush();
        const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((x) => mdLine(x.trim()));
        const head = cells(l);
        const rows = [];
        for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
        i--;
        out.push(`<div class="tbl"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
        flush();
        out.push('<hr>');
      } else if ((m = /^\s*(?:[-*•]|(\d{1,3})[.)])\s+(.+)$/.exec(l))) {
        const t = m[1] ? 'ol' : 'ul';
        if (para.length || (list && list.t !== t)) flush();
        (list = list || { t, i: [] }).i.push(m[2]);
      } else if (/^\s*>\s?/.test(l)) {
        flush();
        out.push('<blockquote>' + mdLine(l.replace(/^\s*>\s?/, '')) + '</blockquote>');
      } else if (list && /^\s+\S/.test(l)) list.i[list.i.length - 1] += ' ' + l.trim();
      else {
        if (list) flush();
        para.push(l);
      }
    }
    flush();
    return raw(out.join(''));
  }
  // parts that fold open and shut keep the way the person left them when the page redraws
  const folds = new Map();
  document.addEventListener('toggle', (e) => {
    const k = e.target && e.target.dataset && e.target.dataset.fold;
    if (k) folds.set(k, e.target.open);
  }, true);
  const keepFolds = (el) => el.querySelectorAll('details[data-fold]').forEach((x) => folds.has(x.dataset.fold) && (x.open = folds.get(x.dataset.fold)));

  /* ------------------------------------------------------ file helpers */
  // claude.ai pages save through the downloads capability; elsewhere a normal download link
  // on claude.ai the page sits in a frame that can't print, open windows, reach other players directly or play sound from other sites
  const inClaude = () => !!(window.claude && typeof window.claude.use === 'function');
  async function saveFile(filename, text, type) {
    const blob = new Blob([text], { type: type || 'application/json' });
    try {
      const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (dl) {
        await dl.save({ filename, data: blob });
        return;
      }
    } catch (e) { /* fall back to a link */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }
  function pickFile(accept) {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file';
      i.accept = accept;
      i.onchange = () => res(i.files && i.files[0]);
      i.click();
    });
  }
  const stamp = () => new Date().toISOString().slice(0, 10);

  /* ---------------------------------------------------------- toasts */
  function toast(text, kind, opts) {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'warn' ? ' warn' : '');
    if (opts && opts.color) el.style.setProperty('--c', opts.color);
    if (opts && opts.node) el.appendChild(opts.node);
    else {
      const m = document.createElement('div');
      m.className = 't-main';
      m.textContent = text;
      el.appendChild(m);
    }
    box.appendChild(el);
    while (box.children.length > (isWide() ? 3 : 2)) box.firstChild.remove();
    setTimeout(() => el.remove(), (opts && opts.ms) || 4200);
    return el;
  }
  function rollToast(entry) {
    const node = document.createElement('div');
    node.style.display = 'contents';
    const main = document.createElement('div');
    main.className = 't-main';
    const who = document.createElement('div');
    who.className = 't-who';
    who.textContent = (entry.who || 'Someone') + (entry.priv ? ' · hidden roll' : '');
    const lbl = document.createElement('div');
    lbl.textContent = entry.label || 'Roll';
    main.append(who, lbl);
    const tot = document.createElement('div');
    tot.className = 't-total';
    tot.textContent = listOf(entry.rolls).map((r) => (r && r.t != null ? r.t : '')).join(' · ');
    node.append(main, tot);
    toast('', null, { node, color: safeColor(entry.col) || undefined });
  }

  /* ---------------------------------------------------------- sheets */
  function restoreFocus(container, focusId, caret) {
    if (!focusId) return;
    const f = document.getElementById(focusId);
    if (!f || !container.contains(f) || f.tagName === 'BUTTON') return;
    f.focus({ preventScroll: true });
    if (caret != null && typeof f.setSelectionRange === 'function' && /^(text|search)$/.test(f.type)) {
      try {
        f.setSelectionRange(caret, caret);
      } catch (e) { /* ignore */ }
    }
  }
  function focusInfo(container) {
    const a = document.activeElement;
    if (!a || !container.contains(a) || !a.id) return [null, null];
    let caret = null;
    try {
      caret = typeof a.selectionStart === 'number' ? a.selectionStart : null;
    } catch (e) { /* number inputs throw */ }
    return [a.id, caret];
  }
  // The phone's back button (or gesture) does this instead of leaving the table. Gives a function that takes it back.
  // Only browsers with CloseWatcher (Android); an iPhone has no back button.
  function onBack(fn) {
    if (typeof CloseWatcher !== 'function') return () => {};
    try {
      const w = new CloseWatcher();
      w.onclose = fn;
      return () => {
        w.onclose = null;
        w.destroy();
      };
    } catch (e) {
      return () => {};
    }
  }
  const Sheet = {
    cur: null,
    open(o) {
      Sheet.close(true);
      const host = $('#sheetRoot');
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="scrim" data-close></div><div class="sheet${o.wide ? ' wide' : ''}" role="dialog" aria-modal="true" tabindex="-1">
        <div class="sheet-head"><h2></h2><button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon('x').__html}</button></div>
        <div class="sheet-body"></div></div>`;
      host.appendChild(wrap);
      wrap.querySelector('h2').textContent = o.title;
      wrap.querySelector('.sheet').setAttribute('aria-label', o.title);
      const body = wrap.querySelector('.sheet-body');
      const cur = { wrap, body, o, unsubs: [], last: '' };
      Sheet.cur = cur;
      const draw = () => {
        if (Sheet.cur !== cur) return;
        const h = o.render();
        const s = h instanceof Raw ? h.__html : String(h || '');
        if (s === cur.last) return;
        cur.last = s;
        const [fid, caret] = focusInfo(body);
        const st = body.scrollTop;
        body.innerHTML = s;
        keepFolds(body);
        body.scrollTop = st;
        restoreFocus(body, fid, caret);
      };
      cur.draw = draw;
      draw();
      (o.live ? o.live.concat('pics') : []).forEach((ev) => cur.unsubs.push(Store.on(ev, () => {
        if (cur.typing) return;
        draw();
      })));
      wrap.addEventListener('click', (e) => {
        if (e.target.closest('[data-close]')) {
          Sheet.close();
          return;
        }
        const b = e.target.closest('[data-act]');
        if (b && body.contains(b) && o.act) o.act(b.dataset.act, b, e, draw);
      });
      wrap.addEventListener('submit', (e) => {
        e.preventDefault();
        if (o.submit) o.submit(e.target, draw, e);
      });
      body.addEventListener('input', (e) => {
        if (o.input) o.input(e.target, draw, e);
      });
      body.addEventListener('change', (e) => {
        if (o.change) o.change(e.target, draw, e);
      });
      body.addEventListener('focusin', (e) => {
        if (e.target.matches('input[type=text], input[type=search], input[type=number], textarea')) cur.typing = true;
      });
      body.addEventListener('focusout', () => {
        cur.typing = false;
      });
      wrap.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') Sheet.close();
      });
      cur.unsubs.push(onBack(() => Sheet.cur === cur && Sheet.close()));
      setTimeout(() => {
        const s = wrap.querySelector('.sheet');
        if (s && !s.contains(document.activeElement)) s.focus({ preventScroll: true });
      }, 30);
      return cur;
    },
    close(silent) {
      const c = Sheet.cur;
      if (!c) return;
      Sheet.cur = null;
      c.unsubs.forEach((u) => u());
      c.wrap.remove();
      if (!silent && c.o.onClose) c.o.onClose();
    },
  };

  // An in-sheet confirmation, since the viewer has no confirm()
  function confirmSheet(title, text, okLabel, onOk, danger) {
    Sheet.open({
      title,
      render: () => html`<p class="prose">${text}</p><div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Keep it</button><button type="button" class="btn ${danger === false ? 'btn-primary' : 'btn-danger'}" data-act="ok">${okLabel}</button></div>`,
      act: (a) => {
        if (a === 'ok') {
          Sheet.close(true);
          onOk();
        }
      },
    });
  }

  /* ----------------------------------------------------------- rolls */
  const ROLL_MODE = { normal: '', adv: ' (advantage)', dis: ' (disadvantage)' };
  const mk = (r, l, ty) => (r ? Object.assign({ l, e: r.e, t: r.t, p: r.p }, r.nat != null ? { nat: r.nat } : {}, ty ? { ty } : {}, r.s ? { s: 1 } : {}, r.w ? { w: r.w } : {}) : null);
  // who sees this person's rolls: everyone, the DM (and themselves), or only themselves
  let rollsTo = Store.LS.get('tt.rollTo', Store.LS.get('tt.dmPrivate', false) ? 'dm' : 'all');
  const rollTo = (v) => {
    if (['all', 'dm', 'me'].includes(v)) {
      rollsTo = v;
      Store.LS.set('tt.rollTo', v);
    }
    return rollsTo;
  };
  function postRoll(entry) {
    const e = Object.assign({ kind: 'roll' }, entry);
    e.rolls = (e.rolls || []).filter(Boolean);
    if (!e.rolls.length) return;
    if (!e.to && rollsTo === 'me') e.to = [S.me.pk];
    if (e.priv === undefined) e.priv = !e.to && rollsTo === 'dm' ? 1 : 0;
    if (!e.who) e.who = S.me.nick || 'Someone';
    Store.Act.log(e);
    if (e.sec && !S.dm) return; // a secret roll isn't shown to the one who made it
    const shown = Object.assign({ col: S.me.color }, e);
    const wait = window.Dice3D ? Dice3D.show(shown) : 0;
    if (wait) setTimeout(() => rollToast(shown), wait);
    else rollToast(shown);
  }
  function rollD20(who, label, bonus, mode, priv) {
    const m = mode || 'normal';
    const r = Core.roll(Core.d20Expr(bonus, m));
    const e = { who, label: label + ROLL_MODE[m], rolls: [mk(r, '')] };
    if (priv) e.priv = 1;
    postRoll(e);
    return r;
  }
  // opts: { gwf: reroll 1s and 2s on the weapon's damage, brutal: extra dice on a crit }
  function rollAttack(who, name, hit, dmg, ty, mode, extra, critMin, opts) {
    const o = opts || {};
    const m = mode && mode !== 'normal' ? mode : o.adv ? 'adv' : 'normal';
    const a = Core.roll(Core.d20Expr(hit, m));
    const crit = a && a.nat >= (critMin || 20);
    const rolls = [mk(a, 'To hit')];
    (Array.isArray(dmg) ? dmg : [[dmg, ty]]).forEach(([e, t], i) => {
      if (!e) return;
      let ex = crit ? Core.critExpr(e) : e;
      if (crit && i === 0 && o.brutal) ex += '+' + o.brutal;
      const d = Core.roll(ex, i === 0 && o.gwf ? { reroll: 2 } : null);
      rolls.push(mk(d, crit ? 'Crit damage' : 'Damage', t));
    });
    postRoll(Object.assign({ who, label: name + ROLL_MODE[m], rolls }, extra || {}));
  }
  function rollExpr(who, label, expr, ty, extra) {
    const r = Core.roll(expr);
    if (!r) {
      toast('That isn’t a dice expression I can read. Try something like 2d6+3.', 'warn');
      return null;
    }
    postRoll(Object.assign({ who, label, rolls: [mk(r, '', ty)] }, extra || {}));
    return r;
  }

  /* ---------------------------------------------------------- layout */
  const TABS = [
    { id: 'table', label: 'Table', icon: 'grid' },
    { id: 'heroes', label: 'Heroes', icon: 'helm' },
    { id: 'encounter', label: 'Encounter', icon: 'swords', dm: true },
    { id: 'combat', label: 'Combat', icon: 'hourglass' },
    { id: 'log', label: 'Chat', icon: 'scroll' },
    { id: 'journal', label: 'Journal', icon: 'journal' },
    { id: 'tools', label: 'Tools', icon: 'cards' },
    { id: 'homebrew', label: 'Homebrew', icon: 'sparkle' },
  ];
  let tab = 'table';
  let sideTab = 'heroes';
  const panels = {};
  const dirty = new Set();
  let unseenLog = false;
  let sideWide = !!Store.LS.get('tt.sideWide', false);

  function currentPanel() {
    if (isWide()) return sideTab;
    return tab === 'table' ? null : tab;
  }
  function renderTabs() {
    const tabs = TABS.filter((t) => !t.dm || S.dm);
    const nav = $('#tabs');
    setHTML(nav, tabs.map((t) => html`<button type="button" class="tab" data-tab="${t.id}" aria-selected="${tab === t.id}"><span class="${t.id === 'log' && unseenLog && tab !== 'log' ? 'tab-badge' : ''}">${icon(t.icon)}</span><span>${t.label}</span></button>`));
    setHTML($('#sideTabs'), html`${tabs.filter((t) => t.id !== 'table').map((t) => html`<button type="button" class="side-tab" data-tab="${t.id}" aria-selected="${sideTab === t.id}"><span class="${t.id === 'log' && unseenLog && sideTab !== 'log' ? 'tab-badge' : ''}">${icon(t.icon)}</span><span>${t.label}</span></button>`)}<button type="button" class="side-tab side-wide-btn" id="sideWide" aria-pressed="${sideWide}" title="Wider panel" aria-label="Wider panel">${icon('wide')}</button>`);
  }
  function show(id) {
    if (id === 'encounter' && !S.dm) id = 'heroes';
    if (isWide()) {
      if (id !== 'table') sideTab = id;
      tab = id;
    } else tab = id;
    if (id === 'log') unseenLog = false;
    applyPanels();
    renderTabs();
    watchBack();
  }
  // back on a phone: from a hero to the list of heroes, from any part to the map, and only then out of the app
  let unback = null;
  function watchBack() {
    if (unback) unback();
    unback = null;
    if (isWide() || tab === 'table') return;
    unback = onBack(() => {
      unback = null;
      if (tab === 'heroes' && H.view === 'sheet') {
        H.view = 'list';
        renderPanel('heroes', true);
        watchBack();
      } else show('table');
    });
  }
  function applyPanels() {
    const p = currentPanel();
    $('#side').hidden = !p;
    for (const k in panels) panels[k].el.hidden = k !== p;
    if (p) renderPanel(p, true);
    sizeSide();
    Board.refresh();
  }
  // a wider side panel: for the builder, and whenever the person asks for one
  function sizeSide() {
    const main = $('#main');
    const wide = sideWide || (H.view === 'build' && currentPanel() === 'heroes');
    if (!main || main.classList.contains('side-wide') === wide) return;
    main.classList.toggle('side-wide', wide);
    const b = $('#sideWide');
    if (b) b.setAttribute('aria-pressed', String(sideWide));
    Board.refresh();
  }
  function renderPanel(id, force) {
    const p = panels[id];
    if (!p) return;
    if (currentPanel() !== id) {
      dirty.add(id);
      return;
    }
    if (p.typing && !force) {
      dirty.add(id);
      return;
    }
    dirty.delete(id);
    const s = html`<div class="panel-in">${p.render()}</div>`.__html;
    if (s === p.last && p.el.firstChild) return;
    p.last = s;
    const st = p.el.scrollTop;
    const [fid, caret] = focusInfo(p.el);
    p.el.innerHTML = s;
    keepFolds(p.el);
    p.el.scrollTop = st;
    restoreFocus(p.el, fid, caret);
    if (p.after) p.after();
    if (id === 'heroes') sizeSide();
  }
  const pending = new Set();
  let raf = 0;
  function schedule(...ids) {
    ids.forEach((i) => pending.add(i));
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const list = [...pending];
      pending.clear();
      list.forEach((i) => renderPanel(i));
    });
  }
  function panel(id, def) {
    const el = document.getElementById('p-' + id);
    panels[id] = Object.assign({ el, typing: false }, def);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b && el.contains(b) && def.act) def.act(b.dataset.act, b, e);
    });
    // Enter in an add-item box acts like its Add button
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || !e.target.matches || !e.target.matches('.inv-add input')) return;
      const b = e.target.closest('.inv-add').querySelector('[data-act$="-add"]');
      if (!b || !def.act) return;
      e.preventDefault();
      def.act(b.dataset.act, b, e);
      panels[id].typing = false;
      renderPanel(id, true);
    });
    el.addEventListener('input', (e) => def.input && def.input(e.target, e));
    el.addEventListener('change', (e) => def.change && def.change(e.target, e));
    el.addEventListener('focusin', (e) => {
      if (e.target.matches('input[type=text], input[type=search], input[type=number], textarea')) panels[id].typing = true;
    });
    el.addEventListener('focusout', () => {
      panels[id].typing = false;
      // wait so a tap that moved focus still lands on its button
      if (dirty.has(id)) setTimeout(() => {
        if (!panels[id].typing && dirty.has(id)) renderPanel(id);
      }, 350);
    });
  }

  /* ------------------------------------------------------- top bar */
  function renderTop() {
    const sc = Store.activeScene();
    setText($('#sceneName'), sc.name || 'Blank grid');
    setText(document.querySelector('.brand-name'), Store.campaignName());
    const conn = $('#conn');
    const hostDown = S.p2p && S.p2p.role === 'host' && S.p2p.status !== 'online';
    const connCls = 'conn ' + (S.mode === 'local' ? 'solo' : S.loaded && !S.offline && !hostDown ? 'live' : '');
    if (conn.className !== connCls) conn.className = connCls;
    const connTitle = S.mode === 'local' ? 'Solo mode: this device only' : S.cold ? 'No connection' : S.offline ? 'Reconnecting…' : S.loaded ? 'Live' : 'Connecting…';
    if (conn.title !== connTitle) conn.title = connTitle;
    const pill = $('#statusPill');
    let st = '';
    if (S.mode === 'local') st = 'Solo · this device';
    else if (S.p2p && S.p2p.role === 'host') st = { online: 'Hosting online', starting: 'Going online…', reconnecting: 'Reconnecting…' }[S.p2p.status] || 'Not online';
    else if (S.cold) st = App.coldPill();
    else if (S.offline) st = 'Reconnecting…';
    else if (S.readOnly) st = 'View only';
    else if (S.stale && !S.loaded) st = 'Can’t reach the table';
    else if (S.relay) st = 'Limited access';
    if (pill.hidden !== !st) pill.hidden = !st;
    setText(pill, st);
    const peers = [];
    const seen = new Set();
    S.peers.forEach((p) => {
      const key = (p.presence && p.presence.pk) || p.peer;
      if (seen.has(key) || p.kind !== 'viewer') return;
      seen.add(key);
      peers.push(p);
    });
    const shown = peers.slice(0, 5);
    setHTML($('#peers'), [shown.map((p) => {
      const pr = p.presence || {};
      const nm = pr.nm || (p.isMe ? S.me.nick || 'You' : 'Guest');
      return html`<span class="peer-dot" style="--c:${safeColor(pr.col) || '#888'}" title="${nm}${pr.dm ? ' (DM)' : ''}${p.isMe ? ' · you' : ''}">${initials(nm)}</span>`;
    }), peers.length > 5 ? html`<span class="peer-dot peer-more">+${peers.length - 5}</span>` : '']);
  }

  /* ================================================= HEROES PANEL */
  const H = { view: 'list', id: null, draft: null, editId: null, mode: 'normal', up: null, step: 'start', openRow: {}, q: {}, spellLvl: {}, browse: '' };

  function rulesReady() {
    return !!D.rules;
  }
  function myChars() {
    return [...S.chars.values()].filter((c) => c.owner === S.me.pk);
  }
  function canEditChar(ch) {
    return !!ch && !S.readOnly && (S.dm || ch.owner === S.me.pk);
  }
  const PRIVATE_TEXT = 'Only the person who imported this book content can read its text.';
  function heroLine(ch) {
    const R = D.rules;
    if (!R) return '';
    const race = ch.subrace && R.subraces[ch.subrace] ? R.subraces[ch.subrace].n : R.races[ch.race] ? R.races[ch.race].n : '';
    const d = R.classes[ch.cls] ? null : Store.derived(ch);
    const cls = R.classes[ch.cls] ? R.classes[ch.cls].n : d && d.snapBy ? d.cls.n : '';
    return `Level ${ch.level || 1} ${race} ${cls}`.replace(/\s+/g, ' ').trim();
  }
  function tokenForChar(id) {
    const sid = Board.sceneId();
    for (const t of S.tokens.values()) if (t.char === id && t.scene === sid) return t;
    return null;
  }

  function heroesRender() {
    if (!rulesReady()) return html`<div class="empty"><h3>Opening the rulebook…</h3><p class="hint">Loading classes, races and gear.</p></div>`;
    if (H.view === 'build') return Builder.html();
    if (H.view === 'sheet') {
      if (S.chars.has(H.id)) return Hero.sheet(S.chars.get(H.id));
      // a brand-new hero can take a moment to come back from the store
      return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="hero-back">${icon('back')} Heroes</button></div>
        <div class="empty"><h3>${S.loaded ? 'Opening this hero…' : 'Loading heroes…'}</h3><p class="hint">If it doesn’t appear, it may have been deleted. Go back to the list.</p></div>`;
    }
    return heroListHtml();
  }
  const HL = Object.assign({ q: '', sort: 'mine', who: '' }, Store.LS.get('tt.herolist', {}), { q: '' });
  function heroListHtml() {
    const every = [...S.chars.values()];
    const q = HL.q.toLowerCase().trim();
    const who = (id) => (id ? Chat.people().get(id) || '' : '');
    const by = {
      mine: (a, b) => (b.owner === S.me.pk) - (a.owner === S.me.pk) || String(a.name).localeCompare(String(b.name)),
      name: (a, b) => String(a.name).localeCompare(String(b.name)),
      level: (a, b) => (Number(b.level) || 1) - (Number(a.level) || 1) || String(a.name).localeCompare(String(b.name)),
      new: (a, b) => (Number(b.updated) || 0) - (Number(a.updated) || 0),
    };
    const all = every.filter((ch) => !q || [ch.name, heroLine(ch), who(ch.owner)].join(' ').toLowerCase().includes(q)).sort(by[HL.sort] || by.mine);
    const rows = all.map((ch) => {
      const hp = Store.heroHp(ch);
      const d = Store.derived(ch);
      const mine = ch.owner === S.me.pk;
      return html`<div class="hero-item"><button type="button" class="row tap" data-act="open-hero" data-id="${ch.id}">
        ${disc(ch.name, ch.color, ch.portrait)}
        <span class="main"><span class="title" style="display:block">${ch.name || 'Unnamed hero'}${S.myChar === ch.id ? html` <span class="badge brass">Playing</span>` : ''}</span>
        <span class="sub" style="display:block">${heroLine(ch)}${mine ? ' · yours' : who(ch.owner) ? ' · ' + who(ch.owner) : ''}</span>
        <span style="display:block;margin-top:5px">${hpBar(hp.hp, hp.max)}</span></span>
        <span class="num small" style="text-align:right">${hp.hp != null ? `${hp.hp}/${hp.max}` : ''}<br><span class="muted">AC ${d ? d.ac : '—'}</span></span></button>
        ${ch.claim && !ch.owner && !S.readOnly ? html`<button type="button" class="btn btn-sm btn-primary" data-act="hero-take" data-id="${ch.id}">Take this hero</button>` : ''}</div>`;
    });
    return html`<div class="panel-head"><h2>Heroes</h2>${S.readOnly ? '' : html`<button type="button" class="btn btn-primary" data-act="new-hero">${icon('plus')} New hero</button>`}</div>
      ${every.length > 3 || q ? html`<div class="btn-row"><input type="search" id="heroQ" value="${HL.q}" placeholder="Search heroes" aria-label="Search heroes" autocomplete="off" style="flex:1;min-width:140px"><select id="heroSort" aria-label="Sort heroes">${[['mine', 'Mine first'], ['name', 'By name'], ['level', 'By level'], ['new', 'Newest changes']].map(([k, l]) => html`<option value="${k}" ${HL.sort === k ? 'selected' : ''}>${l}</option>`)}</select></div>` : ''}
      ${all.length ? html`<div class="list">${rows}</div>` : every.length ? html`<p class="hint">No hero matches that.</p>` : html`<div class="empty"><h3>No heroes at this table yet</h3>
        <p class="hint">Build a 5e character from the SRD races and classes, or your own homebrew. Their token, hit points and spells come with them to the map.</p>
        ${S.readOnly ? '' : html`<button type="button" class="btn btn-primary" data-act="new-hero">${icon('plus')} Create a hero</button>`}</div>`}
      <div class="btn-row">${S.readOnly ? '' : html`<button type="button" class="btn btn-ghost btn-sm" data-act="hero-import">${icon('upload')} Open a hero file</button>`}<button type="button" class="btn btn-ghost btn-sm" data-act="hero-blank">Print a blank sheet</button></div>
      <p class="hint">Rolls from a hero’s sheet show up for everyone in the chat.</p>
      ${Hero.partyCard()}`;
  }

  /* the sheet, the inventory and the actions list live in hero.js; the builder in builder.js */
  // replace LVL, PB and ability names in a roll, e.g. "1d6+WIS" or "2d8+LVL"
  function rollExprFor(d, ex) {
    return String(ex || '').replace(/\b(LVL|LEVEL)\b/g, d.level).replace(/\bPB\b/g, d.pb).replace(/\b(?:MOD|CAST)\b/g, d.cast ? '(' + d.cast.mod + ')' : '0').replace(/\b(STR|DEX|CON|INT|WIS|CHA)(?:MOD)?\b/g, (m, a) => '(' + d.mods[a.toLowerCase()] + ')').replace(/\+\(-/g, '-').replace(/[()]/g, '');
  }

  function damageHero(ch, n) {
    const hp = Store.heroHp(ch);
    const tmp = hp.tmp || 0;
    const fromTmp = Math.min(tmp, n);
    const left = n - fromTmp;
    const nh = Math.max(0, hp.hp - left);
    const patch = { hp: nh, tmp: tmp - fromTmp };
    // concentration: a save against the bigger of 10 and half the damage, and it ends at 0 hit points
    if (ch.conc && ch.conc.n) {
      if (nh === 0) patch.conc = 0;
      else {
        patch.concDc = Math.max(10, Math.floor(n / 2));
        toast(`${ch.name || 'This hero'} is concentrating on ${ch.conc.n}: DC ${patch.concDc} Constitution save to keep it.`);
      }
    }
    if (nh === 0 && hp.hp > 0) patch.death = { s: 0, f: 0 };
    // already down: any damage is a failed death save (rules: 'Damage at 0 Hit Points')
    else if (hp.hp <= 0 && left > 0) {
      const dt = ch.death || {};
      patch.death = { s: Number(dt.s) || 0, f: Math.min(3, (Number(dt.f) || 0) + 1) };
    }
    // damage left over after dropping to 0 that is at least the hero's maximum kills outright
    if (hp.hp > 0 && left - hp.hp >= hp.max) {
      patch.death = { s: 0, f: 3 };
      setTimeout(() => toast(ch.name + ' took massive damage and died outright.', 'warn'), 0);
    }
    Store.Act.patchChar(ch.id, patch);
    return nh;
  }
  function healHero(ch, n) {
    const hp = Store.heroHp(ch);
    const patch = { hp: Math.min(hp.max, Math.max(0, hp.hp) + n) };
    if (hp.hp <= 0) patch.death = { s: 0, f: 0 };
    Store.Act.patchChar(ch.id, patch);
  }

  function heroAct(a, b) {
    const R = D.rules;
    if (/^party-/.test(a)) return Hero.partyAct(a, b);
    if (a === 'new-hero') return Builder.start();
    if (a === 'hero-import') return Hero.importHero();
    if (a === 'hero-blank') return Hero.printBlank();
    if (a === 'hero-take') {
      const ch = S.chars.get(b.dataset.id);
      if (!ch || ch.owner) return toast('Someone else took that hero first.', 'warn');
      Store.Act.patchChar(ch.id, { owner: S.me.pk, claim: 0 });
      if (!S.myChar) Store.setMyChar(ch.id);
      return toast(`${ch.name || 'This hero'} is yours now.`);
    }
    if (a === 'open-hero') {
      H.view = 'sheet';
      H.id = b.dataset.id;
      H.mode = 'normal';
      loadSpells();
      Store.loadData('features').catch(() => {});
      return renderPanel('heroes', true);
    }
    if (a === 'hero-back') {
      H.view = 'list';
      return renderPanel('heroes', true);
    }
    const ch = S.chars.get(H.id);
    if (!ch) return;
    const d = Store.derived(ch);
    const who = ch.name || 'Hero';
    if (Hero.act(a, b, ch, d, who)) return;
    switch (a) {
      case 'edit-hero': {
        const hid = Store.hiddenClass(ch);
        if (!hid) return Builder.open(ch);
        if (hid.known) return toast(`${who} uses a class only ${Store.accountName(hid.by) || 'the person who imported it'} can see, so only they can edit the build. Hit points, slots, items and notes work here as usual.`, 'warn');
        return confirmSheet('This hero’s class isn’t here', 'It was deleted, or it’s someone’s private book content. If you edit the hero now you have to pick another class or subclass, and saving replaces the old one.', 'Edit anyway', () => Builder.open(ch));
      }
      case 'play-as':
        Store.setMyChar(ch.id);
        toast(`You’re playing ${who}.`);
        return renderPanel('heroes', true);
      case 'mode':
        H.mode = b.dataset.m;
        return renderPanel('heroes', true);
      case 'breath': {
        const br = d.breath;
        if (!br) return;
        const r = Core.roll(br.dmg);
        postRoll({ who, label: `Breath Weapon · DC ${br.dc} ${Core.ABIL_SHORT[br.save]} save`, rolls: [mk(r, 'Damage', br.ty)] });
        useResource(ch, 'breath');
        const tok = tokenForChar(ch.id);
        Board.startAim({ shape: br.area.shape, size: br.area.size, width: br.area.width, color: ch.color, label: 'Breath Weapon', caster: tok && tok.id, spell: { roll: br.dmg, dc: br.dc, save: br.save, half: true, total: r && r.t } });
        show('table');
        break;
      }
      case 'hp-dmg':
      case 'hp-heal':
      case 'hp-temp': {
        const inp = $('#hpAmt');
        const n = Math.max(0, Math.floor(Number(inp && inp.value) || 0));
        if (!n) {
          toast('Enter an amount first.', 'warn');
          if (inp) inp.focus();
          return;
        }
        if (a === 'hp-dmg') {
          const nh = damageHero(ch, n);
          if (nh === 0) toast(`${who} drops to 0 hit points.`, 'warn');
        } else if (a === 'hp-heal') healHero(ch, n);
        else Store.Act.patchChar(ch.id, { tmp: Math.max(ch.tmp || 0, n) });
        if (inp) inp.value = '';
        break;
      }
      case 'cond': {
        const c = b.dataset.c;
        const list = (ch.conds || []).slice();
        const i = list.indexOf(c);
        if (i >= 0) list.splice(i, 1);
        else list.push(c);
        Store.Act.patchChar(ch.id, { conds: list });
        break;
      }
      case 'death': {
        const k = b.dataset.k;
        const n = Number(b.dataset.n);
        const death = Object.assign({ s: 0, f: 0 }, ch.death || {});
        death[k] = n < death[k] ? n : n + 1;
        Store.Act.patchChar(ch.id, { death });
        break;
      }
      case 'roll-death': {
        const r = Core.roll('1d20');
        const death = Object.assign({ s: 0, f: 0 }, ch.death || {});
        let note = '';
        if (r.nat === 20) {
          Store.Act.patchChar(ch.id, { hp: 1, death: { s: 0, f: 0 } });
          note = ' · back on their feet with 1 HP';
        } else if (r.nat === 1) {
          death.f = Math.min(3, death.f + 2);
          note = ' · two failures';
        } else if (r.t >= 10) death.s = Math.min(3, death.s + 1);
        else death.f = Math.min(3, death.f + 1);
        if (r.nat !== 20) Store.Act.patchChar(ch.id, { death });
        if (death.s >= 3) note = ' · stable';
        if (death.f >= 3) note = ' · has died';
        postRoll({ who, label: 'Death save' + note, rolls: [mk(r, r.t >= 10 ? 'Success' : 'Failure')] });
        break;
      }
      case 'spell':
        return openSpell(b.dataset.i, ch);
      case 'place-token':
        return placeHeroToken(ch);
      case 'fx': {
        const k = b.dataset.k;
        Store.Act.patchChar(ch.id, { fx: { [k]: (ch.fx || {})[k] ? 0 : 1 } });
        return;
      }
      case 'hbfeat': {
        const f = S.hb.get(b.dataset.id);
        if (f) openFeat(f);
        else if (d.snapBy) toast(PRIVATE_TEXT);
        return;
      }
      case 'delete-hero':
        return confirmSheet('Delete ' + who + '?', 'This removes the hero and their tokens for everyone at the table. It can’t be undone.', 'Delete hero', () => {
          Store.Act.deleteChar(ch.id);
          H.view = 'list';
          renderPanel('heroes', true);
        });
    }
  }
  function toggleIn(arr, v, max) {
    const a = (arr || []).slice();
    const i = a.indexOf(v);
    if (i >= 0) a.splice(i, 1);
    else if (max === undefined || a.length < max) a.push(v);
    return a;
  }
  // re-render while a search box keeps focus
  function refreshPick(id) {
    panels[id].typing = false;
    renderPanel(id, true);
  }
  function takeMode() {
    const m = H.mode;
    if (m !== 'normal') {
      H.mode = 'normal';
      schedule('heroes');
    }
    return m;
  }
  function useResource(ch, key) {
    const used = Object.assign({}, ch.res || {});
    used[key] = (used[key] || 0) + 1;
    Store.Act.patchChar(ch.id, { res: used });
  }
  async function placeHeroToken(ch) {
    const have = tokenForChar(ch.id);
    if (have) {
      show('table');
      Board.focusToken(have.id);
      return;
    }
    const sid = await Store.Act.ensureScene();
    const spot = Board.freeSpot(1);
    const id = Store.Act.addToken({ scene: sid, kind: 'pc', char: ch.id, c: spot.c, r: spot.r, size: 1, owner: ch.owner, ts: Date.now() });
    if (ch.owner === S.me.pk && !S.myChar) Store.setMyChar(ch.id);
    show('table');
    setTimeout(() => Board.focusToken(id), 60);
    toast(`${ch.name || 'Your hero'} is on the map. Drag the token to move.`);
  }
  function addHeroInit(ch, total, d) {
    if (!S.game.combat && !S.init.size) return;
    const existing = [...S.init.values()].find((e) => e.char === ch.id);
    const tok = tokenForChar(ch.id);
    const doc = { name: ch.name || 'Hero', val: total, dex: d.mods.dex, kind: 'pc', char: ch.id, tok: tok ? tok.id : null, ts: Date.now() };
    Store.Act.initSet(existing ? existing.id : null, doc);
  }

  function heroInput(t) {
    if (H.view === 'build') return Builder.input(t);
    if (t.id === 'heroQ') {
      HL.q = t.value;
      return refreshPick('heroes');
    }
    Hero.input(t);
  }
  function heroChange(t) {
    if (H.view === 'build') return Builder.change(t);
    if (t.id === 'heroSort') {
      HL.sort = t.value;
      Store.LS.set('tt.herolist', { sort: HL.sort });
      return renderPanel('heroes', true);
    }
    if (Hero.change(t)) return;
    if (t.dataset.coin && /^pcoin-/.test(t.id)) {
      if (!S.readOnly) Store.Act.setGame({ coins: { [t.dataset.coin]: Hero.cleanQty(t.value) } });
      return;
    }
    if (t.dataset.coin && /^coin-/.test(t.id)) {
      const ch = S.chars.get(H.id);
      if (ch && canEditChar(ch)) Store.Act.patchChar(ch.id, { coins: { [t.dataset.coin]: Hero.cleanQty(t.value) } });
      return;
    }
    if (t.id === 'heroNotes') {
      const ch = S.chars.get(H.id);
      if (ch && canEditChar(ch)) Store.Act.patchChar(ch.id, { notes: String(t.value).slice(0, 8000) });
    }
  }

  function loadSpells() {
    if (!D.spells) Store.loadData('spells').catch(() => toast('Couldn’t load the spell list. Check your connection.', 'warn'));
  }

  async function makePortrait(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = () => rej(new Error('That file isn’t an image this browser can open.'));
        img.src = url;
      });
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const cv = document.createElement('canvas');
      cv.width = cv.height = 160;
      cv.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 160, 160);
      return cv.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  /* --------------------------------------------------- spell card */
  function spellDamageAt(sp, slot, charLevel, mod) {
    if (!sp.dmg) return null;
    if (sp.dmg.slot) {
      const keys = Object.keys(sp.dmg.slot).map(Number).sort((a, b) => a - b);
      const k = keys.filter((x) => x <= slot).pop() || keys[0];
      return Core.cleanExpr(sp.dmg.slot[k], mod);
    }
    if (sp.dmg.char) {
      const keys = Object.keys(sp.dmg.char).map(Number).sort((a, b) => a - b);
      const k = keys.filter((x) => x <= charLevel).pop() || keys[0];
      return Core.cleanExpr(sp.dmg.char[k], mod);
    }
    return null;
  }
  function spellHealAt(sp, slot, mod) {
    if (!sp.heal) return null;
    const keys = Object.keys(sp.heal).map(Number).sort((a, b) => a - b);
    const k = keys.filter((x) => x <= slot).pop() || keys[0];
    return Core.cleanExpr(sp.heal[k], mod);
  }
  const openSpell = (id, ch) => Hero.openSpell(id, ch);
  function openText(title, text) {
    Sheet.open({ title, render: () => html`<div class="prose md">${md(text)}</div>` });
  }

  /* ---------------------------------------------- monster stat block */
  function monsterLine(m) {
    return `${m.size} ${m.type}${m.sub ? ` (${m.sub})` : ''}, ${m.align}`;
  }
  function openStatBlock(monIdx, tokId) {
    const m = D.monstersById && D.monstersById.get(monIdx);
    if (!m) {
      // load once; if the monster still isn't there it was removed, so say so instead of trying forever
      if (D.monstersById) toast('That monster isn’t in the list any more.', 'warn');
      else Store.loadData('monsters').then(() => (D.monstersById ? openStatBlock(monIdx, tokId) : toast('Couldn’t load monsters.', 'warn'))).catch(() => toast('Couldn’t load monsters.', 'warn'));
      return;
    }
    Sheet.open({
      title: m.n,
      wide: true,
      live: ['tokens', 'art'],
      render() {
        const t = tokId && S.tokens.get(tokId);
        const who = t ? t.name : m.n;
        const ab = m.abil.map((v, i) => html`<button type="button" data-act="m-check" data-i="${i}"><span class="k">${Core.ABIL_SHORT[Core.ABILS[i]]}</span><span class="v">${v}</span> <span class="muted small">${fmtMod(Core.abMod(v))}</span></button>`);
        const line = (k, v) => (v ? html`<div><b>${k}</b> ${v}</div>` : '');
        const saves = m.saves ? Object.keys(m.saves).map((k) => `${Core.ABIL_SHORT[k] || k} ${fmtMod(m.saves[k])}`).join(', ') : '';
        const skills = m.skills ? Object.keys(m.skills).map((k) => `${k} ${fmtMod(m.skills[k])}`).join(', ') : '';
        const actItem = (a, sec, i) => html`<div class="sb-item"><b>${a.n}${a.use ? ` (${a.use})` : ''}.</b> ${a.d}
          ${a.hit != null || (a.dmg && a.dmg.length) || a.area ? html`<div class="btn-row">${a.hit != null ? html`<button type="button" class="btn btn-sm" data-act="m-atk" data-sec="${sec}" data-i="${i}">Attack ${fmtMod(a.hit)}</button>` : ''}
          ${a.dmg && a.dmg.length ? html`<button type="button" class="btn btn-sm" data-act="m-dmg" data-sec="${sec}" data-i="${i}">Damage ${a.dmg.map((x) => x[0]).join(' + ')}</button>` : ''}
          ${a.area ? html`<button type="button" class="btn btn-sm" data-act="m-area" data-sec="${sec}" data-i="${i}">${icon('area')} ${a.area.size}-ft ${a.area.shape}</button>` : ''}</div>` : ''}</div>`;
        const sec = (title, key) => (m[key] && m[key].length ? html`<div class="sb-sec"><h4>${title}</h4>${m[key].map((a, i) => actItem(a, key, i))}</div>` : '');
        return html`<div class="statblock">
          ${t ? html`<div class="card"><div class="card-title"><h3>${t.name}</h3><span class="badge ${t.hp <= 0 ? 'red' : ''}">${healthWord(t.hp, t.max)}</span></div>
            <div class="hp-box"><div class="hp-big">${t.hp}<small> / ${t.max}</small></div>${hpBar(t.hp, t.max)}</div>
            <div class="hp-ctrl"><input type="number" id="sbHp" inputmode="numeric" min="0" placeholder="0" aria-label="Amount"><button type="button" class="btn btn-danger btn-sm" data-act="m-hurt">Damage</button><button type="button" class="btn btn-heal btn-sm" data-act="m-heal">Heal</button></div></div>` : ''}
          ${Store.monPic(m) ? html`<div class="btn-row">${disc(m.n, '#e2654f', Store.monPic(m), 'lg monster')}</div>` : ''}<div class="sb-sub">${monsterLine(m)}</div><hr class="sb-rule">
          <div>${line('Armor Class', `${m.ac}${m.acn ? ` (${m.acn})` : ''}`)}${line('Hit Points', `${m.hp} (${m.hd})`)}${line('Speed', m.speed)}</div><hr class="sb-rule">
          <div class="sb-abil">${ab}</div><hr class="sb-rule">
          <div>${line('Saving Throws', saves)}${line('Skills', skills)}${line('Damage Vulnerabilities', m.vul)}${line('Damage Resistances', m.res)}${line('Damage Immunities', m.imm)}${line('Condition Immunities', m.cimm)}${line('Senses', m.senses)}${line('Languages', m.lang || '—')}${line('Challenge', `${Core.crLabel(m.cr)} (${m.xp.toLocaleString()} XP) · Proficiency ${fmtMod(m.pb)}`)}</div>
          ${m.traits && m.traits.length ? html`<hr class="sb-rule"><div class="sb-sec">${m.traits.map((a, i) => actItem(a, 'traits', i))}</div>` : ''}
          ${sec('Actions', 'actions')}${sec('Legendary Actions', 'legend')}${sec('Reactions', 'react')}
          ${!t && S.dm ? html`<div class="btn-row"><button type="button" class="btn btn-primary" data-act="m-place">${icon('target')} Add one to the map</button><button type="button" class="btn" data-act="m-enc">${icon('plus')} Add to encounter</button></div>` : ''}
          </div>`;
      },
      act(a, b) {
        const t = tokId && S.tokens.get(tokId);
        const who = t ? t.name : m.n;
        if (a === 'm-check') {
          const i = Number(b.dataset.i);
          const k = Core.ABILS[i];
          const save = m.saves && m.saves[k] != null ? m.saves[k] : Core.abMod(m.abil[i]);
          return rollD20(who, Core.ABIL_NAME[k] + ' save', save);
        }
        const act = b.dataset.sec ? m[b.dataset.sec][Number(b.dataset.i)] : null;
        if (a === 'm-atk' && act) return rollAttack(who, act.n, act.hit, (act.dmg || []).map((x) => [x[0].replace(/\s+/g, ''), x[1]]));
        if (a === 'm-dmg' && act) {
          const rolls = act.dmg.map((x) => mk(Core.roll(x[0].replace(/\s+/g, '')), 'Damage', x[1]));
          return postRoll({ who, label: act.n + (act.dc ? ` · DC ${act.dc[1]} ${Core.ABIL_SHORT[act.dc[0]] || ''} save` : ''), rolls });
        }
        if (a === 'm-area' && act) {
          Sheet.close(true);
          const dm = act.dmg && act.dmg[0] ? act.dmg[0][0].replace(/\s+/g, '') : null;
          Board.startAim({ shape: act.area.shape, size: act.area.size, width: act.area.width, color: '#e2654f', label: act.n, caster: act.area.self && t ? t.id : null,
            spell: { roll: dm, dc: act.dc ? act.dc[1] : null, save: act.dc ? act.dc[0] : null, half: act.dc ? act.dc[2] === 'half' : false } });
          show('table');
          return;
        }
        if ((a === 'm-hurt' || a === 'm-heal') && t) {
          const inp = $('#sbHp');
          const n = Math.max(0, Math.floor(Number(inp && inp.value) || 0));
          if (!n) return toast('Enter an amount first.', 'warn');
          const hp = a === 'm-hurt' ? Math.max(0, t.hp - n) : Math.min(t.max, t.hp + n);
          Store.Act.patchToken(t.id, { hp });
          if (inp) inp.value = '';
          return;
        }
        if (a === 'm-place') {
          Sheet.close(true);
          deployMonsters([{ i: m.i, n: 1 }], { hidden: Enc.hidden, hpMode: Enc.hpMode, rollInit: false });
          show('table');
          return;
        }
        if (a === 'm-enc') {
          addToEncounter(m.i);
          toast(`${m.n} added to the encounter.`);
        }
      },
    });
  }

  /* ------------------------------------------------- token on the map */
  function selCardHtml(t, info) {
    const R = D.rules;
    const edit = !S.readOnly && (S.dm || Board.ownsToken(t));
    const isPc = t.kind === 'pc';
    const mon = info.mon;
    const showNums = S.dm || t.kind !== 'monster' || edit;
    const sub = isPc ? (info.ch ? heroLine(info.ch) : 'Hero') : mon ? `CR ${Core.crLabel(mon.cr)} ${mon.type}` : 'Token';
    const stats = [];
    if (info.ac != null && showNums) stats.push(html`<span class="badge">AC ${info.ac}</span>`);
    if (info.max) stats.push(showNums ? html`<span class="badge ${info.hp <= 0 ? 'red' : ''}">HP ${info.hp}/${info.max}${info.tmp ? ` +${info.tmp}` : ''}</span>` : html`<span class="badge ${info.hp <= 0 ? 'red' : info.hp / info.max <= 0.5 ? 'red' : ''}">${healthWord(info.hp, info.max)}</span>`);
    if (t.hidden) stats.push(html`<span class="badge">Hidden from players</span>`);
    (info.conds || []).forEach((c) => stats.push(html`<span class="badge red">${R && R.conditions[c] ? R.conditions[c].n : c}</span>`));
    const inInit = [...S.init.values()].some((e) => e.tok === t.id || (isPc && e.char === t.char));
    return html`<div class="selcard" data-hud>
      <div class="selcard-head">${disc(info.name, info.color, info.img, t.kind === 'monster' ? 'monster' : '')}
        <div class="main"><div class="title">${info.name}</div><div class="small muted">${sub}</div></div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="sel-close" aria-label="Close">${icon('x')}</button></div>
      ${stats.length ? html`<div class="stats">${stats}</div>` : ''}
      ${edit && info.max ? html`<div class="hp-ctrl"><input type="number" id="selHp" inputmode="numeric" min="0" placeholder="0" aria-label="Amount"><button type="button" class="btn btn-danger btn-sm" data-act="sel-dmg">Damage</button><button type="button" class="btn btn-heal btn-sm" data-act="sel-heal">Heal</button></div>` : ''}
      <div class="btn-row">${isPc ? html`<button type="button" class="btn btn-sm" data-act="sel-sheet">${icon('helm')} Sheet</button>` : mon && S.dm ? html`<button type="button" class="btn btn-sm" data-act="sel-sheet">${icon('book')} Stat block</button>` : ''}
        ${edit ? html`<button type="button" class="btn btn-sm" data-act="sel-conds">Conditions</button>` : ''}
        ${edit && S.game.combat && !inInit ? html`<button type="button" class="btn btn-sm" data-act="sel-init">${icon('hourglass')} Roll initiative</button>` : ''}
        ${edit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="sel-more">${icon('more')} More</button>` : ''}</div>
      ${edit && Chat.tokenActions(t).length ? html`<div class="chips">${Chat.tokenActions(t).slice(0, 12).map((m) => html`<button type="button" class="chip" data-act="sel-macro" data-m="${m.id}">${m.name}</button>`)}</div>` : ''}</div>`.__html;
  }
  function boardAct(act, b, selId) {
    const t = selId && S.tokens.get(selId);
    switch (act) {
      case 'scene-upload':
        return Scenes.open(true);
      case 'scene-sample':
        return makeSampleDungeon();
      case 'go-heroes':
        return show('heroes');
    }
    if (!t) return;
    const info = Board.tokInfo(t);
    switch (act) {
      case 'sel-close':
        return Board.selectTok(null);
      case 'sel-dmg':
      case 'sel-heal': {
        const inp = document.getElementById('selHp');
        const n = Math.max(0, Math.floor(Number(inp && inp.value) || 0));
        if (!n) {
          toast('Enter an amount first.', 'warn');
          if (inp) inp.focus();
          return;
        }
        applyHp(t, act === 'sel-dmg' ? -n : n);
        if (inp) inp.value = '';
        return;
      }
      case 'sel-sheet':
        if (t.kind === 'pc' && S.chars.has(t.char)) {
          H.view = 'sheet';
          H.id = t.char;
          loadSpells();
          show('heroes');
          return;
        }
        if (t.mon) return openStatBlock(t.mon, t.id);
        return;
      case 'sel-conds':
        return openConditions(t);
      case 'sel-init':
        return rollTokenInit(t);
      case 'sel-macro':
        return Chat.send((S.macros.get(b.dataset.m) || {}).text, { sel: t });
      case 'sel-more':
        return openTokenMore(t, info);
    }
  }
  function applyHp(t, delta) {
    if (t.kind === 'pc') {
      const ch = S.chars.get(t.char);
      if (!ch) return;
      if (delta < 0) damageHero(ch, -delta);
      else healHero(ch, delta);
      return;
    }
    if (!t.max) return;
    const hp = Math.max(0, Math.min(t.max, (t.hp == null ? t.max : t.hp) + delta));
    Store.Act.patchToken(t.id, { hp });
    if (hp === 0 && delta < 0) toast(`${t.name || 'Token'} drops to 0 HP.`);
  }
  function openConditions(t) {
    const R = D.rules;
    if (!R) return;
    Sheet.open({
      title: 'Conditions',
      live: ['tokens', 'chars'],
      render() {
        const tok = S.tokens.get(t.id);
        if (!tok) return html`<p class="hint">This token is gone.</p>`;
        const list = tok.kind === 'pc' ? ((S.chars.get(tok.char) || {}).conds || []) : tok.conds || [];
        return html`<p class="hint">${Board.tokInfo(tok).name}</p><div class="chips">${Object.keys(R.conditions).map((c) => html`<button type="button" class="chip cond" data-act="c" data-c="${c}" aria-pressed="${list.includes(c)}">${R.conditions[c].n}</button>`)}</div>
          ${list.length ? html`<div class="list">${list.map((c) => R.conditions[c] ? html`<details class="fold"><summary>${R.conditions[c].n}</summary><div class="fold-in prose">${R.conditions[c].d}</div></details>` : '')}</div>` : ''}`;
      },
      act(a, b) {
        if (a !== 'c') return;
        const tok = S.tokens.get(t.id);
        if (!tok) return;
        const c = b.dataset.c;
        if (tok.kind === 'pc') {
          const ch = S.chars.get(tok.char);
          if (!ch) return;
          Store.Act.patchChar(ch.id, { conds: toggleIn(ch.conds, c) });
        } else Store.Act.patchToken(tok.id, { conds: toggleIn(tok.conds, c) });
      },
    });
  }
  function rollTokenInit(t) {
    if (t.kind === 'pc') {
      const ch = S.chars.get(t.char);
      if (!ch) return;
      const d = Store.derived(ch);
      if (!d) return toast('This hero’s sheet couldn’t be worked out, so no roll was made.', 'warn');
      const r = rollD20(ch.name, 'Initiative', d.init, Hero.rollMode(d, Hero.KEYS.init()));
      if (r) addHeroInit(ch, r.t, d);
      return;
    }
    const m = t.mon && D.monstersById ? D.monstersById.get(t.mon) : null;
    const dex = m ? Core.abMod(m.abil[1]) : 0;
    // a hidden token's (or a monster's) roll stays in the DM's log, like the "roll for all monsters" button
    const r = rollD20(t.name, 'Initiative', dex, 'normal', t.hidden || t.kind === 'monster');
    if (r) Store.Act.initSet(null, { name: t.name, val: r.t, dex, kind: t.kind, tok: t.id, hidden: t.hidden ? 1 : 0, ts: Date.now() });
  }
  const openTokenMore = (t) => Tokens.sheet(t);

  /* ------------------------------------------------------ templates */
  const SHAPES = [['circle', 'Circle'], ['cone', 'Cone'], ['cube', 'Square'], ['line', 'Line']];
  const tplDraft = { shape: 'circle', size: 20, width: 5, label: '', color: null, q: '' };
  function myHero() {
    return S.myChar && S.chars.get(S.myChar) ? S.chars.get(S.myChar) : myChars()[0] || null;
  }
  function openTemplatePicker() {
    loadSpells();
    Sheet.open({
      title: 'Spell area',
      live: ['data'],
      render() {
        const hero = myHero();
        const known = hero ? (hero.spells || []).map((i) => D.spellsById && D.spellsById.get(i)).filter((s) => s && s.area) : [];
        const d = hero ? Store.derived(hero) : null;
        const q = tplDraft.q.toLowerCase();
        const found = q && D.spells ? D.spells.filter((s) => s.area && s.n.toLowerCase().includes(q)).slice(0, 12) : [];
        const chip = (sp) => html`<button type="button" class="chip" data-act="from-spell" data-i="${sp.i}">${sp.n} <span class="muted">${sp.area.size}-ft ${sp.area.shape}</span></button>`;
        return html`${known.length || (d && d.breath) ? html`<div class="field"><span>${hero.name}’s areas</span><div class="chips">${known.map(chip)}${d && d.breath ? html`<button type="button" class="chip" data-act="from-breath">Breath Weapon <span class="muted">${d.breath.area.size}-ft ${d.breath.area.shape}</span></button>` : ''}</div></div>` : ''}
          <label class="field"><span>Any spell</span><input type="search" id="tplQ" value="${tplDraft.q}" placeholder="Fireball, Cone of Cold, Spirit Guardians…" autocomplete="off"></label>
          ${found.length ? html`<div class="chips">${found.map(chip)}</div>` : q && D.spells ? html`<p class="hint">No spell with an area matches “${tplDraft.q}”.</p>` : ''}
          <hr class="sep"><div class="label">Or draw your own</div>
          <div class="seg full">${SHAPES.map(([s, l]) => html`<button type="button" data-act="shape" data-s="${s}" aria-pressed="${tplDraft.shape === s}">${l}</button>`)}</div>
          <div class="grid2"><label class="field"><span>${tplDraft.shape === 'circle' ? 'Radius (ft)' : tplDraft.shape === 'cube' ? 'Side (ft)' : 'Length (ft)'}</span><input type="number" id="tplSize" value="${tplDraft.size}" min="5" max="400" step="5" inputmode="numeric"></label>
            ${tplDraft.shape === 'line' ? html`<label class="field"><span>Width (ft)</span><input type="number" id="tplW" value="${tplDraft.width}" min="5" max="60" step="5" inputmode="numeric"></label>` : html`<label class="field"><span>Label</span><input type="text" id="tplLabel" value="${tplDraft.label}" maxlength="40" placeholder="Optional"></label>`}</div>
          <div class="chips">${[5, 10, 15, 20, 30, 60].map((s) => html`<button type="button" class="chip" data-act="qsize" data-s="${s}" aria-pressed="${tplDraft.size === s}">${s} ft</button>`)}</div>
          <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go">${icon('area')} Place on the map</button></div>
          <p class="hint">Squares at least half covered count as inside, the grid rule from the DMG. Cones and lines from a hero start at the edge of their token.</p>`;
      },
      act(a, b, e, draw) {
        const hero = myHero();
        const tok = hero ? tokenForChar(hero.id) : null;
        const d = hero ? Store.derived(hero) : null;
        if (a === 'from-spell') {
          const sp = D.spellsById.get(b.dataset.i);
          if (!sp) return;
          const isMine = hero && (hero.spells || []).includes(sp.i);
          const dm = isMine && d && sp.dmg ? spellDamageAt(sp, sp.lvl || 1, d.level, d.cast ? d.cast.mod : 0) : sp.dmg && sp.dmg.slot ? Object.values(sp.dmg.slot)[0] : sp.dmg && sp.dmg.char ? Object.values(sp.dmg.char)[0] : null;
          Sheet.close(true);
          Board.startAim({ shape: sp.area.shape, size: sp.area.size, width: sp.area.width, color: hero ? hero.color : S.me.color, label: sp.n, caster: sp.area.self && tok ? tok.id : null,
            spell: { roll: dm ? Core.cleanExpr(dm, d && d.cast ? d.cast.mod : 0) : null, dc: isMine && d && d.cast ? d.cast.dc : null, save: sp.dc ? sp.dc.ability : null, half: sp.dc ? sp.dc.success === 'half' : false } });
          return show('table');
        }
        if (a === 'from-breath' && d && d.breath) {
          Sheet.close(true);
          Board.startAim({ shape: d.breath.area.shape, size: d.breath.area.size, width: d.breath.area.width, color: hero.color, label: 'Breath Weapon', caster: tok && tok.id, spell: { roll: d.breath.dmg, dc: d.breath.dc, save: d.breath.save, half: true } });
          return show('table');
        }
        if (a === 'shape') {
          tplDraft.shape = b.dataset.s;
          return draw();
        }
        if (a === 'qsize') {
          tplDraft.size = Number(b.dataset.s);
          return draw();
        }
        if (a === 'go') {
          Sheet.close(true);
          Board.startAim({ shape: tplDraft.shape, size: tplDraft.size, width: tplDraft.width, color: tplDraft.color || S.me.color, label: tplDraft.label, caster: (tplDraft.shape === 'cone' || tplDraft.shape === 'line') && Board.selected() ? Board.selected() : null });
          show('table');
        }
      },
      input(t, draw) {
        if (t.id === 'tplQ') {
          tplDraft.q = t.value;
          Sheet.cur.typing = false;
          draw();
        }
        if (t.id === 'tplSize') tplDraft.size = Math.max(5, Math.min(400, Number(t.value) || 5));
        if (t.id === 'tplW') tplDraft.width = Math.max(5, Math.min(60, Number(t.value) || 5));
        if (t.id === 'tplLabel') tplDraft.label = String(t.value).slice(0, 40);
      },
    });
  }
  function openTemplateSheet(id) {
    const st = { saved: {}, include: null, amount: '', note: '' };
    Sheet.open({
      title: 'Area',
      live: ['tpls', 'tokens', 'chars'],
      render() {
        const t = S.tpls.get(id);
        if (!t) return html`<p class="hint">This area was removed.</p>`;
        const hit = Board.tokensInTemplate(t);
        const mineOrDm = S.dm || t.owner === S.me.pk;
        if (!st.include) {
          st.include = new Set();
          st.seen = new Set();
        }
        hit.tokens.forEach((x) => {
          if (!st.seen.has(x.id)) {
            st.seen.add(x.id);
            st.include.add(x.id);
          }
        });
        const owner = [...S.peers].find((p) => p.presence && p.presence.pk === t.owner);
        const rows = hit.tokens.map((tok) => {
          const info = Board.tokInfo(tok);
          const nums = S.dm || tok.kind !== 'monster';
          const s = st.saved[tok.id];
          return html`<div class="row"><input type="checkbox" data-inc="${tok.id}" ${st.include.has(tok.id) ? 'checked' : ''} aria-label="Include ${info.name}">${disc(info.name, info.color, info.img, tok.kind === 'monster' ? 'monster sm' : 'sm')}
            <span class="main"><span class="title" style="display:block">${info.name}</span><span class="sub" style="display:block">${info.max ? (nums ? `HP ${info.hp}/${info.max}` : healthWord(info.hp, info.max)) : ''}${s ? ` · save ${s.t} ${s.ok ? 'succeeds' : 'fails'}` : ''}</span></span>
            ${t.save ? html`<button type="button" class="chip" data-act="saved" data-id="${tok.id}" aria-pressed="${!!(s && s.ok)}">${s && s.ok ? 'Saved' : 'Failed'}</button>` : ''}</div>`;
        });
        return html`<div class="tagline"><span class="badge brass">${Board.tplLabel(t)}</span>${t.dc ? html`<span class="badge">DC ${t.dc} ${Core.ABIL_SHORT[t.save] || ''} save${t.half ? ', half on success' : ''}</span>` : ''}${owner ? html`<span class="badge">by ${owner.presence.nm || 'someone'}</span>` : ''}</div>
          <div class="label">Inside the area · ${plural(hit.cells.length, 'square')}</div>
          ${rows.length ? html`<div class="list">${rows}</div>` : html`<p class="hint">No tokens are inside.</p>`}
          ${rows.length && (S.dm || mineOrDm) ? html`<div class="card">
            ${t.save ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="roll-saves">${icon('d20')} Roll ${Core.ABIL_SHORT[t.save] || ''} saves</button><span class="hint">${t.dc ? 'Against DC ' + t.dc + '.' : 'Set a DC to auto-mark results.'}</span></div>` : ''}
            <div class="hp-ctrl"><input type="number" id="areaAmt" inputmode="numeric" min="0" placeholder="Damage" value="${st.amount}" aria-label="Damage amount">
              ${t.roll ? html`<button type="button" class="btn btn-sm" data-act="roll-dmg">Roll ${t.roll}</button>` : ''}
              <button type="button" class="btn btn-danger btn-sm" data-act="apply">Apply</button></div>
            <p class="hint">${t.half ? 'Targets marked Saved take half, rounded down.' : t.save ? 'Targets marked Saved take no damage.' : 'Everyone ticked takes the full amount.'}</p></div>` : ''}
          ${mineOrDm ? html`<div class="btn-row"><button type="button" class="btn" data-act="move">${icon('move')} Move</button><button type="button" class="btn btn-danger" data-act="remove">${icon('trash')} Remove</button></div>` : ''}`;
      },
      act(a, b, e, draw) {
        const t = S.tpls.get(id);
        if (!t) return;
        const hit = Board.tokensInTemplate(t);
        if (a === 'saved') {
          const cur = st.saved[b.dataset.id] || { t: '—', ok: false };
          st.saved[b.dataset.id] = { t: cur.t, ok: !cur.ok };
          return draw();
        }
        if (a === 'roll-saves') {
          const ab = t.save;
          const rolls = [];
          hit.tokens.forEach((tok) => {
            if (!st.include.has(tok.id)) return;
            let bonus = 0;
            let name = tok.name;
            if (tok.kind === 'pc') {
              const ch = S.chars.get(tok.char);
              const d = ch && Store.derived(ch);
              bonus = d ? d.saves[ab].bonus : 0;
              name = ch ? ch.name : 'Hero';
            } else {
              const m = tok.mon && D.monstersById && D.monstersById.get(tok.mon);
              const i = Core.ABILS.indexOf(ab);
              bonus = m ? (m.saves && m.saves[ab] != null ? m.saves[ab] : Core.abMod(m.abil[i])) : 0;
            }
            const r = Core.roll(Core.d20Expr(bonus));
            st.saved[tok.id] = { t: r.t, ok: t.dc ? r.t >= t.dc : false };
            rolls.push(mk(r, name));
          });
          if (rolls.length) postRoll({ who: S.me.nick || 'DM', label: `${Core.ABIL_NAME[ab] || 'Saving'} saves${t.dc ? ' vs DC ' + t.dc : ''} · ${t.label || 'area'}`, rolls });
          return draw();
        }
        if (a === 'roll-dmg' && t.roll) {
          const r = rollExpr(S.me.nick || 'Someone', (t.label || 'Area') + ' damage', t.roll);
          if (r) {
            st.amount = r.t;
            draw();
          }
          return;
        }
        if (a === 'apply') {
          const inp = document.getElementById('areaAmt');
          const n = Math.max(0, Math.floor(Number(inp && inp.value) || 0));
          if (!n) return toast('Enter or roll the damage first.', 'warn');
          let count = 0;
          hit.tokens.forEach((tok) => {
            if (!st.include.has(tok.id)) return;
            const s = st.saved[tok.id];
            const dmg = s && s.ok ? (t.half ? Math.floor(n / 2) : t.save ? 0 : n) : n;
            if (dmg > 0) {
              applyHp(tok, -dmg);
              count++;
            }
          });
          toast(`Damage applied to ${plural(count, 'target')}.`);
          st.amount = '';
          return draw();
        }
        if (a === 'move') {
          Sheet.close(true);
          Board.editTemplate(id);
          return show('table');
        }
        if (a === 'remove') {
          Sheet.close(true);
          Store.Act.removeTemplate(id);
        }
      },
      change(tg, draw) {
        if (tg.dataset.inc) {
          if (tg.checked) st.include.add(tg.dataset.inc);
          else st.include.delete(tg.dataset.inc);
        }
        if (tg.id === 'areaAmt') st.amount = tg.value;
      },
    });
  }
  /* ============================================ ENCOUNTER (DM) */
  const Enc = Object.assign({ name: '', sum: '', note: '', sq: '', mons: [], q: '', crMin: '', crMax: '', type: '', hpMode: 'avg', hidden: true, group: true, partyMode: 'heroes', exclude: [], count: 4, level: 3, loaded: null, limit: 60 }, Store.LS.get('tt.enc', {}));
  const CRS = [0, 0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 30];
  function saveEnc() {
    const { name, sum, note, mons, crMin, crMax, type, hpMode, hidden, group, partyMode, exclude, count, level, loaded } = Enc;
    Store.LS.set('tt.enc', { name, sum, note, mons, crMin, crMax, type, hpMode, hidden, group, partyMode, exclude, count, level, loaded });
  }
  function partyLevels() {
    if (Enc.partyMode === 'manual') return Array.from({ length: Math.max(1, Math.min(12, Enc.count)) }, () => Math.max(1, Math.min(20, Enc.level)));
    return [...S.chars.values()].filter((c) => !Enc.exclude.includes(c.id)).map((c) => Math.max(1, Math.min(20, Number(c.level) || 1)));
  }
  function addToEncounter(i) {
    const row = Enc.mons.find((m) => m.i === i);
    if (row) row.n = Math.min(40, row.n + 1);
    else Enc.mons.push({ i, n: 1 });
    saveEnc();
    schedule('encounter');
  }
  function encRender() {
    if (!S.dm) return html`<div class="empty"><h3>Encounters are for the DM</h3><p class="hint">Switch your role to DM in People and settings to build encounters.</p></div>`;
    if (!D.monsters) {
      Store.loadData('monsters').catch(() => toast('Couldn’t load monsters. Check your connection.', 'warn'));
      return html`<div class="panel-head"><h2>Encounter</h2></div><div class="empty"><h3>Gathering the bestiary…</h3><p class="hint">Loading 334 SRD monsters.</p></div>`;
    }
    const party = partyLevels();
    const group = Enc.mons.map((r) => ({ m: D.monstersById.get(r.i), n: r.n, hp: r.hp })).filter((g) => g.m);
    const ev = Core.encounter(party, group.map((g) => ({ xp: g.m.xp, count: g.n })));
    const top = Math.max(ev.thresholds[3] * 1.25, ev.adjusted, 1);
    const pos = (v) => Math.min(100, (v / top) * 100);
    const heroes = [...S.chars.values()];
    const q = Enc.q.toLowerCase();
    const crMin = Enc.crMin === '' ? -1 : Number(Enc.crMin);
    const crMax = Enc.crMax === '' ? 99 : Number(Enc.crMax);
    const types = [...new Set(D.monsters.map((m) => m.type))].sort();
    const list = D.monsters.filter((m) => (!q || m.n.toLowerCase().includes(q)) && m.cr >= crMin && m.cr <= crMax && (!Enc.type || m.type === Enc.type)).sort((a, b) => a.cr - b.cr || a.n.localeCompare(b.n));
    const savedAll = [...S.encs.values()];
    const saved = savedAll.filter((e) => !Enc.sq || [e.name, e.sum].join(' ').toLowerCase().includes(Enc.sq.toLowerCase())).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const crOpt = (v, cur) => html`<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${v === '' ? 'Any' : Core.crLabel(v)}</option>`;
    return html`<div class="panel-head"><h2>Encounter</h2>${Enc.loaded && S.encs.has(Enc.loaded) ? html`<span class="badge">Editing “${S.encs.get(Enc.loaded).name}”</span>` : ''}</div>
      <div class="card"><div class="card-title"><h3>Party</h3><div class="seg"><button type="button" data-act="party" data-m="heroes" aria-pressed="${Enc.partyMode === 'heroes'}">Heroes</button><button type="button" data-act="party" data-m="manual" aria-pressed="${Enc.partyMode === 'manual'}">Custom</button></div></div>
        ${Enc.partyMode === 'heroes' ? (heroes.length ? html`<div class="chips">${heroes.map((c) => html`<button type="button" class="chip" data-act="ex" data-id="${c.id}" aria-pressed="${!Enc.exclude.includes(c.id)}">${c.name} · ${c.level || 1}</button>`)}</div>` : html`<p class="hint">No heroes yet. Use a custom party, or have players create heroes.</p>`)
          : html`<div class="grid2"><div class="field"><span>Characters</span><div class="stepper"><button type="button" data-act="pc" data-d="-1">−</button><span class="val num">${Enc.count}</span><button type="button" data-act="pc" data-d="1">+</button></div></div>
          <div class="field"><span>Level</span><div class="stepper"><button type="button" data-act="pl" data-d="-1">−</button><span class="val num">${Enc.level}</span><button type="button" data-act="pl" data-d="1">+</button></div></div></div>`}
      </div>
      <div class="card meter"><div class="card-title"><span class="diff-label diff-${ev.label}">${ev.label}</span><span class="small muted num">${ev.adjusted.toLocaleString()} adjusted XP${ev.count ? ` (×${ev.mult})` : ''}</span></div>
        ${party.length ? html`<div class="meter-bar" style="background:linear-gradient(90deg,#33463d 0 ${pos(ev.thresholds[0])}%,#2f6e4b ${pos(ev.thresholds[0])}% ${pos(ev.thresholds[1])}%,#76782a ${pos(ev.thresholds[1])}% ${pos(ev.thresholds[2])}%,#8c5a1f ${pos(ev.thresholds[2])}% ${pos(ev.thresholds[3])}%,#8c2b1f ${pos(ev.thresholds[3])}% 100%)">${ev.count ? html`<span class="meter-mark" style="left:${pos(ev.adjusted)}%"></span>` : ''}</div>
        <div class="meter-ticks">${['Easy', 'Medium', 'Hard', 'Deadly'].map((l, i) => html`<span style="left:${pos(ev.thresholds[i])}%">${l}</span>`)}</div>
        <p class="hint">Party of ${party.length}: Easy ${ev.thresholds[0].toLocaleString()} · Medium ${ev.thresholds[1].toLocaleString()} · Hard ${ev.thresholds[2].toLocaleString()} · Deadly ${ev.thresholds[3].toLocaleString()} XP. Each hero earns ${ev.perPlayer.toLocaleString()} XP.</p>` : html`<p class="hint">Add a party to rate the encounter.</p>`}
      </div>
      <div class="card"><div class="card-title"><h3>Monsters in this fight</h3><span class="small muted num">${ev.xp.toLocaleString()} XP</span></div>
        ${group.length ? html`<div class="list">${group.map((g) => html`<div class="row mon-row"><span class="cr">${Core.crLabel(g.m.cr)}</span><button type="button" class="main" data-act="sb" data-i="${g.m.i}" style="background:none;border:0;text-align:left;cursor:pointer;padding:0;color:inherit;min-width:0"><span class="title" style="display:block">${g.m.n}</span><span class="sub" style="display:block">${(g.m.xp * g.n).toLocaleString()} XP · AC ${g.m.ac} · HP ${g.m.hp}</span></button>
          <input type="number" class="hp-own" data-ehp="${g.m.i}" id="ehp-${g.m.i}" min="1" max="99999" value="${g.hp || ''}" placeholder="HP" title="Your own hit points for each of them" aria-label="Hit points for each ${g.m.n}">
          <div class="stepper"><button type="button" data-act="cnt" data-i="${g.m.i}" data-d="-1" aria-label="One fewer">−</button><span class="val num">${g.n}</span><button type="button" data-act="cnt" data-i="${g.m.i}" data-d="1" aria-label="One more">+</button></div></div>`)}</div>
          <div class="grid2"><label class="field"><span>Hit points</span><select id="encHp"><option value="avg" ${Enc.hpMode === 'avg' ? 'selected' : ''}>Average</option><option value="roll" ${Enc.hpMode === 'roll' ? 'selected' : ''}>Rolled</option></select></label>
            <label class="field"><span>Name</span><input type="text" id="encName" value="${Enc.name}" maxlength="50" placeholder="Goblin ambush"></label></div>
          <label class="field"><span>In short</span><input type="text" id="encSum" value="${Enc.sum || ''}" maxlength="160" placeholder="Four goblins wait by the old bridge"></label>
          <label class="field"><span>Your notes: setting, tactics, treasure</span><textarea id="encNote" rows="3" maxlength="8000">${Enc.note || ''}</textarea></label>
          <div class="chips"><button type="button" class="chip" data-act="opt" data-k="hidden" aria-pressed="${Enc.hidden}">Start hidden</button><button type="button" class="chip" data-act="opt" data-k="group" aria-pressed="${Enc.group}">Same initiative per kind</button></div>
          <div class="btn-row"><button type="button" class="btn btn-primary" data-act="deploy-init">${icon('hourglass')} Add to map and roll initiative</button><button type="button" class="btn" data-act="deploy">${icon('target')} Add to map</button></div>
          <div class="btn-row"><button type="button" class="btn btn-sm" data-act="save-enc">${icon('check')} ${Enc.loaded && S.encs.has(Enc.loaded) ? 'Save changes' : 'Save encounter'}</button>${Enc.loaded && S.encs.has(Enc.loaded) ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="save-new">Save as new</button>` : ''}<button type="button" class="btn btn-sm btn-ghost" data-act="clear-enc">Clear</button></div>`
          : html`<p class="hint">Add monsters from the list below. Tap a name to read its stat block.</p>`}
      </div>
      ${savedAll.length ? html`<details class="fold" data-fold="enc-saved"><summary>Saved encounters <span class="small muted">${savedAll.length}</span></summary><div class="fold-in">${savedAll.length > 4 ? html`<input type="search" id="encSQ" value="${Enc.sq || ''}" placeholder="Search saved encounters" aria-label="Search saved encounters">` : ''}<div class="list">${saved.map((e) => {
        const ms = (e.mons || []).map((r) => ({ m: D.monstersById.get(r.i), n: r.n })).filter((x) => x.m);
        const sev = Core.encounter(party, ms.map((x) => ({ xp: x.m.xp, count: x.n })));
        return html`<div class="row"><span class="main"><span class="title" style="display:block">${e.name || 'Untitled'}</span><span class="sub" style="display:block">${e.sum ? e.sum + ' · ' : ''}${ms.map((x) => `${x.n}× ${x.m.n}`).join(', ')}</span></span><span class="small diff-${sev.label}">${sev.label}</span>
          <button type="button" class="btn btn-sm" data-act="load-enc" data-id="${e.id}">Load</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="dup-enc" data-id="${e.id}" aria-label="Copy ${e.name}">${icon('copy')}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="del-enc" data-id="${e.id}" aria-label="Delete">${icon('trash')}</button></div>`;
      })}</div></div></details>` : ''}
      <div class="card"><div class="card-title"><h3>Bestiary</h3><span class="small muted">${list.length} of ${D.monsters.length}</span></div>
        <input type="search" id="monQ" value="${Enc.q}" placeholder="Search monsters" aria-label="Search monsters" autocomplete="off">
        <div class="grid3"><label class="field"><span>CR from</span><select id="crMin">${['', ...CRS].map((v) => crOpt(v, Enc.crMin))}</select></label><label class="field"><span>CR to</span><select id="crMax">${['', ...CRS].map((v) => crOpt(v, Enc.crMax))}</select></label>
          <label class="field"><span>Type</span><select id="monType"><option value="">Any</option>${types.map((t) => html`<option value="${t}" ${Enc.type === t ? 'selected' : ''}>${titleCase(t)}</option>`)}</select></label></div>
        <div class="list">${list.slice(0, Enc.limit).map((m) => html`<div class="row mon-row">${Store.monPic(m) ? disc(m.n, '#e2654f', Store.monPic(m), 'sm monster') : ''}<span class="cr">${Core.crLabel(m.cr)}</span><button type="button" class="main" data-act="sb" data-i="${m.i}" style="background:none;border:0;text-align:left;cursor:pointer;padding:0;color:inherit;min-width:0"><span class="title" style="display:block">${m.n}</span><span class="sub" style="display:block">${m.size} ${m.type} · ${m.xp.toLocaleString()} XP · AC ${m.ac} · HP ${m.hp}</span></button>
          <button type="button" class="btn btn-sm btn-icon" data-act="add" data-i="${m.i}" aria-label="Add ${m.n}">${icon('plus')}</button></div>`)}</div>
        ${list.length > Enc.limit ? html`<button type="button" class="btn btn-ghost" data-act="more-mons">Show ${Math.min(60, list.length - Enc.limit)} more</button>` : ''}
      </div>
      <details class="fold"><summary>Custom token</summary><div class="fold-in">
        <div class="grid2"><label class="field"><span>Name</span><input type="text" id="ctName" maxlength="40" placeholder="Captain Vex"></label><label class="field"><span>Size</span><select id="ctSize"><option value="1">Small/Medium</option><option value="2">Large</option><option value="3">Huge</option><option value="4">Gargantuan</option><option value="0.5">Tiny</option></select></label></div>
        <div class="grid2"><label class="field"><span>Hit points</span><input type="number" id="ctHp" min="0" max="9999" inputmode="numeric" placeholder="22"></label><label class="field"><span>AC</span><input type="number" id="ctAc" min="0" max="40" inputmode="numeric" placeholder="14"></label></div>
        <div class="btn-row end"><button type="button" class="btn" data-act="custom-token">${icon('target')} Put on the map</button></div></div></details>`;
  }
  function encAct(a, b) {
    switch (a) {
      case 'party':
        Enc.partyMode = b.dataset.m;
        break;
      case 'ex':
        Enc.exclude = toggleIn(Enc.exclude, b.dataset.id);
        break;
      case 'pc':
        Enc.count = Math.max(1, Math.min(12, Enc.count + Number(b.dataset.d)));
        break;
      case 'pl':
        Enc.level = Math.max(1, Math.min(20, Enc.level + Number(b.dataset.d)));
        break;
      case 'add':
        return addToEncounter(b.dataset.i);
      case 'cnt': {
        const row = Enc.mons.find((m) => m.i === b.dataset.i);
        if (row) {
          row.n += Number(b.dataset.d);
          if (row.n <= 0) Enc.mons = Enc.mons.filter((m) => m !== row);
          row.n = Math.min(40, row.n);
        }
        break;
      }
      case 'sb':
        return openStatBlock(b.dataset.i);
      case 'opt':
        Enc[b.dataset.k] = !Enc[b.dataset.k];
        break;
      case 'more-mons':
        Enc.limit += 60;
        break;
      case 'deploy':
      case 'deploy-init':
        deployMonsters(Enc.mons, { hidden: Enc.hidden, hpMode: Enc.hpMode, rollInit: a === 'deploy-init', group: Enc.group });
        show('table');
        return;
      case 'save-enc':
      case 'save-new': {
        const name = (Enc.name || '').trim() || 'Encounter ' + (S.encs.size + 1);
        const id = Store.Act.saveEncounter(a === 'save-enc' && Enc.loaded && S.encs.has(Enc.loaded) ? Enc.loaded : null, { name, sum: Enc.sum || '', note: Enc.note || '', mons: Enc.mons.map((m) => Object.assign({ i: m.i, n: m.n }, m.hp ? { hp: m.hp } : {})) });
        Enc.loaded = id;
        Enc.name = name;
        toast(`Saved “${name}”.`);
        break;
      }
      case 'clear-enc':
        Enc.mons = [];
        Enc.name = Enc.sum = Enc.note = '';
        Enc.loaded = null;
        break;
      case 'load-enc': {
        const e = S.encs.get(b.dataset.id);
        if (!e) return;
        Enc.mons = (e.mons || []).map((m) => Object.assign({ i: m.i, n: m.n }, m.hp ? { hp: m.hp } : {}));
        Enc.name = e.name || '';
        Enc.sum = e.sum || '';
        Enc.note = e.note || '';
        Enc.loaded = e.id;
        panels.encounter.el.scrollTop = 0;
        break;
      }
      case 'dup-enc': {
        const e = Object.assign({}, S.encs.get(b.dataset.id));
        delete e.id;
        Store.Act.saveEncounter(null, Object.assign(e, { name: String((e.name || 'Encounter') + ' (copy)').slice(0, 50) }));
        toast('Copied.');
        return;
      }
      case 'del-enc': {
        const e = S.encs.get(b.dataset.id);
        if (!e) return;
        return confirmSheet('Delete “' + (e.name || 'encounter') + '”?', 'The saved encounter goes away for good. Monsters already on the map stay.', 'Delete', () => {
          Store.Act.deleteEncounter(e.id);
          if (Enc.loaded === e.id) Enc.loaded = null;
          saveEnc();
        });
      }
      case 'custom-token': {
        const name = ($('#ctName').value || '').trim().slice(0, 40) || 'Token';
        const size = Number($('#ctSize').value) || 1;
        const hp = Math.max(0, Math.floor(Number($('#ctHp').value) || 0));
        const ac = Math.max(0, Math.floor(Number($('#ctAc').value) || 0));
        Store.Act.ensureScene().then((sid) => {
          const spot = Board.freeSpot(size);
          const id = Store.Act.addToken({ scene: sid, kind: 'npc', name, size, c: spot.c, r: spot.r, hp: hp || null, max: hp || null, ac: ac || null, color: '#c9b48a', conds: [], hidden: 0, owner: S.me.pk, ts: Date.now() });
          show('table');
          setTimeout(() => Board.focusToken(id), 60);
        });
        return;
      }
      default:
        return;
    }
    saveEnc();
    renderPanel('encounter', true);
  }
  function encInput(t) {
    if (t.id === 'monQ') {
      Enc.q = t.value;
      Enc.limit = 60;
      refreshPick('encounter');
    }
    if (t.id === 'encSQ') {
      Enc.sq = t.value;
      refreshPick('encounter');
    }
    const own = { encName: ['name', 50], encSum: ['sum', 160], encNote: ['note', 8000] }[t.id];
    if (own) {
      Enc[own[0]] = t.value.slice(0, own[1]);
      saveEnc();
    }
  }
  function encChange(t) {
    if (t.dataset.ehp) {
      const row = Enc.mons.find((m) => m.i === t.dataset.ehp);
      if (row) row.hp = Math.max(0, Math.min(99999, Math.floor(Number(t.value) || 0))) || undefined;
      saveEnc();
      return;
    }
    if (t.id === 'crMin') Enc.crMin = t.value;
    else if (t.id === 'crMax') Enc.crMax = t.value;
    else if (t.id === 'monType') Enc.type = t.value;
    else if (t.id === 'encHp') Enc.hpMode = t.value;
    else return;
    Enc.limit = 60;
    saveEnc();
    renderPanel('encounter', true);
  }
  async function deployMonsters(rows, opts) {
    if (!D.monstersById) await Store.loadData('monsters');
    const sid = await Store.Act.ensureScene();
    const counters = {};
    S.tokens.forEach((t) => {
      if (t.scene === sid && t.mon) counters[t.mon] = Math.max(counters[t.mon] || 0, t.num || 0);
    });
    const placed = [];
    let taken = [];
    const groupInit = {};
    const logRolls = [];
    for (const row of rows) {
      const m = D.monstersById.get(row.i);
      if (!m) continue;
      const size = Number(Tokens.defaults(m.i).size) || Core.SIZE_CELLS[m.size] || 1;
      for (let k = 0; k < row.n; k++) {
        const num = (counters[m.i] = (counters[m.i] || 0) + 1);
        let hp = Number(row.hp) || m.hp;
        if (opts.hpMode === 'roll' && !row.hp) {
          const r = Core.roll(String(m.hd).replace(/\s+/g, ''));
          if (r) hp = Math.max(1, r.t);
        }
        const spot = Board.freeSpot(size, taken);
        taken = spot.cells;
        const name = `${m.n} ${num}`;
        const id = Store.Act.addToken(Object.assign({ size }, Tokens.defaults(m.i), { scene: sid, kind: 'monster', mon: m.i, name, num, c: spot.c, r: spot.r, hp, max: hp, ac: m.ac, hidden: opts.hidden ? 1 : 0, conds: [], ts: Date.now() }));
        placed.push(id);
        if (opts.rollInit) {
          const dex = Core.abMod(m.abil[1]);
          let total;
          if (opts.group && groupInit[m.i] !== undefined) total = groupInit[m.i];
          else {
            const r = Core.roll(Core.d20Expr(dex));
            total = r.t;
            groupInit[m.i] = total;
            logRolls.push(mk(r, opts.group ? m.n : name));
          }
          Store.Act.initSet(null, { name, val: total, dex, kind: 'monster', tok: id, hidden: opts.hidden ? 1 : 0, ts: Date.now() });
        }
      }
    }
    if (logRolls.length) postRoll({ who: 'DM', label: 'Monster initiative', rolls: logRolls, priv: 1 });
    if (opts.rollInit && !S.game.combat) setTimeout(() => startCombat(), 400);
    toast(`${plural(placed.length, 'monster')} on the map${opts.hidden ? ', hidden from players' : ''}.`);
    if (placed[0]) setTimeout(() => Board.focusToken(placed[0], false), 80);
  }

  /* ================================================== COMBAT */
  // how the turn order is sorted: highest first (the rule), lowest first, by name, or by hand
  const SORTS = [['hi', 'Highest first'], ['lo', 'Lowest first'], ['az', 'By name'], ['hand', 'By hand']];
  function initOrder(visibleOnly) {
    let list = [...S.init.values()];
    if (visibleOnly && !S.dm) list = list.filter((e) => !e.hidden && !(e.tok && S.tokens.get(e.tok) && S.tokens.get(e.tok).hidden));
    const num = (x) => Number(x) || 0;
    const ties = (a, b) => num(b.dex) - num(a.dex) || num(a.ts) - num(b.ts) || (a.id < b.id ? -1 : 1);
    const how = S.game.isort;
    if (how === 'hand') return list.sort((a, b) => num(a.ord) - num(b.ord) || num(b.val) - num(a.val) || ties(a, b));
    if (how === 'lo') return list.sort((a, b) => num(a.val) - num(b.val) || ties(a, b));
    if (how === 'az') return list.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }) || ties(a, b));
    return list.sort((a, b) => num(b.val) - num(a.val) || ties(a, b));
  }
  function initVisual(e) {
    const t = e.tok && S.tokens.get(e.tok);
    if (e.kind === 'pc' || (t && t.kind === 'pc')) {
      const ch = S.chars.get(e.char || (t && t.char));
      return { name: ch ? ch.name : e.name, color: (ch && safeColor(ch.color)) || '#8fb0a5', img: ch && ch.portrait, monster: false, hp: ch ? Store.heroHp(ch) : null };
    }
    return { name: (t && t.name) || e.name, color: (t && safeColor(t.color)) || '#e2654f', img: e.kind === 'note' ? null : t ? Board.tokInfo(t).img : Pics.auto(e.name), monster: e.kind === 'monster', hp: t && t.max ? { hp: t.hp, max: t.max } : null, hidden: e.hidden || (t && t.hidden) };
  }
  function startCombat() {
    const list = initOrder(false);
    Store.Act.setGame({ combat: 1, round: 1, turn: list.length ? list[0].id : null });
    Store.Act.log({ kind: 'sys', who: S.me.nick || 'DM', label: 'Roll for initiative! Combat begins.' });
  }
  function advance(dir) {
    const list = initOrder(false);
    if (!list.length) return;
    let i = list.findIndex((e) => e.id === S.game.turn);
    let round = Number(S.game.round) || 1;
    if (i < 0) i = dir > 0 ? -1 : 0;
    let n = i + dir;
    if (n >= list.length) {
      n = 0;
      round += 1;
    }
    if (n < 0) {
      n = list.length - 1;
      round = Math.max(1, round - 1);
    }
    Store.Act.setGame({ turn: list[n].id, round });
    // a timer in the turn order counts on when its turn comes (and back when a turn is undone)
    const e = dir > 0 ? list[n] : i >= 0 ? list[i] : null;
    const step = e && Number(e.rd);
    if (step) {
      const cnt = Math.round(((Number(e.cnt) || 0) + step * dir) * 100) / 100;
      Store.Act.initPatch(e.id, { cnt });
      if (dir > 0 && step < 0 && cnt <= 0) toast(`${e.name || 'A timer'} runs out.`, null, { ms: 6000 });
    }
  }
  function myTurn() {
    const e = S.game.combat && S.init.get(S.game.turn);
    if (!e) return false;
    if (e.char) {
      const ch = S.chars.get(e.char);
      return !!ch && ch.owner === S.me.pk;
    }
    const t = e.tok && S.tokens.get(e.tok);
    return !!t && Board.ownsToken(t);
  }
  const CI = { edit: null };
  function combatRender() {
    const list = initOrder(true);
    const active = !!S.game.combat;
    const cur = S.init.get(S.game.turn);
    const curV = cur ? initVisual(cur) : null;
    // players don't learn a hidden creature's name from whose turn it is
    const curName = !curV ? '' : !S.dm && curV.hidden ? 'Someone' : curV.name;
    const at = list.findIndex((e) => e.id === S.game.turn);
    const nextUp = active && list.length > 1 ? initVisual(list[(at + 1) % list.length]).name : '';
    const heroesNoInit = [...S.chars.values()].filter((c) => ![...S.init.values()].some((e) => e.char === c.id));
    const hand = S.dm && S.game.isort === 'hand';
    const rows = list.map((e, i) => {
      const v = initVisual(e);
      const now = active && S.game.turn === e.id;
      const hpTxt = v.hp && v.hp.max ? (S.dm || !v.monster ? `HP ${v.hp.hp}/${v.hp.max}` : healthWord(v.hp.hp, v.hp.max)) : '';
      const note = e.kind === 'note';
      const count = e.cnt != null ? `${Number(e.rd) < 0 ? plural(Math.max(0, Number(e.cnt) || 0), 'round') + ' left' : 'count ' + e.cnt}` : '';
      return html`<div class="row init-row ${now ? 'now' : ''}" ${hand ? raw('draggable="true"') : ''} data-ini="${e.id}">
        <span class="init-val">${CI.edit === e.id ? html`<input type="number" id="initEdit" value="${e.val}" inputmode="numeric" aria-label="Initiative">` : html`<button type="button" class="btn btn-ghost btn-sm" data-act="edit-init" data-id="${e.id}" style="min-width:52px;font-size:17px;font-weight:700" ${S.dm || myEntry(e) ? '' : 'disabled'}>${note && e.val == null ? '·' : e.val}</button>`}</span>
        ${note ? html`<span class="disc sm" style="--c:#b98ee0">${icon('hourglass')}</span>` : v.img ? disc(v.name, v.color, v.img, 'sm' + (v.monster ? ' monster' : '')) : html`<span class="disc sm ${v.monster ? 'monster' : ''}" style="--c:${v.color}">${initials(v.name)}</span>`}
        <button type="button" class="main bare" data-act="${note ? 'note-init' : 'focus'}" data-id="${e.id}"><span class="title">${v.name}${v.hidden ? ' · hidden' : ''}</span><span class="sub">${[now ? 'Taking their turn' : '', hpTxt, count].filter(Boolean).join(' · ')}</span></button>
        ${hand ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="ini-up" data-id="${e.id}" aria-label="Move ${v.name} up" ${i ? '' : 'disabled'}>↑</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="ini-down" data-id="${e.id}" aria-label="Move ${v.name} down" ${i < list.length - 1 ? '' : 'disabled'}>↓</button>` : ''}
        ${S.dm ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="ini-hide" data-id="${e.id}" title="${e.hidden ? 'Show to players' : 'Hide from players'}" aria-label="${e.hidden ? 'Show' : 'Hide'} ${v.name}">${icon(e.hidden ? 'eye-off' : 'eye')}</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="rm-init" data-id="${e.id}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`;
    });
    return html`<div class="panel-head"><h2>Combat</h2>${active ? html`<span class="badge brass">Round ${S.game.round || 1}</span>` : ''}</div>
      ${active ? html`<div class="card"><div class="card-title"><h3>${curName ? curName + '’s turn' : 'Choose who goes first'}</h3>${nextUp ? html`<span class="small muted">Then ${nextUp}</span>` : ''}</div>
        <div class="btn-row">${S.dm ? html`<button type="button" class="btn" data-act="prev">${icon('back')} Back</button>` : ''}${S.dm || myTurn() ? html`<button type="button" class="btn btn-primary" data-act="next">${myTurn() && !S.dm ? 'End my turn' : 'Next turn'}</button>` : ''}</div></div>`
        : html`<div class="empty"><h3>No fight yet</h3><p class="hint">${S.dm ? 'Add monsters from the Encounter tab with “roll initiative”, or start combat with whoever is listed.' : 'When the DM starts combat, roll initiative from your hero’s sheet.'}</p>
          ${S.dm ? html`<button type="button" class="btn btn-primary" data-act="start" ${list.length ? '' : 'disabled'}>Start combat</button>` : ''}</div>`}
      ${S.dm && list.length > 1 ? html`<div class="field"><span>Order</span><div class="seg wrap">${SORTS.map(([k, l]) => html`<button type="button" data-act="ini-sort" data-v="${k}" aria-pressed="${(S.game.isort || 'hi') === k}">${l}</button>`)}</div></div>` : ''}
      ${rows.length ? html`<div class="list" id="iniList">${rows}</div>` : html`<p class="hint">Nobody has rolled initiative.</p>`}
      <div class="btn-row">${heroesNoInit.length && (S.dm) ? html`<button type="button" class="btn btn-sm" data-act="roll-heroes">${icon('d20')} Roll for heroes (${heroesNoInit.length})</button>` : ''}
        ${S.dm ? html`<button type="button" class="btn btn-sm" data-act="note-init">${icon('hourglass')} Add a timer or note</button>` : ''}
        ${S.myChar && S.chars.has(S.myChar) && !initOrder(false).some((e) => e.char === S.myChar) ? html`<button type="button" class="btn btn-sm" data-act="roll-mine">${icon('d20')} Roll my initiative</button>` : ''}
        ${S.dm && (active || list.length) ? html`<button type="button" class="btn btn-danger btn-sm" data-act="end">End combat</button>` : ''}</div>
      <p class="hint">Ties go to the higher Dexterity. Tap an initiative number to change it.</p>`;
  }
  function placeInit(id, to) {
    const l = initOrder(false).map((e) => e.id).filter((x) => x !== id);
    l.splice(Math.max(0, Math.min(l.length, to)), 0, id);
    l.forEach((x, i) => Number(S.init.get(x).ord) !== i + 1 && Store.Act.initPatch(x, { ord: i + 1 }));
  }
  // something in the turn order that isn't a creature: a spell running out, lair actions, a collapsing roof
  function noteInit(id) {
    const e = id ? S.init.get(id) : null;
    if (id && !e) return;
    const st = { name: (e && e.name) || '', val: e ? e.val : 20, cnt: e && e.cnt != null ? e.cnt : '', rd: e && e.rd != null ? e.rd : -1 };
    if (e && !S.dm) return;
    Sheet.open({
      title: e ? e.name : 'Timer or note',
      render: () => html`<form class="stack"><label class="field"><span>Name</span><input type="text" id="niN" maxlength="40" value="${st.name}" placeholder="Bless ends, lair action"></label>
        <div class="grid3"><label class="field"><span>Initiative</span><input type="number" id="niV" value="${st.val}"></label><label class="field"><span>Counts from</span><input type="number" id="niC" value="${st.cnt}" placeholder="10"></label><label class="field"><span>Each round</span><input type="number" id="niR" value="${st.rd}" step="1"></label></div>
        <p class="hint">Leave “Counts from” empty for a plain reminder. With −1 each round, you’re told when it reaches 0.</p>
        <div class="btn-row end"><button type="submit" class="btn btn-primary">${icon('check')} ${e ? 'Save' : 'Add it'}</button></div></form>`,
      submit() {
        const v = (x) => $('#' + x).value;
        const doc = { name: v('niN').trim().slice(0, 40) || 'Note', val: Math.floor(Number(v('niV')) || 0), cnt: v('niC') === '' ? null : Number(v('niC')) || 0, rd: v('niC') === '' ? 0 : Number(v('niR')) || 0 };
        if (e) Store.Act.initPatch(e.id, doc);
        else Store.Act.initSet(null, Object.assign({ kind: 'note', dex: 0, ts: Date.now(), ord: 999 }, doc));
        Sheet.close(true);
      },
    });
  }
  function myEntry(e) {
    if (e.char) {
      const ch = S.chars.get(e.char);
      return !!ch && ch.owner === S.me.pk;
    }
    return false;
  }
  function combatAct(a, b) {
    switch (a) {
      case 'start':
        return startCombat();
      case 'next':
        return advance(1);
      case 'ini-sort':
        // by hand starts from the order on screen
        if (b.dataset.v === 'hand') initOrder(false).forEach((e, i) => Store.Act.initPatch(e.id, { ord: i + 1 }));
        return Store.Act.setGame({ isort: b.dataset.v });
      case 'ini-up':
      case 'ini-down':
        return placeInit(b.dataset.id, initOrder(false).findIndex((e) => e.id === b.dataset.id) + (a === 'ini-up' ? -1 : 1));
      case 'ini-hide': {
        const e = S.init.get(b.dataset.id);
        return e && Store.Act.initPatch(e.id, { hidden: e.hidden ? 0 : 1 });
      }
      case 'note-init':
        return noteInit(b.dataset.id);
      case 'prev':
        return advance(-1);
      case 'end':
        return confirmSheet('End combat?', 'This clears the initiative order for everyone.', 'End combat', () => {
          const xp = [...S.init.values()].reduce((n, e) => {
            const t = e.tok && S.tokens.get(e.tok);
            const m = t && t.mon && D.monstersById && D.monstersById.get(t.mon);
            return n + (m && t.max && Number(t.hp) <= 0 ? Number(m.xp) || 0 : 0);
          }, 0);
          if (xp) setTimeout(() => xpGive(xp), 350);
          Store.Act.setGame({ combat: 0, turn: null, round: 0 });
          S.init.forEach((e) => Store.Act.initRemove(e.id));
          Store.Act.log({ kind: 'sys', who: S.me.nick || 'DM', label: 'Combat ends.' });
        });
      case 'rm-init':
        Store.Act.initRemove(b.dataset.id);
        if (S.game.turn === b.dataset.id) advance(1);
        return;
      case 'edit-init':
        CI.edit = b.dataset.id;
        renderPanel('combat', true);
        setTimeout(() => {
          const i = $('#initEdit');
          if (i) {
            i.focus();
            i.select();
          }
        }, 20);
        return;
      case 'focus': {
        const e = S.init.get(b.dataset.id);
        if (!e) return;
        // a hero can have a token on several maps: prefer the one on the map being shown
        const toks = e.char ? [...S.tokens.values()].filter((t) => t.char === e.char) : [];
        const tok = e.tok || ((toks.find((t) => t.scene === S.game.scene) || toks[0] || {}).id);
        if (tok) {
          show('table');
          setTimeout(() => Board.focusToken(tok), 40);
        }
        return;
      }
      case 'roll-heroes': {
        const rolls = [];
        S.chars.forEach((ch) => {
          if ([...S.init.values()].some((e) => e.char === ch.id)) return;
          const d = Store.derived(ch);
          if (!d) return;
          const r = Core.roll(Core.d20Expr(d.init));
          rolls.push(mk(r, ch.name));
          const tok = [...S.tokens.values()].find((t) => t.char === ch.id);
          Store.Act.initSet(null, { name: ch.name, val: r.t, dex: d.mods.dex, kind: 'pc', char: ch.id, tok: tok ? tok.id : null, ts: Date.now() });
        });
        if (rolls.length) postRoll({ who: S.me.nick || 'DM', label: 'Initiative for heroes', rolls, priv: 0 });
        return;
      }
      case 'roll-mine': {
        const ch = S.chars.get(S.myChar);
        if (!ch) return;
        const d = Store.derived(ch);
        if (!d) return toast('Your hero’s sheet couldn’t be worked out, so no roll was made.', 'warn');
        const r = rollD20(ch.name, 'Initiative', d.init);
        const tok = [...S.tokens.values()].find((t) => t.char === ch.id);
        if (r) Store.Act.initSet(null, { name: ch.name, val: r.t, dex: d.mods.dex, kind: 'pc', char: ch.id, tok: tok ? tok.id : null, ts: Date.now() });
      }
    }
  }
  // share out the XP of what was beaten
  function xpGive(total) {
    const st = { n: total, on: new Set([...S.chars.values()].filter((c) => c.owner && tokenForChar(c.id)).map((c) => c.id)) };
    if (!st.on.size) S.chars.forEach((c) => c.owner && st.on.add(c.id));
    Sheet.open({
      title: 'Share out experience',
      render: () => html`<label class="field"><span>XP altogether</span><input type="number" id="xgN" min="0" value="${st.n}"></label>
        <div class="chips">${[...S.chars.values()].map((c) => html`<button type="button" class="chip" data-act="who" data-id="${c.id}" aria-pressed="${st.on.has(c.id)}">${c.name || 'Hero'}</button>`)}</div>
        <p class="hint">${st.on.size ? `${Math.floor(st.n / st.on.size).toLocaleString()} XP each.` : 'Choose who gets it.'} Heroes who level by milestones only keep count.</p>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-act="no">Not this time</button><button type="button" class="btn btn-primary" data-act="go" ${st.on.size ? '' : 'disabled'}>Give it</button></div>`,
      act(a, b, e, draw) {
        if (a === 'who') {
          st.on.has(b.dataset.id) ? st.on.delete(b.dataset.id) : st.on.add(b.dataset.id);
          return draw();
        }
        Sheet.close(true);
        if (a !== 'go') return;
        const each = Math.floor(st.n / st.on.size);
        st.on.forEach((id) => S.chars.has(id) && Store.Act.patchChar(id, { xp: Math.max(0, (Number(S.chars.get(id).xp) || 0) + each) }));
        Store.Act.log({ kind: 'sys', who: S.me.nick || 'DM', label: `${each.toLocaleString()} XP for ${[...st.on].map((id) => (S.chars.get(id) || {}).name).filter(Boolean).join(', ')}.` });
      },
      input(t, draw) {
        if (t.id === 'xgN') {
          st.n = Math.max(0, Math.floor(Number(t.value) || 0));
          draw();
        }
      },
    });
  }
  function combatChange(t) {
    if (t.id === 'initEdit' && CI.edit) {
      const v = Math.floor(Number(t.value));
      // an emptied box means "never mind", not 0
      if (String(t.value).trim() !== '' && Number.isFinite(v)) Store.Act.initPatch(CI.edit, { val: v });
      CI.edit = null;
      renderPanel('combat', true);
    }
  }

  /* ================================================== SCENES (DM) */
  /* --------------------------------------------- sample dungeon art */
  function mulberry(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function drawDungeon(seed) {
    const cols = 32;
    const rows = 22;
    const g = 64;
    const W = cols * g;
    const Hh = rows * g;
    const rnd = mulberry(seed);
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const floor = Array.from({ length: rows }, () => new Array(cols).fill(0));
    const rooms = [];
    for (let tries = 0; tries < 200 && rooms.length < 8; tries++) {
      const w = ri(4, 8);
      const h = ri(4, 7);
      const x = ri(1, cols - w - 2);
      const y = ri(1, rows - h - 2);
      if (rooms.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
      rooms.push({ x, y, w, h, cx: x + Math.floor(w / 2), cy: y + Math.floor(h / 2) });
    }
    rooms.sort((a, b) => a.cx - b.cx);
    rooms.forEach((r) => {
      for (let i = r.x; i < r.x + r.w; i++) for (let j = r.y; j < r.y + r.h; j++) floor[j][i] = 1;
    });
    const carve = (x, y) => {
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) if (y + b < rows - 1 && x + a < cols - 1 && y + b > 0 && x + a > 0) floor[y + b][x + a] = floor[y + b][x + a] || 2;
    };
    for (let k = 1; k < rooms.length; k++) {
      const a = rooms[k - 1];
      const b = rooms[k];
      let x = a.cx;
      let y = a.cy;
      while (x !== b.cx) {
        carve(x, y);
        x += x < b.cx ? 1 : -1;
      }
      while (y !== b.cy) {
        carve(x, y);
        y += y < b.cy ? 1 : -1;
      }
      carve(x, y);
    }
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hh;
    const cx = cv.getContext('2d');
    // bedrock
    cx.fillStyle = '#1c1a17';
    cx.fillRect(0, 0, W, Hh);
    for (let i = 0; i < 2600; i++) {
      const v = 24 + Math.floor(rnd() * 18);
      cx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
      cx.beginPath();
      cx.ellipse(rnd() * W, rnd() * Hh, 4 + rnd() * 22, 3 + rnd() * 14, rnd() * 3, 0, Math.PI * 2);
      cx.fill();
    }
    // flagstones
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (!floor[j][i]) continue;
        const base = floor[j][i] === 2 ? 112 : 128;
        for (let a = 0; a < 2; a++) {
          for (let b = 0; b < 2; b++) {
            const v = base + Math.floor(rnd() * 22) - 11;
            cx.fillStyle = `rgb(${v + 6},${v},${v - 12})`;
            cx.fillRect(i * g + a * (g / 2) + 1, j * g + b * (g / 2) + 1, g / 2 - 2, g / 2 - 2);
          }
        }
        cx.fillStyle = 'rgba(40,34,26,0.35)';
        cx.fillRect(i * g, j * g, g, 1.5);
        cx.fillRect(i * g, j * g, 1.5, g);
      }
    }
    // walls along floor edges
    const isF = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows && floor[j][i];
    cx.lineCap = 'square';
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (!floor[j][i]) continue;
        const x = i * g;
        const y = j * g;
        const edges = [[!isF(i, j - 1), x, y, x + g, y], [!isF(i, j + 1), x, y + g, x + g, y + g], [!isF(i - 1, j), x, y, x, y + g], [!isF(i + 1, j), x + g, y, x + g, y + g]];
        edges.forEach(([on, x1, y1, x2, y2]) => {
          if (!on) return;
          cx.strokeStyle = '#0d0c0a';
          cx.lineWidth = g * 0.2;
          cx.beginPath();
          cx.moveTo(x1, y1);
          cx.lineTo(x2, y2);
          cx.stroke();
          cx.strokeStyle = 'rgba(160,150,130,0.35)';
          cx.lineWidth = 2;
          cx.stroke();
        });
      }
    }
    // dressing
    rooms.forEach((r, k) => {
      const px = (c) => c * g;
      if (k === 0) {
        // stairs
        for (let s = 0; s < 6; s++) {
          cx.fillStyle = s % 2 ? '#6e6658' : '#7c7465';
          cx.fillRect(px(r.x) + 4, px(r.y) + 4 + s * ((g * 2 - 8) / 6), g * 2 - 8, (g * 2 - 8) / 6);
        }
      }
      if (k % 3 === 1 && r.w >= 5 && r.h >= 5) {
        [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + 1], [r.x + 1, r.y + r.h - 2], [r.x + r.w - 2, r.y + r.h - 2]].forEach(([c, rr]) => {
          const grd = cx.createRadialGradient(px(c) + g / 2 - 6, px(rr) + g / 2 - 6, 2, px(c) + g / 2, px(rr) + g / 2, g * 0.42);
          grd.addColorStop(0, '#b3aa96');
          grd.addColorStop(1, '#4e473c');
          cx.fillStyle = grd;
          cx.beginPath();
          cx.arc(px(c) + g / 2, px(rr) + g / 2, g * 0.38, 0, Math.PI * 2);
          cx.fill();
        });
      }
      if (k % 3 === 2) {
        const grd = cx.createRadialGradient(px(r.cx), px(r.cy), 4, px(r.cx), px(r.cy), g * 1.3);
        grd.addColorStop(0, '#2f6f86');
        grd.addColorStop(1, '#173847');
        cx.fillStyle = grd;
        cx.beginPath();
        cx.ellipse(px(r.cx), px(r.cy), g * 1.25, g * 0.9, 0.2, 0, Math.PI * 2);
        cx.fill();
      }
      if (k === rooms.length - 1) {
        cx.fillStyle = '#5b3a1e';
        cx.fillRect(px(r.x + r.w - 2) + 10, px(r.y + 1) + 18, g - 20, g - 30);
        cx.fillStyle = '#c99a3c';
        cx.fillRect(px(r.x + r.w - 2) + 10, px(r.y + 1) + 28, g - 20, 4);
      }
      // torch glow
      const tx = px(r.x) + g * 0.3;
      const ty = px(r.cy) + g / 2;
      const glow = cx.createRadialGradient(tx, ty, 2, tx, ty, g * 2.2);
      glow.addColorStop(0, 'rgba(255,190,90,0.38)');
      glow.addColorStop(1, 'rgba(255,190,90,0)');
      cx.fillStyle = glow;
      cx.beginPath();
      cx.arc(tx, ty, g * 2.2, 0, Math.PI * 2);
      cx.fill();
      // rubble
      for (let i = 0; i < 7; i++) {
        const c = ri(r.x, r.x + r.w - 1);
        const rr = ri(r.y, r.y + r.h - 1);
        cx.fillStyle = 'rgba(70,64,54,0.9)';
        cx.beginPath();
        cx.arc(px(c) + rnd() * g, px(rr) + rnd() * g, 2 + rnd() * 5, 0, Math.PI * 2);
        cx.fill();
      }
    });
    // vignette
    const vg = cx.createRadialGradient(W / 2, Hh / 2, Math.min(W, Hh) * 0.3, W / 2, Hh / 2, Math.max(W, Hh) * 0.7);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    cx.fillStyle = vg;
    cx.fillRect(0, 0, W, Hh);
    return { cv, W, H: Hh, g };
  }
  async function makeSampleDungeon() {
    toast('Drawing a dungeon…');
    try {
      const { cv, W, H: Hh, g } = drawDungeon((Date.now() % 100000) + 7);
      const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.82));
      if (!blob) throw new Error('no image');
      await Store.Act.storeGeneratedMap(blob, W, Hh, 'Sample dungeon', g);
      show('table');
      toast('Sample dungeon is on the table. Each square is 5 feet.');
    } catch (e) {
      console.error(e);
      toast('The sample map couldn’t be saved.', 'warn');
    }
  }

  /* ================================================== HOMEBREW */
  // The table's own feats, magic items, spells, monsters, subclasses and classes. Every field is
  // bound to a path in the draft (data-path="features.2.name"), so nested lists share one editor.
  const HB_KINDS = [
    ['feat', 'Feats', 'feat'], ['item', 'Items', 'item'], ['spell', 'Spells', 'spell'],
    ['monster', 'Monsters', 'monster'], ['subclass', 'Subclasses', 'subclass'], ['class', 'Classes', 'class'], ['race', 'Races', 'race'], ['background', 'Backgrounds', 'background'],
  ];
  const HB = { view: 'list', kind: 'feat', id: null, draft: null };
  const FX_LABEL = {
    attack: 'Attack change (to hit, damage)', ability: 'Ability score increase', ac: 'Armor class bonus', speed: 'Speed bonus',
    init: 'Initiative bonus', hpPerLevel: 'Hit points per level', passive: 'Passive Perception bonus', save: 'Saving throw bonus',
    saveProf: 'Saving throw proficiency', skillProf: 'Skill proficiency', resource: 'Limited uses (tracker)', crit: 'Wider critical range',
    spells: 'Spells (grant or choose)', skillChoice: 'Choose skill proficiencies', expertise: 'Extra Expertise picks', extraAttack: 'Extra Attack',
    unarmored: 'Unarmored Defense', armorProf: 'Armor training', checkHalf: 'Half proficiency on ability checks',
    options: 'Choose from options (maneuvers, totems, techniques…)', abilityChoice: 'Ability score increase of the player’s choice', abilitySet: 'Ability score becomes a set number', hp: 'Maximum hit points bonus',
    speedType: 'Another way to move (fly, swim, climb…)', sense: 'Sense (darkvision…)', resist: 'Resistance, immunity or vulnerability', adv: 'Advantage or disadvantage', weaponProf: 'Weapon training', tool: 'Tool proficiency', toolChoice: 'Choose tool proficiencies',
    lang: 'Language', langChoice: 'Choose languages', spellDc: 'Spell save DC bonus', skill: 'Skill check bonus', carry: 'Carries more', note: 'A reminder in words',
  };
  const FX_DEFAULT = {
    attack: { when: 'toggle', filter: 'any', hit: 0, dmg: '' }, ability: { ab: 'str', n: 1 }, ac: { n: 1 }, speed: { n: 5 }, init: { n: 1 },
    hpPerLevel: { n: 1 }, passive: { n: 5 }, save: { ab: 'all', n: 1 }, saveProf: { ab: 'con' }, skillProf: { sk: 'perception' },
    resource: { name: '', max: 'pb', reset: 'long' }, crit: { min: 19 },
    spells: { mode: 'choose', count: 2, from: 'any', maxLvl: '1', ab: '', free: false, list: [] }, skillChoice: { n: 2, from: [] }, expertise: { n: 2 },
    extraAttack: { n: 1 }, unarmored: { ab: 'con' }, armorProf: { cat: 'Medium' }, checkHalf: { abs: ['str', 'dex', 'con'] },
    options: { label: '', n: 1, more: '', res: '', options: [] }, abilityChoice: { n: 1, count: 1, from: [] }, abilitySet: { ab: 'str', n: 19 }, hp: { n: 5 },
    speedType: { k: 'fly', n: 'walk' }, sense: { k: 'darkvision', n: 60 }, resist: { k: 'res', ty: 'fire', when: '' }, adv: { on: 'save:all', k: 'adv', when: '' }, weaponProf: { w: 'martial' }, tool: { name: '' }, toolChoice: { n: 1 },
    lang: { name: '' }, langChoice: { n: 1 }, spellDc: { n: 1 }, skill: { sk: 'perception', n: 1 }, carry: { n: 2 }, note: { text: '' },
  };
  const ROW_DEFAULT = {
    features: () => ({ lvl: '1', name: '', desc: '', act: '', costRes: '', costN: '', roll: '', note: '', effects: [] }),
    options: () => ({ id: Store.uid('o'), name: '', desc: '', act: '', costRes: '', costN: '', roll: '', note: '', effects: [] }),
    traits: () => ({ n: '', d: '' }),
    table: () => ({ n: '', v: '' }),
    legend: () => ({ n: '', d: '' }),
    react: () => ({ n: '', d: '' }),
    actions: () => ({ n: '', d: '', hit: '', dmg: '', dmgType: '', save: '', dc: '', saveOn: 'half', area: '', areaSize: '15' }),
  };
  function hbDefault(kind) {
    const base = { kind, name: '', desc: '' };
    switch (kind) {
      case 'item': return Object.assign(base, { rarity: 'uncommon', itype: '', attune: false, attuneBy: '', weapon: '', armor: '', wt: '', cp: '', weaponDef: { dmg: '', ty: 'slashing', cat: 'Martial', rng: 'Melee', props: '', range: '', vers: '' }, armorDef: { base: '', cat: 'Medium', dex: true, max: '', str: '', stealth: false }, effects: [] });
      case 'race': return Object.assign(base, { parent: '', speed: '30', size: 'Medium', bonus: {}, langs: 'Common', features: [] });
      case 'background': return Object.assign(base, { skills: [], tools: '', langs: '0', gear: '', gp: '0', features: [], traits: '', ideals: '', bonds: '', flaws: '' });
      case 'spell': return Object.assign(base, { lvl: '1', school: 'Evocation', cls: [], time: '1 action', range: '60 feet', comp: 'V, S', dur: 'Instantaneous', conc: false, ritual: false, atk: '', save: '', saveOn: 'half', dmg: '', dmgType: '', dmgUp: '', grow: true, heal: '', healUp: '', area: '', areaSize: '20', areaWidth: '5', areaSelf: false, higher: '' });
      case 'monster': return Object.assign(base, { size: 'Medium', type: 'monstrosity', align: 'unaligned', ac: '12', acn: '', hp: '11', hd: '2d8+2', speed: '30 ft.', abil: ['10', '10', '10', '10', '10', '10'], cr: '1', saves: {}, senses: 'passive Perception 10', lang: '—', vul: '', res: '', imm: '', cimm: '', traits: [], actions: [], legend: [], react: [] });
      case 'subclass': return Object.assign(base, { cls: 'fighter', features: [], casting: { type: '', ab: 'int', list: 'wizard', cantrips: '', known: '' }, table: [] });
      case 'class': return Object.assign(base, { hd: '8', saves: ['str', 'con'], armor: ['Light'], weapons: 'simple', skillsChoose: '2', skills: [], cast: 'none', castAb: 'int', spellList: 'wizard', cantrips: '0', subLevel: '3', subLevels: '3, 7, 10, 15, 18', subName: 'Path', known: '', tools: '', gear: '', table: [], features: [] });
      default: return Object.assign(base, { req: '', effects: [] });
    }
  }
  // an item with no weapon or armor of its own, or a subclass without spells, doesn't keep the empty form for it
  function trimHb(doc) {
    if (doc.weaponDef && !Core.parseDice(String(doc.weaponDef.dmg || '').replace(/\s+/g, ''))) delete doc.weaponDef;
    if (doc.armorDef && !(Number(doc.armorDef.base) > 0)) delete doc.armorDef;
    if (doc.casting && !doc.casting.type) delete doc.casting;
    return doc;
  }
  // Optional starting points for classes: the usual shape of each kind of class.
  const CLASS_FRAMEWORKS = {
    martial: { label: 'Martial (weapons and armor)', hd: '10', saves: ['str', 'con'], armor: ['Light', 'Medium', 'Heavy', 'Shield'], weapons: 'martial', skillsChoose: '2', cast: 'none', subLevel: '3', subLevels: '3, 7, 10, 15, 18', rows: [[1, 'Combat training'], [2, 'Level 2 feature'], [5, 'Extra Attack', [{ t: 'extraAttack', n: 1 }]], [9, 'Level 9 feature'], [11, 'Improved Extra Attack', [{ t: 'extraAttack', n: 2 }]], [13, 'Level 13 feature'], [17, 'Level 17 feature'], [20, 'Capstone']] },
    expert: { label: 'Expert (skills and cunning)', hd: '8', saves: ['dex', 'int'], armor: ['Light'], weapons: 'simple', skillsChoose: '4', cast: 'none', subLevel: '3', subLevels: '3, 9, 13, 17', rows: [[1, 'Expertise', [{ t: 'expertise', n: 2 }]], [2, 'Level 2 feature'], [5, 'Level 5 feature'], [6, 'More Expertise', [{ t: 'expertise', n: 2 }]], [7, 'Level 7 feature'], [11, 'Level 11 feature'], [15, 'Level 15 feature'], [20, 'Capstone']] },
    half: { label: 'Half caster (warrior with spells)', hd: '10', saves: ['wis', 'cha'], armor: ['Light', 'Medium', 'Heavy', 'Shield'], weapons: 'martial', skillsChoose: '2', cast: 'half', castAb: 'cha', subLevel: '3', subLevels: '3, 7, 15, 20', rows: [[1, 'Level 1 feature'], [2, 'Fighting technique'], [5, 'Extra Attack', [{ t: 'extraAttack', n: 1 }]], [6, 'Level 6 feature'], [10, 'Level 10 feature'], [14, 'Level 14 feature'], [18, 'Level 18 feature']] },
    full: { label: 'Full caster (scholar of magic)', hd: '6', saves: ['int', 'wis'], armor: [], weapons: 'simple', skillsChoose: '2', cast: 'full', castAb: 'int', cantrips: '3', subLevel: '2', subLevels: '2, 6, 10, 14', rows: [[1, 'Level 1 feature'], [18, 'Level 18 feature'], [20, 'Capstone']] },
    pact: { label: 'Pact caster (bargain for power)', hd: '8', saves: ['wis', 'cha'], armor: ['Light'], weapons: 'simple', skillsChoose: '2', cast: 'pact', castAb: 'cha', cantrips: '2', subLevel: '1', subLevels: '1, 6, 10, 14', rows: [[2, 'Level 2 feature'], [3, 'Level 3 feature'], [11, 'Level 11 feature'], [20, 'Capstone']] },
    divine: { label: 'Divine caster (faith and healing)', hd: '8', saves: ['wis', 'cha'], armor: ['Light', 'Medium', 'Shield'], weapons: 'simple', skillsChoose: '2', cast: 'full', castAb: 'wis', cantrips: '3', subLevel: '1', subLevels: '1, 2, 6, 8, 17', rows: [[2, 'Level 2 feature'], [5, 'Level 5 feature'], [10, 'Level 10 feature']] },
  };
  // the levels a class's subclasses usually get features at
  function subclassLevels(clsId) {
    const R = D.rules;
    const C = R && R.classes[clsId];
    if (!C) return [];
    if (C.hb) {
      const f = S.hb.get(clsId.slice(3));
      return String((f && f.subLevels) || C.subStart || 3).split(/[,\s]+/).map(Number).filter((n) => n >= 1 && n <= 20);
    }
    const sub = C.subs.find((x) => !x.hb) || C.subs[0];
    return sub ? Object.keys(sub.levels).map(Number).concat([sub.start]).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b) : [];
  }
  const canEditHb = (f) => !S.readOnly && (S.dm || !f || f.by === S.me.pk);
  const kindName = (k) => (HB_KINDS.find((x) => x[0] === k) || HB_KINDS[0])[2];
  const getPath = (o, path) => String(path).split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function setPath(o, path, v) {
    const ks = String(path).split('.');
    const last = ks.pop();
    const t = ks.reduce((a, k) => (a == null ? a : a[k]), o);
    if (t && typeof t === 'object') t[last] = v;
  }
  const pid = (path) => 'hb-' + String(path).replace(/\./g, '-');
  function fxLines(f) {
    return (f.effects || []).map(Core.describeEffect).filter(Boolean);
  }
  // how many options (maneuvers, techniques…) an entry brings along
  const optionTotal = (f) => [f].concat(f.features || []).reduce((n, x) => n + (Array.isArray(x.effects) ? x.effects : []).filter((e) => e && e.t === 'options').reduce((m, e) => m + (Array.isArray(e.options) ? e.options.length : 0), 0), 0);
  // one-line summary of any homebrew entry, for lists
  function hbSummary(f) {
    switch (f.kind) {
      case 'race': return [f.parent && D.rules && D.rules.races[f.parent] ? 'A kind of ' + D.rules.races[f.parent].n.toLowerCase() : '', Core.ABILS.filter((a) => Number((f.bonus || {})[a])).map((a) => Core.ABIL_SHORT[a] + ' ' + fmtMod(Number(f.bonus[a]))).join(', '), plural((f.features || []).length, 'trait')].filter(Boolean).join(' · ');
      case 'background': return [(f.skills || []).map((k) => (D.rules && D.rules.skills[k] ? D.rules.skills[k].n : k)).join(', '), (f.features || [])[0] ? f.features[0].name : ''].filter(Boolean).join(' · ') || 'No skills yet';
      case 'item': return [f.rarity === 'mundane' ? 'Ordinary' : titleCase(f.rarity || 'uncommon'), f.itype || '', f.attune ? 'requires attunement' : '', f.weapon && D.rules && D.rules.weapons[f.weapon] ? D.rules.weapons[f.weapon].n : '', ...fxLines(f)].filter(Boolean).join(' · ');
      case 'spell': {
        const sp = D.spellsById && D.spellsById.get('hb-' + f.id);
        return sp ? `${sp.lvl ? ord(sp.lvl) + '-level ' + sp.school.toLowerCase() : sp.school + ' cantrip'}${sp.dmg ? ' · ' + Object.values(sp.dmg.slot || sp.dmg.char)[0] + ' ' + sp.dmg.type.toLowerCase() : ''}${sp.area ? ` · ${sp.area.size}-ft ${sp.area.shape}` : ''}` : '';
      }
      case 'monster': {
        const m = D.monstersById && D.monstersById.get('hb-' + f.id);
        return m ? `CR ${Core.crLabel(m.cr)} ${m.size.toLowerCase()} ${m.type} · AC ${m.ac} · HP ${m.hp}` : '';
      }
      case 'subclass': {
        const C = D.rules && D.rules.classes[f.cls];
        return `${C ? C.n : 'Class'} · ${plural((f.features || []).length, 'feature')}${optionTotal(f) ? ' · ' + plural(optionTotal(f), 'option') + ' to choose from' : ''}`;
      }
      case 'class': return `d${f.hd || 8} hit die · ${f.cast && f.cast !== 'none' ? f.cast + ' caster' : 'no spellcasting'} · ${plural((f.features || []).length, 'feature')}`;
      default: return fxLines(f).join(' · ') || 'Description only';
    }
  }
  // the whole of a homebrew entry, as the sheet and builder would explain it
  function lookHb(f) {
    const fx = (list) => {
      const l = (list || []).map(Core.describeEffect).filter(Boolean);
      return l.length ? html`<ul class="ul small">${l.map((x) => html`<li>${x}</li>`)}</ul>` : '';
    };
    const opts = (list) => (list || []).filter((e) => e.t === 'options').map((e) => html`<div class="label">${e.label || 'Options'}</div>${(e.options || []).map((o) => html`<div class="chosen"><b>${o.name}</b>${o.min || o.req ? html` <span class="small muted">${[o.min ? 'from level ' + o.min : '', o.req ? 'needs ' + o.req : ''].filter(Boolean).join(', ')}</span>` : ''}<div class="prose md small">${md(o.desc || 'No explanation given.')}</div>${fx(o.effects)}</div>`)}`);
    if (f.kind === 'item') return Sheet.open({ title: f.name, wide: true, render: () => Hero.itemText(f) });
    Sheet.open({
      title: f.name || 'Homebrew',
      wide: true,
      render: () => html`<p class="small muted">${bookSummary(f)}</p>${f.req ? html`<p class="small muted">Requires ${f.req}</p>` : ''}${f.desc ? html`<div class="prose md">${md(f.desc)}</div>` : ''}${fx(f.effects)}${opts(f.effects)}
        ${(f.features || []).map((x) => html`<div class="feature"><b>${x.lvl && f.kind !== 'race' && f.kind !== 'background' ? 'Level ' + x.lvl + ': ' : ''}${x.name}</b><div class="prose md">${md(x.desc || 'No explanation given.')}</div>${fx(x.effects)}${opts(x.effects)}</div>`)}`,
    });
  }
  function openFeat(f) {
    const lines = fxLines(f);
    openText(f.name || 'Feat', (f.desc || '') + (lines.length ? (f.desc ? '\n\n' : '') + 'In Tavern Table:\n• ' + lines.join('\n• ') : ''));
  }

  /* ---- form pieces: every input carries data-path */
  const fText = (path, label, ph, max) => html`<label class="field"><span>${label}</span><input type="text" id="${pid(path)}" data-path="${path}" value="${getPath(HB.draft, path) || ''}" maxlength="${max || 60}" placeholder="${ph || ''}" autocomplete="off" ${/costRes$/.test(path) ? raw('list="costNames"') : ''}></label>`;
  const fNum = (path, label, step) => html`<label class="field"><span>${label}</span><input type="number" id="${pid(path)}" data-path="${path}" value="${getPath(HB.draft, path) == null ? '' : getPath(HB.draft, path)}" step="${step || 1}" inputmode="numeric"></label>`;
  const fArea = (path, label, ph, max) => html`<label class="field"><span>${label}</span><textarea id="${pid(path)}" data-path="${path}" maxlength="${max || 3000}" placeholder="${ph || ''}">${getPath(HB.draft, path) || ''}</textarea></label>`;
  const fSel = (path, label, opts) => html`<label class="field"><span>${label}</span><select id="${pid(path)}" data-path="${path}">${opts.map(([v, l]) => html`<option value="${v}" ${String(getPath(HB.draft, path)) === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>`;
  const fTog = (path, label) => html`<button type="button" class="chip" data-act="hb-tog" data-path="${path}" aria-pressed="${!!getPath(HB.draft, path)}">${label}</button>`;
  const fChips = (path, label, opts) => {
    const cur = getPath(HB.draft, path) || [];
    return html`<div class="field"><span>${label}</span><div class="chips">${opts.map(([v, l]) => html`<button type="button" class="chip" data-act="hb-chip" data-path="${path}" data-v="${v}" aria-pressed="${cur.includes(v)}">${l}</button>`)}</div></div>`;
  };
  const abOpts = () => Core.ABILS.map((a) => [a, Core.ABIL_NAME[a]]);
  const dmgOpts = (first) => [['', first], ...Core.DAMAGE_TYPES.map((t) => [t, titleCase(t)])];
  const classOpts = () => Object.keys(D.rules.classes).map((k) => [k, D.rules.classes[k].n]);

  function fxFields(e, path) {
    const R = D.rules;
    const p = (f) => path + '.' + f;
    switch (e.t) {
      case 'attack':
        return html`<div class="grid2">${fSel(p('when'), 'When', [['toggle', 'Switch on the sheet'], ['always', 'Always on']])}${fSel(p('filter'), 'Applies to', Core.ATTACK_FILTERS.map((f) => [f, f === 'any' ? 'All weapon attacks' : f === 'item' ? 'This item’s own weapon' : titleCase(f) + ' attacks']))}</div>
          <div class="grid3">${fNum(p('hit'), 'To hit')}${fText(p('dmg'), 'Extra damage', '3 or 1d6', 20)}${fSel(p('dmgType'), 'Damage type', dmgOpts('Weapon’s type'))}</div>`;
      case 'ability': return html`<div class="grid2">${fSel(p('ab'), 'Ability', abOpts())}${fNum(p('n'), 'Increase')}</div>`;
      case 'ac': case 'speed': case 'init': case 'hpPerLevel': case 'passive': case 'hp': case 'spellDc': return fNum(p('n'), 'Amount', e.t === 'speed' ? 5 : 1);
      case 'save': return html`<div class="grid2">${fSel(p('ab'), 'Saving throw', [['all', 'All saves'], ...abOpts()])}${fNum(p('n'), 'Bonus')}</div>`;
      case 'saveProf': return fSel(p('ab'), 'Saving throw', abOpts());
      case 'skillProf': return fSel(p('sk'), 'Skill', Object.keys(R.skills).map((k) => [k, R.skills[k].n]));
      case 'resource':
        return html`<div class="grid3">${fText(p('name'), 'Name', 'Uses', 40)}${fText(p('max'), 'How many', '4, or 3:4, 7:5, 15:6', 80)}${fSel(p('reset'), 'Comes back', RESET_OPTS)}</div>
          <div class="grid2">${fText(p('die'), 'They’re dice (optional)', 'd8, or 3:d8, 10:d10', 40)}<div class="field"><span>If the hero already has this tracker</span><div class="chips">${fTog(p('join'), 'Add these to it')}</div></div></div>
          <p class="hint">“How many” can be a number, pb (proficiency bonus), an ability like cha, a sum like level + 2, or steps by level: “3:4, 7:5” means 4 from level 3 and 5 from level 7.</p>
          ${e.reset === 'none' || e.reset === 'never' ? '' : fText(p('regain'), 'How many come back each time', 'empty = all; 1; or dice like 1d6+1', 20)}`;
      case 'abilityChoice': return html`<div class="grid2">${fNum(p('n'), 'Increase by')}${fNum(p('count'), 'How many abilities')}</div>${fChips(p('from'), 'Only from these (none picked = any)', abOpts())}`;
      case 'abilitySet': return html`<div class="grid2">${fSel(p('ab'), 'Ability', abOpts())}${fNum(p('n'), 'Becomes at least')}</div>`;
      case 'speedType': return html`<div class="grid2">${fSel(p('k'), 'Moves by', Core.MOVES.map((k) => [k, { fly: 'Flying', swim: 'Swimming', climb: 'Climbing', burrow: 'Burrowing' }[k]]))}${fText(p('n'), 'Speed in feet, or “walk” for walking speed', 'walk', 10)}</div>`;
      case 'sense': return html`<div class="grid2">${fSel(p('k'), 'Sense', Core.SENSES.map((k) => [k, titleCase(k)]))}${fNum(p('n'), 'Range (ft)', 5)}</div>`;
      case 'resist': return html`<div class="grid3">${fSel(p('k'), 'Kind', [['res', 'Resistance to'], ['imm', 'Immunity to'], ['vul', 'Vulnerability to'], ['cond', 'Can’t get the condition']])}${fText(p('ty'), 'Damage type or condition', 'fire', 60)}${fText(p('when'), 'When (optional)', 'while raging', 80)}</div>`;
      case 'adv': return html`<div class="grid3">${fSel(p('k'), 'Kind', [['adv', 'Advantage'], ['dis', 'Disadvantage']])}${fSel(p('on'), 'On', [['save:all', 'All saves'], ...Core.ABILS.map((a) => ['save:' + a, Core.ABIL_NAME[a] + ' saves']), ['check:all', 'All checks'], ...Core.ABILS.map((a) => ['check:' + a, Core.ABIL_NAME[a] + ' checks']), ...Object.keys(R.skills).map((k) => ['skill:' + k, R.skills[k].n]), ['init', 'Initiative'], ['attack', 'Attack rolls'], ['death', 'Death saves'], ['conc', 'Keeping concentration']])}${fText(p('when'), 'Only when (empty: always)', 'against poison', 120)}</div>`;
      case 'weaponProf': return fSel(p('w'), 'Training with', [['simple', 'Simple weapons'], ['martial', 'Martial weapons'], ...Object.keys(R.weapons).map((k) => [k, R.weapons[k].n])]);
      case 'tool': case 'lang': return fText(p('name'), e.t === 'tool' ? 'Tool' : 'Language', e.t === 'tool' ? 'Herbalism kit' : 'Sylvan', 60);
      case 'toolChoice': case 'langChoice': case 'carry': return fNum(p('n'), e.t === 'carry' ? 'Times as much' : 'How many');
      case 'skill': return html`<div class="grid2">${fSel(p('sk'), 'Skill', [['all', 'All ability checks'], ...Object.keys(R.skills).map((k) => [k, R.skills[k].n])])}${fNum(p('n'), 'Bonus')}</div>`;
      case 'note': return fText(p('text'), 'What to remember', 'You can breathe under water', 300);
      case 'crit': return fSel(p('min'), 'Critical hit on', [['19', '19–20'], ['18', '18–20']]);
      case 'spells': {
        const lists = [['any', 'Any class’s list'], ...Object.keys(R.classes).filter((k) => R.classes[k].cast).map((k) => [k, R.classes[k].n + ' list'])];
        const common = html`<div class="grid2">${fSel(p('ab'), 'Cast with', [['', 'The hero’s spellcasting ability'], ...abOpts()])}<div class="field"><span>Free casting</span><div class="chips">${fTog(p('free'), 'Each once per long rest without a slot')}</div></div></div>
          <div class="grid3">${fText(p('costRes'), 'Or cast by spending (tracker)', 'Ki points', 40)}${fNum(p('costN'), 'How many')}${fText(p('note'), 'Note', 'Instead of a spell slot', 120)}</div>`;
        if (e.mode === 'fixed') {
          const chosen = Array.isArray(e.list) ? e.list : [];
          const q = (HB.spq || '').toLowerCase();
          const pool = (D.spells || []).filter((sp) => !chosen.includes(sp.i) && q && sp.n.toLowerCase().includes(q)).slice(0, 24);
          return html`${fSel(p('mode'), 'How', [['choose', 'The player chooses'], ['fixed', 'These exact spells, always prepared']])}
            <div class="field"><span>Spells (${chosen.length})</span><div class="chips">${chosen.map((id) => html`<button type="button" class="chip" data-act="hb-chip" data-path="${p('list')}" data-v="${id}" aria-pressed="true">${(D.spellsById && D.spellsById.get(id) || { n: id }).n} ✕</button>`)}</div></div>
            <input type="search" id="hb-spq" value="${HB.spq || ''}" placeholder="Search spells to add" aria-label="Search spells to add">
            ${pool.length ? html`<div class="chips">${pool.map((sp) => html`<button type="button" class="chip" data-act="hb-chip" data-path="${p('list')}" data-v="${sp.i}" aria-pressed="false">+ ${sp.n} <span class="muted">${sp.lvl ? ord(sp.lvl) : 'cantrip'}</span></button>`)}</div>` : ''}${common}`;
        }
        return html`${fSel(p('mode'), 'How', [['choose', 'The player chooses'], ['fixed', 'These exact spells, always prepared']])}
          <div class="grid3">${fNum(p('count'), 'How many')}${fSel(p('maxLvl'), 'Up to level', [['slot', 'Highest slot level'], ['0', 'Cantrips only'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), ord(n)])])}${fSel(p('from'), 'From', lists)}</div>${common}`;
      }
      case 'skillChoice': return html`${fNum(p('n'), 'How many skills')}${fChips(p('from'), 'Only from these (none picked = any skill)', Object.keys(R.skills).map((k) => [k, R.skills[k].n]))}`;
      case 'expertise': case 'extraAttack': return fNum(p('n'), e.t === 'extraAttack' ? 'Extra attacks' : 'Extra picks');
      case 'unarmored': return fSel(p('ab'), 'AC is 10 + Dex +', [['dex', 'nothing else'], ...abOpts().filter(([a]) => a !== 'dex')]);
      case 'armorProf': return fSel(p('cat'), 'Training with', [['Light', 'Light armor'], ['Medium', 'Medium armor'], ['Heavy', 'Heavy armor'], ['Shield', 'Shields']]);
      case 'checkHalf': return fChips(p('abs'), 'On checks with', abOpts());
      case 'options':
        return html`<div class="grid3">${fText(p('label'), 'What the player chooses', 'Maneuvers, Totem animal…', 60)}${fText(p('n'), 'How many, in all', '3, or 3:3, 7:5, 10:7', 80)}${fText(p('res'), 'They cost (tracker name)', 'Superiority dice', 40)}</div>
          <div class="grid2">${fText(p('more'), 'Or: how many more, by level', '7:2, 10:2', 60)}${fText(p('swap'), 'Swapping (a note)', 'Swap one at each new level', 200)}</div>
          <p class="hint">“3:3, 7:5” means 3 options at level 3 and 5 in all from level 7. Each option can have its own effects, cost, save and action type. In a roll, DIE means the tracker’s die.</p>
          ${rowsEditor(p('options'), 'Options', 'Option', (q) => html`${fText(q + '.name', 'Name', '', 60)}${fArea(q + '.desc', 'Its whole explanation', 'In your own words', 6000)}<div class="grid2">${fNum(q + '.min', 'From level (empty: any)')}${fText(q + '.req', 'Needs (optional)', 'Another option, a spell…', 200)}</div>${useFields(q)}${fxEditor(q + '.effects')}`)}`;
    }
    return '';
  }
  // the effects list at a path (a feat, an item, or one class feature)
  function fxEditor(path, hint) {
    const list = getPath(HB.draft, path) || [];
    return html`<div class="fx-box">${list.map((e, i) => html`<div class="fx-row"><div class="card-title"><b>${FX_LABEL[e.t] || e.t}</b><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="hb-del" data-path="${path}" data-i="${i}" aria-label="Remove this effect">${icon('trash')}</button></div>
        ${fxFields(e, path + '.' + i)}<p class="hint fx-sum">${Core.describeEffect(e)}</p></div>`)}
      <div class="expr-row"><select id="${pid(path)}-type" aria-label="Effect to add">${Core.EFFECT_TYPES.filter((t) => !(t === 'options' && /\.options\./.test(path))).map((t) => html`<option value="${t}">${FX_LABEL[t]}</option>`)}</select><button type="button" class="btn btn-sm" data-act="hb-fx-add" data-path="${path}">${icon('plus')} Add effect</button></div>
      ${hint ? html`<p class="hint">${hint}</p>` : ''}</div>`;
  }
  // a list of rows (features, traits, actions) with add/remove
  function rowsEditor(path, title, addLabel, rowFn) {
    const list = getPath(HB.draft, path) || [];
    return html`<div class="card"><div class="card-title"><h3>${title}</h3><button type="button" class="btn btn-sm" data-act="hb-row-add" data-path="${path}">${icon('plus')} ${addLabel}</button></div>
      ${list.length ? list.map((r, i) => html`<div class="fx-row"><div class="card-title"><b>${r.name || r.n || addLabel}</b><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="hb-del" data-path="${path}" data-i="${i}" aria-label="Remove">${icon('trash')}</button></div>${rowFn(path + '.' + i, r)}</div>`) : html`<p class="hint">None yet.</p>`}</div>`;
  }
  // how an ability is used: action type, cost from a tracker, a roll, a short note
  const RESET_OPTS = [['short', 'Short rest (all back on a long rest)'], ['long', 'Long rest'], ['dawn', 'At dawn'], ['never', 'Never (DM refills)'], ['none', 'No limit']];
  const USE_ACTS = [['', 'Always on (not an action)'], ['action', 'Action'], ['bonus', 'Bonus action'], ['reaction', 'Reaction'], ['other', 'Other / special']];
  const COST_NAMES = ['Charges', 'Ki points', 'Sorcery points', 'Rage', 'Channel Divinity', 'Bardic Inspiration', 'Superiority dice', 'Wild Shape', 'Lay on Hands', 'Action Surge'];
  const at = (p, k) => (p ? p + '.' + k : k);
  const useFields = (p) => html`<div class="use-box"><div class="label">How it’s used (optional)</div>
    <div class="grid3">${fSel(at(p, 'act'), 'Used as', USE_ACTS)}${fText(at(p, 'costRes'), 'Costs (tracker name)', 'Ki points', 40)}${fNum(at(p, 'costN'), 'How many')}</div>
    <div class="grid2">${fText(at(p, 'roll'), 'Roll', '1d8+WIS or 2d6+LVL', 30)}${fText(at(p, 'note'), 'Short note shown under it', 'Range 60 ft', 120)}</div>
    <div class="grid3">${fSel(at(p, 'save'), 'Target’s saving throw', [['', 'No save'], ...abOpts()])}${fText(at(p, 'dcAb'), 'DC uses (8 + PB + …)', 'str or dex; empty: spellcasting', 20)}${fNum(at(p, 'dc'), 'Or a fixed DC')}</div>
    <div class="chips">${fTog(at(p, 'heal'), 'The roll heals')}</div>
    <p class="hint">The cost uses a tracker with that name: a class one (Ki points, Sorcery points, Rage…) or one you add with a “Limited uses” effect. In rolls, STR…CHA mean the ability modifier, PB proficiency bonus, LVL the hero’s level.</p></div>
    <datalist id="costNames">${COST_NAMES.map((n) => html`<option value="${n}"></option>`)}</datalist>`;
  // a column of the class table that grows with level, shown on the sheet
  const tableRows = () => rowsEditor('table', 'Numbers that grow with level', 'Number', (p) => html`<div class="grid2">${fText(p + '.n', 'Name', 'Sneak dice', 40)}${fText(p + '.v', 'By level', '1:1d6, 3:2d6, 5:3d6', 200)}</div>`);
  const nameDesc = (p) => html`${fText(p + '.n', 'Name', '', 60)}${fArea(p + '.d', 'Description', 'In your own words', 2000)}`;
  const featureRow = (p) => html`<div class="grid2">${fNum(p + '.lvl', 'Level')}${fText(p + '.name', 'Name', '', 60)}</div>${fArea(p + '.desc', 'Its whole explanation', 'What it does, in your own words', 8000)}${useFields(p)}${fxEditor(p + '.effects', 'Effects switch on when the hero reaches this level.')}`;

  function hbFormHtml() {
    const f = HB.draft;
    const R = D.rules;
    const head = html`<div class="card">${fText('name', 'Name', `Your ${kindName(f.kind)}’s name`, 60)}${f.kind === 'feat' ? fText('req', 'Requires (optional)', 'Strength 13', 200) : ''}${fArea('desc', 'Its whole explanation (shown in the app)', 'In your own words', 12000)}</div>`;
    switch (f.kind) {
      case 'item':
        return html`${head}<div class="card"><div class="grid2">${fSel('rarity', 'Rarity', [['mundane', 'Ordinary, not magic'], ...['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].map((r) => [r, titleCase(r)])])}${fText('itype', 'Type', 'Wondrous item, ring, potion…', 40)}</div>
          <div class="grid2">${fNum('wt', 'Weight (lb)', 0.1)}${fNum('cp', 'Price in copper (1 gp = 100)')}</div>
          <div class="grid2">${fSel('weapon', 'It’s a weapon', [['', 'Not a weapon'], ...Object.keys(R.weapons).map((k) => [k, R.weapons[k].n])])}${fSel('armor', 'It’s armor', [['', 'Not armor'], ['shield', 'Shield'], ...Object.keys(R.armor).filter((k) => k !== 'shield').map((k) => [k, R.armor[k].n])])}</div>
          <div class="chips">${fTog('attune', 'Requires attunement')}</div>${f.attune ? fText('attuneBy', 'Only by (optional)', 'by a wizard', 80) : ''}
          <details class="fold" data-fold="hb-wd"><summary>A weapon or armor that isn’t in the list</summary><div class="fold-in">
            <div class="grid3">${fText('weaponDef.dmg', 'Weapon damage', '1d10', 20)}${fSel('weaponDef.ty', 'Damage type', Core.DAMAGE_TYPES.map((t) => [t, titleCase(t)]))}${fText('weaponDef.vers', 'With two hands', '1d12', 20)}</div>
            <div class="grid3">${fSel('weaponDef.cat', 'Training', [['Simple', 'Simple'], ['Martial', 'Martial']])}${fSel('weaponDef.rng', 'Kind', [['Melee', 'Melee'], ['Ranged', 'Ranged']])}${fText('weaponDef.range', 'Range (ft)', '30/120', 20)}</div>
            ${fText('weaponDef.props', 'Properties', 'finesse, light, thrown, heavy, reach, two-handed', 120)}
            <div class="grid3">${fNum('armorDef.base', 'Armor AC')}${fSel('armorDef.cat', 'Armor kind', [['Light', 'Light'], ['Medium', 'Medium'], ['Heavy', 'Heavy']])}${fNum('armorDef.max', 'Most Dex it adds')}</div>
            <div class="chips">${fTog('armorDef.dex', 'Adds Dex')}${fTog('armorDef.stealth', 'Disadvantage on Stealth')}</div>${fNum('armorDef.str', 'Strength needed')}</div></details>
          <p class="hint">An item’s effects work while the hero has it equipped (and attuned, if it needs attunement). A weapon item gets its own attack row on the sheet; use “This item’s own weapon” for bonuses that only apply to it.</p></div>
          <div class="card">${useFields('')}</div>
          <div class="card"><div class="card-title"><h3>What it does in the app</h3></div>${fxEditor('effects')}</div>`;
      case 'spell':
        return html`${head}<div class="card"><div class="grid3">${fSel('lvl', 'Level', [['0', 'Cantrip'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), ord(n)])])}${fSel('school', 'School', Core.SCHOOLS.map((x) => [x, x]))}${fText('time', 'Casting time', '1 action', 40)}</div>
          <div class="grid3">${fText('range', 'Range', '60 feet', 40)}${fText('comp', 'Components', 'V, S, M', 60)}${fText('dur', 'Duration', 'Instantaneous', 60)}</div>
          <div class="chips">${fTog('conc', 'Concentration')}${fTog('ritual', 'Ritual')}</div>
          ${fChips('cls', 'Spell lists it’s on', classOpts())}</div>
          <div class="card"><div class="card-title"><h3>What the app rolls</h3></div>
          <div class="grid3">${fSel('atk', 'Spell attack', [['', 'No attack roll'], ['melee', 'Melee'], ['ranged', 'Ranged']])}${fSel('save', 'Saving throw', [['', 'No save'], ...abOpts()])}${fSel('saveOn', 'On a successful save', [['half', 'Half damage'], ['none', 'No effect']])}</div>
          <div class="grid3">${fText('dmg', 'Damage', '3d8', 30)}${fSel('dmgType', 'Damage type', dmgOpts('Force'))}${f.lvl === '0' ? html`<div class="field"><span>Gets stronger</span><div class="chips">${fTog('grow', 'At levels 5, 11, 17')}</div></div>` : fText('dmgUp', 'Extra per slot above', '1d8', 20)}</div>
          <div class="grid2">${fText('heal', 'Healing', '1d8+MOD', 30)}${f.lvl === '0' ? '' : fText('healUp', 'Extra healing per slot above', '1d8', 20)}</div>
          <div class="grid3">${fSel('area', 'Area', [['', 'No area'], ['circle', 'Circle (radius)'], ['cone', 'Cone'], ['cube', 'Square / cube'], ['line', 'Line']])}${fNum('areaSize', 'Size (ft)', 5)}${f.area === 'line' ? fNum('areaWidth', 'Width (ft)', 5) : html`<div class="field"><span>From the caster</span><div class="chips">${fTog('areaSelf', 'Starts at the caster')}</div></div>`}</div>
          <p class="hint">Write MOD for the caster’s spellcasting modifier. Leave a box empty if the spell doesn’t do that.</p>
          ${fArea('higher', 'At higher levels (text)', 'Optional', 2000)}</div>`;
      case 'monster':
        return html`${head}<div class="card"><div class="field"><span>Picture</span><div class="btn-row">${f.img || Pics.auto(f.name) ? disc(f.name, '#e2654f', f.img || Pics.auto(f.name), 'lg') : ''}<button type="button" class="btn btn-sm" data-act="hb-pic">${icon('image')} Choose a picture</button><label class="btn btn-sm">${icon('upload')} Add your own<input type="file" id="hb-img-file" accept="image/*" class="sr"></label>${f.img ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="hb-tog" data-path="img">Remove</button>` : ''}</div></div></div>
          <div class="card"><div class="grid3">${fSel('size', 'Size', Core.SIZES.map((x) => [x, x]))}${fText('type', 'Type', 'beast, undead, fey…', 40)}${fText('align', 'Alignment', 'unaligned', 40)}</div>
          <div class="grid3">${fNum('ac', 'Armor class')}${fText('acn', 'Armor note', 'natural armor', 60)}${fSel('cr', 'Challenge', Core.CR_LIST.map((c) => [String(c), Core.crLabel(c) + ' (' + Core.CR_XP[Core.CR_LIST.indexOf(c)].toLocaleString() + ' XP)']))}</div>
          <div class="grid3">${fNum('hp', 'Hit points')}${fText('hd', 'Hit dice', '4d8+4', 20)}${fText('speed', 'Speed', '30 ft., fly 60 ft.', 80)}</div>
          <div class="abil-grid">${Core.ABILS.map((a, i) => fNum('abil.' + i, Core.ABIL_SHORT[a]))}</div>
          <div class="label">Saving throw bonuses (leave empty if none)</div><div class="abil-grid">${Core.ABILS.map((a) => fNum('saves.' + a, Core.ABIL_SHORT[a]))}</div>
          <div class="grid2">${fText('senses', 'Senses', 'darkvision 60 ft., passive Perception 12', 120)}${fText('lang', 'Languages', '—', 120)}</div>
          <div class="grid2">${fText('res', 'Resistances', '', 160)}${fText('imm', 'Immunities', '', 160)}</div>
          <div class="grid2">${fText('vul', 'Vulnerabilities', '', 120)}${fText('cimm', 'Condition immunities', '', 160)}</div></div>
          ${rowsEditor('traits', 'Traits', 'Trait', nameDesc)}
          ${rowsEditor('actions', 'Actions', 'Action', (p) => html`${nameDesc(p)}<div class="grid3">${fNum(p + '.hit', 'To hit (empty: none)')}${fText(p + '.dmg', 'Damage', '2d6+3', 30)}${fSel(p + '.dmgType', 'Damage type', dmgOpts('None'))}</div>
            <div class="grid3">${fSel(p + '.save', 'Saving throw', [['', 'No save'], ...abOpts()])}${fNum(p + '.dc', 'DC')}${fSel(p + '.saveOn', 'On a success', [['half', 'Half damage'], ['none', 'No effect']])}</div>
            <div class="grid2">${fSel(p + '.area', 'Area', [['', 'No area'], ['circle', 'Circle'], ['cone', 'Cone'], ['cube', 'Square'], ['line', 'Line']])}${fNum(p + '.areaSize', 'Size (ft)', 5)}</div>`)}
          ${rowsEditor('legend', 'Legendary actions', 'Legendary action', nameDesc)}
          ${rowsEditor('react', 'Reactions', 'Reaction', nameDesc)}`;
      case 'subclass':
        {
          const lv = subclassLevels(f.cls);
          const have = new Set((f.features || []).map((x) => Number(x.lvl)));
          const missing = lv.filter((n) => !have.has(n));
          return html`${head}<div class="card">${fSel('cls', 'For the class', classOpts().filter(([k]) => k !== 'hb-' + HB.id))}
            <p class="hint">Heroes of that class can pick it in the hero builder at the class’s usual subclass level.</p>
            ${lv.length ? html`<div class="framework"><b>Framework (optional):</b> ${D.rules.classes[f.cls] ? D.rules.classes[f.cls].n : 'This class'} subclasses usually get features at levels ${lv.join(', ')}.
              ${missing.length ? html`<button type="button" class="btn btn-sm" data-act="hb-frame-sub">${icon('plus')} Add empty features at ${missing.join(', ')}</button>` : html`<span class="small muted"> Every usual level has a feature.</span>`}</div>` : ''}</div>
            <details class="fold" data-fold="hb-cast" ${f.casting && f.casting.type ? 'open' : ''}><summary>Spells of its own</summary><div class="fold-in"><p class="hint">For a class without spells whose subclass learns some.</p><div class="grid3">${fSel('casting.type', 'Spellcaster', [['', 'No'], ['third', 'One-third'], ['half', 'Half'], ['full', 'Full']])}${fSel('casting.ab', 'Ability', abOpts())}${fSel('casting.list', 'Spell list', Object.keys(R.classes).filter((k) => R.classes[k].cast).map((k) => [k, R.classes[k].n + ' spells']))}</div><div class="grid2">${fText('casting.cantrips', 'Cantrips, by level', '3:2, 10:3', 80)}${fText('casting.known', 'Spells known, by level', '3:3, 4:4, 7:5', 200)}</div></div></details>
            ${rowsEditor('features', 'Features', 'Feature', featureRow)}
            ${tableRows()}`;
        }
      case 'race':
        return html`${head}<div class="card">${fSel('parent', 'A kind of', [['', 'Nothing: it’s a race of its own'], ...Object.keys(R.races).filter((k) => k !== 'hb-' + HB.id).map((k) => [k, R.races[k].n])])}
            ${f.parent ? '' : html`<div class="grid3">${fNum('speed', 'Speed (ft)', 5)}${fSel('size', 'Size', Core.SIZES.map((x) => [x, x]))}${fText('langs', 'Languages', 'Common, Elvish', 120)}</div>`}
            <div class="label">Ability score increases</div><div class="abil-grid">${Core.ABILS.map((a) => fNum('bonus.' + a, Core.ABIL_SHORT[a]))}</div></div>
          ${rowsEditor('features', 'Traits', 'Trait', featureRow)}`;
      case 'background':
        return html`${head}<div class="card">${fChips('skills', 'Skills (usually two)', Object.keys(R.skills).map((k) => [k, R.skills[k].n]))}
            <div class="grid2">${fText('tools', 'Tools', 'Navigator’s tools', 200)}${fNum('langs', 'Languages to choose')}</div>${fArea('gear', 'Equipment', 'A shovel, 2 candles, a set of common clothes', 1000)}${fNum('gp', 'Gold pieces')}</div>
          ${rowsEditor('features', 'Feature', 'Feature', featureRow)}
          <div class="card"><div class="card-title"><h3>Ideas for the story</h3></div><p class="hint">One on each line.</p>${fArea('traits', 'Personality traits', '', 4000)}${fArea('ideals', 'Ideals', '', 4000)}${fArea('bonds', 'Bonds', '', 4000)}${fArea('flaws', 'Flaws', '', 4000)}</div>`;
      case 'class':
        return html`${head}<div class="card framework"><b>Start from a framework (optional)</b><p class="hint" style="margin:4px 0 8px">Fills in the usual hit die, saves, training, spellcasting, subclass levels and key features for that kind of class. You can change everything afterwards.</p>
          <div class="chips">${Object.keys(CLASS_FRAMEWORKS).map((k) => html`<button type="button" class="chip" data-act="hb-frame-class" data-k="${k}">${CLASS_FRAMEWORKS[k].label}</button>`)}</div></div>
          <div class="card"><div class="grid3">${fSel('hd', 'Hit die', [['6', 'd6'], ['8', 'd8'], ['10', 'd10'], ['12', 'd12']])}${fSel('saves.0', 'Saving throw 1', abOpts())}${fSel('saves.1', 'Saving throw 2', abOpts())}</div>
          ${fChips('armor', 'Armor training', [['Light', 'Light'], ['Medium', 'Medium'], ['Heavy', 'Heavy'], ['Shield', 'Shields']])}
          <div class="grid2">${fSel('weapons', 'Weapons', [['simple', 'Simple weapons'], ['martial', 'Simple and martial'], ['none', 'None']])}${fNum('skillsChoose', 'Skills to choose')}</div>
          ${fChips('skills', 'Skills to choose from', Object.keys(R.skills).map((k) => [k, R.skills[k].n]))}</div>
          <div class="card"><div class="card-title"><h3>Spellcasting</h3></div><div class="grid3">${fSel('cast', 'Spellcaster', [['none', 'None'], ['full', 'Full (like a wizard)'], ['half', 'Half (like a paladin)'], ['third', 'One-third'], ['pact', 'Pact (like a warlock)']])}${fSel('castAb', 'Ability', abOpts())}${fText('cantrips', 'Cantrips known', '2, or 1:2, 4:3, 10:4', 80)}</div>
          ${fText('known', 'Spells known, by level (empty: they prepare spells)', '1:2, 2:3, 3:4', 200)}
          ${fSel('spellList', 'Spell list', [...Object.keys(R.classes).filter((k) => !/^hb-/.test(k) && R.classes[k].cast).map((k) => [k, R.classes[k].n + ' spells']), ['own', 'Only spells tagged with this class']])}</div>
          <div class="card"><div class="card-title"><h3>Subclass</h3></div><div class="grid3">${fNum('subLevel', 'Chosen at level')}${fText('subName', 'Called', 'Path, Oath, Circle…', 40)}${fText('subLevels', 'Subclass features at levels', '3, 7, 10, 15, 18', 60)}</div>
            <p class="hint">Heroes choose their ${f.subName || 'subclass'} in the hero builder at level ${f.subLevel || 3}. The feature levels give new subclasses for this class their framework.</p>
            ${HB.id ? html`<div class="list">${[...S.hb.values()].filter((x) => x.kind === 'subclass' && x.cls === 'hb-' + HB.id).map((x) => html`<div class="row"><span class="main"><span class="title">${x.name}</span></span>${canEditHb(x) ? html`<button type="button" class="btn btn-sm" data-act="hb-edit" data-id="${x.id}">${icon('edit')} Edit</button>` : ''}</div>`)}</div>
              <button type="button" class="btn btn-sm" data-act="hb-new-sub">${icon('plus')} New ${f.subName || 'subclass'} for this class</button>` : html`<p class="hint">Save the class first, then you can add its subclasses here.</p>`}</div>
          <div class="card">${fText('tools', 'Tool proficiencies', 'Smith’s tools', 200)}${fArea('gear', 'Starting equipment', 'A mace, leather armor, 10 candles', 1000)}</div>
          ${rowsEditor('features', 'Class features', 'Feature', featureRow)}
          ${tableRows()}
          <p class="hint">Proficiency bonus, Ability Score Improvements (levels 4, 8, 12, 16, 19) and spell slots follow the standard tables.</p>`;
      default:
        return html`${head}<div class="card">${useFields('')}</div><div class="card"><div class="card-title"><h3>What the app does</h3></div>${fxEditor('effects', 'Use “Switch on the sheet” for anything a player chooses to use on a turn: the hero sheet gets an on/off button and the rolls change while it’s on. Things the app can’t track, like reactions or cover, go in the description.')}</div>`;
    }
  }
  function hbEditHtml() {
    const existing = HB.id && S.hb.get(HB.id);
    return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="hb-back">${icon('back')} Homebrew</button><h2>${HB.id ? 'Edit ' : 'New '}${kindName(HB.draft.kind)}</h2></div>
      ${hbFormHtml()}
      ${hbCampsHtml()}
      <div class="save-bar">${existing && canEditHb(existing) ? html`<button type="button" class="btn btn-danger" data-act="hb-remove">${icon('trash')} Delete</button>` : ''}<span class="grow"></span>
        <button type="button" class="btn btn-ghost" data-act="hb-back">Cancel</button><button type="button" class="btn btn-primary" data-act="hb-save">${icon('check')} Save</button></div>`;
  }
  /* ---- import from a book: the person asks any AI chat with a ready prompt, then pastes the answer */
  const BOOK = { title: '', origin: 'homebrew', where: 'here', text: '', raws: [], ids: {}, off: new Set(), rep: new Set(), skipped: {}, cut: false };
  const bookKey = (kind, name) => kind + '|' + String(name || '').toLowerCase().trim();
  const bookName = (r) => String(r.name || r.n || '').slice(0, 60);
  // the entries found so far, ready to review. Every entry gets its id first, so entries can name each
  // other: a subclass its class, a class feature its spells, a kind of race its race
  function bookRows() {
    const R = D.rules;
    const here = [...S.hb.values()].filter((x) => Store.hbIn(x, S.camp));
    const have = new Map(here.map((x) => [bookKey(x.kind || 'feat', x.name), x]));
    const by = { class: {}, race: {}, spell: {} };
    BOOK.raws.forEach((r) => {
      const kind = Core.bookKindOf(r.kind);
      if (!kind || kind === 'list' || !bookName(r)) return;
      // the saved entry keeps only the first 60 characters of its name, so key it the same way
      const k = bookKey(kind, bookName(r));
      if (!BOOK.ids[k]) BOOK.ids[k] = have.has(k) ? have.get(k).id : Store.uid('h');
      if (by[kind]) [String(r.name || r.n), bookName(r)].forEach((n) => (by[kind][n.toLowerCase().trim()] = 'hb-' + BOOK.ids[k]));
    });
    const spellId = (name) => {
      const n = String(name || '').toLowerCase().trim();
      if (by.spell[n]) return by.spell[n];
      const sp = (D.spells || []).find((x) => x.n.toLowerCase() === n || x.i === n);
      return sp ? sp.i : '';
    };
    const lists = Core.bookLists(here.concat(BOOK.raws));
    const pools = [];
    const walk = (x) => x && typeof x === 'object' && (Array.isArray(x) ? x.forEach(walk) : (x.t === 'resource' && x.name && pools.push(String(x.name)), ['effects', 'features', 'options'].forEach((k) => walk(x[k]))));
    walk(BOOK.raws);
    walk(here);
    const seen = new Map();
    const rows = [];
    BOOK.raws.forEach((raw) => {
      const e = Core.bookEntry(raw, R, { origin: BOOK.origin, book: BOOK.title, classIds: by.class, raceIds: by.race, spellId, lists, pools });
      if (!e.kind || e.kind === 'list' || !HB_KINDS.some((k) => k[0] === e.kind)) return;
      const key = bookKey(e.kind, e.doc.name);
      const old = have.get(key);
      const mayReplace = !!old && canEditHb(old);
      const rep = mayReplace && BOOK.rep.has(key);
      const row = { key, kind: e.kind, id: BOOK.ids[key], doc: trimHb(Object.assign(hbDefault(e.kind), e.doc)), notes: e.notes, gaps: e.gaps || [], dup: !!old, mayReplace, rep, on: old ? rep : !BOOK.off.has(key) };
      // the same entry from two answers: the more complete one counts, and of two alike the first
      if (seen.has(key)) {
        const i = seen.get(key);
        const less = row.gaps.length - rows[i].gaps.length;
        if (less < 0 || (!less && JSON.stringify(row.doc).length > JSON.stringify(rows[i].doc).length)) rows[i] = row;
        return;
      }
      seen.set(key, rows.length);
      rows.push(row);
    });
    return rows;
  }
  function bookRead(text) {
    const res = Core.parseBookAnswer(text);
    if (!res.entries.length) {
      toast(res.cut ? 'That file was cut off before the first entry ended. If an AI made it, ask it to continue and add the next part.' : 'No entries found. Check the file follows the instructions in step 1.', 'warn');
      return false;
    }
    if (!BOOK.title && res.book && res.book !== 'BOOK TITLE') BOOK.title = res.book;
    // a file that says official makes the import private; one that says homebrew never undoes the person's own choice
    if (res.origin === 'official') BOOK.origin = 'official';
    let added = 0;
    res.entries.slice(0, 2000 - BOOK.raws.length).forEach((x) => {
      const k = Core.bookKindOf(x.kind);
      if (!k) {
        const label = String(x.kind || 'other').toLowerCase().slice(0, 30);
        BOOK.skipped[label] = (BOOK.skipped[label] || 0) + 1;
        return;
      }
      BOOK.raws.push(x);
      added++;
    });
    BOOK.cut = res.cut;
    toast(`Read ${plural(added, 'entry', 'entries')}${res.cut ? '. The file looks cut off, so some entries may be missing' : ''}.`, res.cut ? 'warn' : '');
    return true;
  }
  // the name of a class that is in this import but not saved yet
  function bookClassName(id, dflt) {
    const r = BOOK.raws.find((x) => Core.bookKindOf(x.kind) === 'class' && 'hb-' + BOOK.ids[bookKey('class', String(x.name || x.n || '').slice(0, 60))] === id);
    return r ? String(r.name || r.n).slice(0, 60) : dflt;
  }
  function bookSummary(f, nameOf) {
    const clsName = nameOf || bookClassName;
    if (f.kind === 'spell') {
      const sp = Core.spellFromHomebrew(Object.assign({ id: 'x' }, f));
      return `${sp.lvl ? ord(sp.lvl) + '-level ' + sp.school.toLowerCase() : sp.school + ' cantrip'}${sp.dmg ? ' · ' + Object.values(sp.dmg.slot || sp.dmg.char)[0] + ' ' + sp.dmg.type.toLowerCase() : ''}${sp.area ? ` · ${sp.area.size}-ft ${sp.area.shape}` : ''}${sp.cls.length ? ' · ' + sp.cls.map((c) => (D.rules.classes[c] ? D.rules.classes[c].n : clsName(c, c))).join(', ') : ''}`;
    }
    if (f.kind === 'monster') {
      const m = Core.monsterFromHomebrew(Object.assign({ id: 'x' }, f));
      return `CR ${Core.crLabel(m.cr)} ${m.size.toLowerCase()} ${m.type} · AC ${m.ac} · HP ${m.hp} · ${plural(m.actions.length, 'action')}`;
    }
    if (f.kind === 'subclass') {
      const C = D.rules.classes[f.cls];
      const cname = C ? C.n : clsName(f.cls, 'Class');
      return `${cname} · ${plural((f.features || []).length, 'feature')}${optionTotal(f) ? ' · ' + plural(optionTotal(f), 'option') + ' to choose from' : ''}`;
    }
    return hbSummary(f);
  }
  function hbBookHtml() {
    const rows = bookRows();
    const prompt = Core.bookPrompt({ book: BOOK.title, origin: BOOK.origin });
    const on = rows.filter((r) => r.on);
    const skipped = Object.keys(BOOK.skipped);
    const official = BOOK.origin === 'official';
    return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="hb-back">${icon('back')} Homebrew</button><h2>Import from a book</h2></div>
      <p class="hint">The app reads a file in one set format and puts each entry in the right section: classes, subclasses, races, backgrounds, feats, items, spells and monsters. An entry comes in whole: its explanation, its dice or points, and every option to choose from. The app itself sends your book nowhere. You can write the file yourself from the sample, or copy the instructions below into an AI chat of your choice to make it for you. You check everything before it’s added.</p>
      <div class="card"><div class="card-title"><h3>1. Make the file</h3></div>
        <div class="grid2"><label class="field"><span>Book title</span><input type="text" id="bk-title" value="${BOOK.title}" maxlength="80" placeholder="The book’s name" autocomplete="off"></label>
        <div class="field"><span>This book is</span><div class="chips"><button type="button" class="chip" data-act="bk-origin" data-v="homebrew" aria-pressed="${!official}">Homebrew</button><button type="button" class="chip" data-act="bk-origin" data-v="official" aria-pressed="${official}">An official book I own</button></div></div></div>
        <div class="field"><span>Use these entries in</span><div class="chips"><button type="button" class="chip" data-act="bk-where" data-v="here" aria-pressed="${BOOK.where !== 'all'}">This campaign</button><button type="button" class="chip" data-act="bk-where" data-v="all" aria-pressed="${BOOK.where === 'all'}">Every campaign</button></div></div>
        <p class="hint">${official ? 'Official content you import is only shown to you, so friends who don’t own the book don’t see it, and it can never be shared in the Homebrew library.' : 'Homebrew you import is used by everyone at the table. Afterwards you can share it in the Homebrew library, so people in other campaigns on this site can add it too.'}</p>
        <label class="field"><span>Instructions for the file (also works as a prompt for an AI chat)</span><textarea id="bk-prompt" readonly rows="6">${prompt}</textarea></label>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="bk-copy">${icon('check')} Copy the instructions</button><button type="button" class="btn btn-ghost" data-act="bk-sample">Download a sample file</button></div>
        <p class="hint">To use an AI: open its chat, attach the book (or paste its pages), then paste the instructions. If it stops part way, type “continue” and paste each answer below. For a long book, send a few chapters at a time.</p></div>
      <div class="card"><div class="card-title"><h3>2. Upload or paste the file</h3></div>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="bk-file">${icon('upload')} Upload the file</button></div>
        <label class="field"><span>Or paste it here</span><textarea id="bk-text" rows="6" placeholder="Paste the file’s text, or an AI’s whole answer with its code block">${BOOK.text}</textarea></label>
        <div class="btn-row"><button type="button" class="btn" data-act="bk-read">Read what I pasted</button></div>
        <p class="hint">You can add several files or answers one after another; each one adds to the list below.</p></div>
      ${rows.length || skipped.length ? html`<div class="card"><div class="card-title"><h3>3. Check before adding</h3></div>
        <p class="hint">Found ${HB_KINDS.map(([k, label]) => [rows.filter((r) => r.kind === k).length, label.toLowerCase()]).filter(([n]) => n).map(([n, l]) => n + ' ' + l).join(', ') || 'nothing the app can take'}.${skipped.length ? ` Not taken (the app has no section for them yet): ${skipped.map((k) => BOOK.skipped[k] + ' ' + k).join(', ')}.` : ''}</p>
        ${BOOK.cut ? html`<p class="hint warn-text">The last file looks cut off, so entries after the last complete one are missing. If an AI made it, ask it to “continue” and add the next part.</p>` : ''}
        <p class="hint">Check names and numbers against your copy of the book, above all if an AI made the file. A note under an entry says what was missing or left out. You can edit every entry later in Homebrew.</p>
        ${rows.some((r) => r.gaps.length) ? html`<div class="notice">${plural(rows.filter((r) => r.gaps.length).length, 'entry is', 'entries are')} missing a part they mention. You can add them anyway, or ask for the missing part and add the new answer here.<button type="button" class="btn btn-sm" data-act="bk-ask">Copy what to ask for</button></div>` : ''}
        ${rows.some((r) => r.dup) ? html`<p class="hint">Entries already in Homebrew stay as they are unless you tap Replace. Replacing keeps heroes who use them; use it to give older imports their dice, options and full text.</p>` : ''}
        ${rows.length ? html`<div class="chips"><button type="button" class="chip" data-act="bk-all" data-v="1">Select all</button><button type="button" class="chip" data-act="bk-all" data-v="0">Select none</button>${rows.some((r) => r.mayReplace) ? html`<button type="button" class="chip" data-act="bk-rep" aria-pressed="${rows.every((r) => !r.mayReplace || r.rep)}">Replace all that are here already</button>` : ''}</div>` : ''}
        ${HB_KINDS.map(([k, label]) => {
          const list = rows.filter((r) => r.kind === k);
          return list.length ? html`<div class="label">${label}</div><div class="list">${list.map((r) => html`<div class="row"><span class="main"><span class="title wrap" style="display:block">${r.doc.name} <span class="badge ${r.doc.origin === 'official' ? 'brass' : ''}">${r.doc.origin === 'official' ? 'Official · only you' : 'Homebrew'}</span>${r.dup ? html` <span class="badge red">Already in Homebrew</span>` : ''}</span>
              <span class="sub" style="display:block;white-space:normal">${bookSummary(r.doc)}</span>${r.gaps.length ? html`<span class="sub" style="display:block;white-space:normal"><span class="badge red">Incomplete</span> ${r.gaps.join(' ')}</span>` : ''}${r.notes.length ? html`<span class="sub warn-text" style="display:block;white-space:normal">${r.notes.join(' ')}</span>` : ''}</span>
              <button type="button" class="btn btn-ghost btn-sm" data-act="bk-look" data-k="${r.key}">Read</button>
              <button type="button" class="chip" data-act="bk-tog" data-k="${r.key}" aria-pressed="${r.on}" ${r.dup && !r.mayReplace ? 'disabled' : ''} aria-label="${r.dup ? 'Replace' : 'Add'} ${r.doc.name}">${r.dup ? (r.rep ? 'Replace' : 'Kept as is') : r.on ? 'Add' : 'Skip'}</button></div>`)}</div>` : '';
        })}
        <div class="save-bar"><button type="button" class="btn btn-ghost" data-act="bk-clear">Start over</button><span class="grow"></span><button type="button" class="btn btn-primary" data-act="bk-save" ${on.length ? '' : 'disabled'}>${icon('check')} Add ${plural(on.length, 'entry', 'entries')} to Homebrew</button></div></div>` : ''}`;
  }
  function bookSave() {
    const rows = bookRows().filter((r) => r.on);
    let n = 0;
    let big = 0;
    // classes from this import that are being saved now, or were saved before
    const savedCls = new Set(rows.filter((r) => r.kind === 'class').map((r) => 'hb-' + r.id));
    const missingCls = (id) => typeof id === 'string' && id.startsWith('hb-') && !savedCls.has(id) && !S.hb.has(id.slice(3));
    let orphan = 0;
    rows.forEach((r) => {
      const doc = Object.assign(Store.clone(r.doc), { by: S.me.pk, byName: S.me.nick || '' });
      const old = r.rep && S.hb.get(r.id);
      if (BOOK.where !== 'all') doc.camps = [S.camp];
      // a replaced entry stays its maker's, in the same campaigns, with its picture
      if (old) ['by', 'byName', 'camps', 'img'].concat(old.origin === 'official' ? ['vis', 'origin'] : []).forEach((k) => (old[k] === undefined ? delete doc[k] : (doc[k] = Store.clone(old[k]))));
      // the person said this book is official: every entry stays private, whatever a single entry says
      if (BOOK.origin === 'official') doc.origin = 'official';
      if (doc.origin === 'official') doc.vis = 'me';
      if ((r.kind === 'subclass' && missingCls(doc.cls)) || (r.kind === 'spell' && Array.isArray(doc.cls) && doc.cls.some(missingCls))) orphan++;
      if (JSON.stringify(doc).length >= 250000) return big++;
      Store.Act.saveHomebrew(r.id, doc);
      n++;
    });
    toast(`Added ${plural(n, 'entry', 'entries')} to Homebrew${big ? `; ${big} had too much text and were left out` : ''}${orphan ? `. ${plural(orphan, 'subclass or spell', 'subclasses or spells')} belong to a class you didn’t add, so they won’t show up in the builder until that class is imported` : ''}.`, big || orphan ? 'warn' : '');
    Object.assign(BOOK, { text: '', raws: [], ids: {}, off: new Set(), rep: new Set(), skipped: {}, cut: false });
    HB.view = 'list';
    const first = rows[0];
    if (first) HB.kind = first.kind;
  }

  /* ---- campaigns an entry is used in, and the shared homebrew library */
  const LIB = { q: '', camp: null, camps: null, loading: false, sets: [] };
  // the campaign list, fetched once when a screen needs it
  function libCamps() {
    if (!LIB.camps && !LIB.loading) {
      LIB.loading = true;
      Store.campaigns().then((l) => {
        LIB.camps = l;
        LIB.loading = false;
        renderPanel('homebrew', true);
      }).catch(() => {
        LIB.loading = false;
      });
    }
    return LIB.camps || [{ id: S.camp, name: S.campName || 'This campaign' }];
  }
  const campLabel = (id) => {
    const c = (LIB.camps || []).find((x) => x.id === id);
    return c ? c.name : id === S.camp ? S.campName || 'this campaign' : id === 'main' ? 'Main campaign' : 'another campaign';
  };
  function hbCampsHtml() {
    const f = HB.draft;
    const list = libCamps();
    const all = !Array.isArray(f.camps);
    return html`<div class="card"><div class="card-title"><h3>Used in</h3></div>
      <div class="chips"><button type="button" class="chip" data-act="hb-camp" data-v="*" aria-pressed="${all}">Every campaign</button>${list.map((c) => html`<button type="button" class="chip" data-act="hb-camp" data-v="${c.id}" aria-pressed="${!all && f.camps.includes(c.id)}">${c.name}</button>`)}</div>
      <p class="hint">${all ? 'Every campaign here can use it.' : 'Only the campaigns picked here can use it. People in other campaigns don’t see it in their builder or bestiary.'}</p></div>`;
  }
  const libAdmin = () => !S.readOnly && (S.accountsMode ? !!S.me.isOwner : S.dm);
  const KIND_ORDER = (k) => HB_KINDS.findIndex((x) => x[0] === k);
  // library entries grouped into sets: one book (or one person's loose homebrew) per person who shared it
  function libSets() {
    const q = LIB.q.toLowerCase().trim();
    const sets = new Map();
    [...S.lib.values()].forEach((e) => {
      if (!e || !e.doc || typeof e.doc !== 'object' || !HB_KINDS.some((k) => k[0] === e.kind)) return;
      const key = e.by + '|' + String(e.set || '').toLowerCase().trim();
      if (!sets.has(key)) sets.set(key, { by: e.by, byName: e.byName || Store.accountName(e.by) || 'Someone', title: String(e.set || ''), list: [], at: 0 });
      const st = sets.get(key);
      st.list.push(e);
      st.at = Math.max(st.at, Number(e.at) || 0);
    });
    let out = [...sets.values()];
    out.forEach((st) => st.list.sort((a, b) => KIND_ORDER(a.kind) - KIND_ORDER(b.kind) || String(a.name).localeCompare(String(b.name))));
    if (q) {
      out = out.map((st) => ((st.title + ' ' + st.byName).toLowerCase().includes(q) ? st : Object.assign({}, st, { list: st.list.filter((e) => String(e.name).toLowerCase().includes(q)) }))).filter((st) => st.list.length);
    }
    return out.sort((a, b) => b.at - a.at);
  }
  // a class named by a library entry: the class in this set if it's there
  const libClassName = (id, dflt) => {
    const e = /^hb-/.test(id) && (S.lib.get(id.slice(3)) || S.hb.get(id.slice(3)));
    return e ? String(e.name || dflt) : dflt;
  };
  function libSummary(e) {
    try {
      return bookSummary(Object.assign({}, e.doc, { kind: e.kind }), libClassName);
    } catch (er) {
      return '';
    }
  }
  // my own homebrew that could be shared, grouped by the book it came from
  function libMine() {
    const groups = new Map();
    [...S.hb.values()].filter((f) => f.by === S.me.pk && Store.libShareable(f)).forEach((f) => {
      const k = String(f.src || '');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    });
    return [...groups.entries()].map(([title, list]) => ({ title, list, shared: list.filter((f) => S.lib.has(f.id)).length })).sort((a, b) => a.title.localeCompare(b.title));
  }
  const countKinds = (list) => HB_KINDS.map(([k, label]) => [list.filter((e) => (e.kind || 'feat') === k).length, label.toLowerCase()]).filter(([n]) => n).map(([n, l]) => n + ' ' + l).join(', ');
  function libHtml() {
    const camps = libCamps();
    if (!LIB.camp || !camps.some((c) => c.id === LIB.camp)) LIB.camp = camps.some((c) => c.id === S.camp) ? S.camp : camps[0].id;
    const camp = LIB.camp;
    const sets = libSets();
    LIB.sets = sets;
    const mine = S.readOnly ? [] : libMine();
    const admin = libAdmin();
    const solo = S.mode === 'local' && !S.p2p;
    return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="hb-back">${icon('back')} Homebrew</button><h2>Homebrew library</h2></div>
      <p class="hint">Homebrew that people here chose to share, free for anyone to use. Add one entry or a whole set to a campaign: you get your own copy, which stays even if the person who shared it takes it off the library later. Official book content is never shared here.${solo ? ' You’re playing on this device only, so the library is only on this device too.' : ''}</p>
      <div class="grid2"><label class="field"><span>Add to</span><select id="lib-camp">${camps.map((c) => html`<option value="${c.id}" ${c.id === camp ? 'selected' : ''}>${c.name}${c.id === S.camp ? ' (open now)' : ''}</option>`)}</select></label>
        <label class="field"><span>Search</span><input type="search" id="lib-q" value="${LIB.q}" placeholder="Book, person or entry" autocomplete="off"></label></div>
      ${sets.length ? sets.map((st, i) => {
        const states = st.list.map((e) => Store.libStatus(e, camp));
        const todo = states.filter((x) => !x.here).length;
        const own = st.by === S.me.pk;
        return html`<div class="card"><div class="card-title"><h3>${st.title || st.byName + '’s homebrew'}</h3>${own ? html`<span class="badge brass">Shared by you</span>` : ''}</div>
          <p class="hint" style="margin-top:0">Shared by ${st.byName} · ${countKinds(st.list)}</p>
          <div class="btn-row">${S.readOnly ? '' : html`<button type="button" class="btn btn-primary btn-sm" data-act="lib-add-set" data-i="${i}" ${todo ? '' : 'disabled'}>${icon('plus')} ${todo ? `Add ${todo === st.list.length ? 'all ' : ''}${plural(todo, 'entry', 'entries')} to ${campLabel(camp)}` : `All in ${campLabel(camp)}`}</button>`}
            ${own || admin ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="lib-off-set" data-i="${i}">${own ? 'Take this set off the library' : 'Remove this set'}</button>` : ''}</div>
          <details class="fold"><summary>Entries <span class="small muted">${st.list.length}</span></summary><div class="fold-in"><div class="list">${st.list.map((e, j) => {
            const x = states[j];
            return html`<div class="row"><span class="main"><span class="title" style="display:block"><button type="button" class="linkish" data-act="lib-read" data-id="${e.id}">${e.name}</button> <span class="badge">${kindName(e.kind)}</span></span><span class="sub" style="display:block">${libSummary(e)}</span></span>
              ${x.here ? html`<span class="badge">${x.sameName ? 'Same name in ' : 'In '}${campLabel(camp)}</span>` : S.readOnly ? '' : html`<button type="button" class="btn btn-sm" data-act="lib-add" data-id="${e.id}">${icon('plus')} Add</button>`}
              ${own || admin ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="lib-off" data-id="${e.id}" aria-label="${own ? 'Take ' + e.name + ' off the library' : 'Remove ' + e.name + ' from the library'}">${icon('trash')}</button>` : ''}</div>`;
          })}</div></div></details></div>`;
      }) : html`<div class="empty"><h3>${LIB.q ? 'Nothing matches that search' : 'Nothing shared yet'}</h3><p class="hint">${LIB.q ? 'Try another word.' : 'When someone shares their homebrew, it shows up here.'}</p></div>`}
      ${mine.length ? html`<div class="card"><div class="card-title"><h3>Share your homebrew</h3></div>
        <p class="hint" style="margin-top:0">Your own homebrew, by book. Official book content and copies you took from the library aren’t listed, because they aren’t yours to share. You can also share single entries from the Homebrew list.</p>
        <div class="list">${mine.map((g, i) => html`<div class="row"><span class="main"><span class="title" style="display:block">${g.title || 'Not from a book'}</span><span class="sub" style="display:block">${countKinds(g.list)}${g.shared ? ` · ${g.shared} shared` : ''}</span></span>
          ${g.shared < g.list.length ? html`<button type="button" class="btn btn-sm" data-act="lib-share-set" data-i="${i}">${g.shared ? 'Share the rest' : 'Share this set'}</button>` : html`<span class="badge">All shared</span>`}</div>`)}</div></div>` : ''}`;
  }
  function libShareSheet(ids, label) {
    Sheet.open({
      title: 'Share in the Homebrew library?',
      render: () => html`<p class="prose">Everyone who uses this site will see ${label} in the Homebrew library, with your name, and can add it to their own campaigns. You can take it off later, but copies people already added stay with them.</p>
        <label class="row" style="gap:10px;align-items:flex-start"><input type="checkbox" id="lib-own"><span>I wrote this homebrew myself, or have the right to share it. It isn’t text copied from a book I bought.</span></label>
        <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-act="ok">Share</button></div>`,
      act: (a) => {
        if (a !== 'ok') return;
        if (!($('#lib-own') || {}).checked) return toast('Tick the box to confirm this homebrew is yours to share.', 'warn');
        Sheet.close(true);
        const r = Store.Act.libShare(ids);
        r.done.then((res) => {
          const failed = res.filter((ok) => ok === false).length;
          const n = r.n - failed;
          toast(`${n ? `Shared ${plural(n, 'entry', 'entries')} in the Homebrew library` : 'Nothing was shared'}${r.refused ? `; ${r.refused} can’t be shared (official book content, a library copy or not yours)` : ''}${failed ? `; ${failed} couldn’t be saved` : ''}.`, r.refused || failed ? 'warn' : '');
        });
        renderPanel('homebrew', true);
      },
    });
  }
  function libAdd(ids) {
    const camp = LIB.camp || S.camp;
    const r = Store.Act.libAdd(ids, camp);
    r.done.then((res) => {
      const failed = res.filter((ok) => ok === false).length;
      const n = r.added - failed;
      const bits = [];
      if (n) bits.push(`Added ${plural(n, 'entry', 'entries')} to ${campLabel(camp)}`);
      if (r.already) bits.push(`${r.already} ${r.already === 1 ? 'was' : 'were'} there already`);
      if (r.big) bits.push(`${r.big} had too much text`);
      if (failed) bits.push(`${failed} couldn’t be saved`);
      let msg = (bits.join('; ') || 'Nothing to add') + '.';
      if (r.missing) msg += ` ${plural(r.missing, 'entry', 'entries')} belong to a class that isn’t in ${campLabel(camp)} yet; add that class too.`;
      toast(msg, r.missing || failed || r.big ? 'warn' : '');
    });
    renderPanel('homebrew', true);
  }
  function hbRender() {
    if (!rulesReady()) return html`<div class="empty"><h3>Opening the rulebook…</h3></div>`;
    if (HB.view === 'edit' && HB.draft) return hbEditHtml();
    if (HB.view === 'book') return hbBookHtml();
    if (HB.view === 'lib') return libHtml();
    const kind = HB.kind;
    const here = [...S.hb.values()].filter((f) => Store.hbIn(f, S.camp));
    const list = here.filter((f) => (f.kind || 'feat') === kind).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const elsewhere = [...S.hb.values()].filter((f) => !Store.hbIn(f, S.camp) && (f.kind || 'feat') === kind).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const count = (k) => here.filter((f) => (f.kind || 'feat') === k).length;
    const hbRow = (f) => html`<div class="row"><span class="main"><button type="button" class="linkish" data-act="hb-look" data-id="${f.id}">${f.name || 'Untitled'}</button><span>${f.vis === 'me' ? html` <span class="badge brass">Official · only you</span>` : ''}${S.lib.has(f.id) ? html` <span class="badge">In the library</span>` : ''}</span><span class="sub" style="display:block">${hbSummary(f)}${f.src ? ' · ' + f.src : ''}${f.byName || Store.accountName(f.by) ? ' · by ' + (f.byName || Store.accountName(f.by)) : ''}${Array.isArray(f.camps) ? ' · only in ' + f.camps.map(campLabel).join(', ') : ''}</span></span>
          ${!S.readOnly && f.by === S.me.pk && Store.libShareable(f) && !S.lib.has(f.id) ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="lib-share" data-id="${f.id}">Share</button>` : ''}
          ${canEditHb(f) ? html`<button type="button" class="btn btn-sm" data-act="hb-edit" data-id="${f.id}">${icon('edit')} Edit</button>` : ''}</div>`;
    if (elsewhere.length || here.some((f) => Array.isArray(f.camps))) libCamps();
    const where = { feat: 'Heroes take feats in the hero builder.', item: 'Items are in the list when you add something to an inventory, with their whole explanation.', spell: 'Spells appear in the hero builder for the classes you tag, and on spell cards.', monster: 'Monsters appear in the Encounter tab’s bestiary.', subclass: 'Subclasses appear in the hero builder.', class: 'Classes appear in the hero builder.', race: 'Races appear in the hero builder.', background: 'Backgrounds appear in the hero builder.' }[kind];
    return html`<div class="panel-head"><h2>Homebrew</h2>${S.readOnly ? '' : html`<button type="button" class="btn btn-primary" data-act="hb-new">${icon('plus')} New ${kindName(kind)}</button>`}</div>
      <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="hb-export" ${S.hb.size ? '' : 'disabled'}>Export homebrew</button>${S.readOnly ? '' : html`<button type="button" class="btn btn-ghost btn-sm" data-act="hb-import">Import homebrew</button><button type="button" class="btn btn-sm" data-act="hb-book">${icon('upload')} Import from a book</button>`}<button type="button" class="btn btn-sm" data-act="hb-lib">${icon('sparkle')} Homebrew library${S.lib.size ? ` · ${S.lib.size}` : ''}</button></div>
      <div class="chips">${HB_KINDS.map(([k, label]) => html`<button type="button" class="chip" data-act="hb-kind" data-k="${k}" aria-pressed="${k === kind}">${label}${count(k) ? ` · ${count(k)}` : ''}</button>`)}</div>
      ${list.length ? html`<div class="list">${list.map(hbRow)}</div>`
        : html`<div class="empty"><h3>No homebrew ${kindName(kind)}s yet</h3><p class="hint">Write your table’s own and pick what they do from menus, so the app can apply them.</p>${S.readOnly ? '' : html`<button type="button" class="btn btn-primary" data-act="hb-new">${icon('plus')} Make a ${kindName(kind)}</button>`}</div>`}
      ${elsewhere.length ? html`<details class="fold"><summary>Kept for other campaigns <span class="small muted">${elsewhere.length}</span></summary><div class="fold-in"><div class="list">${elsewhere.map(hbRow)}</div></div></details>` : ''}
      <p class="hint">${where} Homebrew here is shared with everyone at the table, except official book content you import, which only you see. Share your own homebrew in the Homebrew library so people in other campaigns can add it too.</p>`;
  }
  function hbAct(a, b) {
    const f = HB.draft;
    const path = b && b.dataset.path;
    switch (a) {
      case 'hb-kind':
        HB.kind = b.dataset.k;
        break;
      case 'hb-export': {
        const items = [...S.hb.values()].map((x) => Object.assign({ id: x.id }, Store.clone(x)));
        saveFile(`tavern-table-homebrew-${stamp()}.json`, JSON.stringify({ type: 'tavern-table-homebrew', v: 1, items }));
        return;
      }
      case 'hb-import':
        pickFile('.json,application/json').then((file) => file && file.text()).then((txt) => {
          if (!txt) return;
          let skipped = 0;
          const writes = [];
          try {
            const data = JSON.parse(txt);
            if (!data || data.type !== 'tavern-table-homebrew' || !Array.isArray(data.items)) throw new Error('bad');
            const have = new Set([...S.hb.values()].map((x) => (x.kind || 'feat') + '|' + String(x.name).toLowerCase()));
            data.items.slice(0, 2000).forEach((x) => {
              if (!x || typeof x !== 'object' || !/^[A-Za-z0-9_-]{1,80}$/.test(String(x.id)) || !HB_KINDS.some((k) => k[0] === (x.kind || 'feat'))) return skipped++;
              const key = (x.kind || 'feat') + '|' + String(x.name).toLowerCase();
              if (S.hb.has(x.id) || have.has(key)) return skipped++; // already here: never duplicated or overwritten
              // the person importing becomes its maker here: otherwise a private (official) entry
              // would belong to someone from another table, and nobody here could see or edit it
              const doc = Object.assign({}, x, { by: S.me.pk, byName: S.me.nick || '' });
              delete doc.id;
              if (doc.origin === 'official') doc.vis = 'me';
              writes.push(Store.W.set('homebrew/' + x.id, doc));
              have.add(key);
            });
          } catch (er) {
            return toast('That file isn’t a Tavern Table homebrew export.', 'warn');
          }
          return Promise.all(writes).then((res) => {
            const n = res.filter((ok) => ok !== false).length;
            const failed = res.length - n;
            toast(`Imported ${n} new ${n === 1 ? 'entry' : 'entries'}${skipped ? `, skipped ${skipped} already here` : ''}${failed ? `; ${failed} couldn’t be saved` : ''}.`, failed ? 'warn' : '');
          });
        });
        return;
      case 'hb-look': {
        const x = S.hb.get(b.dataset.id);
        if (x && x.kind === 'monster') return openStatBlock('hb-' + x.id);
        return x && lookHb(x);
      }
      case 'hb-book':
        if (!D.spells) Store.loadData('spells').catch(() => {});
        HB.view = 'book';
        break;
      case 'hb-lib':
        HB.view = 'lib';
        LIB.camps = null; // campaigns may have changed since last time
        break;
      case 'hb-camp': {
        if (!f) return;
        const v = b.dataset.v;
        if (v === '*') delete f.camps;
        else if (!Array.isArray(f.camps)) f.camps = [v];
        else if (f.camps.includes(v)) {
          if (f.camps.length === 1) return toast('Pick at least one campaign, or Every campaign.', 'warn');
          f.camps = f.camps.filter((c) => c !== v);
        } else f.camps = f.camps.concat([v]);
        break;
      }
      case 'lib-read': {
        const e = S.lib.get(b.dataset.id);
        if (!e) return;
        const doc = Object.assign({}, e.doc, { kind: e.kind });
        const lines = fxLines(doc);
        openText(e.name || 'Homebrew', [libSummary(e), doc.desc || '', lines.length ? 'In Tavern Table:\n• ' + lines.join('\n• ') : '', `Shared by ${e.byName || Store.accountName(e.by) || 'someone'}${e.set ? ' · ' + e.set : ''}`].filter(Boolean).join('\n\n'));
        return;
      }
      case 'lib-add':
        if (S.readOnly) return;
        return libAdd([b.dataset.id]);
      case 'lib-add-set': {
        const st = LIB.sets[Number(b.dataset.i)];
        if (!st || S.readOnly) return;
        return libAdd(st.list.map((e) => e.id));
      }
      case 'lib-off':
      case 'lib-off-set': {
        const st = a === 'lib-off-set' ? LIB.sets[Number(b.dataset.i)] : null;
        const ids = st ? st.list.map((e) => e.id) : [b.dataset.id];
        const entries = ids.map((id) => S.lib.get(id)).filter((e) => e && (e.by === S.me.pk || libAdmin()));
        if (!entries.length) return;
        const own = entries.every((e) => e.by === S.me.pk);
        const what = entries.length === 1 ? `“${entries[0].name}”` : plural(entries.length, 'entry', 'entries');
        return confirmSheet(own ? `Take ${what} off the library?` : `Remove ${what} from the library?`, `${own ? 'Nobody new can add it.' : 'It’s no longer listed for anyone.'} Copies people already added to their campaigns stay with them${own ? ', and your own entries in Homebrew don’t change' : ''}.`, own ? 'Take it off' : 'Remove', () => {
          Store.Act.libUnshare(entries.map((e) => e.id));
          renderPanel('homebrew', true);
        });
      }
      case 'lib-share': {
        const x = S.hb.get(b.dataset.id);
        if (!x || S.readOnly) return;
        if (x.by !== S.me.pk || !Store.libShareable(x)) return toast('Only your own homebrew can be shared, never official book content.', 'warn');
        return libShareSheet([x.id], `“${x.name || 'Untitled'}”`);
      }
      case 'lib-share-set': {
        const g = libMine()[Number(b.dataset.i)];
        if (!g || S.readOnly) return;
        const ids = g.list.filter((x) => !S.lib.has(x.id)).map((x) => x.id);
        if (!ids.length) return;
        return libShareSheet(ids, `${plural(ids.length, 'entry', 'entries')}${g.title ? ' from ' + g.title : ''}`);
      }
      case 'bk-origin':
        BOOK.origin = b.dataset.v === 'official' ? 'official' : 'homebrew';
        break;
      case 'bk-where':
        BOOK.where = b.dataset.v === 'all' ? 'all' : 'here';
        break;
      case 'bk-copy': {
        const box = $('#bk-prompt');
        const text = Core.bookPrompt({ book: BOOK.title, origin: BOOK.origin });
        const fallback = () => {
          if (box) {
            box.focus();
            box.select();
          }
          toast('Select the prompt in the box and copy it.', 'warn');
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Prompt copied. Paste it into any AI chat with your book.'), fallback);
        else fallback();
        return;
      }
      case 'bk-sample': {
        const sample = Core.bookSample();
        saveFile('tavern-table-book-sample.json', JSON.stringify(sample, null, 2));
        return;
      }
      case 'bk-read': {
        const box = $('#bk-text');
        const text = box ? box.value : BOOK.text;
        if (!String(text || '').trim()) return toast('Paste the AI’s answer into the box first.', 'warn');
        if (bookRead(text)) BOOK.text = '';
        else BOOK.text = text;
        break;
      }
      case 'bk-file':
        pickFile('.json,.txt,.md,application/json,text/plain,text/markdown').then((file) => file && file.text()).then((txt) => {
          if (!txt) return;
          bookRead(txt);
          renderPanel('homebrew', true);
        }).catch(() => toast('That file couldn’t be read.', 'warn'));
        return;
      case 'bk-tog':
        [BOOK.off, BOOK.rep].forEach((x) => (x.has(b.dataset.k) ? x.delete(b.dataset.k) : x.add(b.dataset.k)));
        break;
      case 'bk-rep': {
        const list = bookRows().filter((r) => r.mayReplace);
        const all = list.every((r) => r.rep);
        list.forEach((r) => (all ? BOOK.rep.delete(r.key) : BOOK.rep.add(r.key)));
        break;
      }
      case 'bk-look': {
        const r = bookRows().find((x) => x.key === b.dataset.k);
        return r && lookHb(r.doc);
      }
      case 'bk-ask': {
        const text = 'These entries are missing parts. Send them again as complete entries in the same file format, with everything they refer to:\n' + bookRows().filter((r) => r.gaps.length).map((r) => `- ${kindName(r.kind)} “${r.doc.name}”: ${r.gaps.join(' ')}`).join('\n');
        const done = () => toast('Copied. Paste it into the AI chat, then add its answer here.');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => openText('What to ask for', text));
        else openText('What to ask for', text);
        return;
      }
      case 'bk-all':
        if (b.dataset.v === '1') BOOK.off.clear();
        else bookRows().forEach((r) => BOOK.off.add(r.key));
        break;
      case 'bk-clear':
        Object.assign(BOOK, { text: '', raws: [], ids: {}, off: new Set(), rep: new Set(), skipped: {}, cut: false });
        break;
      case 'bk-save':
        if (S.readOnly) return;
        bookSave();
        break;
      case 'hb-new':
        HB.view = 'edit';
        HB.id = null;
        HB.draft = hbDefault(HB.kind);
        break;
      case 'hb-edit': {
        const doc = S.hb.get(b.dataset.id);
        if (!doc) return;
        if (!canEditHb(doc)) return toast('Only the DM or the person who made it can change this.', 'warn');
        HB.view = 'edit';
        HB.id = doc.id;
        HB.draft = Object.assign(hbDefault(doc.kind || 'feat'), Store.clone(doc));
        delete HB.draft.id;
        break;
      }
      case 'hb-back':
        HB.view = 'list';
        HB.draft = null;
        break;
      case 'hb-frame-sub': {
        if (!f) return;
        const have = new Set((f.features || []).map((x) => Number(x.lvl)));
        subclassLevels(f.cls).filter((n) => !have.has(n)).forEach((n) => f.features.push({ lvl: String(n), name: '', desc: '', effects: [] }));
        f.features.sort((x, y) => Number(x.lvl) - Number(y.lvl));
        break;
      }
      case 'hb-frame-class': {
        const fw = CLASS_FRAMEWORKS[b.dataset.k];
        if (!f || !fw) return;
        ['hd', 'saves', 'armor', 'weapons', 'skillsChoose', 'cast', 'castAb', 'cantrips', 'subLevel', 'subLevels'].forEach((k) => fw[k] !== undefined && (f[k] = Store.clone(fw[k])));
        const have = new Set((f.features || []).map((x) => Number(x.lvl) + '|' + x.name));
        fw.rows.forEach(([lvl, name, effects]) => {
          if (!have.has(lvl + '|' + name)) f.features.push({ lvl: String(lvl), name, desc: '', effects: Store.clone(effects || []) });
        });
        f.features.sort((x, y) => Number(x.lvl) - Number(y.lvl));
        toast('Framework filled in. Rename the features and describe them in your own words.');
        break;
      }
      case 'hb-new-sub': {
        if (!HB.id) return;
        const clsId = 'hb-' + HB.id;
        const go = () => {
          HB.kind = 'subclass';
          HB.id = null;
          HB.draft = hbDefault('subclass');
          HB.draft.cls = clsId;
          subclassLevels(clsId).forEach((n) => HB.draft.features.push({ lvl: String(n), name: '', desc: '', effects: [] }));
          renderPanel('homebrew', true);
          panels.homebrew.el.scrollTop = 0;
        };
        // don't throw away changes to the class that haven't been saved yet
        const saved = S.hb.get(HB.id);
        const base = saved ? Object.assign(hbDefault(saved.kind || 'class'), Store.clone(saved)) : null;
        if (base) delete base.id;
        if (f && base && JSON.stringify(base) !== JSON.stringify(f)) return confirmSheet('Leave this class without saving?', 'You changed this class but haven’t saved it. If you start a subclass now, those changes are lost. Save the class first to keep them.', 'Leave without saving', go);
        return go();
      }
      case 'hb-pic':
        return Table.readyPicture({ group: HB.draft ? Pics.shelfOf(HB.draft.img || Pics.forName(HB.draft.name) || '') || Pics.groupFor(HB.draft.type) : 'monsters' }, (id) => {
          if (!HB.draft) return;
          HB.draft.img = id;
          renderPanel('homebrew', true);
        });
      case 'hb-tog':
        if (f && path === 'img') f.img = '';
        else if (f) setPath(f, path, !getPath(f, path));
        break;
      case 'hb-chip': {
        if (!f) return;
        const cur = (Array.isArray(getPath(f, path)) ? getPath(f, path) : []).slice();
        const i = cur.indexOf(b.dataset.v);
        if (i >= 0) cur.splice(i, 1);
        else cur.push(b.dataset.v);
        setPath(f, path, cur);
        break;
      }
      case 'hb-fx-add': {
        const t = ($('#' + pid(path) + '-type') || {}).value;
        const list = f && getPath(f, path);
        if (!Array.isArray(list) || !FX_DEFAULT[t]) return;
        if (list.length >= 20) return toast('That’s the most effects one entry can have.', 'warn');
        list.push(Object.assign({ t }, Store.clone(FX_DEFAULT[t])));
        break;
      }
      case 'hb-row-add': {
        const list = f && getPath(f, path);
        const key = String(path).split('.').pop();
        if (!Array.isArray(list) || !ROW_DEFAULT[key]) return;
        if (list.length >= 40) return toast('That list is full.', 'warn');
        list.push(ROW_DEFAULT[key]());
        break;
      }
      case 'hb-del': {
        const list = f && getPath(f, path);
        if (Array.isArray(list)) list.splice(Number(b.dataset.i), 1);
        break;
      }
      case 'hb-save': {
        if (!f) return;
        const name = String(f.name || '').trim().slice(0, 60);
        if (!name) {
          toast('Give it a name first.', 'warn');
          const n = $('#hb-name');
          if (n) n.focus();
          return;
        }
        const existing = HB.id && S.hb.get(HB.id);
        if (existing && !canEditHb(existing)) return toast('Only the DM or the person who made it can change this.', 'warn');
        const doc = Object.assign(Store.clone(f), { name, desc: String(f.desc || '').slice(0, 12000), by: existing ? existing.by : S.me.pk, byName: existing ? existing.byName || Store.accountName(existing.by) : S.me.nick || '' });
        if (sizeOk(trimHb(doc))) {
          Store.Act.saveHomebrew(HB.id, doc);
          toast(`Saved “${name}”.`);
          HB.view = 'list';
          HB.draft = null;
        }
        break;
      }
      case 'hb-remove': {
        const doc = S.hb.get(HB.id);
        if (!doc) return;
        return confirmSheet(`Delete “${doc.name}”?`, 'It’s removed for everyone in this campaign. Heroes who used it lose its effects. This can’t be undone.', 'Delete', () => {
          Store.Act.deleteHomebrew(doc.id);
          HB.view = 'list';
          HB.draft = null;
          renderPanel('homebrew', true);
        });
      }
      default:
        return;
    }
    const keep = panels.homebrew.el.scrollTop;
    renderPanel('homebrew', true);
    panels.homebrew.el.scrollTop = ['hb-kind', 'hb-new', 'hb-edit', 'hb-back', 'hb-save', 'hb-book', 'bk-save'].includes(a) ? 0 : keep;
  }
  function sizeOk(doc) {
    if (JSON.stringify(doc).length < 250000) return true;
    toast('That’s too much text for one entry. Shorten the descriptions a little.', 'warn');
    return false;
  }
  // typing updates the draft only; summaries and dependent fields refresh when a field is left (change)
  function hbInput(t) {
    if (t.id === 'lib-q') {
      LIB.q = t.value.slice(0, 80);
      panels.homebrew.typing = false;
      const keep = panels.homebrew.el.scrollTop;
      renderPanel('homebrew', true);
      panels.homebrew.el.scrollTop = keep;
      return;
    }
    if (t.id === 'lib-camp') {
      LIB.camp = t.value;
      return renderPanel('homebrew', true);
    }
    if (t.id === 'bk-title') BOOK.title = t.value.slice(0, 80);
    if (t.id === 'bk-text') BOOK.text = t.value;
    if (t.id === 'hb-spq') {
      HB.spq = t.value;
      panels.homebrew.typing = false;
      const keep = panels.homebrew.el.scrollTop;
      renderPanel('homebrew', true);
      panels.homebrew.el.scrollTop = keep;
      return;
    }
    if (HB.draft && t.dataset.path) setPath(HB.draft, t.dataset.path, t.value);
  }
  function hbChange(t) {
    if (t.id === 'hb-img-file' && t.files && t.files[0] && HB.draft) {
      return makePortrait(t.files[0]).then((url) => {
        HB.draft.img = url;
        renderPanel('homebrew', true);
      }).catch((er) => toast(er.message || 'That picture couldn’t be used.', 'warn'));
    }
    hbInput(t);
    if (t.dataset.path || t.id === 'bk-title') {
      panels.homebrew.typing = false;
      const keep = panels.homebrew.el.scrollTop;
      renderPanel('homebrew', true);
      panels.homebrew.el.scrollTop = keep;
    }
  }

  /* ================================================== PEOPLE */
  // Campaigns: list, open, rename the current one, start a new one
  function openCampaigns() {
    const st = { list: null, err: '', newName: '', rename: Store.campaignName(), busy: false };
    const load = (draw) => Store.campaigns().then((l) => {
      st.list = l;
      st.rename = Store.campaignName();
      if (draw) draw();
    });
    const where = S.server ? 'on this table’s server, so everyone can open them' : S.mode === 'remote' && !S.p2p ? 'with this shared page, so everyone can open them' : 'on this device';
    Sheet.open({
      title: 'Campaigns',
      render() {
        if (!st.list) return html`<p class="hint">Loading campaigns…</p>`;
        return html`<p class="hint">Campaigns are saved ${where}. Switching reloads the page.${S.p2p && S.p2p.role === 'host' ? ' While you host online, each campaign has its own invite link.' : ''}</p>
          <div class="list">${st.list.map((c) => html`<div class="row"><span class="main"><span class="title" style="display:block">${c.name}</span></span>
            ${c.id === S.camp ? html`<span class="badge brass">Open now</span>` : html`<button type="button" class="btn btn-sm" data-act="open" data-id="${c.id}">Open</button>`}</div>`)}</div>
          ${S.canWrite && !S.readOnly ? html`<div class="card"><label class="field"><span>Rename this campaign</span><input type="text" id="campRename" value="${st.rename}" maxlength="60" autocomplete="off"></label>
            <div class="btn-row end"><button type="button" class="btn btn-sm" data-act="rename">${icon('check')} Rename</button></div></div>
          <div class="card"><label class="field"><span>Start a new campaign</span><input type="text" id="campNew" value="${st.newName}" maxlength="60" placeholder="Campaign name" autocomplete="off"></label>
            <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="create" ${st.busy ? 'disabled' : ''}>${icon('plus')} Create and open</button></div></div>` : ''}
          ${st.err ? html`<p class="err">${st.err}</p>` : ''}`;
      },
      act(a, b, e, draw) {
        if (a === 'open') return Store.switchCampaign(b.dataset.id);
        if (a === 'rename') {
          const v = String(($('#campRename') || {}).value || '').trim();
          if (!v) return;
          Store.renameCampaign(S.camp, v).then(() => load(draw)).then(() => toast('Campaign renamed.')).catch(() => {
            st.err = 'Renaming didn’t work. Check your connection.';
            draw();
          });
          return;
        }
        if (a === 'create') {
          const v = String(($('#campNew') || {}).value || '').trim();
          if (!v) {
            toast('Give the campaign a name first.', 'warn');
            return;
          }
          st.busy = true;
          draw();
          Store.createCampaign(v).then((id) => id && Store.switchCampaign(id)).catch(() => {
            st.busy = false;
            st.err = 'The campaign couldn’t be created. Check your connection.';
            draw();
          });
        }
      },
      input(t) {
        if (t.id === 'campNew') st.newName = t.value;
        if (t.id === 'campRename') st.rename = t.value;
      },
    });
    load(Sheet.cur && Sheet.cur.draw);
  }
  // Play online card: host from this browser, or show the link; guests see where they are
  function onlineCard() {
    const p = S.p2p;
    if (p && p.role === 'host') {
      const msg = { online: 'Your table is online. Anyone with the link can join while this tab stays open.', starting: 'Connecting to the online lobby…', reconnecting: 'Lost the online lobby for a moment, reconnecting…', taken: 'Another tab or device is already hosting this table. Close it, then reload this page.', offline: 'Couldn’t reach the online lobby. Check your internet connection; it retries by itself.', unsupported: 'This browser can’t host online games. Try a current Chrome, Firefox, Edge or Safari.' }[p.status] || '';
      return html`<div class="card"><div class="card-title"><h3>Play online</h3><span class="badge ${p.status === 'online' ? 'green' : ''}">${p.status === 'online' ? 'Online' : 'Not yet online'}</span></div>
        <p class="prose">${msg}</p>
        <input type="text" readonly value="${Store.inviteLink()}" aria-label="Invite link" onfocus="this.select()">
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="copy-invite">${icon('copy')} Copy invite link</button><button type="button" class="btn btn-ghost" data-act="host-stop">Stop hosting</button></div>
        <p class="hint">Your browser is the table: everything is saved on this device. Keep this tab open while you play (on a phone, keep the screen on). The link stays the same every session.</p></div>`;
    }
    if (p && p.role === 'guest') {
      const trouble = p.trouble === 'peer-unavailable' ? 'The DM’s table isn’t open right now. This page connects by itself as soon as it is.' : S.offline ? 'Connecting to the DM’s table…' : 'You’re playing at the DM’s table. Everything you do is saved there.';
      return html`<div class="card"><div class="card-title"><h3>Online table</h3><span class="badge ${S.offline ? '' : 'green'}">${S.offline ? 'Waiting' : 'Connected'}</span></div>
        <p class="prose">${trouble}</p><p class="hint">Keep this link to come back later. The game runs while the DM’s tab is open.</p>
        <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="leave-online">Leave and play solo</button></div></div>`;
    }
    if (S.mode === 'local' && !inClaude()) {
      return html`<div class="card"><div class="card-title"><h3>Play online</h3></div>
        <p class="prose">Turn this table into an online game: you get a link to send to friends, and they join from any phone or computer. No accounts.</p>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="host-start">${icon('users')} Host this table online</button></div>
        <p class="hint">Your browser becomes the table, so keep this tab open while you play. Your heroes, maps and homebrew come along.</p></div>`;
    }
    return '';
  }
  function openPeople() {
    Sheet.open({
      title: 'People and settings',
      wide: true,
      live: ['peers', 'me', 'chars', 'game', 'accounts', 'app', 'kept'],
      render() {
        const mine = myChars();
        const seen = new Set();
        const people = [];
        S.peers.forEach((p) => {
          const k = (p.presence && p.presence.pk) || p.peer;
          if (seen.has(k) || p.kind !== 'viewer') return;
          seen.add(k);
          people.push(p);
        });
        const me = (S.me.acct && S.accounts.get(S.me.acct)) || (S.accountsMode ? { name: S.me.nick } : null);
        return html`${App.card()}<div class="card"><div class="card-title"><h3>Account</h3>${me ? html`<button type="button" class="btn btn-sm" data-act="signout">Sign out</button>` : html`<button type="button" class="btn btn-sm btn-primary" data-act="account">Sign in or create</button>`}</div>
          <p class="prose" style="margin:0">${me ? html`Signed in as <b>${me.name}</b>. Your settings and heroes follow you to any device.${S.accountsMode ? ' Your name and color here are what others see; you sign in with the name you registered.' : ''}` : 'Not signed in: settings stay on this device only.'}</p>
          ${S.accountsMode ? (S.me.isOwner ? accountsAdminHtml() : '') : S.dm && S.accounts.size ? html`<details class="fold"><summary>Accounts at this table <span class="small muted">${S.accounts.size}</span></summary><div class="fold-in"><div class="list">${[...S.accounts.entries()].map(([id, a]) => html`<div class="row"><span class="main"><span class="title" style="display:block">${a.name}</span><span class="sub" style="display:block">${plural([...S.chars.values()].filter((c) => c.owner === id).length, 'hero')}${a.dm ? ' · DM' : ''}</span></span>
            <input type="password" id="rp-${id}" inputmode="numeric" maxlength="6" placeholder="New PIN" aria-label="New PIN for ${a.name}" style="width:110px"><button type="button" class="btn btn-sm" data-act="reset-pin" data-id="${id}">Reset PIN</button></div>`)}</div></div></details>` : ''}</div>
          ${(S.accountsMode ? S.me.isOwner : S.dm || S.mode === 'local' || (S.p2p && S.p2p.role === 'host')) ? html`<div class="card"><div class="card-title"><h3>Backup</h3></div>
            <p class="hint">One file with the whole table: accounts, heroes, inventories, homebrew, campaigns, maps, tokens, fog and the dice log. Restore it here or on another device.</p>
            <div class="btn-row"><button type="button" class="btn btn-sm" data-act="backup">Download backup</button><button type="button" class="btn btn-sm" data-act="restore">Restore backup</button></div></div>` : ''}
          <div class="card"><div class="card-title"><h3>Campaign</h3>${S.p2p && S.p2p.role === 'guest' ? '' : html`<button type="button" class="btn btn-sm" data-act="campaigns">${icon('book')} Switch or start another</button>`}</div>
          <p class="prose" style="margin:0"><b>${Store.campaignName()}</b>. Each campaign has its own maps, heroes, encounters, dice log and homebrew.</p>${S.dm || Dates.list().length ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="dates">${icon('calendar')} Next game</button></div>` : ''}</div>
          <div class="card"><div class="card-title"><h3>You</h3>${S.me.isOwner ? html`<span class="badge brass">Table owner</span>` : ''}</div>
          <label class="field"><span>Your name at the table</span><input type="text" id="pNick" value="${S.me.nick}" maxlength="40" placeholder="What friends call you" autocomplete="off"></label>
          <div class="field"><span>Your color</span><div class="swatches">${Store.PALETTE.map((col) => html`<button type="button" class="swatch" style="--c:${col}" data-act="pcol" data-c="${col}" aria-pressed="${S.me.color === col}" aria-label="Color ${col}"></button>`)}</div></div>
          ${S.accountsMode ? html`<div class="field"><span>Role</span><p class="prose" style="margin:0">${S.dm ? 'Dungeon Master' : 'Player'} <span class="small muted">· the table owner decides who is a DM</span></p></div>` : html`<div class="field"><span>Role on this device</span><div class="seg"><button type="button" data-act="role" data-r="player" aria-pressed="${!S.dm}">Player</button><button type="button" data-act="role" data-r="dm" aria-pressed="${S.dm}">Dungeon Master</button></div></div>`}
          ${mine.length ? html`<label class="field"><span>Playing as</span><select id="pChar"><option value="">Nobody yet</option>${mine.map((c) => html`<option value="${c.id}" ${S.myChar === c.id ? 'selected' : ''}>${c.name}</option>`)}</select></label>` : ''}
          <button type="button" class="chip" data-act="names" aria-pressed="${!!showNames}">${showNames ? 'Token names always shown' : 'Token names on hover'}</button></div>
          <div class="card"><div class="card-title"><h3>This device</h3></div><div class="field"><span>Look</span><div class="seg">${[['dark', 'Dark'], ['light', 'Light'], ['auto', 'As my device']].map(([k, l]) => html`<button type="button" data-act="theme" data-v="${k}" aria-pressed="${theme() === k}">${l}</button>`)}</div></div>
            <div class="btn-row"><button type="button" class="btn btn-sm" data-act="chatset">${icon('gear')} Chat, dice and sound</button><button type="button" class="btn btn-sm" data-act="keys">Keyboard shortcuts</button>${inClaude() ? '' : html`<button type="button" class="btn btn-sm" data-act="watch">Open a screen that only watches</button>`}</div>
            <p class="hint">The watching screen shows the map as players see it, with no buttons: for a TV at the table or a stream.</p></div>
          <div class="card"><div class="card-title"><h3>At the table now</h3><span class="small muted">${people.length}</span></div>
            ${people.length ? html`<div class="list">${people.map((p) => {
              const pr = p.presence || {};
              const ch = pr.ch && S.chars.get(pr.ch);
              return html`<div class="row"><span class="disc sm" style="--c:${safeColor(pr.col) || '#888'}">${initials(pr.nm || '?')}</span><span class="main"><span class="title" style="display:block">${pr.nm || (p.isMe ? 'You' : 'Someone')}${p.isMe ? ' (you)' : ''}</span><span class="sub" style="display:block">${pr.dm ? 'DM' : 'Player'}${ch ? ' · ' + ch.name : ''}${pr.w === 1 ? '' : p.isMe && S.relay ? ' · limited access' : ''}${p.guest ? ' · guest' : ''}</span></span></div>`;
            })}</div>` : html`<p class="hint">${S.mode === 'local' ? 'Solo mode: this table is only on this device. Use Play online below to bring friends in.' : 'Only you for now.'}</p>`}</div>
          ${onlineCard()}
          ${S.p2p || S.mode === 'local' ? '' : S.server ? html`<div class="card"><div class="card-title"><h3>Invite friends</h3></div>
            <p class="prose">${S.accountsMode ? 'Send friends this address. Each friend creates their own account with a name and password; players move their own heroes and tokens, and the table owner decides who is a DM.' : 'Send friends this address and the table password. Everyone who has both can move tokens, roll and edit heroes.'}</p>
            <input type="text" readonly value="${location.origin + location.pathname}" aria-label="Table address" onfocus="this.select()">
            <p class="hint">${S.accountsMode ? 'Anyone who can open this address can create an account, so only share it with your group.' : S.me.isOwner ? 'This computer is running the table. Keep the server window open while you play; closing it ends the game for everyone (nothing is lost, just start it again).' : 'The table runs on the DM’s computer. If it stops, your screen says Reconnecting… until it is back.'}</p></div>` : html`<div class="card"><div class="card-title"><h3>Invite friends</h3></div>
            <p class="prose">Share this page from its share menu with each friend’s email and give them edit access (Editor), so they can move tokens and roll. Keep the public link off, since edit access for invited friends only holds while the page isn’t shared by link. Each friend signs in with their own Claude account.</p>
            <p class="hint">Friends with view-only access can still watch the table live. While your page is open, their own moves and rolls are passed through it when possible.</p></div>`}
          ${S.dm ? html`<div class="card"><div class="card-title"><h3>DM tools</h3></div><div class="chips"><button type="button" class="chip" data-act="opt-draw" aria-pressed="${!(S.game.opts && S.game.opts.draw === 0)}">Players may draw and add pictures</button><button type="button" class="chip" data-act="opt-ac" aria-pressed="${!!(S.game.opts && S.game.opts.acBadge)}">Show me AC on tokens</button><button type="button" class="chip" data-act="opt-pics" aria-pressed="${Pics.on()}">Tokens get a picture from their name</button><button type="button" class="chip" data-act="opt-pause" aria-pressed="${!!S.game.pause}">Players can’t move now</button></div><div class="btn-row"><button type="button" class="btn btn-sm" data-act="scenes">${icon('map')} Scenes and maps</button><button type="button" class="btn btn-danger btn-sm" data-act="clear-log">Clear dice log</button></div></div>` : ''}
          <div class="card"><div class="card-title"><h3>About the rules</h3></div><p class="hint">This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at <a href="https://dnd.wizards.com/resources/systems-reference-document" target="_blank" rel="noopener">dnd.wizards.com</a>. The SRD 5.1 is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noopener">Creative Commons Attribution 4.0 International License</a>. Encounter difficulty uses the XP thresholds and multipliers from the 5e encounter-building rules.</p>
            <p class="hint">The ready-made creature pictures are icons by Lorc, Delapouite and other artists from <a href="https://game-icons.net" target="_blank" rel="noopener">game-icons.net</a>, used and recolored under the <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">Creative Commons Attribution 3.0 license</a>. The things for the map were drawn for this app.</p></div>`;
      },
      act(a, b) {
        if (App.act(a)) return;
        if (a === 'pcol') return Store.setColor(b.dataset.c);
        if (a === 'role') {
          Store.setRole(b.dataset.r === 'dm');
          renderTabs();
          if (!S.dm && (tab === 'encounter' || sideTab === 'encounter')) show('heroes');
          return;
        }
        if (a === 'names') {
          showNames = !showNames;
          Store.LS.set('tt.names', showNames);
          document.getElementById('board').classList.toggle('show-names', showNames);
          return Sheet.cur && Sheet.cur.draw();
        }
        if (a === 'theme') {
          theme(b.dataset.v);
          return Sheet.cur && Sheet.cur.draw();
        }
        if (a === 'chatset') return Chat.settingsSheet();
        if (a === 'keys') return Layers.keysSheet();
        if (a === 'watch') {
          const u = new URL(location.href);
          u.searchParams.set('watch', '1');
          if (!window.open(u.toString(), 'tt-watch', 'width=1280,height=760')) toast('Your browser blocked the new window. Allow pop-ups for this site and try again.', 'warn');
          return;
        }
        if (a === 'opt-draw') return Store.Act.setGame({ opts: Object.assign({}, S.game.opts, { draw: S.game.opts && S.game.opts.draw === 0 ? 1 : 0 }) });
        if (a === 'opt-ac') return Store.Act.setGame({ opts: Object.assign({}, S.game.opts, { acBadge: S.game.opts && S.game.opts.acBadge ? 0 : 1 }) });
        if (a === 'opt-pics') {
          Store.Act.setGame({ opts: Object.assign({}, S.game.opts, { pics: Pics.on() ? 0 : 1 }) });
          return schedule('encounter', 'combat', 'log');
        }
        if (a === 'opt-pause') return Store.Act.setGame({ pause: S.game.pause ? 0 : 1 });
        if (a === 'scenes') return Scenes.open();
        if (a === 'campaigns') return openCampaigns();
        if (a === 'dates') return Dates.open();
        if (a === 'account') return openAccount();
        if (a === 'signout') return Promise.resolve(Store.signOut()).then(() => location.reload());
        if (a === 'reset-pw') {
          const inp = document.getElementById('rp-' + b.dataset.id);
          return Store.adminResetPassword(b.dataset.id, inp && inp.value).then(() => {
            if (inp) inp.value = '';
            toast('Password reset. Tell them the new one.');
          }).catch((er) => toast(er.message, 'warn'));
        }
        if (a === 'set-dm') return Store.adminSetDm(b.dataset.id, b.dataset.dm === '1').then(() => toast(b.dataset.dm === '1' ? 'They’re a DM now.' : 'They’re a player now.')).catch((er) => toast(er.message, 'warn'));
        if (a === 'reset-pin') {
          const inp = document.getElementById('rp-' + b.dataset.id);
          return Store.resetPin(b.dataset.id, inp && inp.value).then(() => toast('PIN reset. Tell them the new one.')).catch((er) => toast(er.message, 'warn'));
        }
        if (a === 'backup') {
          toast('Gathering the whole table…');
          return Store.backupFile().then((file) => saveFile(`tavern-table-backup-${stamp()}.json`, file)).catch((er) => toast(er.message || 'The backup didn’t work.', 'warn'));
        }
        if (a === 'restore') {
          return pickFile('.json,application/json').then((f) => f && f.text()).then((txt) => {
            if (!txt) return;
            return confirmSheet('Restore this backup?', 'Everything in the file is written back into this table. Things that exist here but not in the file stay. The page reloads afterwards.', 'Restore', () => {
              let bk;
              try {
                bk = JSON.parse(txt);
              } catch (er) {
                return toast('That file isn’t a Tavern Table backup.', 'warn');
              }
              Store.restore(bk).then(() => location.reload()).catch((er) => toast(er.message || 'Restoring didn’t work.', 'warn'));
            }, false);
          });
        }
        if (a === 'host-start') return Store.startHosting();
        if (a === 'host-stop') return confirmSheet('Stop playing online?', 'Friends are disconnected and the table goes back to this device only. Nothing is deleted, and you can host again later with the same link.', 'Stop hosting', () => Store.stopHosting(), false);
        if (a === 'leave-online') return Store.leaveOnline();
        if (a === 'copy-invite') {
          const link = Store.inviteLink();
          const done = () => toast('Link copied. Send it to your friends.');
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, () => toast('Copy the link from the box above.', 'warn'));
          else toast('Copy the link from the box above.', 'warn');
          return;
        }
        if (a === 'clear-log') return confirmSheet('Clear the dice log?', 'All rolls and messages disappear for everyone.', 'Clear log', () => Store.Act.clearLog());
      },
      change(t) {
        if (t.id === 'pNick') Store.setNick(String(t.value).trim().slice(0, 40));
        if (t.id === 'pChar') Store.setMyChar(t.value || null);
      },
    });
  }
  let showNames = Store.LS.get('tt.names', false);
  // dark, light, or whatever the device uses
  const darkMq = window.matchMedia('(prefers-color-scheme: light)');
  function theme(v) {
    if (v) Store.LS.set('tt.theme', v);
    const t = v || Store.LS.get('tt.theme', 'dark');
    document.documentElement.classList.toggle('light', t === 'light' || (t === 'auto' && darkMq.matches));
    // the bar around an installed app gets the color of our own top bar
    const bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue('--felt-deep').trim() || bar.content;
    return t;
  }
  if (darkMq.addEventListener) darkMq.addEventListener('change', () => theme());
  theme();
  // accounts mode: the table owner's list of accounts (passwords and DM rights live on the server)
  function accountsAdminHtml() {
    if (!S.accounts.size) return '';
    const list = [...S.accounts.entries()].sort((a, b) => String(a[1].name).localeCompare(String(b[1].name)));
    return html`<details class="fold"><summary>Accounts at this table <span class="small muted">${S.accounts.size}</span></summary><div class="fold-in"><div class="list">${list.map(([id, a]) => html`<div class="row" style="flex-wrap:wrap"><span class="main"><span class="title" style="display:block">${a.name}${id === S.me.acct ? ' (you)' : ''}</span><span class="sub" style="display:block">${plural([...S.chars.values()].filter((c) => c.owner === id).length, 'hero')}${a.dm ? ' · DM' : ''}</span></span>
      <button type="button" class="btn btn-sm" data-act="set-dm" data-id="${id}" data-dm="${a.dm ? '0' : '1'}">${a.dm ? 'Make player' : 'Make DM'}</button>
      <input type="password" id="rp-${id}" minlength="8" maxlength="200" autocomplete="new-password" placeholder="New password" aria-label="New password for ${a.name}" style="width:140px"><button type="button" class="btn btn-sm" data-act="reset-pw" data-id="${id}">Reset password</button></div>`)}</div></div></details>`;
  }

  function openAccount() {
    const st = { err: '', busy: false, pick: '', name: null };
    Sheet.open({
      title: 'Welcome to the table',
      render() {
        const list = [...S.accounts.entries()].sort((a, b) => String(a[1].name).localeCompare(String(b[1].name)));
        return html`${list.length ? html`<div class="card"><div class="card-title"><h3>Sign in</h3></div>
            <label class="field"><span>Your name</span><select id="acPick">${list.map(([id, a]) => html`<option value="${id}" ${st.pick === id ? 'selected' : ''}>${a.name}</option>`)}</select></label>
            <label class="field"><span>PIN</span><input type="password" id="acPin" inputmode="numeric" maxlength="6" autocomplete="current-password"></label>
            <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="signin">Sign in</button></div></div>` : ''}
          <div class="card"><div class="card-title"><h3>${list.length ? 'New here? Make an account' : 'Make your account'}</h3></div>
            <label class="field"><span>Name</span><input type="text" id="acName" maxlength="40" value="${st.name != null ? st.name : S.me.nick || ''}" autocomplete="off"></label>
            <div class="grid2"><label class="field"><span>PIN (4–6 digits)</span><input type="password" id="acNew" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
            <label class="field"><span>PIN again</span><input type="password" id="acNew2" inputmode="numeric" maxlength="6" autocomplete="new-password"></label></div>
            <div class="btn-row end"><button type="button" class="btn ${list.length ? '' : 'btn-primary'}" data-act="create" ${st.busy ? 'disabled' : ''}>Create account</button></div>
            <p class="hint">Your account keeps your name, color, role, heroes and the hero you play, on any device that opens this table. ${S.me.acct ? '' : 'Heroes already on this device move into the first account made here.'}</p></div>
          ${st.err ? html`<p class="err">${st.err}</p>` : ''}`;
      },
      act(a, b, e, draw) {
        if (a === 'signin') {
          const id = $('#acPick').value;
          st.pick = id;
          if (Store.signIn(id, $('#acPin').value)) return location.reload();
          st.err = 'That PIN doesn’t match. Ask the DM to reset it if you forgot it.';
          return draw();
        }
        if (a === 'create') {
          const pin = $('#acNew').value;
          st.name = $('#acName').value; // keep what they typed when the form redraws with a message
          if (pin !== $('#acNew2').value) {
            st.err = 'The two PINs aren’t the same.';
            return draw();
          }
          const name = $('#acName').value; // read before the form redraws
          st.busy = true;
          draw();
          Store.createAccount(name, pin).then(() => location.reload()).catch((er) => {
            st.busy = false;
            st.err = er.message;
            draw();
          });
        }
      },
    });
  }
  function askName() {
    if (S.me.nick) return;
    Sheet.open({
      title: 'Welcome to the table',
      render: () => html`<p class="prose">Pick the name your friends will see next to your rolls and on the map.</p>
        <form data-form="nick" class="expr-row"><input type="text" id="nickFirst" maxlength="40" placeholder="Your name" autocomplete="off" value="${S.me.profileName || ''}"><button type="submit" class="btn btn-primary">Join</button></form>`,
      submit(form) {
        const v = String(form.querySelector('#nickFirst').value || '').trim().slice(0, 40);
        if (!v) return;
        Store.setNick(v);
        Sheet.close(true);
      },
    });
    setTimeout(() => {
      const i = $('#nickFirst');
      if (i) i.focus();
    }, 50);
  }

  /* ================================================== wiring */
  // one panel in a window of its own (the same table, a second window)
  const POP = (/[?&]panel=([a-z]+)/.exec(location.search) || [])[1] || '';
  function popOut(id) {
    const u = new URL(location.href);
    u.searchParams.set('panel', id);
    if (!window.open(u.toString(), 'tt-' + id, 'width=480,height=860')) toast('Your browser blocked the new window. Allow pop-ups for this site and try again.', 'warn');
  }
  function init(hot) {
    if (TABS.some((t) => t.id === POP && t.id !== 'table')) {
      tab = sideTab = POP;
      document.getElementById('app').classList.add('pop');
    }
    if (Store.WATCH) document.getElementById('app').classList.add('watch');
    if (hot && hot.tab) tab = hot.tab;
    if (hot && hot.sideTab) sideTab = hot.sideTab;
    panel('heroes', { render: heroesRender, act: (a, b, e) => (H.view === 'build' ? Builder.act(a, b, e) : heroAct(a, b, e)), input: heroInput, change: heroChange, after: () => {
      const st = panels.heroes.el.querySelector('.step[aria-current]');
      if (st) st.parentElement.scrollLeft = st.offsetLeft - st.parentElement.clientWidth / 2 + st.offsetWidth / 2;
    } });
    panel('encounter', { render: encRender, act: encAct, input: encInput, change: encChange });
    panel('combat', { render: combatRender, act: combatAct, change: combatChange });
    let dragged = null;
    panels.combat.el.addEventListener('dragstart', (e) => {
      const r = e.target.closest && e.target.closest('[data-ini]');
      dragged = r ? r.dataset.ini : null;
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    panels.combat.el.addEventListener('dragover', (e) => dragged && e.preventDefault());
    panels.combat.el.addEventListener('drop', (e) => {
      const r = e.target.closest && e.target.closest('[data-ini]');
      if (dragged && r && r.dataset.ini !== dragged) {
        e.preventDefault();
        placeInit(dragged, initOrder(false).findIndex((x) => x.id === r.dataset.ini));
      }
      dragged = null;
    });
    panel('homebrew', { render: hbRender, act: hbAct, input: hbInput, change: hbChange });
    panel('log', {
      render: () => Chat.render(),
      act: (a, b, e) => {
        if (Chat.act(a, b, e)) renderPanel('log', true);
      },
      input: (t) => Chat.input(t),
      change: (t) => Chat.change(t),
      after: () => Chat.scroll(),
    });
    panel('journal', { render: () => Table.journal(), act: (a, b, e) => Table.journalAct(a, b, e), input: (t) => Table.journalInput(t), change: (t) => Table.journalChange(t) });
    panel('tools', { render: () => Table.tools(), act: (a, b, e) => Table.toolsAct(a, b, e), input: (t) => Table.toolsInput(t), change: (t) => Table.toolsChange(t) });
    panels.log.el.addEventListener('submit', (e) => {
      e.preventDefault();
      Chat.submit(panels.log.el.querySelector('#diceExpr'));
      panels.log.typing = false;
      renderPanel('log', true);
      const i = $('#diceExpr');
      if (i) i.focus();
    });
    document.getElementById('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    document.getElementById('sideTabs').addEventListener('click', (e) => {
      if (e.target.closest('#sideWide')) {
        sideWide = !sideWide;
        Store.LS.set('tt.sideWide', sideWide);
        return sizeSide();
      }
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    document.getElementById('settingsBtn').addEventListener('click', openPeople);
    document.getElementById('scenePill').addEventListener('click', () => (S.dm ? Scenes.open() : toast(`The DM is showing “${Store.activeScene().name || 'Blank grid'}”.`)));
    window.matchMedia('(min-width: 960px)').addEventListener('change', () => applyPanels());
    document.getElementById('board').classList.toggle('show-names', !!showNames);

    Store.on('chars', () => schedule('heroes', 'encounter', 'combat'));
    Store.on('data', () => schedule('heroes', 'encounter', 'combat'));
    Store.on('pics', () => schedule('heroes', 'encounter', 'combat', 'log'));
    Store.on('encs', () => schedule('encounter'));
    Store.on('homebrew', () => schedule('homebrew', 'heroes'));
    Store.on('library', () => schedule('homebrew'));
    Store.on('party', () => schedule('heroes'));
    Store.on('art', () => schedule('encounter'));
    Store.on('accounts', () => renderTop());
    Store.on('game', () => schedule('heroes'));
    Store.on('tokens', () => schedule('combat', 'heroes'));
    Store.on('init', () => schedule('combat'));
    let lastTurn = null;
    Store.on('game', () => {
      schedule('combat');
      renderTop();
      if (S.game.combat && S.game.turn && S.game.turn !== lastTurn) {
        lastTurn = S.game.turn;
        if (myTurn()) toast('It’s your turn.', null, { color: '#f3cf78', ms: 5000 });
      }
      if (!S.game.combat) lastTurn = null;
    });
    Store.on('scenes', renderTop);
    Store.on('peers', renderTop);
    Store.on('loaded', () => {
      renderTop();
      schedule('heroes', 'combat', 'log', 'encounter');
    });
    Store.on('me', () => {
      renderTop();
      renderTabs();
      schedule('heroes', 'encounter', 'combat', 'log');
    });
    Store.on('log', (fresh) => {
      const viewing = currentPanel() === 'log';
      const note = Chat.arrived(fresh || [], viewing);
      if (viewing && !panels.log.typing) schedule('log');
      if (note && !viewing) {
        unseenLog = true;
        renderTabs();
      }
    });
    ['journal', 'dmdocs'].forEach((k) => Store.on(k, () => schedule('journal')));
    ['macros', 'rolltables', 'decks', 'hands', 'music', 'files', 'shops', 'maps', 'homebrew', 'data', 'game', 'peers'].forEach((k) => Store.on(k, () => schedule('tools')));
    ['macros', 'me', 'loaded'].forEach((k) => Store.on(k, () => Chat.renderBar()));
    Store.on('loaded', () => schedule('journal', 'tools'));
    Store.on('me', () => schedule('journal', 'tools'));
    renderTabs();
    applyPanels();
    renderTop();
  }
  function afterBoot() {
    if (!(S.p2p && S.p2p.role === 'guest')) {
      Store.campaigns().then(() => {
        renderTop();
        if (S.dm && S.canWrite && !S.readOnly && S.campName && S.game.cname !== S.campName && S.loaded) Store.Act.setGame({ cname: S.campName });
      });
    }
    renderTop();
    renderTabs();
    // everyone signs in once per device (automated test browsers skip this unless the address has ?acct)
    if (S.accountsMode || Store.WATCH || POP) return; // signed in on the server already, with a name
    const testSkip = navigator.webdriver && !/[?&]acct\b/.test(location.search);
    const wantAcct = () => S.loaded && !S.cold && !S.me.acct && !testSkip;
    if (wantAcct()) setTimeout(openAccount, 300);
    else if (!S.loaded && !testSkip) Store.on('loaded', () => wantAcct() && !Sheet.cur && openAccount());
    else if (S.mode === 'remote' && !S.me.nick) setTimeout(askName, 600);
  }

  // what the other parts of the app build their screens with
  const kit = {
    $, html, raw, esc, val, icon, md, setHTML, Sheet, toast, confirmSheet, plural, ord, titleCase, fmtMod, disc, hpBar, healthWord, initials, safeColor, safeImg, isWide, listOf,
    panels, panel, renderPanel, schedule, show, currentPanel, renderTabs, H, mk, postRoll, rollD20, rollAttack, rollExpr, rollExprFor, takeMode, useResource, damageHero, healHero, canEditChar, myChars, myHero, tokenForChar, addHeroInit,
    openSpell, openText, openFeat, openStatBlock, spellDamageAt, spellHealAt, fxLines, hbSummary, makePortrait, loadSpells, pickFile, saveFile, inClaude, stamp, applyHp, rollTokenInit, openTokenMore, openConditions, advance, myTurn, initOrder,
    toggleIn, refreshPick, PRIVATE_TEXT, RESET_OPTS, rollToast, folds, rollTo, deployMonsters, makeSampleDungeon, addToEncounter, openPeople, monsterLine,
  };
  return {
    kit,
    init, afterBoot, toast, show, openTemplatePicker, openTemplateSheet, openScenes: (x) => Scenes.open(x), openDice: () => Chat.openDice(), popOut, boardAct, selCardHtml, initOrder, initVisual,
    openStatBlock, snapshot: () => ({ tab, sideTab, view: Board.getView() }),
  };
})();
window.UI = UI;
