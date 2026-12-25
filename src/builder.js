/* ===================================================================
   builder.js — making a hero one step at a time, and leveling up in the
   same place: every feature is explained where its choice is made.
   =================================================================== */
const Builder = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const { $, html, raw, icon, md, disc, emblem, toast, Sheet, confirmSheet, plural, ord, titleCase, fmtMod, safeImg, mk, postRoll, renderPanel, show, H, panels, makePortrait, loadSpells, toggleIn, openSpell, RESET_OPTS } = UI.kit;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d || 0);
  const own = (o, k) => (o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const DRAFT_KEY = 'tt.draft';
  const PB_BUDGET = 27;
  const STEPS = [['start', 'Start'], ['class', 'Class'], ['background', 'Background'], ['race', 'Race'], ['abilities', 'Abilities'], ['gear', 'Gear'], ['story', 'Story'], ['finish', 'Finish']];
  const DEFAULT_DRAFT = () => ({
    name: '', race: '', subrace: '', cls: '', subclass: '', level: 1, background: '', bgSkills: [], method: 'array',
    base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, raceChoice: [], raceSkills: [], asi: {}, skills: [], expertise: [], armor: 'none', shield: false,
    weapons: [], spells: [], feats: [], freeFeats: 0, styles: [], picks: {}, hpMode: 'avg', hpManual: '', color: S.me.color, portrait: '', ancestry: '', align: '', acBonus: 0, speedBonus: 0, customRes: [], notes: '',
    multi: [], hpRolls: {}, story: {}, inv: [], coins: {}, enc: 'simple',
  });
  // a line for each SRD class and race, so a card says more than a name
  const CLASS_LINE = {
    barbarian: 'Fierce fighters who rage in battle and shrug off wounds.', bard: 'Performers whose music is magic; good at a bit of everything.', cleric: 'Servants of a god who heal, protect and smite.', druid: 'Keepers of nature who cast its spells and turn into animals.',
    fighter: 'Masters of weapons and armor, simple to play and hard to stop.', monk: 'Martial artists who strike fast and move faster, powered by ki.', paladin: 'Sworn knights with heavy armor, healing hands and holy smites.', ranger: 'Hunters and trackers with bow, blade and nature magic.',
    rogue: 'Sneaky and skilled; one well-placed strike does the damage.', sorcerer: 'Born with magic, and able to bend their spells.', warlock: 'Magic from a pact: few spells, but they come back quickly.', wizard: 'Scholars with the widest choice of spells, kept in a book.',
  };
  const BEST = {
    barbarian: 'str con dex wis cha int', bard: 'cha dex con wis int str', cleric: 'wis con str dex cha int', druid: 'wis con dex int cha str', fighter: 'str con dex wis cha int', monk: 'dex wis con str int cha',
    paladin: 'str cha con wis dex int', ranger: 'dex wis con str int cha', rogue: 'dex con cha int wis str', sorcerer: 'cha con dex wis int str', warlock: 'cha con dex wis int str', wizard: 'int con dex wis cha str',
  };
  const READY = [
    ['A sturdy guard', 'fighter', 'dwarf'], ['A wandering minstrel', 'bard', 'half-elf'], ['A temple healer', 'cleric', 'human'], ['A forest hunter', 'ranger', 'elf'],
    ['A quick-fingered thief', 'rogue', 'halfling'], ['A curious scholar', 'wizard', 'gnome'], ['A dragon-blooded knight', 'paladin', 'dragonborn'], ['A raging outlander', 'barbarian', 'half-orc'],
  ];
  const c0 = () => H.draft;
  // been: steps that were open. Only those, and the ones before this step, say when something is missing
  const wipe = () => Object.assign(H, { up: null, openRow: {}, q: {}, spellLvl: {}, step: 'start', browse: '', been: {} });
  const derive = (c) => Core.derive(c, D.rules, Store.featsFor(c));
  const pick1 = (list) => list[Core.rollDie(list.length) - 1];

  /* ------------------------------------------------ opening it */
  function start() {
    loadSpells();
    wipe();
    H.view = 'build';
    H.editId = null;
    const saved = Store.LS.get(DRAFT_KEY, null);
    H.draft = saved && typeof saved === 'object' ? Object.assign(DEFAULT_DRAFT(), saved) : DEFAULT_DRAFT();
    fixAsi(H.draft);
    go();
  }
  function open(ch, opts) {
    if (!ch) return start();
    const o = opts || {};
    loadSpells();
    wipe();
    H.view = 'build';
    H.editId = ch.id;
    H.draft = Object.assign(DEFAULT_DRAFT(), Store.clone(ch));
    delete H.draft.id;
    fixAsi(H.draft);
    H.opened = Store.clone(H.draft);
    H.step = o.step || 'class';
    if (o.up) {
      H.up = { base: Store.clone(H.draft), cls: H.draft.cls };
      levelInto(H.draft.cls);
    }
    go();
  }
  function go() {
    show('heroes');
    redraw();
    top();
  }
  const top = () => (panels.heroes.el.scrollTop = 0);
  const redraw = () => renderPanel('heroes', true);
  let draftT = 0;
  function saveDraft() {
    if (H.editId) return;
    clearTimeout(draftT);
    draftT = setTimeout(() => Store.LS.set(DRAFT_KEY, H.draft), 400);
  }

  /* ------------------------------ improvements: scores or a feat, level by level */
  // every improvement a class gives, with the level it comes at
  function improveLevels(cls) {
    const out = [];
    let n = 0;
    ((cls && cls.levels) || []).forEach((L, i) => {
      for (; n < num(L && L.asi); n++) out.push(i + 1);
    });
    return out;
  }
  const slotsOf = (c) => Core.classParts(c, D.rules).flatMap((p) => improveLevels(p.C).map((lvl, k) => ({ key: p.key + '-' + (k + 1), cls: p.key, lvl, on: lvl <= p.level })));
  // heroes made before improvements were kept level by level: share out what they have
  function fixAsi(c) {
    if (!c.asiAt || typeof c.asiAt !== 'object') {
      const pts = Core.ABILS.flatMap((a) => Array(Math.max(0, num((c.asi || {})[a]))).fill(a));
      const feats = (c.feats || []).slice();
      const free = Math.max(0, Math.min(feats.length, num(c.freeFeats)));
      const paid = feats.slice(0, feats.length - free);
      c.moreFeats = feats.slice(feats.length - free);
      c.asiAt = {};
      if (own(D.rules.classes, c.cls)) slotsOf(c).filter((s) => s.on).forEach((s) => {
        if (pts.length) c.asiAt[s.key] = { k: 'asi', a: pts.splice(0, 2) };
        else if (paid.length) c.asiAt[s.key] = { k: 'feat', f: paid.shift() };
      });
      c.moreFeats = paid.concat(c.moreFeats);
    }
    if (!Array.isArray(c.moreFeats)) c.moreFeats = [];
  }
  function syncAsi(c) {
    const asi = {};
    const feats = [];
    if (own(D.rules.classes, c.cls)) slotsOf(c).filter((s) => s.on).forEach((s) => {
      const v = c.asiAt[s.key];
      if (!v) return;
      if (v.k === 'feat') v.f && Store.featDoc(v.f) && feats.push(v.f);
      else (v.a || []).slice(0, 2).forEach((a) => a && (asi[a] = (asi[a] || 0) + 1));
    });
    c.asi = Object.assign({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, asi);
    c.feats = [...new Set(feats.concat(c.moreFeats))];
    c.freeFeats = c.moreFeats.length;
  }

  /* ------------------------------------------------ what is still to choose */
  const cur = (c, k) => (Array.isArray((c.picks || {})[k]) ? c.picks[k] : []);
  const isRace = (c, k) => /^(r-|rl$)/.test(k) || [c.race, c.subrace].some((r) => /^hb-/.test(r || '') && k.startsWith(r.slice(3) + 'f'));
  const isBg = (c, k) => k === 'bl' || (/^hb-/.test(c.background || '') && k.startsWith(c.background.slice(3) + 'f'));
  function todo(c, d) {
    const R = D.rules;
    const out = { start: [], class: [], background: [], race: [], abilities: [], gear: [], story: [], finish: [] };
    if (!String(c.name || '').trim()) out.start.push('a name');
    if (!own(R.classes, c.cls)) out.class.push('a class');
    if (!own(R.races, c.race)) out.race.push('a race');
    if (!c.background || (c.background !== 'custom' && !own(R.backgrounds, c.background))) out.background.push('a background');
    if (c.background === 'custom' && (c.bgSkills || []).length < 2) out.background.push('two skills');
    if (c.race === 'dragonborn' && !c.ancestry) out.race.push('a dragon ancestor');
    const race = own(R.races, c.race);
    if (race && race.choose && !c.raceFree && (c.raceChoice || []).length < race.choose) out.race.push('abilities to raise');
    if (c.race === 'half-elf' && (c.raceSkills || []).length < 2) out.race.push('two skills');
    if (c.raceFree && Core.ABILS.reduce((n, a) => n + d.racial[a], 0) < Core.raceTotal(c, R)) out.race.push('abilities to raise');
    if (own(R.classes, c.cls)) {
      const cls = R.classes[c.cls];
      const got = (c.skills || []).filter((s) => cls.skills && cls.skills.from.includes(s)).length;
      if (cls.skills && got < cls.skills.choose) out.class.push(plural(cls.skills.choose - got, 'skill'));
      Core.classParts(c, R).forEach((p) => {
        if (p.C.subs.some((s) => p.level >= s.start) && !p.sub) out.class.push((p.C.subs[0].flavor || p.C.subFlavor || 'a subclass').toLowerCase());
      });
      if (d.styleSlots > (c.styles || []).filter((x) => d.styleOptions.includes(x)).length) out.class.push('a fighting style');
      const exp = (c.expertise || []).filter((s) => d.skills[s] && d.skills[s].prof).length;
      if (exp < d.expertiseSlots) out.class.push('expertise');
      slotsOf(c).filter((s) => s.on).forEach((s) => {
        const v = c.asiAt[s.key];
        if (!v || (v.k === 'feat' ? !Store.featDoc(v.f) : (v.a || []).filter(Boolean).length < 2)) out.class.push(`an improvement (level ${s.lvl})`);
      });
      d.casts.forEach((k) => {
        const n = spellCount(c, d, k);
        if (n.cantrips < k.cantrips) out.class.push(plural(k.cantrips - n.cantrips, 'cantrip'));
        if (k.known && n.spells < k.known) out.class.push(plural(k.known - n.spells, 'spell'));
      });
    }
    d.choices.forEach((x) => {
      const have = cur(c, x.key).length;
      if (have < x.n) out[isRace(c, x.key) ? 'race' : isBg(c, x.key) ? 'background' : 'class'].push(x.label);
    });
    if (c.method === 'buy' && num(Core.pointBuyCost(c.base), 99) < PB_BUDGET) out.abilities.push('points to spend');
    if (c.method === 'roll' && !Array.isArray(c.rolled)) out.abilities.push('your rolls');
    return out;
  }

  /* ------------------------------------------------ pieces */
  // a line that can be chosen, with its whole explanation underneath when it's opened (or chosen)
  function row(o) {
    const open = !!H.openRow[o.id];
    return html`<div class="opt ${o.on ? 'on' : ''}"><div class="opt-top"><button type="button" class="opt-pick" data-act="${o.act}" data-k="${o.k || ''}" data-v="${o.v}" ${o.n ? raw(`data-n="${Number(o.n)}"`) : ''} aria-pressed="${!!o.on}" ${o.off ? 'disabled' : ''}><span class="box">${o.on ? icon('check') : ''}</span><span class="nm">${o.name}${o.sub ? html`<span class="sub">${o.sub}</span>` : ''}</span></button>
      ${o.text ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="read" data-v="${o.id}" aria-expanded="${open}">${open ? 'Close' : 'Read'}</button>` : ''}</div>${open && o.text ? html`<div class="opt-text prose md">${o.text()}</div>` : ''}</div>`;
  }
  const skillName = (k) => (D.rules.skills[k] || { n: k }).n;
  function choice(c, d, x) {
    const have = cur(c, x.key);
    const full = have.length >= x.n;
    const left = x.n - have.length;
    const chip = (v, label, off) => html`<button type="button" class="chip" data-act="pick" data-k="${x.key}" data-v="${v}" data-n="${x.n}" aria-pressed="${have.includes(v)}" ${have.includes(v) || (!full && !off) ? '' : 'disabled'}>${label}</button>`;
    let body;
    // "costs 1 superiority die", and the die itself in a roll once the hero has one
    const cost = (o) => (o.costN ? `costs ${o.costN} ${o.costN === 1 ? { sorcery: 'sorcery point', ki: 'ki point' }[o.res] || o.res.toLowerCase().replace(/ dice$/, ' die').replace(/s$/, '') : { sorcery: 'sorcery points', ki: 'ki points' }[o.res] || o.res.toLowerCase()}` : '');
    const rollText = (o) => {
      const r = o.res && d.resources.find((y) => y.die && y.n.toLowerCase() === o.res.toLowerCase());
      return o.roll.replace(/DIE/g, r ? '1' + r.die : 'the die');
    };
    if (x.kind === 'options') {
      const lvl = x.cl ? (d.classes.find((p) => p.key === x.cl) || { level: d.level }).level : d.level;
      body = html`<div class="opts">${x.options.map((o) => {
        const low = o.min > lvl;
        const bits = [o.min > 1 ? 'from level ' + o.min : '', o.req ? 'needs ' + o.req : '', cost(o), { action: 'action', bonus: 'bonus action', reaction: 'reaction' }[o.act], o.roll ? 'roll ' + rollText(o) : ''].filter(Boolean);
        return row({ id: x.key + '|' + o.id, act: 'pick', k: x.key, v: o.id, n: x.n, on: have.includes(o.id), off: !have.includes(o.id) && (full || low), name: Hero.optName(o), sub: bits.join(' · '), text: () => html`${md(Hero.optText(o) || 'No explanation came with this one.')}${o.effects.length ? html`<ul class="ul small">${o.effects.map((e) => html`<li>${e}</li>`)}</ul>` : ''}` });
      })}</div>${x.next ? html`<p class="hint">${plural(x.next.n - x.n, 'more', 'more')} at level ${x.next.lvl}.</p>` : ''}${x.swap ? html`<p class="hint">${x.swap}</p>` : ''}`;
    } else if (x.kind === 'skills') body = html`<div class="chips">${x.from.map((k) => chip(k, skillName(k), d.skills[k] && d.skills[k].prof && !have.includes(k)))}</div>`;
    else if (x.kind === 'abilities') body = html`<div class="chips">${x.from.map((k) => chip(k, `${Core.ABIL_NAME[k]} +${x.amt}`))}</div>`;
    else if (x.kind === 'tools' || x.kind === 'langs') {
      const got = new Set(x.kind === 'tools' ? d.profs.tools : d.profs.langs);
      const from = x.from || (D.gear ? (x.kind === 'tools' ? D.gear.tools : D.gear.langs.map((l) => l.n)) : []);
      body = html`<div class="chips">${from.map((k) => chip(k, k, got.has(k)))}</div>`;
    } else {
      const top = x.maxLvl === 'slot' ? (d.cast ? d.cast.maxLvl : 1) : x.maxLvl;
      const q = (H.q[x.key] || '').toLowerCase();
      const pool = (D.spells || []).filter((sp) => sp.lvl <= top && (x.maxLvl !== 0 || sp.lvl === 0) && (x.list ? x.list.includes(sp.i) : x.from === 'any' || sp.cls.includes(x.from)) && (!x.school || sp.school.toLowerCase() === String(x.school).toLowerCase()));
      const shown = pool.filter((sp) => have.includes(sp.i) || !q || sp.n.toLowerCase().includes(q)).sort((a, b) => have.includes(b.i) - have.includes(a.i) || a.lvl - b.lvl || a.n.localeCompare(b.n)).slice(0, 60);
      body = html`<input type="search" id="q-${x.key}" data-q="${x.key}" value="${H.q[x.key] || ''}" placeholder="Search ${top ? 'spells up to ' + ord(top) + ' level' : 'cantrips'}" aria-label="Search spells"><div class="opts tall">${shown.map((sp) => spellRow(sp, { act: 'pick', k: x.key, n: x.n, on: have.includes(sp.i), off: full && !have.includes(sp.i) }))}</div>`;
    }
    const what = { options: '', skills: 'skill', abilities: 'ability', tools: 'tool', langs: 'language', spells: x.maxLvl === 0 ? 'cantrip' : 'spell' }[x.kind];
    return html`<div class="choice ${left > 0 ? 'todo' : ''}"><div class="choice-head"><b>${x.label}</b><span class="small">${left > 0 ? `Choose ${left}${have.length ? ' more' : ''}${what ? ' ' + (left === 1 ? what : what === 'ability' ? 'abilities' : what + 's') : ''}` : `${x.n} of ${x.n} chosen`}</span></div>${body}</div>`;
  }
  function spellRow(sp, o) {
    return row(Object.assign({ id: 'sp|' + (o.k || '') + sp.i, v: sp.i, name: sp.n, sub: [sp.lvl ? ord(sp.lvl) + ' level' : 'Cantrip', sp.school, sp.time, sp.conc ? 'concentration' : '', sp.ritual ? 'ritual' : ''].filter(Boolean).join(' · '),
      text: () => html`<p class="small muted">${sp.range} · ${sp.dur} · ${sp.comp}${sp.mat ? ` (${sp.mat})` : ''}</p>${md(sp.desc)}${sp.higher ? md('**At higher levels.** ' + sp.higher) : ''}` }, o));
  }
  const inList = (sp, k) => sp.cls.includes(k.list) || sp.cls.includes(k.cls);
  // chosen spells that belong to one of the hero's casting classes
  function spellsFor(c, d, k) {
    return (c.spells || []).map((i) => D.spellsById && D.spellsById.get(i)).filter((sp) => sp && (d.casts.length < 2 || ((c.spellCls || {})[sp.i] || (d.casts.find((x) => inList(sp, x)) || d.casts[0]).cls) === k.cls));
  }
  function spellCount(c, d, k) {
    if (!D.spellsById) return { cantrips: k.cantrips, spells: k.known || 0 };
    const l = spellsFor(c, d, k);
    return { cantrips: l.filter((s) => !s.lvl).length, spells: l.filter((s) => s.lvl).length };
  }
  function spellManager(c, d, k) {
    if (!D.spells) return html`<p class="hint">Loading spells…</p>`;
    const n = spellCount(c, d, k);
    const mine = spellsFor(c, d, k);
    const on = new Set(mine.map((s) => s.i));
    const always = new Set(d.granted.filter((g) => g.always).map((g) => g.id));
    const max = Math.max(...k.slots.map((v, i) => (v ? i + 1 : 0)), 0);
    const tab = Math.min(num(H.spellLvl[k.cls], k.cantrips ? 0 : 1), Math.max(max, 0));
    const q = (H.q['cls-' + k.cls] || '').toLowerCase();
    const list = D.spells.filter((s) => (inList(s, k) || on.has(s.i)) && (q ? s.lvl <= max && s.n.toLowerCase().includes(q) : s.lvl === tab)).sort((a, b) => on.has(b.i) - on.has(a.i) || a.lvl - b.lvl || a.n.localeCompare(b.n));
    const cap = k.known || k.prepared || 0;
    const wiz = k.cls === 'wizard';
    const book = new Set(c.book || []);
    return html`<div class="choice ${n.cantrips < k.cantrips || (k.known && n.spells < k.known) ? 'todo' : ''}"><div class="choice-head"><b>${k.n} spells</b><span class="small">${k.cantrips ? `${n.cantrips} of ${k.cantrips} cantrips · ` : ''}${n.spells} of ${cap} ${k.known ? 'known' : 'prepared'}</span></div>
      <p class="hint">Save DC ${k.dc}, attack ${fmtMod(k.atk)}, with ${Core.ABIL_NAME[k.ab]}. ${k.known ? 'These are the spells this hero knows.' : 'Prepared spells can change after each long rest.'}${wiz ? ` Tap the book to write a spell into the spellbook (${book.size} in it; ${6 + 2 * ((d.classes.find((p) => p.key === 'wizard') || { level: 1 }).level - 1)} from leveling, more from scrolls).` : ''}</p>
      <div class="seg wrap">${Array.from({ length: max + 1 }, (x, l) => l).filter((l) => l || k.cantrips).map((l) => html`<button type="button" data-act="spell-lvl" data-k="${k.cls}" data-l="${l}" aria-pressed="${tab === l && !q}">${l ? ord(l) : 'Cantrips'}</button>`)}</div>
      <input type="search" id="spellQ-${k.cls}" data-q="cls-${k.cls}" value="${H.q['cls-' + k.cls] || ''}" placeholder="Search ${k.n.toLowerCase()} spells" aria-label="Search ${k.n} spells">
      <div class="opts tall">${list.slice(0, 80).map((s) => {
        const full = s.lvl ? cap && n.spells >= cap : n.cantrips >= k.cantrips;
        return html`${spellRow(s, { act: 'spell-pick', k: k.cls, on: on.has(s.i) || always.has(s.i), off: always.has(s.i) || (!on.has(s.i) && full) })}${wiz && s.lvl ? html`<button type="button" class="chip bookmark" data-act="book" data-v="${s.i}" aria-pressed="${book.has(s.i) || on.has(s.i)}">In the spellbook</button>` : ''}`;
      })}${!list.length ? html`<p class="hint">No spells match.</p>` : ''}</div></div>`;
  }
  /* an improvement: +1 to two scores (or +2 to one), or a feat with its whole explanation */
  const featNeeds = (f, d) => (Array.isArray(f.needs) ? f.needs.filter(([a, n]) => d.scores[a] < n).map(([a, n]) => Core.ABIL_NAME[a] + ' ' + n).join(', ') : '');
  function featList(c, d, act, key, chosen) {
    const q = (H.q['feat-' + key] || '').toLowerCase();
    const all = Store.allFeats().filter((f) => (c.noHb ? f.srd : true) && (!q || String(f.name).toLowerCase().includes(q)));
    return html`${all.length > 8 || q ? html`<input type="search" id="fq-${key}" data-q="feat-${key}" value="${H.q['feat-' + key] || ''}" placeholder="Search feats" aria-label="Search feats">` : ''}<div class="opts tall">${all.map((f) => {
      const no = featNeeds(f, d);
      const on = chosen.includes(f.id);
      return row({ id: 'ft|' + key + f.id, act, k: key, v: f.id, on, off: !on && (c.feats.includes(f.id) || (no && !c.anyReq)), name: f.name, sub: [f.req ? 'Requires ' + f.req : '', no ? 'not met yet' : '', c.feats.includes(f.id) && !on ? 'already taken' : '', f.srd ? 'SRD' : f.src || 'Homebrew'].filter(Boolean).join(' · '), text: () => Hero.featText(f) });
    })}</div><p class="hint">Feats from a book come in with their full text: open Homebrew and choose “From a book”.</p>`;
  }
  function improve(c, d, s) {
    const v = c.asiAt[s.key] || { k: 'asi', a: [] };
    const f = v.k === 'feat' && Store.featDoc(v.f);
    const opts = (i) => html`<select id="asi-${s.key}-${i}" data-asi="${s.key}" data-i="${i}" aria-label="Ability to raise"><option value="">Choose</option>${Core.ABILS.map((a) => html`<option value="${a}" ${(v.a || [])[i] === a ? 'selected' : ''} ${d.scores[a] >= 20 && (v.a || [])[i] !== a ? 'disabled' : ''}>${Core.ABIL_NAME[a]} (${d.scores[a]})</option>`)}</select>`;
    const need = v.k === 'feat' ? !f : (v.a || []).filter(Boolean).length < 2;
    return html`<div class="choice ${need ? 'todo' : ''}"><div class="choice-head"><b>Ability Score Improvement</b><span class="small">Level ${s.lvl}</span></div>
      <div class="seg full"><button type="button" data-act="asi-k" data-k="${s.key}" data-v="asi" aria-pressed="${v.k !== 'feat'}">Raise scores</button><button type="button" data-act="asi-k" data-k="${s.key}" data-v="feat" aria-pressed="${v.k === 'feat'}">Take a feat</button></div>
      ${v.k === 'feat' ? html`${f ? html`<div class="chosen"><b>${f.name}</b> <button type="button" class="btn btn-ghost btn-sm" data-act="asi-feat" data-k="${s.key}" data-v="${f.id}">Choose another</button>${Hero.featText(f)}</div>${d.choices.filter((x) => x.key.startsWith(f.id + '_')).map((x) => choice(c, d, x))}` : featList(c, d, 'asi-feat', s.key, [])}`
        : html`<div class="grid2">${[0, 1].map((i) => html`<label class="field"><span>+1 to</span>${opts(i)}</label>`)}</div><p class="hint">Pick the same ability twice for +2. Scores stop at 20.</p>`}</div>`;
  }

  /* ------------------------------------------------ class step */
  // the choices that belong to one feature of a class, and the ones left over
  function classFeatures(c, d, p, lvls, used) {
    const feats = d.features.filter((f) => (d.classes.length > 1 ? f.cl === p.key : true) && lvls(f.lvl) && !/ability-score-improvement/.test(f.id));
    const slots = slotsOf(c).filter((s) => s.cls === p.key && s.on && lvls(s.lvl));
    const at = [...new Set(feats.map((f) => f.lvl).concat(slots.map((s) => s.lvl)))].sort((a, b) => a - b);
    return at.map((l) => html`<div class="lvl-block"><div class="lvl-mark">Level ${l}</div><div class="stack">${feats.filter((f) => f.lvl === l).map((f) => {
      const bits = Hero.choiceBits(d, c, f.id).filter((x) => !used.has(x.key) && used.add(x.key));
      const F = (D.features && D.features[f.id]) || { n: f.n || titleCase(f.id.replace(/-/g, ' ')), d: '' };
      const style = /fighting-style$/.test(f.id) && !used.has('style') && used.add('style') ? styleChoice(c, d) : '';
      const exp = /expertise/.test(f.id) && !used.has('exp') && used.add('exp') ? expertChoice(c, d) : '';
      const id = 'f|' + f.id;
      const open = H.openRow[id] === undefined ? !!(H.up && F.d.length < 1200) : H.openRow[id];
      return html`<div class="feature"><button type="button" class="feature-head" data-act="read" data-v="${id}" data-was="${open ? 1 : 0}" aria-expanded="${open}"><b>${F.n}</b>${bits.some((x) => cur(c, x.key).length < x.n) ? html`<span class="mark" title="Something to choose">!</span>` : ''}<span class="small muted">${open ? 'Close' : 'Read'}</span></button>
        ${open ? html`<div class="prose md">${md(F.d || 'No explanation was given for this feature.')}</div>${F.fx && F.fx.length ? html`<ul class="ul small">${F.fx.map((x) => html`<li>${x}</li>`)}</ul>` : ''}` : ''}${style}${exp}${bits.map((x) => choice(c, d, x))}</div>`;
    })}${slots.filter((s) => s.lvl === l).map((s) => improve(c, d, s))}</div></div>`);
  }
  function styleChoice(c, d) {
    const have = (c.styles || []).filter((x) => d.styleOptions.includes(x));
    if (!d.styleSlots) return '';
    const txt = (st) => {
      const k = Object.keys(D.features || {}).find((x) => new RegExp('fighting-style-' + st + '$').test(x));
      return k ? D.features[k].d : '';
    };
    return html`<div class="choice ${have.length < d.styleSlots ? 'todo' : ''}"><div class="choice-head"><b>Fighting style</b><span class="small">${have.length} of ${d.styleSlots}</span></div><div class="opts">${d.styleOptions.map((st) => row({ id: 'st|' + st, act: 'style', v: st, on: have.includes(st), off: !have.includes(st) && have.length >= d.styleSlots, name: titleCase(st.replace(/-/g, ' ')), text: () => md(txt(st)) }))}</div></div>`;
  }
  function expertChoice(c, d) {
    const list = Object.keys(d.skills).filter((k) => d.skills[k].prof);
    const have = (c.expertise || []).filter((k) => list.includes(k));
    return html`<div class="choice ${have.length < d.expertiseSlots ? 'todo' : ''}"><div class="choice-head"><b>Expertise</b><span class="small">${have.length} of ${d.expertiseSlots}</span></div><div class="chips">${list.map((k) => html`<button type="button" class="chip" data-act="exp" data-sk="${k}" aria-pressed="${have.includes(k)}" ${have.includes(k) || have.length < d.expertiseSlots ? '' : 'disabled'}>${skillName(k)}</button>`)}${!list.length ? html`<span class="hint">Choose skills first.</span>` : ''}</div></div>`;
  }
  function subclassChoice(c, p) {
    const subs = p.C.subs.filter((s) => !c.noHb || !s.hb || s.i === p.subclass);
    const flavor = (p.C.subs[0] && p.C.subs[0].flavor) || p.C.subFlavor || 'Subclass';
    const at = p.C.subs.length ? Math.min(...p.C.subs.map((s) => s.start)) : p.C.subStart || 3;
    if (p.level < at) return html`<p class="hint">${flavor}: chosen at level ${at}.</p>`;
    if (!subs.length) return html`<p class="hint">${flavor}: there are none for this class yet. Bring one in from a book, or make one, in Homebrew.</p>`;
    return html`<div class="choice ${p.sub ? '' : 'todo'}"><div class="choice-head"><b>${flavor}</b><span class="small">${p.sub ? p.sub.n : 'Choose one'}</span></div><div class="opts">${subs.map((s) => {
      const f = s.hb && S.hb.get(String(s.i).slice(3));
      return row({ id: 'sub|' + s.i, act: 'sub', k: p.key, v: s.i, on: !!p.sub && p.sub.i === s.i, off: p.level < s.start, name: s.n, sub: f ? f.src || 'Homebrew' : '', text: () => html`${md((f ? f.desc : s.desc) || '')}${Object.keys(s.levels).sort((a, b) => a - b).map((l) => s.levels[l].map((id) => html`<p><b>Level ${l}: ${(D.features && D.features[id] ? D.features[id].n : id)}.</b></p>${md((D.features && D.features[id] ? D.features[id].d : '') || '')}`))}` });
    })}</div></div>`;
  }
  function stepper(p, total) {
    return html`<div class="stepper"><button type="button" data-act="lvl" data-k="${p.key}" data-d="-1" ${p.level > 1 ? '' : 'disabled'} aria-label="Lower ${p.C.n} level">−</button><span class="val num">${p.level}</span><button type="button" data-act="lvl" data-k="${p.key}" data-d="1" ${total < 20 ? '' : 'disabled'} aria-label="Raise ${p.C.n} level">+</button></div>`;
  }
  function classCards(c, act, except) {
    const R = D.rules;
    const d = derive(c);
    const list = Object.keys(R.classes).filter((k) => !(except || []).includes(k) && (!c.noHb || !R.classes[k].hb));
    return html`<div class="pick-cards">${list.map((k) => {
      const C = R.classes[k];
      const no = act === 'multi-add' ? [c.cls, k].map((x) => Core.multiclassNeeds(x, d.scores, R)).filter(Boolean).join(', ') : '';
      const f = C.hb && S.hb.get(k.slice(3));
      return html`<button type="button" class="pick-card" data-act="${act}" data-v="${k}" aria-pressed="${c.cls === k}" ${no && !c.anyReq ? 'disabled' : ''}>${emblem(Pics.forClass(k, C.n))}<b>${C.n}</b><span class="small">${CLASS_LINE[k] || (f ? String(f.desc || '').split(/(?<=\.)\s/)[0].slice(0, 140) : '')}</span><span class="small muted">d${C.hd} hit die · saves ${C.saves.map((a) => Core.ABIL_SHORT[a]).join(', ')}${C.cast ? ' · spells' : ''}${C.hb ? ' · ' + ((f && f.src) || 'homebrew') : ''}</span>${no ? html`<span class="small warn-text">Needs ${no}</span>` : ''}</button>`;
    })}</div>`;
  }
  function trainingHtml(p) {
    const M = !p.main && D.gear && own(D.gear.classes, p.key);
    const C = p.C;
    const weapons = M ? M.multi.weapons : C.weapons;
    const cats = ['Simple', 'Martial'].filter((k) => Object.keys(D.rules.weapons).filter((w) => D.rules.weapons[w].cat === k).every((w) => weapons.includes(w)));
    const w = cats.map((k) => k + ' weapons').concat(weapons.filter((x) => D.rules.weapons[x] && !cats.includes(D.rules.weapons[x].cat)).map((x) => D.rules.weapons[x].n));
    const armor = M ? M.multi.armor : C.armor;
    return html`<dl class="kv"><dt>Hit die</dt><dd>d${C.hd}</dd>${p.main ? html`<dt>Saves</dt><dd>${C.saves.map((a) => Core.ABIL_NAME[a]).join(', ')}</dd>` : ''}<dt>Armor</dt><dd>${armor.join(', ') || 'None'}</dd><dt>Weapons</dt><dd>${w.join(', ') || 'None'}</dd></dl>`;
  }
  function classStep(c, d) {
    const R = D.rules;
    if (!own(R.classes, c.cls)) return html`<h3>Choose a class</h3>${classCards(c, 'cls')}`;
    const used = new Set();
    const parts = Core.classParts(c, R);
    const total = d.level;
    const skillPick = R.classes[c.cls].skills || { choose: 0, from: [] };
    const have = (c.skills || []).filter((s) => skillPick.from.includes(s));
    const blocks = parts.map((p) => {
      const cast = d.casts.find((k) => k.cls === p.key);
      const rows = classFeatures(c, d, p, () => true, used);
      const spells = D.gear && own(D.gear.classes, p.key) && D.gear.classes[p.key].spells;
      const prof = d.choices.filter((x) => new RegExp('^(ct|mt|mc)-' + p.key.replace(/[^\w-]/g, '') + '-\\d+$').test(x.key) && !used.has(x.key) && used.add(x.key));
      const id = 'pr|' + p.key;
      const later = p.C.levels.slice(p.level).flatMap((L, i) => (L.feats || []).map((f) => [p.level + i + 1, f]).concat(p.sub && p.sub.levels[p.level + i + 1] ? p.sub.levels[p.level + i + 1].map((f) => [p.level + i + 1, f]) : []));
      return html`<section class="card cls-card"><div class="card-title"><h3>${p.C.n}${p.sub ? html` <span class="small muted">${p.sub.n}</span>` : ''}</h3><div class="btn-row"><span class="small muted">Level</span>${stepper(p, total)}${p.main ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="cls-change">Change class</button>` : html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="multi-del" data-k="${p.key}" aria-label="Remove ${p.C.n}">${icon('trash')}</button>`}</div></div>
        ${trainingHtml(p)}
        ${p.main ? html`<div class="choice ${have.length < skillPick.choose ? 'todo' : ''}"><div class="choice-head"><b>Skills</b><span class="small">${have.length} of ${skillPick.choose}</span></div><div class="chips">${skillPick.from.map((k) => html`<button type="button" class="chip" data-act="skill" data-sk="${k}" aria-pressed="${have.includes(k)}" ${!have.includes(k) && ((d.skills[k] && d.skills[k].prof) || have.length >= skillPick.choose) ? 'disabled' : ''}>${skillName(k)}</button>`)}</div></div>` : ''}
        ${prof.map((x) => choice(c, d, x))}
        ${subclassChoice(c, p)}
        ${rows}
        ${cast && spells && spells.length ? html`<button type="button" class="feature-head" data-act="read" data-v="${id}" aria-expanded="${!!H.openRow[id]}"><b>How ${p.C.n.toLowerCase()} magic works</b><span class="small muted">${H.openRow[id] ? 'Close' : 'Read'}</span></button>${H.openRow[id] ? html`<div class="prose md">${spells.map(([n, t]) => html`<p><b>${n}</b></p>${md(t)}`)}</div>` : ''}` : ''}
        ${cast ? spellManager(c, d, cast) : ''}
        ${later.length ? html`<details class="fold" data-fold="later-${p.key}"><summary>Coming at later levels</summary><div class="fold-in"><ul class="ul small">${later.filter((x) => !/ability-score-improvement/.test(x[1])).map(([l, f]) => html`<li>Level ${l}: ${(D.features && D.features[f] ? D.features[f].n : titleCase(f.replace(/-/g, ' ')))}</li>`)}</ul></div></details>` : ''}</section>`;
    });
    const seenFeats = new Set(c.feats);
    const other = d.choices.filter((x) => !used.has(x.key) && !isRace(c, x.key) && !isBg(c, x.key) && ![...seenFeats].some((f) => x.key.startsWith(f + '_')));
    const style = d.styleSlots && !used.has('style') ? styleChoice(c, d) : '';
    const exp = d.expertiseSlots && !used.has('exp') ? expertChoice(c, d) : '';
    return html`<p class="hint">Character level ${total}. Every feature says what it does; anything marked <span class="mark">!</span> still has a choice to make.</p>
      ${blocks}
      ${other.length || style || exp ? html`<section class="card"><div class="card-title"><h3>Other choices</h3></div>${style}${exp}${other.map((x) => choice(c, d, x))}</section>` : ''}
      ${moreFeats(c, d)}
      ${total < 20 ? html`<section class="card"><div class="card-title"><h3>Another class</h3><button type="button" class="btn btn-sm" data-act="multi-open" aria-expanded="${H.browse === 'multi'}">${icon('plus')} Add a class</button></div>${H.browse === 'multi' ? html`<p class="hint">The next level goes to the class you pick. Each class asks for certain scores, in both classes.</p>${classCards(c, 'multi-add', parts.map((p) => p.key))}` : html`<p class="hint">Heroes can split their levels between classes.</p>`}</section>` : ''}
      ${hpCard(c, d)}`;
  }
  function moreFeats(c, d) {
    return html`<section class="card"><div class="card-title"><h3>Extra feats</h3><button type="button" class="btn btn-sm" data-act="feat-open" aria-expanded="${H.browse === 'feat'}">${icon('plus')} Add a feat</button></div>
      <p class="hint">For feats that don’t take the place of an improvement: from your DM, or a race that grants one.</p>
      ${c.moreFeats.map((id) => Store.featDoc(id)).filter(Boolean).map((f) => html`<div class="chosen"><b>${f.name}</b> <button type="button" class="btn btn-ghost btn-sm" data-act="feat" data-v="${f.id}">Remove</button>${Hero.featText(f)}${d.choices.filter((x) => x.key.startsWith(f.id + '_')).map((x) => choice(c, d, x))}</div>`)}
      ${H.browse === 'feat' ? featList(c, d, 'feat', 'more', c.moreFeats) : ''}</section>`;
  }
  function hpCard(c, d) {
    const parts = Core.classParts(c, D.rules);
    return html`<section class="card"><div class="card-title"><h3>Hit points</h3><span class="num"><b>${d.hpMax}</b> <span class="small muted">${d.hitDice}</span></span></div>
      <div class="seg full">${[['avg', 'Average'], ['rolled', 'Roll each level'], ['manual', 'Type the total']].map(([m, l]) => html`<button type="button" data-act="hpmode" data-m="${m}" aria-pressed="${(c.hpMode || 'avg') === m}">${l}</button>`)}</div>
      ${c.hpMode === 'manual' ? html`<label class="field"><span>Max hit points</span><input type="number" id="b-hp" data-bind="hpManual" min="1" max="999" value="${c.hpManual}" inputmode="numeric"></label>` : ''}
      ${c.hpMode === 'rolled' ? html`<div class="hp-rolls">${parts.flatMap((p) => Array.from({ length: p.level }, (x, i) => i + 1).filter((l) => !(p.main && l === 1)).map((l) => html`<label class="field"><span>${p.C.n} ${l}</span><input type="number" id="hr-${p.key}-${l}" data-hproll="${p.key}-${l}" min="1" max="${p.C.hd}" value="${(c.hpRolls || {})[p.key + '-' + l] || ''}" placeholder="${Math.floor(p.C.hd / 2) + 1}"></label>`))}</div>${d.level > 1 ? html`<button type="button" class="btn btn-sm" data-act="hp-rollall">${icon('d20')} Roll the empty ones</button>` : html`<p class="hint">The first level always gives the full hit die.</p>`}` : ''}</section>`;
  }

  /* ------------------------------------------------ the other steps */
  function startStep(c, d) {
    const portrait = safeImg(c.portrait);
    return html`${H.editId ? '' : html`<section class="card"><div class="card-title"><h3>How do you want to start?</h3></div><div class="pick-cards">
        <button type="button" class="pick-card" data-act="step" data-v="class"><b>Step by step</b><span class="small">Choose everything yourself, with each part explained.</span></button>
        <button type="button" class="pick-card" data-act="quick"><b>Quick build</b><span class="small">Pick a class and a race; the rest is filled in, and you can change it.</span></button>
        <button type="button" class="pick-card" data-act="ready"><b>Ready-made hero</b><span class="small">Eight heroes to play right away.</span></button>
        <button type="button" class="pick-card" data-act="random"><b>Surprise me</b><span class="small">Everything at random.</span></button></div></section>`}
      <section class="card"><div class="card-title"><h3>Who they are</h3></div>
        <label class="field"><span>Name</span><div class="btn-row nowrap"><input type="text" id="b-name" data-bind="name" value="${c.name}" maxlength="60" placeholder="Thorin Ironfoot" autocomplete="off"><button type="button" class="btn btn-ghost btn-sm" data-act="name">Suggest</button></div></label>
        <div class="field"><span>Token color</span><div class="swatches">${Store.PALETTE.map((col) => html`<button type="button" class="swatch" style="--c:${col}" data-act="color" data-c="${col}" aria-pressed="${c.color === col}" aria-label="Color ${col}"></button>`)}</div></div>
        <div class="field"><span>Portrait</span><div class="btn-row">${portrait ? disc(c.name, c.color, portrait, 'lg') : ''}<button type="button" class="btn btn-sm" data-act="portrait-pick">${icon('image')} Choose a picture</button><label class="btn btn-sm">${icon('upload')} Add a photo<input type="file" id="b-portrait" accept="image/*" class="sr"></label>${portrait ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="portrait-clear">Remove</button>` : ''}</div></div></section>
      <section class="card"><div class="card-title"><h3>Rules for this hero</h3></div>
        <div class="field"><span>Leveling</span><div class="seg full"><button type="button" data-act="opt" data-k="xpMode" data-v="" aria-pressed="${c.xpMode !== 'xp'}">Milestones</button><button type="button" data-act="opt" data-k="xpMode" data-v="xp" aria-pressed="${c.xpMode === 'xp'}">Experience points</button></div></div>
        <div class="field"><span>Weight</span><div class="seg full">${[['simple', 'Simple'], ['variant', 'Step by step'], ['none', 'Off']].map(([v, l]) => html`<button type="button" data-act="opt" data-k="enc" data-v="${v}" aria-pressed="${(c.enc || 'simple') === v}">${l}</button>`)}</div></div>
        <div class="chips">${[['noHb', 'Hide homebrew and book content'], ['anyReq', 'Ignore requirements for feats and extra classes'], ['raceFree', 'Move the race’s ability bonuses'], ['coinWt', 'Coins weigh something']].map(([k, l]) => html`<button type="button" class="chip" data-act="opt-t" data-k="${k}" aria-pressed="${!!c[k]}">${l}</button>`)}</div></section>`;
  }
  function backgroundStep(c, d) {
    const R = D.rules;
    const more = D.gear && own(D.gear.backgrounds, c.background);
    const bg = own(R.backgrounds, c.background);
    return html`<div class="pick-cards">${Object.keys(R.backgrounds).filter((k) => !c.noHb || !R.backgrounds[k].hb).map((k) => html`<button type="button" class="pick-card" data-act="bg" data-v="${k}" aria-pressed="${c.background === k}"><b>${R.backgrounds[k].n}</b><span class="small muted">${R.backgrounds[k].skills.map(skillName).join(', ')}</span></button>`)}
        <button type="button" class="pick-card" data-act="bg" data-v="custom" aria-pressed="${c.background === 'custom'}"><b>Custom background</b><span class="small muted">Your own mix, as the rules allow</span></button></div>
      ${bg ? html`<section class="card"><div class="card-title"><h3>${bg.n}</h3></div>${bg.d ? html`<div class="prose md">${md(bg.d)}</div>` : ''}<dl class="kv"><dt>Skills</dt><dd>${bg.skills.map(skillName).join(', ') || '—'}</dd>${more && more.tools && more.tools.length ? html`<dt>Tools</dt><dd>${more.tools.join(', ')}</dd>` : ''}${more && more.langs ? html`<dt>Languages</dt><dd>${more.langs} of your choice</dd>` : ''}</dl>
        ${bg.feature && bg.feature.n ? html`<div class="prose md"><p><b>${bg.feature.n}</b></p>${md(bg.feature.d)}</div>` : ''}${d.choices.filter((x) => isBg(c, x.key)).map((x) => choice(c, d, x))}</section>` : ''}
      ${c.background === 'custom' ? html`<section class="card"><div class="card-title"><h3>Custom background</h3></div>
        <label class="field"><span>What it’s called</span><input type="text" id="bo-n" data-bgown="n" maxlength="60" value="${(c.bgOwn || {}).n || ''}" placeholder="Lighthouse keeper"></label>
        <div class="choice ${(c.bgSkills || []).length < 2 ? 'todo' : ''}"><div class="choice-head"><b>Two skills</b><span class="small">${(c.bgSkills || []).length} of 2</span></div><div class="chips">${Object.keys(R.skills).map((k) => html`<button type="button" class="chip" data-act="bg-sk" data-sk="${k}" aria-pressed="${(c.bgSkills || []).includes(k)}" ${!(c.bgSkills || []).includes(k) && (c.bgSkills || []).length >= 2 ? 'disabled' : ''}>${R.skills[k].n}</button>`)}</div></div>
        <p class="hint">And two tools or languages in all:</p><div class="grid2"><label class="field"><span>Tools</span><input type="text" id="b-tools" data-bind="moreTools" maxlength="200" list="toolNames" value="${c.moreTools || ''}"></label><label class="field"><span>Languages</span><input type="text" id="b-langs" data-bind="moreLangs" maxlength="200" list="langNames" value="${c.moreLangs || ''}"></label></div>
        <label class="field"><span>Its feature</span><textarea id="bo-d" data-bgown="d" rows="3" maxlength="3000" placeholder="What doors does it open?">${(c.bgOwn || {}).d || ''}</textarea></label>
        ${D.gear ? html`<datalist id="toolNames">${D.gear.tools.map((n) => html`<option value="${n}"></option>`)}</datalist><datalist id="langNames">${D.gear.langs.map((l) => html`<option value="${l.n}"></option>`)}</datalist>` : ''}</section>` : ''}`;
  }
  const bonusText = (b) => Core.ABILS.filter((a) => b && b[a]).map((a) => `${Core.ABIL_SHORT[a]} ${fmtMod(b[a])}`).join(', ');
  function raceStep(c, d) {
    const R = D.rules;
    const race = own(R.races, c.race);
    const sub = own(R.subraces, c.subrace);
    const more = D.gear && own(D.gear.races, c.race);
    const trait = (t) => {
      const T = R.traits[t] || { n: t, d: '' };
      return html`<div class="feature"><b>${T.n}</b><div class="prose md">${md(T.d || '')}</div></div>`;
    };
    const total = race ? Core.raceTotal(c, R) : 0;
    const spent = Core.ABILS.reduce((n, a) => n + d.racial[a], 0);
    return html`<div class="pick-cards">${Object.keys(R.races).filter((k) => !c.noHb || !R.races[k].hb).map((k) => html`<button type="button" class="pick-card" data-act="race" data-v="${k}" aria-pressed="${c.race === k}">${emblem(Pics.forName(R.races[k].n))}<b>${R.races[k].n}</b><span class="small muted">${[bonusText(R.races[k].bonus), R.races[k].choose ? `+1 to ${R.races[k].choose} others` : '', R.races[k].speed + ' ft'].filter(Boolean).join(' · ')}</span></button>`)}</div>
      ${race ? html`<section class="card"><div class="card-title"><h3>${sub ? sub.n : race.n}</h3><span class="small muted">${race.size} · ${race.speed} ft</span></div>
        ${race.d ? html`<div class="prose md">${md(race.d)}</div>` : ''}
        ${race.subs.length ? html`<div class="field"><span>Kind</span><div class="chips">${race.subs.map((s) => html`<button type="button" class="chip" data-act="subrace" data-v="${s}" aria-pressed="${c.subrace === s}">${R.subraces[s].n}${bonusText(R.subraces[s].bonus) ? ' · ' + bonusText(R.subraces[s].bonus) : ''}</button>`)}<button type="button" class="chip" data-act="subrace" data-v="" aria-pressed="${!c.subrace}">None</button></div></div>` : ''}
        ${c.raceFree ? html`<div class="choice ${spent < total ? 'todo' : ''}"><div class="choice-head"><b>Ability bonuses, moved</b><span class="small">${spent} of ${total}</span></div><div class="chips">${Core.ABILS.map((a) => html`<span class="chip"><span>${Core.ABIL_SHORT[a]} ${fmtMod(d.racial[a])}</span> <button type="button" class="mini" data-act="race-mv" data-ab="${a}" data-d="-1" ${d.racial[a] > 0 ? '' : 'disabled'} aria-label="Less">−</button><button type="button" class="mini" data-act="race-mv" data-ab="${a}" data-d="1" ${d.racial[a] < 2 && spent < total ? '' : 'disabled'} aria-label="More">+</button></span>`)}</div></div>`
          : race.choose ? html`<div class="choice ${(c.raceChoice || []).length < race.choose ? 'todo' : ''}"><div class="choice-head"><b>+1 to ${race.choose} abilities</b><span class="small">${(c.raceChoice || []).length} of ${race.choose}</span></div><div class="chips">${Core.ABILS.filter((a) => !race.bonus[a]).map((a) => html`<button type="button" class="chip" data-act="race-ab" data-ab="${a}" data-n="${race.choose}" aria-pressed="${(c.raceChoice || []).includes(a)}" ${!(c.raceChoice || []).includes(a) && (c.raceChoice || []).length >= race.choose ? 'disabled' : ''}>${Core.ABIL_NAME[a]}</button>`)}</div></div>` : ''}
        ${c.race === 'dragonborn' ? html`<div class="choice ${c.ancestry ? '' : 'todo'}"><div class="choice-head"><b>Draconic ancestry</b></div><div class="chips">${Object.keys(R.traits).filter((k) => k.startsWith('draconic-ancestry-')).map((k) => html`<button type="button" class="chip" data-act="ancestry" data-v="${k}" aria-pressed="${c.ancestry === k}">${R.traits[k].n.replace(/^Draconic Ancestry \((.*)\)$/, '$1')} · ${R.traits[k].breath.type.toLowerCase()} ${R.traits[k].breath.shape}</button>`)}</div></div>` : ''}
        ${c.race === 'half-elf' ? html`<div class="choice ${(c.raceSkills || []).length < 2 ? 'todo' : ''}"><div class="choice-head"><b>Skill Versatility</b><span class="small">${(c.raceSkills || []).length} of 2</span></div><div class="chips">${Object.keys(R.skills).map((k) => html`<button type="button" class="chip" data-act="race-sk" data-sk="${k}" aria-pressed="${(c.raceSkills || []).includes(k)}" ${!(c.raceSkills || []).includes(k) && (c.raceSkills || []).length >= 2 ? 'disabled' : ''}>${R.skills[k].n}</button>`)}</div></div>` : ''}
        ${d.choices.filter((x) => isRace(c, x.key)).map((x) => choice(c, d, x))}
        ${Core.raceTraitIds(c, R).map(trait)}
        ${more ? html`<details class="fold" data-fold="race-more"><summary>Age, size and language</summary><div class="fold-in prose md">${md([more.age, more.align, more.size, more.lang].filter(Boolean).join('\n\n'))}</div></details>` : ''}</section>` : ''}`;
  }
  function abilitiesStep(c, d) {
    const cost = c.method === 'buy' ? Core.pointBuyCost(c.base) : null;
    const pool = c.method === 'array' ? Core.STANDARD_ARRAY : Array.isArray(c.rolled) ? c.rolled : [];
    const best = (BEST[c.cls] || '').split(' ').slice(0, 2);
    const cell = (a) => {
      const v = c.base[a];
      if (c.method === 'array' || (c.method === 'roll' && pool.length)) return html`<select id="b-${a}" data-base="${a}" aria-label="${Core.ABIL_NAME[a]} score">${[...new Set(pool)].sort((x, y) => y - x).map((n) => html`<option value="${n}" ${n === v ? 'selected' : ''}>${n}</option>`)}</select>`;
      if (c.method === 'buy') {
        const up = v < 15 && cost != null && cost + (Core.POINT_COST[v + 1] - Core.POINT_COST[v]) <= PB_BUDGET;
        return html`<div class="stepper"><button type="button" data-act="pb" data-ab="${a}" data-d="-1" ${v > 8 ? '' : 'disabled'} aria-label="Lower">−</button><span class="val num">${v}</span><button type="button" data-act="pb" data-ab="${a}" data-d="1" ${up ? '' : 'disabled'} aria-label="Raise">+</button></div>`;
      }
      if (c.method === 'roll') return html`<span class="muted">—</span>`;
      return html`<input type="number" id="b-${a}" data-base="${a}" min="1" max="30" value="${v}" inputmode="numeric" aria-label="${Core.ABIL_NAME[a]} score">`;
    };
    return html`<section class="card"><div class="card-title"><h3>Ability scores</h3><span class="small muted num">${c.method === 'buy' ? `${PB_BUDGET - num(cost)} of ${PB_BUDGET} points left` : ''}</span></div>
      <div class="seg full wrap">${[['array', 'Standard array'], ['buy', 'Point buy'], ['roll', 'Roll'], ['manual', 'Type them']].map(([m, l]) => html`<button type="button" data-act="method" data-m="${m}" aria-pressed="${c.method === m}">${l}</button>`)}</div>
      ${c.method === 'roll' ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="roll-scores">${icon('d20')} ${pool.length ? 'Roll again' : 'Roll six scores'}</button><span class="hint">4d6, drop the lowest, six times. Rolls go to the shared log.</span></div>` : ''}
      <div class="ab-table"><div class="ab-row head"><span></span><span>Base</span><span>Race</span><span>Other</span><span>Total</span></div>${Core.ABILS.map((a) => {
        const other = d.scores[a] - num(c.base[a], 10) - d.racial[a];
        return html`<div class="ab-row"><b title="${Core.ABIL_NAME[a]}">${Core.ABIL_SHORT[a]}${best.includes(a) ? html`<span class="star" title="Matters most for this class">${icon('star')}</span>` : ''}</b>${cell(a)}<span class="rc">${d.racial[a] ? fmtMod(d.racial[a]) : '—'}</span><span class="rc">${other ? fmtMod(other) : '—'}</span><span><span class="tot" style="display:block">${d.scores[a]}</span><span class="md" style="display:block">${fmtMod(d.mods[a])}</span></span></div>`;
      })}</div>
      ${best.length > 1 ? html`<p class="hint"><span class="star">${icon('star')}</span> matters most for this class. “Other” is improvements, feats and items.</p><button type="button" class="btn btn-ghost btn-sm" data-act="best">Arrange them for this class</button>` : ''}</section>`;
  }
  const ABOUT = [['str', 'Hitting with heavy weapons, lifting, climbing'], ['dex', 'Armor class, bows, light blades, sneaking'], ['con', 'Hit points, keeping spells going'], ['int', 'Knowledge, wizard magic'], ['wis', 'Noticing things, cleric and druid magic'], ['cha', 'Persuading, bard, sorcerer, warlock and paladin magic']];

  /* starting equipment: the class's choices, the background's, or gold instead */
  const itemName = (i) => (Hero.gearBy(i) || { n: titleCase(i.replace(/-/g, ' ')) }).n;
  const startOf = (c) => {
    const G = D.gear;
    const k = G && own(G.classes, c.cls);
    const b = G && own(G.backgrounds, c.background);
    const C = own(D.rules.classes, c.cls);
    return { cls: k ? { gear: k.gear, start: k.start } : null, clsText: C && C.hb ? C.gear : '', bg: b && b.start ? { gear: b.gear, start: b.start, gp: b.gp } : null, bgText: (b && b.gearText) || '' };
  };
  function startChoices(c, part, G) {
    const st = c.start || {};
    return G.start.map((s, i) => {
      const at = part + i;
      const on = Math.min(num((st.o || {})[at]), s.o.length - 1);
      return html`<div class="choice">${s.o.length > 1 ? html`<div class="opts">${s.o.map((o, j) => html`<div class="opt ${on === j ? 'on' : ''}"><div class="opt-top"><button type="button" class="opt-pick" data-act="st-o" data-k="${at}" data-v="${j}" aria-pressed="${on === j}"><span class="box">${on === j ? icon('check') : ''}</span><span class="nm">${o.map((x) => (Array.isArray(x) ? `${x[1] > 1 ? x[1] + ' × ' : ''}${itemName(x[0])}` : `${x.n > 1 ? x.n + ' × any' : 'Any'} of: ${x.cat.replace(/-/g, ' ')}`)).join(', ')}</span></button></div></div>`)}</div>` : ''}
        ${s.o[on].map((x, xi) => (Array.isArray(x) ? (s.o.length > 1 ? '' : html`<p>${itemName(x[0])}</p>`) : Array.from({ length: x.n }, (y, k) => {
          const key = `${at}-${on}-${xi}-${k}`;
          const list = (D.gear.cats[x.cat] || []).slice().sort((a, b) => itemName(a).localeCompare(itemName(b)));
          return html`<label class="field"><span>${titleCase(x.cat.replace(/-/g, ' ')).replace(/s$/, '')}</span><select id="stc-${key}" data-stc="${key}">${list.map((g) => html`<option value="${g}" ${((st.c || {})[key] || list[0]) === g ? 'selected' : ''}>${itemName(g)}</option>`)}</select></label>`;
        })))}</div>`;
    });
  }
  // the finished list of things a new hero starts with
  function startItems(c) {
    const st = c.start || {};
    if (st.mode === 'gold' || st.mode === 'none' || !D.gear) return { inv: [], gp: st.mode === 'gold' ? Math.max(0, Math.floor(num(st.gp))) : 0 };
    const G = startOf(c);
    const inv = [];
    const put = (i, n) => {
      const g = Hero.gearBy(i);
      if (g && g.has) return inv.push(...Hero.unpack(g));
      inv.push(g ? Hero.newItem({ gear: g }, n) : Hero.newItem({ name: itemName(i) }, n));
    };
    const side = (part, x) => {
      if (!x) return;
      x.gear.forEach(([i, n]) => put(i, n));
      x.start.forEach((s, i) => {
        const at = part + i;
        const on = Math.min(num((st.o || {})[at]), s.o.length - 1);
        s.o[on].forEach((y, xi) => {
          if (Array.isArray(y)) return put(y[0], y[1]);
          for (let k = 0; k < y.n; k++) {
            const list = (D.gear.cats[y.cat] || []).slice().sort((a, b) => itemName(a).localeCompare(itemName(b)));
            put((st.c || {})[`${at}-${on}-${xi}-${k}`] || list[0], 1);
          }
        });
      });
    };
    side('c', G.cls);
    side('b', G.bg);
    [G.clsText, G.bgText].forEach((t) => textItems(t).forEach((it) => inv.push(it)));
    // the same thing twice becomes one line, and what's worn or wielded is ready
    const out = [];
    inv.forEach((it) => {
      const same = out.find((x) => x.g && x.g === it.g && !it.in && !x.in && !Hero.isBox(it));
      if (same) same.q += it.q;
      else out.push(it);
    });
    const R = D.rules;
    let armor = false;
    out.forEach((it) => {
      if (own(R.weapons, it.g)) it.eq = 1;
      if (it.g === 'shield') it.eq = 1;
      if (own(R.armor, it.g) && it.g !== 'shield' && !armor && own(R.classes, c.cls) && R.classes[c.cls].armor.includes(R.armor[it.g].cat)) {
        it.eq = 1;
        armor = true;
      }
    });
    const gp = G.bg ? num(G.bg.gp) : num(((D.gear.backgrounds || {})[c.background] || {}).gp);
    return { inv: out, gp };
  }
  // "a shortbow, 20 arrows and a backpack" from a book entry; lists with choices in them are left to the player
  function textItems(t) {
    const s = String(t || '');
    if (!s || /\bor\b|\(a\)/i.test(s)) return [];
    return s.split(/,|;|\band\b/).map((x) => x.trim()).filter(Boolean).slice(0, 40).map((x) => {
      const m = /^(?:(\d+)|an?|the|one|two)?\s*(.+)$/i.exec(x);
      const n = m[1] ? Number(m[1]) : /^two\b/i.test(x) ? 2 : 1;
      const name = m[2].replace(/\.$/, '');
      const found = Hero.findItem(name);
      const again = found.name ? Hero.findItem(name.replace(/s$/, '')) : found;
      return Hero.newItem(again.name ? { name } : again, n);
    });
  }
  function gearStep(c, d) {
    const R = D.rules;
    const st = c.start || {};
    const G = startOf(c);
    const mode = st.mode || 'gear';
    const opt = (v, label, x) => html`<option value="${v}" ${String(v) === String(x) ? 'selected' : ''}>${label}</option>`;
    const wq = (H.q.weapon || '').toLowerCase();
    const quick = html`<details class="fold" data-fold="quick-gear" ${(c.armor && c.armor !== 'none') || c.shield || (c.weapons || []).length ? 'open' : ''}><summary>Armor and weapons without an inventory</summary><div class="fold-in"><p class="hint">A shortcut for the numbers only. Things in the inventory do the same, with weight and explanations.</p>
      <div class="grid2"><label class="field"><span>Armor</span><select id="b-armor" data-field="armor">${opt('none', 'No armor', c.armor)}${['Light', 'Medium', 'Heavy'].map((cat) => html`<optgroup label="${cat} armor">${Object.keys(R.armor).filter((k) => R.armor[k].cat === cat).map((k) => opt(k, `${R.armor[k].n} · AC ${R.armor[k].base}`, c.armor))}</optgroup>`)}</select></label><label class="field" style="align-content:end"><span>Shield</span><button type="button" class="chip" data-act="shield" aria-pressed="${!!c.shield}">${c.shield ? 'Shield (+2 AC)' : 'No shield'}</button></label></div>
      <input type="search" id="weaponQ" data-q="weapon" placeholder="Find a weapon" value="${H.q.weapon || ''}" aria-label="Find a weapon"><div class="chips">${Object.keys(R.weapons).filter((k) => !wq || R.weapons[k].n.toLowerCase().includes(wq)).map((k) => html`<button type="button" class="chip" data-act="weapon" data-w="${k}" aria-pressed="${(c.weapons || []).includes(k)}">${R.weapons[k].n}</button>`)}</div></div></details>`;
    const bonus = html`<section class="card"><div class="card-title"><h3>Custom trackers</h3><button type="button" class="btn btn-sm" data-act="res-add">${icon('plus')} Add</button></div>
      ${(c.customRes || []).length ? c.customRes.map((r, i) => html`<div class="grid2"><input type="text" id="cr-n-${i}" data-res="${i}" data-k="n" value="${r.n}" placeholder="Luck points" aria-label="Tracker name"><div class="btn-row"><input type="number" id="cr-m-${i}" data-res="${i}" data-k="max" value="${r.max}" min="1" max="999" style="width:90px" aria-label="Uses"><button type="button" class="btn btn-ghost btn-sm" data-act="res-del" data-i="${i}" aria-label="Remove tracker">${icon('trash')}</button></div>
        <select id="cr-r-${i}" data-res="${i}" data-k="reset" aria-label="Comes back">${RESET_OPTS.map(([v, l]) => html`<option value="${v}" ${(r.reset || 'long') === v ? 'selected' : ''}>${l}</option>`)}</select><input type="text" id="cr-g-${i}" data-res="${i}" data-k="regain" value="${r.regain || ''}" maxlength="20" placeholder="How many back: empty = all, 1, or 1d6+1" aria-label="How many come back"></div>`) : html`<p class="hint">For anything the sheet doesn’t track by itself.</p>`}
      <div class="grid2"><label class="field"><span>Extra AC</span><input type="number" id="b-acb" data-bind="acBonus" min="-5" max="10" value="${c.acBonus || 0}" inputmode="numeric"></label><label class="field"><span>Extra speed (ft)</span><input type="number" id="b-spb" data-bind="speedBonus" min="-30" max="60" step="5" value="${c.speedBonus || 0}" inputmode="numeric"></label></div></section>`;
    if (H.editId) return html`<section class="card"><div class="card-title"><h3>Inventory</h3></div><p class="prose">What ${c.name || 'this hero'} carries is on the sheet, under Gear, so it’s always up to date.</p>${quick}</section>${bonus}`;
    return html`<section class="card"><div class="card-title"><h3>Starting equipment</h3></div>
        <div class="seg full">${[['gear', 'Take the equipment'], ['gold', 'Take gold'], ['none', 'Nothing yet']].map(([v, l]) => html`<button type="button" data-act="st-mode" data-v="${v}" aria-pressed="${mode === v}">${l}</button>`)}</div>
        ${mode === 'gold' ? html`<label class="field"><span>Gold pieces</span><div class="btn-row nowrap"><input type="number" id="st-gp" data-stgp="1" min="0" max="100000" value="${st.gp || ''}" inputmode="numeric"></div></label><p class="hint">Your DM says how much. Buy things with “Add an item” below; coins don’t go down by themselves here.</p>` : ''}
        ${mode === 'gear' ? html`${!own(R.classes, c.cls) ? html`<p class="hint">Choose a class first.</p>` : ''}
          ${G.cls ? html`<div class="label">From the class</div>${G.cls.gear.length ? html`<p>${G.cls.gear.map(([i, n]) => (n > 1 ? n + ' × ' : '') + itemName(i)).join(', ')}</p>` : ''}${startChoices(c, 'c', G.cls)}` : ''}
          ${G.clsText ? html`<div class="label">From the class</div><p class="prose">${G.clsText}</p>` : ''}
          ${G.bg ? html`<div class="label">From the background</div><p>${G.bg.gear.map(([i, n]) => (n > 1 ? n + ' × ' : '') + itemName(i)).concat(G.bg.gp ? [G.bg.gp + ' gp'] : []).join(', ')}</p>${startChoices(c, 'b', G.bg)}` : ''}
          ${G.bgText ? html`<div class="label">From the background</div><p class="prose">${G.bgText}</p>` : ''}
          ${[G.clsText, G.bgText].some((t) => t && !textItems(t).length) ? html`<p class="hint">This list has choices in it, so add the things you pick below.</p>` : ''}` : ''}</section>
      <section class="card"><div class="card-title"><h3>Also carried</h3><button type="button" class="btn btn-sm" data-act="inv-browse">${icon('plus')} Add an item</button></div>
        ${(c.inv || []).length ? html`<div class="list">${c.inv.map((it, i) => html`<div class="row"><span class="main"><button type="button" class="linkish" data-act="inv-open" data-i="${i}">${it.q > 1 ? it.q + ' × ' : ''}${it.n}</button></span><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="inv-del" data-i="${i}" aria-label="Remove ${it.n}">${icon('trash')}</button></div>`)}</div>` : html`<p class="hint">Anything else: every item comes with its full explanation.</p>`}</section>
      <section class="card">${quick}</section>${bonus}`;
  }
  function storyStep(c) {
    const more = D.gear && own(D.gear.backgrounds, c.background);
    const ideas = more ? [['traits', 'Personality'], ['ideals', 'Ideals'], ['bonds', 'Bonds'], ['flaws', 'Flaws']].filter(([k]) => (more[k] || []).length) : [];
    return html`${ideas.length ? html`<section class="card"><div class="card-title"><h3>Ideas from the background</h3><button type="button" class="btn btn-sm" data-act="ideas">${icon('d20')} Pick for me</button></div>${ideas.map(([k, l]) => html`<details class="fold" data-fold="idea-${k}"><summary>${l}</summary><div class="fold-in"><div class="opts">${more[k].map((t, i) => html`<button type="button" class="opt-pick" data-act="idea" data-k="${k}" data-i="${i}" aria-pressed="${String((c.story || {})[k] || '').includes(t)}"><span class="box">${String((c.story || {})[k] || '').includes(t) ? icon('check') : ''}</span><span class="nm">${t}</span></button>`)}</div></div></details>`)}</section>` : ''}
      <section class="card"><div class="card-title"><h3>Story</h3></div>${Hero.storyFields(Object.assign({ align: c.align }, c.story || {}))}</section>`;
  }
  function finishStep(c, d, left) {
    const open = STEPS.filter(([k]) => left[k] && left[k].length);
    return html`<section class="card"><div class="hero-head">${disc(c.name, c.color, c.portrait, 'lg')}<div class="main"><div class="hero-name">${c.name || 'Unnamed hero'}</div><div class="hero-sub">Level ${d.level} ${d.raceName} ${own(D.rules.classes, c.cls) ? d.classes.map((p) => p.n + (d.classes.length > 1 ? ' ' + p.level : '') + (p.sub ? ` (${p.sub})` : '')).join(' / ') : ''}${d.bgName ? ' · ' + d.bgName : ''}</div></div></div>
        <div class="statline"><div class="stat"><span class="k">Hit points</span><span class="v">${d.hpMax}</span></div><div class="stat"><span class="k">Speed</span><span class="v">${d.speed}</span></div><div class="stat"><span class="k">Initiative</span><span class="v">${fmtMod(d.init)}</span></div><div class="stat"><span class="k">Proficiency</span><span class="v">${fmtMod(d.pb)}</span></div>${d.cast ? html`<div class="stat"><span class="k">Spell DC</span><span class="v">${d.cast.dc}</span></div>` : ''}</div>
        <div class="statline">${Core.ABILS.map((a) => html`<div class="stat"><span class="k">${Core.ABIL_SHORT[a]}</span><span class="v">${d.scores[a]}</span></div>`)}</div></section>
      ${open.length ? html`<section class="card"><div class="card-title"><h3>Still to choose</h3>${H.editId || !own(D.rules.classes, c.cls) ? '' : html`<button type="button" class="btn btn-sm" data-act="fill">Fill in the rest for me</button>`}</div><div class="list">${open.map(([k, l]) => html`<button type="button" class="row tap" data-act="step" data-v="${k}"><span class="mark">!</span><span class="main"><span class="title" style="display:block">${l}</span><span class="sub" style="display:block;white-space:normal">${[...new Set(left[k])].join(', ')}</span></span></button>`)}</div><p class="hint">You can save now and choose later: the sheet reminds you.</p></section>` : html`<p class="hint">Everything is chosen.</p>`}`;
  }

  /* ------------------------------------------------ level up */
  function levelInto(key) {
    const b = H.up.base;
    const c = Store.clone(b);
    c.level = Math.min(20, num(b.level, 1) + 1);
    if (key !== c.cls) {
      const m = (c.multi || []).find((x) => x.cls === key);
      if (m) m.level = num(m.level) + 1;
      else c.multi = (c.multi || []).concat([{ cls: key, level: 1, subclass: '' }]);
    }
    H.up.cls = key;
    H.draft = c;
    syncAsi(c);
  }
  function upHtml(c, d) {
    const R = D.rules;
    const was = derive(H.up.base);
    const parts = Core.classParts(c, R);
    const p = parts.find((x) => x.key === H.up.cls) || parts[0];
    const used = new Set();
    const cast = d.casts.find((k) => k.cls === p.key);
    const oldCast = was.casts.find((k) => k.cls === p.key);
    const first = p.level === 1 && !p.main;
    const rows = classFeatures(c, d, p, (l) => l === p.level, used);
    const newSub = p.sub && !was.classes.some((x) => x.key === p.key && x.sub);
    const changes = [];
    const say = (l, a, b) => String(a) !== String(b) && changes.push([l, a, b]);
    say('Hit points', was.hpMax, d.hpMax);
    say('Proficiency bonus', fmtMod(was.pb), fmtMod(d.pb));
    say('Speed', was.speed + ' ft', d.speed + ' ft');
    say('Attacks per Attack action', 1 + was.extraAttacks, 1 + d.extraAttacks);
    d.resources.forEach((r) => {
      const o = was.resources.find((x) => x.key === r.key);
      const t = (x) => (!x ? 'new' : x.reset === 'none' ? 'no limit' : x.max + (x.die ? ' × ' + x.die : ''));
      say(r.n.replace(/\s*\(.*\)$/, ''), t(o), t(r));
    });
    const slotTxt = (x) => (x ? x.slots.map((n, i) => (n ? `${n} × ${ord(i + 1)}` : '')).filter(Boolean).join(', ') || 'none' : 'none');
    say('Spell slots', slotTxt(was.cast), slotTxt(d.cast));
    if (cast) {
      say('Cantrips', oldCast ? oldCast.cantrips : 0, cast.cantrips);
      say(cast.known ? 'Spells known' : 'Spells prepared', oldCast ? oldCast.known || oldCast.prepared : 0, cast.known || cast.prepared);
    }
    d.classSpecific.forEach(([n, v]) => {
      const o = was.classSpecific.find((x) => x[0] === n);
      say(n, o ? o[1] : 'new', v);
    });
    // choices that grew: a third maneuver, another invocation
    const grown = d.choices.filter((x) => !used.has(x.key) && (cur(c, x.key).length < x.n || (was.choices.find((y) => y.key === x.key) || { n: 0 }).n < x.n));
    const slots = slotsOf(c).filter((s) => s.cls === p.key && s.lvl === p.level);
    const hpKey = p.key + '-' + p.level;
    const roll = num((c.hpRolls || {})[hpKey]);
    const avg = Math.floor(p.C.hd / 2) + 1;
    return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="build-cancel">${icon('back')} Back to sheet</button><h2>Level ${d.level}</h2></div>
      <section class="card"><div class="card-title"><h3>${c.name || 'Your hero'} reaches level ${d.level}</h3></div>
        <div class="field"><span>The new level goes to</span><div class="chips">${Core.classParts(H.up.base, R).map((x) => html`<button type="button" class="chip" data-act="up-cls" data-v="${x.key}" aria-pressed="${H.up.cls === x.key}">${x.C.n} ${x.level + 1}</button>`)}${first ? html`<button type="button" class="chip" aria-pressed="true">${p.C.n} 1</button>` : ''}<button type="button" class="chip" data-act="multi-open" aria-expanded="${H.browse === 'multi'}">${icon('plus')} Another class</button></div></div>
        ${H.browse === 'multi' ? classCards(H.up.base, 'multi-add', Core.classParts(H.up.base, R).map((x) => x.key)) : ''}
        ${c.hpMode === 'manual' ? html`<p class="hint">This hero’s hit points are typed in by hand: change them below.</p><label class="field"><span>Max hit points</span><input type="number" id="b-hp" data-bind="hpManual" min="1" max="999" value="${c.hpManual}" inputmode="numeric"></label>` : html`<div class="choice"><div class="choice-head"><b>Hit points</b><span class="small">d${p.C.hd} ${fmtMod(d.mods.con)}</span></div><div class="chips"><button type="button" class="chip" data-act="up-hp" data-v="avg" aria-pressed="${!roll}">Take the average (${avg})</button><button type="button" class="chip" data-act="up-hp" data-v="roll" aria-pressed="${!!roll}" ${roll ? 'disabled' : ''}>${roll ? 'Rolled ' + roll : 'Roll d' + p.C.hd}</button></div></div>`}
        ${changes.length ? html`<div class="label">What changes</div><dl class="kv">${changes.map(([l, a, b]) => html`<dt>${l}</dt><dd>${a === 'new' ? html`<b>${b}</b> (new)` : html`${a}, now <b>${b}</b>`}</dd>`)}</dl>` : ''}</section>
      <section class="card"><div class="card-title"><h3>New at ${p.C.n} level ${p.level}</h3></div>
        ${first ? trainingHtml(p) : ''}
        ${p.C.subs.some((s) => s.start === p.level) || (!p.sub && p.C.subs.some((s) => p.level >= s.start)) || newSub ? subclassChoice(c, p) : ''}
        ${rows.length ? rows : slots.length ? '' : html`<p class="hint">No new feature at this level, but the numbers above go up.</p>`}
        ${grown.map((x) => choice(c, d, x))}
        ${d.styleSlots > (c.styles || []).filter((x) => d.styleOptions.includes(x)).length && !used.has('style') ? styleChoice(c, d) : ''}${d.expertiseSlots > was.expertiseSlots && !used.has('exp') ? expertChoice(c, d) : ''}</section>
      ${cast ? html`<section class="card">${spellManager(c, d, cast)}${cast.known ? html`<p class="hint">When a hero who knows spells levels up, one known spell can be swapped for another: untick it and pick the new one.</p>` : ''}</section>` : ''}
      <div class="save-bar"><button type="button" class="btn btn-ghost" data-act="build-cancel">Not now</button><button type="button" class="btn btn-primary" data-act="build-save">${icon('check')} Level up</button></div>`;
  }

  /* ------------------------------------------------ the page */
  function page() {
    const R = D.rules;
    const c = H.draft;
    if (!R || !c) return html`<div class="empty"><h3>Opening the rulebook…</h3></div>`;
    if (!D.features) Store.loadData('features').catch(() => {});
    // a class that was deleted (or a draft from older data) can't be built on
    if (c.cls && !own(R.classes, c.cls)) {
      c.cls = '';
      c.subclass = '';
      setTimeout(() => toast('This hero’s class isn’t on this table any more. Pick the class you want.', 'warn'), 0);
    }
    syncAsi(c);
    const d = derive(c);
    if (H.up) return upHtml(c, d);
    const left = todo(c, d);
    const at = STEPS.findIndex(([k]) => k === H.step);
    const step = STEPS[at] ? H.step : 'start';
    const body = { start: startStep, class: classStep, background: backgroundStep, race: raceStep, abilities: abilitiesStep, gear: gearStep, story: storyStep, finish: finishStep }[step](c, d, left);
    return html`<div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="build-cancel">${icon('back')} ${H.editId ? 'Back to sheet' : 'Heroes'}</button><h2>${c.name || (H.editId ? 'Edit hero' : 'New hero')}</h2></div>
      <nav class="steps" aria-label="Steps">${STEPS.map(([k, l], i) => html`<button type="button" class="step" data-act="step" data-v="${k}" ${k === step ? raw('aria-current="step"') : ''}><span class="n">${left[k] && left[k].length && k !== step && (H.editId || i < at || H.been[k]) ? html`<span class="mark">!</span>` : i + 1}</span>${l}</button>`)}</nav>
      <div class="build-body">${body}${step === 'abilities' ? html`<details class="fold" data-fold="about-ab"><summary>What each ability is for</summary><div class="fold-in"><dl class="kv">${ABOUT.map(([a, t]) => html`<dt>${Core.ABIL_NAME[a]}</dt><dd>${t}</dd>`)}</dl></div></details>` : ''}</div>
      <div class="save-bar">${at > 0 ? html`<button type="button" class="btn btn-ghost" data-act="step" data-v="${STEPS[at - 1][0]}">${STEPS[at - 1][1]}</button>` : html`<button type="button" class="btn btn-ghost" data-act="build-reset">${H.editId ? 'Undo changes' : 'Start over'}</button>`}
        ${step !== 'finish' ? html`<button type="button" class="btn ${H.editId ? '' : 'btn-primary'}" data-act="step" data-v="${STEPS[at + 1][0]}">Next: ${STEPS[at + 1][1]}</button>` : ''}${H.editId || step === 'finish' ? html`<button type="button" class="btn btn-primary" data-act="build-save">${icon('check')} ${H.editId ? 'Save changes' : 'Create hero'}</button>` : ''}</div>`;
  }

  /* ------------------------------------------------ filling things in */
  const NAME_A = ['Al', 'Bra', 'Cor', 'Da', 'El', 'Fen', 'Gar', 'Ha', 'Is', 'Jo', 'Ka', 'Lin', 'Mar', 'Nor', 'Or', 'Per', 'Quin', 'Ro', 'Sa', 'Tor', 'Ul', 'Ve', 'Wil', 'Yar', 'Zel'];
  const NAME_B = ['a', 'an', 'ara', 'dor', 'drin', 'en', 'ia', 'ian', 'ik', 'ina', 'is', 'mir', 'na', 'o', 'ric', 'sa', 'tan', 'th', 'wyn'];
  const NAME_C = ['Ash', 'Black', 'Bright', 'Cinder', 'Deep', 'Ever', 'Frost', 'Gold', 'High', 'Iron', 'Oak', 'Raven', 'Storm', 'Thorn', 'Winter'];
  const NAME_D = ['bark', 'brook', 'fall', 'field', 'foot', 'hand', 'mantle', 'song', 'spear', 'stone', 'vale', 'ward', 'water', 'wind'];
  const newName = () => `${pick1(NAME_A)}${pick1(NAME_B)} ${pick1(NAME_C)}${pick1(NAME_D)}`;
  const order = (c) => {
    const known = (BEST[c.cls] || '').split(' ').filter(Boolean);
    const C = own(D.rules.classes, c.cls);
    return [...new Set(known.concat(C && C.cast ? [C.cast] : [], (C && C.saves) || [], ['con', 'dex', 'wis', 'str', 'cha', 'int']))];
  };
  function arrange(c, vals) {
    const v = vals.slice().sort((a, b) => b - a);
    order(c).forEach((a, i) => (c.base[a] = v[i]));
  }
  // make every choice that isn't made yet; "any" picks at random, otherwise the sensible or first option
  function fill(c, any) {
    const R = D.rules;
    const some = (list, n) => {
      const l = list.slice();
      const out = [];
      while (out.length < n && l.length) out.push(...l.splice(any ? Core.rollDie(l.length) - 1 : 0, 1));
      return out;
    };
    if (!String(c.name || '').trim()) c.name = newName();
    if (!own(R.classes, c.cls)) c.cls = pick1(Object.keys(R.classes).filter((k) => !R.classes[k].hb));
    if (!own(R.races, c.race)) c.race = pick1(Object.keys(R.races).filter((k) => !R.races[k].hb));
    const race = R.races[c.race];
    if (!c.subrace && race.subs.length) c.subrace = some(race.subs, 1)[0];
    if (!own(R.backgrounds, c.background) && c.background !== 'custom') c.background = any ? pick1(Object.keys(R.backgrounds).filter((k) => !R.backgrounds[k].hb)) : Object.keys(R.backgrounds)[0];
    if (c.background === 'custom' && (c.bgSkills || []).length < 2) c.bgSkills = some(Object.keys(R.skills), 2);
    if (c.race === 'dragonborn' && !c.ancestry) c.ancestry = pick1(Object.keys(R.traits).filter((k) => k.startsWith('draconic-ancestry-')));
    if (c.method === 'roll' && !Array.isArray(c.rolled)) c.method = 'array';
    if (c.method === 'buy' && Core.pointBuyCost(c.base) === 0) order(c).forEach((a, i) => (c.base[a] = [15, 14, 13, 12, 10, 8][i]));
    if (race.choose) c.raceChoice = [...new Set((c.raceChoice || []).concat(order(c).filter((a) => !race.bonus[a])))].slice(0, race.choose);
    const C = R.classes[c.cls];
    const bg = Core.backgroundSkills(c, R);
    const rs = Core.racialSkills(c, R);
    if (c.race === 'half-elf') c.raceSkills = [...new Set((c.raceSkills || []).concat(some(Object.keys(R.skills).filter((k) => !bg.has(k)), 6)))].slice(0, 2);
    if (C.skills) {
      const had = (c.skills || []).filter((k) => C.skills.from.includes(k));
      c.skills = had.concat(some(C.skills.from.filter((k) => !had.includes(k) && !bg.has(k) && !rs.has(k) && !(c.raceSkills || []).includes(k)), C.skills.choose - had.length));
    }
    const setSub = (p) => {
      if (p.sub) return;
      const l = p.C.subs.filter((s) => p.level >= s.start && !s.hb);
      if (l.length) setSubclass(c, p.key, some(l, 1)[0].i);
    };
    Core.classParts(c, R).forEach(setSub);
    slotsOf(c).filter((s) => s.on).forEach((s) => {
      const v = c.asiAt[s.key];
      if (v && (v.k === 'feat' ? v.f : (v.a || []).filter(Boolean).length === 2)) return;
      syncAsi(c);
      const d = derive(c);
      const a = order(c).find((x) => d.scores[x] < 19) || order(c).find((x) => d.scores[x] < 20) || 'con';
      c.asiAt[s.key] = { k: 'asi', a: [a, d.scores[a] === 19 ? order(c).find((x) => x !== a && d.scores[x] < 20) || a : a] };
    });
    for (let i = 0; i < 6; i++) {
      syncAsi(c);
      const d = derive(c);
      if (d.styleSlots) c.styles = [...new Set((c.styles || []).filter((x) => d.styleOptions.includes(x)).concat(some(d.styleOptions.filter((x) => !(c.styles || []).includes(x)), 9)))].slice(0, d.styleSlots);
      const profs = Object.keys(d.skills).filter((k) => d.skills[k].prof);
      if (d.expertiseSlots) c.expertise = [...new Set((c.expertise || []).filter((k) => profs.includes(k)).concat(some(profs, profs.length)))].slice(0, d.expertiseSlots);
      let did = false;
      d.choices.forEach((x) => {
        const have = cur(c, x.key).slice(0, x.n);
        if (have.length >= x.n) return;
        const lvl = x.cl ? (d.classes.find((p) => p.key === x.cl) || d).level : d.level;
        let pool = x.from || [];
        if (x.kind === 'options') pool = x.options.filter((o) => o.min <= lvl).map((o) => o.id);
        if (x.kind === 'skills') pool = x.from.filter((k) => !d.skills[k].prof);
        if (x.kind === 'abilities') pool = order(c).filter((a) => x.from.includes(a));
        if (x.kind === 'langs') pool = (x.from || (D.gear ? D.gear.langs.filter((l) => l.k === 'Standard').map((l) => l.n) : [])).filter((l) => !d.profs.langs.includes(l));
        if (x.kind === 'tools') pool = (x.from || (D.gear ? D.gear.tools : [])).filter((l) => !d.profs.tools.includes(l));
        if (x.kind === 'spells') pool = (D.spells || []).filter((sp) => sp.lvl <= (x.maxLvl === 'slot' ? (d.cast ? d.cast.maxLvl : 1) : x.maxLvl) && !sp.hb && (x.list ? x.list.includes(sp.i) : x.from === 'any' || sp.cls.includes(x.from)) && !(c.spells || []).includes(sp.i)).map((sp) => sp.i);
        const got = some(pool.filter((v) => !have.includes(v)), x.n - have.length);
        if (got.length) {
          c.picks = Object.assign({}, c.picks, { [x.key]: have.concat(got) });
          did = true;
        }
      });
      if (!did) break;
    }
    const d = derive(c);
    d.casts.forEach((k) => {
      if (!D.spells) return;
      const n = spellCount(c, d, k);
      const max = Math.max(0, ...k.slots.map((v, i) => (v ? i + 1 : 0)));
      const pool = (cant) => D.spells.filter((sp) => !sp.hb && inList(sp, k) && (cant ? !sp.lvl : sp.lvl && sp.lvl <= max) && !(c.spells || []).includes(sp.i) && !d.granted.some((g) => g.id === sp.i));
      const add = some(pool(true), k.cantrips - n.cantrips).concat(some(pool(false).sort((a, b) => b.lvl - a.lvl), Math.max(0, (k.known || k.prepared || 0) - n.spells)));
      c.spells = (c.spells || []).concat(add.map((sp) => sp.i));
      if (d.casts.length > 1) c.spellCls = Object.assign({}, c.spellCls, Object.fromEntries(add.map((sp) => [sp.i, k.cls])));
    });
    if (any && D.gear) ideas(c);
    syncAsi(c);
  }
  function ideas(c) {
    const more = D.gear && own(D.gear.backgrounds, c.background);
    if (!more) return;
    c.story = Object.assign({}, c.story);
    ['traits', 'ideals', 'bonds', 'flaws'].forEach((k) => (more[k] || []).length && (c.story[k] = pick1(more[k])));
  }
  function setSubclass(c, key, v) {
    if (key === c.cls) c.subclass = v;
    else c.multi = (c.multi || []).map((m) => (m.cls === key ? Object.assign({}, m, { subclass: v }) : m));
  }
  // after a class or level change, drop what no longer applies; picks stay, in case the level comes back
  function trim() {
    const c = H.draft;
    const R = D.rules;
    if (!own(R.classes, c.cls)) return;
    c.skills = (c.skills || []).filter((s) => R.classes[c.cls].skills.from.includes(s)).slice(0, R.classes[c.cls].skills.choose);
    Core.classParts(c, R).forEach((p) => {
      const s = p.C.subs.find((x) => x.i === p.subclass);
      if (s && p.level < s.start) setSubclass(c, p.key, '');
    });
  }
  function useClass(k) {
    const c = H.draft;
    const was = own(D.rules.classes, c.cls);
    c.cls = k;
    c.multi = (c.multi || []).filter((m) => m.cls !== k);
    c.subclass = '';
    if (was) {
      c.spells = [];
      c.expertise = [];
      c.styles = [];
    }
    c.start = Object.assign({}, c.start, { o: {}, c: {} });
    if (c.method === 'array') arrange(c, Core.STANDARD_ARRAY);
    trim();
  }
  async function makeFast(set, any) {
    try {
      await Promise.all([Store.loadData('spells'), Store.loadData('gear'), Store.loadData('features')]);
    } catch (e) {
      return toast('Couldn’t load the rules for that. Check your connection.', 'warn');
    }
    const c = Object.assign(DEFAULT_DRAFT(), { color: H.draft.color, name: H.draft.name, portrait: H.draft.portrait }, set);
    fixAsi(c);
    if (own(D.rules.classes, c.cls)) arrange(c, Core.STANDARD_ARRAY);
    else {
      c.cls = pick1(Object.keys(D.rules.classes).filter((k) => !D.rules.classes[k].hb));
      arrange(c, Core.STANDARD_ARRAY);
    }
    fill(c, any);
    H.draft = c;
    H.step = 'finish';
    saveDraft();
    redraw();
    top();
  }
  function quickSheet() {
    const R = D.rules;
    const st = { cls: 'fighter', race: 'human', background: Object.keys(R.backgrounds)[0], level: 1 };
    const opts = (o, k) => Object.keys(o).map((x) => html`<option value="${x}" ${st[k] === x ? 'selected' : ''}>${o[x].n}</option>`);
    Sheet.open({
      title: 'Quick build',
      render: () => html`<div class="stack"><label class="field"><span>Class</span><select id="qb-cls" data-q1="cls">${opts(R.classes, 'cls')}</select></label><label class="field"><span>Race</span><select id="qb-race" data-q1="race">${opts(R.races, 'race')}</select></label><label class="field"><span>Background</span><select id="qb-bg" data-q1="background">${opts(R.backgrounds, 'background')}</select></label><label class="field"><span>Level</span><input type="number" id="qb-lvl" data-q1="level" min="1" max="20" value="${st.level}"></label><p class="hint">Scores, skills, spells and gear are filled in for you. Everything can be changed afterwards.</p><div class="btn-row end"><button type="button" class="btn btn-primary" data-act="make">Build it</button></div></div>`,
      change: (t) => t.dataset.q1 && (st[t.dataset.q1] = t.value),
      input: (t) => t.dataset.q1 && (st[t.dataset.q1] = t.value),
      act() {
        Sheet.close(true);
        makeFast({ cls: st.cls, race: st.race, background: st.background, level: Core.clamp(Math.floor(num(st.level, 1)), 1, 20) }, false);
      },
    });
  }
  function readySheet() {
    const R = D.rules;
    const st = { level: 1 };
    Sheet.open({
      title: 'Ready-made heroes',
      render: () => html`<label class="field"><span>Level</span><input type="number" id="rd-lvl" min="1" max="20" value="${st.level}"></label><div class="pick-cards">${READY.map(([n, k, r], i) => html`<button type="button" class="pick-card" data-act="use" data-i="${i}">${emblem(Pics.forClass(k))}<b>${n}</b><span class="small muted">${R.races[r].n} ${R.classes[k].n}</span></button>`)}</div>`,
      input: (t) => t.id === 'rd-lvl' && (st.level = Core.clamp(Math.floor(num(t.value, 1)), 1, 20)),
      act(a, b) {
        const [, k, r] = READY[Number(b.dataset.i)];
        Sheet.close(true);
        makeFast({ cls: k, race: r, level: st.level, name: '' }, false);
      },
    });
  }

  /* ------------------------------------------------ taps and typing */
  function act(a, b) {
    const R = D.rules;
    const c = H.draft;
    const x = b ? b.dataset : {};
    const v = x.v;
    switch (a) {
      case 'build-cancel':
        H.view = H.editId ? 'sheet' : 'list';
        if (H.editId) H.id = H.editId;
        H.up = null;
        redraw();
        return top();
      case 'build-save':
        return saveHero();
      case 'build-reset':
        return confirmSheet(H.editId ? 'Undo your changes?' : 'Start over?', H.editId ? 'The hero goes back to how it was when you opened the builder.' : 'Everything chosen so far is cleared.', H.editId ? 'Undo' : 'Start over', () => {
          H.draft = H.editId ? Store.clone(H.opened) : DEFAULT_DRAFT();
          fixAsi(H.draft);
          saveDraft();
          redraw();
        });
      case 'step':
        H.been[H.step] = 1;
        H.step = v;
        H.browse = '';
        redraw();
        return top();
      case 'quick':
        return quickSheet();
      case 'ready':
        return readySheet();
      case 'random':
        return makeFast({ name: '' }, true);
      case 'fill':
        return Promise.all([Store.loadData('spells'), Store.loadData('gear')]).then(() => {
          fill(c, false);
          saveDraft();
          redraw();
        }).catch(() => toast('Couldn’t load the rules for that. Check your connection.', 'warn'));
      case 'read':
        H.openRow[v] = x.was !== undefined ? x.was !== '1' : !H.openRow[v];
        return redraw();
      case 'name':
        c.name = newName();
        break;
      case 'opt':
        c[x.k] = v;
        break;
      case 'opt-t':
        c[x.k] = c[x.k] ? 0 : 1;
        break;
      case 'color':
        c.color = x.c;
        break;
      case 'portrait-clear':
        c.portrait = '';
        break;
      case 'portrait-pick':
        return Table.readyPicture({ group: 'people' }, (id) => {
          c.portrait = id;
          saveDraft();
          redraw();
        });
      case 'cls-change':
        return Sheet.open({
          title: 'Change class',
          wide: true,
          render: () => html`<p class="hint">Skills, spells and choices of ${R.classes[c.cls].n} are cleared.</p>${classCards(c, 'cls', [c.cls].concat((c.multi || []).map((m) => m.cls)))}`,
          act(a2, b2) {
            Sheet.close(true);
            useClass(b2.dataset.v);
            saveDraft();
            redraw();
          },
        });
      case 'cls':
        useClass(v);
        break;
      case 'lvl': {
        const d1 = Number(x.d);
        const p = Core.classParts(c, R).find((y) => y.key === x.k);
        if (!p || p.level + d1 < 1) return;
        c.level = Core.clamp(num(c.level, 1) + d1, 1, 20);
        if (x.k !== c.cls) c.multi = c.multi.map((m) => (m.cls === x.k ? Object.assign({}, m, { level: p.level + d1 }) : m));
        trim();
        break;
      }
      case 'multi-open':
        H.browse = H.browse === 'multi' ? '' : 'multi';
        break;
      case 'multi-add':
        H.browse = '';
        if (H.up) levelInto(v);
        else {
          c.multi = (c.multi || []).concat([{ cls: v, level: 1, subclass: '' }]);
          c.level = Math.min(20, num(c.level, 1) + 1);
        }
        break;
      case 'multi-del': {
        const m = (c.multi || []).find((y) => y.cls === x.k);
        c.multi = (c.multi || []).filter((y) => y !== m);
        if (m) c.level = Math.max(1, num(c.level, 1) - num(m.level));
        break;
      }
      case 'up-cls':
        H.browse = '';
        levelInto(v);
        break;
      case 'up-hp': {
        const p = Core.classParts(c, R).find((y) => y.key === H.up.cls);
        const k = p.key + '-' + p.level;
        if (v === 'roll') {
          const r = Core.roll('1d' + p.C.hd);
          postRoll({ who: c.name || 'Hero', label: `Hit points for level ${c.level}`, rolls: [mk(r, '')] });
          c.hpRolls = Object.assign({}, c.hpRolls, { [k]: r.t });
          c.hpMode = 'rolled';
        } else {
          c.hpRolls = Object.assign({}, c.hpRolls);
          delete c.hpRolls[k];
        }
        break;
      }
      case 'sub':
        setSubclass(c, x.k, v);
        break;
      case 'skill':
        c.skills = toggleIn((c.skills || []).filter((s) => R.classes[c.cls].skills.from.includes(s)), x.sk, R.classes[c.cls].skills.choose);
        break;
      case 'exp': {
        const d = derive(c);
        c.expertise = toggleIn((c.expertise || []).filter((s) => d.skills[s] && d.skills[s].prof), x.sk, d.expertiseSlots);
        break;
      }
      case 'style': {
        const d = derive(c);
        c.styles = toggleIn((c.styles || []).filter((s) => d.styleOptions.includes(s)), v, d.styleSlots);
        break;
      }
      case 'pick': {
        const n = Number(x.n);
        c.picks = Object.assign({}, c.picks, { [x.k]: toggleIn(cur(c, x.k).slice(0, n), v, n) });
        break;
      }
      case 'spell-lvl':
        H.spellLvl[x.k] = Number(x.l);
        H.q['cls-' + x.k] = '';
        return redraw();
      case 'spell-pick': {
        const on = (c.spells || []).includes(v);
        c.spells = toggleIn(c.spells, v, 200);
        if (!on) c.spellCls = Object.assign({}, c.spellCls, { [v]: x.k });
        if (!on && x.k === 'wizard' && (D.spellsById.get(v) || {}).lvl) c.book = [...new Set((c.book || []).concat([v]))];
        break;
      }
      case 'book':
        if ((c.spells || []).includes(v)) return toast('A prepared spell is always in the book.');
        c.book = toggleIn(c.book, v, 300);
        break;
      case 'asi-k':
        c.asiAt = Object.assign({}, c.asiAt, { [x.k]: v === 'feat' ? { k: 'feat', f: '' } : { k: 'asi', a: [] } });
        break;
      case 'asi-feat':
        c.asiAt = Object.assign({}, c.asiAt, { [x.k]: { k: 'feat', f: (c.asiAt[x.k] || {}).f === v ? '' : v } });
        break;
      case 'feat-open':
        H.browse = H.browse === 'feat' ? '' : 'feat';
        break;
      case 'feat':
        c.moreFeats = toggleIn(c.moreFeats, v, 20);
        break;
      case 'hpmode':
        if (x.m === 'manual' && !(num(c.hpManual) > 0)) c.hpManual = derive(c).hpMax;
        c.hpMode = x.m;
        break;
      case 'hp-rollall': {
        const rolls = [];
        Core.classParts(c, R).forEach((p) => {
          for (let l = p.main ? 2 : 1; l <= p.level; l++) {
            const k = p.key + '-' + l;
            if (num((c.hpRolls || {})[k])) continue;
            const r = Core.roll('1d' + p.C.hd);
            c.hpRolls = Object.assign({}, c.hpRolls, { [k]: r.t });
            rolls.push(mk(r, `${p.C.n} ${l}`));
          }
        });
        if (rolls.length) postRoll({ who: c.name || 'New hero', label: 'Hit points', rolls });
        break;
      }
      case 'bg':
        c.background = v;
        c.start = Object.assign({}, c.start, { o: Object.fromEntries(Object.entries((c.start || {}).o || {}).filter(([k]) => k[0] === 'c')) });
        break;
      case 'bg-sk':
        c.bgSkills = toggleIn(c.bgSkills, x.sk, 2);
        break;
      case 'race':
        c.race = v;
        c.subrace = R.races[v].subs[0] || '';
        c.raceChoice = [];
        c.raceSkills = [];
        c.raceAb = {};
        if (v !== 'dragonborn') c.ancestry = '';
        break;
      case 'subrace':
        c.subrace = v;
        break;
      case 'ancestry':
        c.ancestry = v;
        break;
      case 'race-ab':
        c.raceChoice = toggleIn(c.raceChoice, x.ab, Number(x.n));
        break;
      case 'race-sk':
        c.raceSkills = toggleIn(c.raceSkills, x.sk, 2);
        break;
      case 'race-mv':
        c.raceAb = Object.assign({}, Core.racialBonus(c, R), { [x.ab]: Core.clamp(Core.racialBonus(c, R)[x.ab] + Number(x.d), 0, 2) });
        break;
      case 'method':
        c.method = x.m;
        if (x.m === 'array') arrange(c, Core.STANDARD_ARRAY);
        if (x.m === 'buy') c.base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
        if (x.m === 'roll' && Array.isArray(c.rolled)) arrange(c, c.rolled);
        break;
      case 'pb': {
        const next = Object.assign({}, c.base, { [x.ab]: Core.clamp(c.base[x.ab] + Number(x.d), 8, 15) });
        const cost = Core.pointBuyCost(next);
        if (cost != null && cost <= PB_BUDGET) c.base = next;
        break;
      }
      case 'roll-scores': {
        const rolls = Core.ABILS.map(() => Core.roll('4d6kh3'));
        c.rolled = rolls.map((r) => r.t).sort((p, q) => q - p);
        arrange(c, c.rolled);
        postRoll({ who: c.name || S.me.nick || 'New hero', label: 'Ability scores (4d6, drop lowest)', rolls: rolls.map((r, i) => mk(r, 'Score ' + (i + 1))) });
        break;
      }
      case 'best':
        arrange(c, Core.ABILS.map((k) => c.base[k]));
        break;
      case 'st-mode':
        c.start = Object.assign({}, c.start, { mode: v });
        break;
      case 'st-o':
        c.start = Object.assign({}, c.start, { o: Object.assign({}, (c.start || {}).o, { [x.k]: Number(v) }) });
        break;
      case 'inv-browse':
        return Hero.browseItems((it) => {
          H.draft.inv = (H.draft.inv || []).concat([it]);
          saveDraft();
          redraw();
        });
      case 'inv-open': {
        const it = (c.inv || [])[Number(x.i)];
        return it && Hero.openItem(() => (H.draft.inv || []).find((y) => y.id === it.id), {});
      }
      case 'inv-del':
        c.inv = (c.inv || []).filter((y, i) => i !== Number(x.i));
        break;
      case 'shield':
        c.shield = !c.shield;
        break;
      case 'weapon':
        c.weapons = toggleIn(c.weapons, x.w, 12);
        break;
      case 'res-add':
        c.customRes = (c.customRes || []).concat([{ id: Store.uid('r'), n: '', max: 1 }]).slice(0, 12);
        break;
      case 'res-del':
        c.customRes = (c.customRes || []).filter((y, i) => i !== Number(x.i));
        break;
      case 'idea': {
        const t = D.gear.backgrounds[c.background][x.k][Number(x.i)];
        const now = String((c.story || {})[x.k] || '');
        c.story = Object.assign({}, c.story, { [x.k]: now.includes(t) ? now.replace(t, '').trim() : (now ? now + '\n' : '') + t });
        break;
      }
      case 'ideas':
        ideas(c);
        break;
      default:
        return;
    }
    saveDraft();
    redraw();
  }
  function input(t) {
    const c = H.draft;
    const x = t.dataset;
    if (x.q !== undefined) {
      H.q[x.q] = t.value;
      panels.heroes.typing = false;
      return redraw();
    }
    if (x.bind) c[x.bind] = t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value;
    else if (x.story) c.story = Object.assign({}, c.story, { [x.story]: String(t.value).slice(0, x.story === 'back' ? 12000 : 3000) });
    else if (x.bgown) c.bgOwn = Object.assign({}, c.bgOwn, { [x.bgown]: t.value });
    else if (x.stgp) c.start = Object.assign({}, c.start, { gp: Math.max(0, Math.min(100000, Number(t.value) || 0)) });
    else if (x.hproll) c.hpRolls = Object.assign({}, c.hpRolls, { [x.hproll]: Math.max(0, Math.floor(Number(t.value) || 0)) });
    else if (x.res !== undefined) {
      const list = (c.customRes || []).slice();
      const i = Number(x.res);
      if (list[i]) list[i] = Object.assign({}, list[i], { [x.k]: x.k === 'max' ? Core.clamp(Number(t.value) || 1, 1, 999) : String(t.value).slice(0, 40) });
      c.customRes = list;
    } else if (x.base && t.type === 'number') c.base = Object.assign({}, c.base, { [x.base]: Core.clamp(Number(t.value) || 10, 1, 30) });
    else return;
    if (x.story === 'align') c.align = String(t.value).slice(0, 30);
    saveDraft();
  }
  function change(t) {
    const c = H.draft;
    const x = t.dataset;
    if (t.id === 'b-portrait' && t.files && t.files[0]) {
      makePortrait(t.files[0]).then((url) => {
        c.portrait = url;
        saveDraft();
        redraw();
      }).catch((e) => toast(e.message || 'That photo couldn’t be used.', 'warn'));
      return;
    }
    if (x.asi) {
      const at = c.asiAt[x.asi] || { k: 'asi', a: [] };
      const a = [(at.a || [])[0] || '', (at.a || [])[1] || ''];
      a[Number(x.i)] = t.value;
      c.asiAt = Object.assign({}, c.asiAt, { [x.asi]: { k: 'asi', a } });
    } else if (x.stc) c.start = Object.assign({}, c.start, { c: Object.assign({}, (c.start || {}).c, { [x.stc]: t.value }) });
    else if (x.field) c[x.field] = t.value;
    else if (x.base && t.tagName === 'SELECT') {
      // swap, so each score is used once
      const v = Number(t.value);
      const base = Object.assign({}, c.base);
      const other = Core.ABILS.find((k) => k !== x.base && base[k] === v);
      if (other) base[other] = base[x.base];
      base[x.base] = v;
      c.base = base;
    } else if (x.q !== undefined) return;
    else input(t);
    if (x.story || x.bgown) return;
    saveDraft();
    redraw();
  }

  /* ------------------------------------------------ saving */
  function saveHero() {
    const R = D.rules;
    const c = Store.clone(H.draft);
    const stop = (step, text, id) => {
      H.up || (H.step = step);
      redraw();
      toast(text, 'warn');
      const el = id && $('#' + id);
      if (el) el.focus();
    };
    c.name = String(c.name || '').trim().slice(0, 60);
    if (!c.name) return stop('start', 'Give your hero a name first.', 'b-name');
    if (!own(R.classes, c.cls)) return stop('class', 'Choose a class first.');
    if (!own(R.races, c.race) && !H.editId) return stop('race', 'Choose a race first.');
    if (c.method === 'buy' && num(Core.pointBuyCost(c.base), 99) > PB_BUDGET) return stop('abilities', 'Point buy is over budget.');
    syncAsi(c);
    c.level = Core.clamp(num(c.level, 1), 1, 20);
    c.acBonus = num(c.acBonus);
    c.speedBonus = num(c.speedBonus);
    c.customRes = (c.customRes || []).filter((r) => r.n);
    if (c.hpMode === 'manual' && !(num(c.hpManual) > 0)) c.hpMode = 'avg';
    // choices that no longer belong to this hero go
    const d = derive(c);
    const keys = new Set(d.choices.map((x) => x.key));
    if (!Store.missingHb(c).length) c.picks = Object.fromEntries(Object.entries(c.picks || {}).filter(([k]) => keys.has(k)));
    const existing = H.editId && S.chars.get(H.editId);
    const up = H.up;
    if (existing) {
      // someone may have changed the hero at the table meanwhile: whatever wasn't changed here keeps its live value
      const same = (k) => Core.stableJson(c[k]) === Core.stableJson(H.opened[k]);
      Object.keys(existing).forEach((k) => {
        if (k === 'id' || k === 'asi' || k === 'feats' || k === 'freeFeats' || k === 'asiAt' || k === 'moreFeats') return;
        if (['owner', 'hp', 'tmp', 'slots', 'res', 'conds', 'death', 'fx', 'inv', 'coins', 'snap', 'hdu', 'conc'].includes(k) || same(k)) c[k] = Store.clone(existing[k]);
      });
      const max = derive(c).hpMax;
      // a new level's hit points are there to use right away
      if (up && c.hp != null) c.hp = Math.min(max, num(c.hp) + Math.max(0, max - derive(existing).hpMax));
      // with a private feat or item this device can't see, its own maximum may be too low
      if (c.hp != null && c.hp > max && !Store.missingHb(c).length) c.hp = max;
    } else {
      const s = startItems(c);
      c.inv = s.inv.concat(c.inv || []);
      c.coins = Object.assign({}, c.coins, s.gp ? { gp: num((c.coins || {}).gp) + s.gp } : {});
      if (c.xpMode === 'xp') c.xp = Hero.LEVEL_XP[c.level - 1];
      Object.assign(c, { owner: S.me.pk, hp: null, tmp: 0, conds: [] });
    }
    delete c.id;
    delete c.start;
    const id = Store.Act.saveChar(H.editId, c);
    if (!H.editId) {
      clearTimeout(draftT); // a draft save still waiting would bring this hero back as the next draft
      Store.LS.set(DRAFT_KEY, null);
      if (!S.myChar || !S.chars.has(S.myChar)) Store.setMyChar(id);
      toast(`${c.name} is ready. Place their token from the sheet.`);
    } else if (up) {
      Store.Act.log({ kind: 'sys', who: c.name, label: `${c.name} reaches level ${c.level}.` });
      toast(`${c.name} is level ${c.level}.`);
    }
    Object.assign(H, { view: 'sheet', id, editId: null, up: null, draft: null, opened: null });
    redraw();
    top();
  }

  return { html: page, start, open, act, input, change, DEFAULT_DRAFT, fill, startItems, textItems, syncAsi, fixAsi, todo };
})();
window.Builder = Builder;
