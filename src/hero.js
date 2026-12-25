/* ===================================================================
   hero.js — the hero sheet: numbers and rolls, actions and what they
   cost, spells, the inventory (every item with its full explanation),
   features with the choices made for them, companions, story, rests.
   =================================================================== */
const Hero = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const { $, html, raw, esc, icon, val, md, disc, emblem, condSign, hpBar, toast, Sheet, confirmSheet, openText, plural, ord, titleCase, fmtMod, safeColor, safeImg, mk, postRoll, rollD20, rollAttack, rollExpr, saveFile, inClaude, pickFile, renderPanel, show, canEditChar, tokenForChar, healHero, takeMode, rollExprFor, PRIVATE_TEXT, H, stamp } = UI.kit;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d || 0);
  const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const patch = (ch, p) => Store.Act.patchChar(ch.id, p);
  const LEVEL_XP = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
  const levelForXp = (xp) => LEVEL_XP.filter((n) => num(xp) >= n).length;

  /* =================================================== items */
  const COINS = [['pp', 'Platinum', 1000], ['gp', 'Gold', 100], ['ep', 'Electrum', 50], ['sp', 'Silver', 10], ['cp', 'Copper', 1]];
  const cleanQty = (v) => Math.max(0, Math.min(9999, Math.floor(Number(v) || 0)));
  const priceText = (cp) => (!cp ? '' : cp % 100 === 0 ? (cp / 100).toLocaleString('en-US') + ' gp' : cp % 10 === 0 ? cp / 10 + ' sp' : cp + ' cp');
  const norm = (n) => String(n || '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9+]+/).filter(Boolean).sort().join(' ');
  const idx = { gear: null, gearFor: null, magic: null, magicFor: null };
  function gearMaps() {
    if (D.gear && idx.gearFor !== D.gear) {
      idx.gearFor = D.gear;
      idx.gear = new Map(D.gear.gear.map((g) => [g.i, g]));
      idx.gearName = new Map(D.gear.gear.map((g) => [norm(g.n), g]));
    }
    return idx;
  }
  function magicMaps() {
    if (D.compendium && idx.magicFor !== D.compendium) {
      idx.magicFor = D.compendium;
      idx.magic = new Map(D.compendium.magic.map((m) => [m.i, m]));
      idx.magicName = new Map(D.compendium.magic.map((m) => [norm(m.n), m]));
    }
    return idx;
  }
  const gearBy = (id) => (gearMaps().gear ? idx.gear.get(id) : null) || null;
  const magicBy = (id) => (magicMaps().magic ? idx.magic.get(id) : null) || null;
  const hbItem = (it) => {
    const f = it && it.hb && S.hb.get(it.hb);
    return f && f.kind === 'item' ? f : null;
  };
  // names people type for things the list calls something else
  const GEAR_NAMES = ["Alchemist's fire (flask)", 'Potion of healing', 'Rope (hempen, 50 feet)', 'Rope (silk, 50 feet)', "Thieves' tools", 'Torch', 'Rations (1 day)'];
  const itemNamesFor = { rules: null, hb: null, gear: null, magic: null };
  // the item-name suggestions live in one <datalist> outside the panels, filled when their sources change
  function itemSuggestions() {
    const R = D.rules;
    if (itemNamesFor.rules === R && itemNamesFor.hb === S.hb && itemNamesFor.gear === D.gear && itemNamesFor.magic === D.compendium && document.getElementById('itemNames')) return '';
    Object.assign(itemNamesFor, { rules: R, hb: S.hb, gear: D.gear, magic: D.compendium });
    const names = new Set(GEAR_NAMES);
    if (R) {
      Object.values(R.weapons).forEach((w) => names.add(w.n));
      Object.values(R.armor).forEach((a) => names.add(a.n));
    }
    if (D.gear) D.gear.gear.forEach((g) => names.add(g.n));
    if (D.compendium) D.compendium.magic.forEach((m) => names.add(m.n));
    S.hb.forEach((f) => f.kind === 'item' && f.name && names.add(f.name));
    let dl = document.getElementById('itemNames');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'itemNames';
      document.body.appendChild(dl);
    }
    UI.kit.setHTML(dl, html`${[...names].sort().map((n) => html`<option value="${n}"></option>`)}`);
    return '';
  }
  // an inventory entry for something: homebrew, ordinary gear, an SRD magic item, or just a name
  function newItem(src, q, note) {
    const it = { id: Store.uid('v'), n: '', q: Math.max(1, cleanQty(q) || 1), note: String(note || '').trim().slice(0, 300) };
    if (src.hb) {
      it.n = String(src.hb.name).slice(0, 60);
      it.hb = src.hb.id;
      if (num(src.hb.wt)) it.wt = num(src.hb.wt);
    } else if (src.magic) {
      const m = src.magic;
      const base = src.base && gearBy(src.base);
      const plus = /,\s*(\+[123])$/.exec(m.n);
      it.n = (base ? (plus ? base.n + ' ' + plus[1] : `${m.n} (${base.n})`) : m.n).slice(0, 60);
      it.m = m.i;
      const seen = Core.itemMechanics(m.n, m.t + (base && base.k === 'weapon' ? ' weapon' : ''), m.d);
      it.fx = seen.effects.concat(Core.itemSpells(seen, spellId));
      if (m.at) it.ma = 1;
      if (base) {
        it.g = base.i;
        if (base.wt) it.wt = base.wt;
      }
    } else if (src.gear) {
      it.n = src.gear.n.slice(0, 60);
      it.g = src.gear.i;
      if (src.gear.wt) it.wt = src.gear.wt / (src.gear.per || 1);
      if (src.gear.per && !q) it.q = src.gear.per;
    } else it.n = String(src.name || '').trim().slice(0, 60);
    return it;
  }
  const spellId = (name) => {
    const n = String(name).toLowerCase().trim();
    const sp = (D.spells || []).find((x) => x.n.toLowerCase() === n);
    return sp ? sp.i : '';
  };
  // the ordinary weapon or armor a magic item is made from: one, a choice, or none
  function basesFor(m) {
    const R = D.rules;
    const t = m.t.toLowerCase();
    const inside = (/\(([^)]*)\)/.exec(t) || [])[1] || '';
    const fits = (names, set) => Object.keys(set).filter((k) => names.some((n) => norm(set[k].n) === norm(n) || k === n.trim().replace(/\s+/g, '-') || k === n.trim().replace(/\s+/g, '-') + '-armor'));
    if (/^weapon/.test(t)) {
      if (/any sword/.test(inside)) return ['greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword'];
      if (/any axe or sword/.test(inside)) return ['battleaxe', 'greataxe', 'handaxe', 'greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword'];
      if (/any axe/.test(inside)) return ['battleaxe', 'greataxe', 'handaxe'];
      if (/any melee/.test(inside)) return Object.keys(R.weapons).filter((k) => R.weapons[k].rng === 'Melee');
      if (/^any$/.test(inside.trim())) return Object.keys(R.weapons);
      return fits(inside.split(/,|\bor\b/), R.weapons);
    }
    if (/^armor/.test(t)) {
      if (/shield/.test(inside)) return ['shield'];
      const out = fits(inside.split(/,|\bor\b/), R.armor);
      if (out.length) return out;
      return Object.keys(R.armor).filter((k) => k !== 'shield' && inside.includes(R.armor[k].cat.toLowerCase()) && !(/not hide/.test(inside) && k === 'hide-armor'));
    }
    if (/^staff/.test(t)) return ['quarterstaff'];
    return [];
  }
  function findItem(name) {
    const n = String(name || '').trim();
    const f = [...S.hb.values()].find((x) => x.kind === 'item' && x.name === n) || [...S.hb.values()].find((x) => x.kind === 'item' && String(x.name).toLowerCase() === n.toLowerCase());
    if (f) return { hb: f };
    const k = norm(n);
    const g = gearMaps().gearName && idx.gearName.get(k);
    if (g) return { gear: g };
    const m = magicMaps().magicName && idx.magicName.get(k);
    if (m) {
      const b = basesFor(m);
      return { magic: m, base: b.length === 1 ? b[0] : '', bases: b };
    }
    return { name: n };
  }
  const WEIGHTLESS = /bag of holding|handy haversack|portable hole/i;
  const BOX = /^(backpack|barrel|basket|bucket|chest|pouch|sack|saddlebags|quiver|case, |component pouch|bag of holding|handy haversack|portable hole|flask|jug|pot,? )/i;
  const isBox = (it) => !!it.box || BOX.test(it.n || '');
  // everything the app knows about one inventory entry ("as": a homebrew item that isn't saved yet)
  function itemInfo(it, as) {
    const R = D.rules;
    const f = as || hbItem(it);
    const g = it.g ? gearBy(it.g) : null;
    const m = it.m ? magicBy(it.m) : null;
    const wId = (f && f.weapon) || (it.g && own(R.weapons, it.g) ? it.g : '');
    const aId = (f && f.armor) || (it.g && (own(R.armor, it.g) || it.g === 'shield') ? it.g : '');
    const o = {
      f, g, m, hidden: !!it.hb && !f, name: it.n || (f && f.name) || (g && g.n) || (m && m.n) || 'Item',
      wt: it.wt != null ? num(it.wt) : f && f.wt != null ? num(f.wt) : g && g.wt ? g.wt / (g.per || 1) : 0,
      cp: (f && f.cp) || (g && !it.m ? g.cp : 0) || num(it.worth) || 0, // worth: gems and art, in copper
      attune: f ? !!f.attune : !!it.ma,
      magic: !!it.m || (f && f.rarity && f.rarity !== 'mundane'),
      W: wId ? R.weapons[wId] : f && f.weaponDef && f.weaponDef.dmg ? Object.assign({ custom: true, n: f.name }, f.weaponDef, { props: String(f.weaponDef.props || '').split(',').map((x) => x.trim()).filter(Boolean) }) : null,
      A: aId === 'shield' ? { n: 'Shield', shield: true } : aId ? R.armor[aId] : f && f.armorDef && f.armorDef.base ? f.armorDef : null,
    };
    o.rarity = f ? f.rarity : m ? m.r.toLowerCase() : '';
    o.kind = f ? (f.rarity === 'mundane' ? f.itype || 'Gear' : [titleCase(f.rarity || 'uncommon'), f.itype].filter(Boolean).join(' · ')) : m ? `${m.r} · ${m.k}` : g ? { weapon: 'Weapon', armor: 'Armor', tool: 'Tool', mount: g.sub || 'Mount', gear: 'Gear' }[g.k] : o.hidden ? 'Private book item' : it.worth ? 'Treasure' : 'Item';
    o.fx = f ? f.effects || [] : Array.isArray(it.fx) ? it.fx : [];
    o.canEquip = !!(f || it.m || it.fx || o.W || o.A);
    o.works = !!it.eq && (!o.attune || !!it.at);
    return o;
  }
  const propText = (p) => {
    const x = D.gear && D.gear.props[String(p).toLowerCase().replace(/\s+/g, '-')];
    return x ? x.d : '';
  };
  // the whole explanation of an item: numbers, text, properties, what the app does with it
  const itemText = (f) => itemDetails({ n: f.name, q: 1 }, f);
  function itemDetails(it, as) {
    const o = itemInfo(it, as);
    const facts = [];
    if (o.W) {
      facts.push(['Damage', `${o.W.dmg || '—'} ${String(o.W.ty || '').toLowerCase()}${o.W.vers ? ` (${o.W.vers} with two hands)` : ''}`], ['Weapon', `${o.W.cat} ${String(o.W.rng || '').toLowerCase()}`]);
      const rg = o.W.range && String(Array.isArray(o.W.range) ? o.W.range.filter(Boolean).join('/') : o.W.range);
      if (rg) facts.push(['Range', rg + ' ft']);
      else if (o.W.thrown) facts.push(['Thrown', o.W.thrown.filter(Boolean).join('/') + ' ft']);
    }
    if (o.A) facts.push(['Armor class', o.A.shield ? '+2' : `${o.A.base}${o.A.dex ? (o.A.max != null && o.A.max !== '' ? ` + Dex (up to ${o.A.max})` : ' + Dex') : ''}`], ...(o.A.shield ? [] : [['Armor', o.A.cat + (o.A.str ? ` · needs Strength ${o.A.str}` : '') + (o.A.stealth ? ' · disadvantage on Stealth' : '')]]));
    if (o.wt) facts.push(['Weight', `${Math.round(o.wt * 100) / 100} lb${cleanQty(it.q) > 1 ? ` each, ${Math.round(o.wt * it.q * 10) / 10} lb in all` : ''}`]);
    if (o.cp) facts.push(['Price', priceText(o.cp)]);
    if (o.g && o.g.sp) facts.push(['Speed', o.g.sp]);
    if (o.g && o.g.cap) facts.push(['Carries', o.g.cap]);
    if (o.attune) facts.push(['Attunement', 'Needed' + (o.f && o.f.attuneBy ? ' ' + o.f.attuneBy : o.m && /requires attunement (by [^)]*)/.exec(o.m.t) ? ' ' + /requires attunement (by [^)]*)/.exec(o.m.t)[1] : '')]);
    const props = o.W ? o.W.props.filter((p) => p !== 'monk') : [];
    const lines = o.fx.map(Core.describeEffect).filter(Boolean);
    const opts = o.fx.filter((e) => e.t === 'options');
    const desc = o.hidden ? PRIVATE_TEXT : [o.f && o.f.desc, o.m && o.m.d, !o.m && o.g && o.g.d].filter(Boolean).join('\n\n');
    return html`<div class="tagline"><span class="badge ${o.magic ? 'brass' : ''}">${o.kind}</span>${o.f && o.f.src ? html`<span class="badge">${o.f.src}</span>` : ''}</div>
      ${facts.length ? html`<dl class="kv">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : ''}
      ${it.m && !o.m ? html`<p class="hint">Loading its text…</p>` : ''}
      ${desc ? html`<div class="prose md">${md(desc)}</div>` : !o.hidden && !(it.m && !o.m) ? html`<p class="hint">${o.f ? 'This item has no explanation yet. Add one in Homebrew.' : o.g ? 'An ordinary item; the rules have no more to say about it.' : 'Added by hand.'}</p>` : ''}
      ${props.length ? html`<div class="stack">${props.map((p) => html`<p class="prose small"><b>${titleCase(String(p).replace(/-/g, ' '))}.</b> ${propText(p)}</p>`)}</div>` : ''}
      ${o.g && o.g.has ? html`<p class="prose small"><b>Holds:</b> ${o.g.has.map(([i, n]) => `${n > 1 ? n + ' × ' : ''}${(gearBy(i) || { n: i }).n}`).join(', ')}</p>` : ''}
      ${opts.map((e) => html`<div class="card"><div class="label">${e.label}</div>${(e.options || []).map((x) => html`<p class="prose small"><b>${x.name}.</b> ${x.desc}</p>`)}</div>`)}
      ${lines.length ? html`<div class="card"><div class="label">What the app does with it${o.attune ? ', while equipped and attuned' : ', while equipped'}</div><ul class="ul">${lines.map((l) => html`<li>${l}</li>`)}</ul></div>` : ''}
      ${it.note ? html`<p class="hint">Note: ${it.note}</p>` : ''}`;
  }
  /* what is carried weighs something */
  function load(ch) {
    const inv = Array.isArray(ch.inv) ? ch.inv : [];
    const light = new Set(inv.filter((it) => WEIGHTLESS.test(it.n || '')).map((it) => it.id));
    let wt = 0;
    inv.forEach((it) => {
      if (it.in && light.has(it.in)) return;
      wt += itemInfo(it).wt * cleanQty(it.q);
    });
    if (ch.coinWt) wt += COINS.reduce((n, [k]) => n + cleanQty((ch.coins || {})[k]), 0) / 50;
    return Math.round(wt * 10) / 10;
  }
  function burden(ch, d) {
    const wt = load(ch);
    const str = d.scores.str;
    const max = (d.carry && d.carry.max) || str * 15;
    const k = max / (str * 15 || 1);
    const o = { wt, max, minus: 0, label: '' };
    if (ch.enc === 'none') return o;
    if (wt > max) Object.assign(o, { minus: Math.max(0, d.speed - 5), label: 'More than this hero can carry' });
    else if (ch.enc === 'variant' && wt > str * 10 * k) Object.assign(o, { minus: 20, label: 'Heavily encumbered: 20 ft slower, disadvantage on Strength, Dexterity and Constitution rolls' });
    else if (ch.enc === 'variant' && wt > str * 5 * k) Object.assign(o, { minus: 10, label: 'Encumbered: 10 ft slower' });
    return o;
  }

  /* ---- inventory: rows and cards */
  function coinsHtml(coins, prefix, edit) {
    const c = coins || {};
    return html`<div class="coins">${COINS.map(([k, n]) => html`<label class="coin"><span>${k}</span><input type="number" id="${prefix}-${k}" data-coin="${k}" value="${cleanQty(c[k])}" min="0" max="9999" inputmode="numeric" aria-label="${n} pieces" ${edit ? '' : 'readonly'}></label>`)}</div>`;
  }
  function itemRow(it, i, edit, scope, attunedCount) {
    const o = itemInfo(it);
    const inv = scope === 'inv';
    const eq = inv && o.canEquip;
    return html`<div class="row inv-row">${eq ? html`<button type="button" class="tickbox" data-act="inv-eq" data-i="${i}" aria-pressed="${!!it.eq}" aria-label="${it.eq ? 'Take off' : 'Equip'} ${o.name}" title="${it.eq ? 'Equipped' : 'Not equipped'}" ${edit ? '' : 'disabled'}>${it.eq ? icon('check') : ''}</button>` : ''}
      <span class="main"><button type="button" class="linkish" data-act="${scope}-open" data-i="${i}">${o.name}</button>
        <span class="sub" style="display:block;white-space:normal">${[o.kind, o.wt ? Math.round(o.wt * cleanQty(it.q) * 10) / 10 + ' lb' : '', it.eq && o.canEquip ? (o.works ? 'in use' : 'needs attunement') : '', it.worth ? 'worth ' + priceText(num(it.worth)) + (cleanQty(it.q) > 1 ? ' each' : '') : '', it.note].filter(Boolean).join(' · ')}</span></span>
      <div class="stepper"><button type="button" data-act="${scope}-q" data-i="${i}" data-d="-1" aria-label="One fewer" ${edit && cleanQty(it.q) > 0 ? '' : 'disabled'}>−</button><span class="val num">${cleanQty(it.q)}</span><button type="button" data-act="${scope}-q" data-i="${i}" data-d="1" aria-label="One more" ${edit ? '' : 'disabled'}>+</button></div>
      ${inv && o.attune ? html`<div class="chips" style="flex-basis:100%"><button type="button" class="chip" data-act="inv-at" data-i="${i}" aria-pressed="${!!it.at}" ${edit && (it.at || (attunedCount || 0) < 3) ? '' : 'disabled'}>${it.at ? 'Attuned' : 'Attune'}</button></div>` : ''}</div>`;
  }
  function addItemHtml(scope) {
    return html`<div class="inv-add"><input type="text" id="${scope}Name" list="itemNames" maxlength="60" placeholder="Type any item name…" autocomplete="off" aria-label="Item name">
      <input type="number" id="${scope}Qty" value="1" min="1" max="9999" inputmode="numeric" aria-label="How many" style="width:70px">
      <input type="text" id="${scope}Note" maxlength="120" placeholder="Note" autocomplete="off" aria-label="Note">
      <button type="button" class="btn" data-act="${scope}-add">${icon('plus')} Add</button>
      <button type="button" class="btn btn-ghost" data-act="${scope}-browse">${icon('book')} Browse all items</button>
      <p class="hint inv-hint">Type anything. Items the app knows bring their weight, numbers and rules with them.</p></div>`;
  }
  function invListHtml(inv, edit) {
    const att = inv.filter((x) => x.at).length;
    const at = new Map(inv.map((it, i) => [it, i]));
    const ids = new Set(inv.map((x) => x.id));
    const row = (it) => itemRow(it, at.get(it), edit, 'inv', att);
    const top = inv.filter((it) => !it.in || !ids.has(it.in) || it.in === it.id);
    const worn = top.filter((it) => it.eq);
    const boxes = top.filter((it) => !it.eq && isBox(it) && inv.some((x) => x.in === it.id));
    const rest = top.filter((it) => !worn.includes(it) && !boxes.includes(it));
    const part = (label, list) => (list.length ? html`<div class="label">${label}</div><div class="list">${list.map(row)}</div>` : '');
    return html`${part('Equipped', worn)}${boxes.map((b) => html`<div class="label">In ${b.n}</div><div class="list">${row(b)}<div class="nest">${inv.filter((x) => x.in === b.id && x !== b).map(row)}</div></div>`)}${part(worn.length || boxes.length ? 'Carried' : '', rest)}`;
  }
  function invCardHtml(ch, d, edit) {
    const inv = Array.isArray(ch.inv) ? ch.inv : [];
    const b = burden(ch, d);
    const att = inv.filter((x) => x.at);
    return html`<div class="card" id="sec-gear"><div class="card-title"><h3>Inventory</h3><span class="small muted">${inv.length ? plural(inv.length, 'item') : ''}</span></div>
      ${coinsHtml(ch.coins, 'coin', edit)}
      ${edit ? html`<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="coins-use">Pay or get paid</button><button type="button" class="btn btn-ghost btn-sm" data-act="inv-set">Weight rules</button></div>` : ''}
      ${ch.enc === 'none' ? '' : html`<div class="meterline"><span class="small ${b.label ? 'warn-text' : 'muted'}">Carrying ${b.wt} of ${b.max} lb${b.label ? '. ' + b.label : ''}</span><div class="hpbar"><i class="${b.label ? 'low' : ''}" style="width:${Math.min(100, Math.round((b.wt / (b.max || 1)) * 100))}%"></i></div></div>`}
      ${inv.length ? invListHtml(inv, edit) : html`<p class="hint">Nothing carried yet.</p>`}
      ${att.length || inv.some((x) => itemInfo(x).attune) ? html`<p class="hint">Attuned to ${att.length} of 3 items${att.length ? ': ' + att.map((x) => x.n).join(', ') : ''}.</p>` : ''}
      ${edit ? addItemHtml('inv') : ''}${itemSuggestions()}</div>`;
  }
  function partyItems() {
    return [...S.party.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  }
  function partyCardHtml() {
    const edit = !S.readOnly;
    const items = partyItems();
    return html`<div class="card"><div class="card-title"><h3>Party inventory</h3><span class="small muted">Shared by everyone</span></div>
      ${coinsHtml(S.game.coins, 'pcoin', edit)}
      ${items.length ? html`<div class="list">${items.map((it, i) => itemRow(it, i, edit, 'party'))}</div>` : html`<p class="hint">The party’s shared loot goes here.</p>`}
      ${edit ? addItemHtml('party') : ''}</div>${itemSuggestions()}`;
  }
  // reads the add-item fields of a scope ("inv" or "party"), then hands the finished item over (a magic
  // weapon or armor may first ask which ordinary one it is)
  function readNewItem(scope, done) {
    const name = String(($('#' + scope + 'Name') || {}).value || '').trim().slice(0, 60);
    if (!name) {
      toast('Type the item’s name first.', 'warn');
      const n = $('#' + scope + 'Name');
      if (n) n.focus();
      return;
    }
    const src = findItem(name);
    const q = ($('#' + scope + 'Qty') || {}).value;
    const note = ($('#' + scope + 'Note') || {}).value;
    // empty the fields so the next item starts fresh
    ['Name', 'Note'].forEach((f) => {
      const el = $('#' + scope + f);
      if (el) el.value = '';
    });
    const qty = $('#' + scope + 'Qty');
    if (qty) qty.value = '1';
    const keepName = (it) => done(Object.assign(it, src.name ? {} : { n: src.magic && it.g ? it.n : name }));
    if (src.magic && src.bases.length > 1) return askBase(src.magic, src.bases, (base) => keepName(newItem({ magic: src.magic, base }, q, note)));
    keepName(newItem(src, q, note));
  }
  function askBase(m, bases, done) {
    Sheet.open({
      title: m.n,
      render: () => html`<p class="hint">Which one is it?</p><div class="chips">${bases.map((b) => html`<button type="button" class="chip" data-act="b" data-v="${b}">${(gearBy(b) || D.rules.weapons[b] || D.rules.armor[b]).n}</button>`)}</div>`,
      act(a, b) {
        Sheet.close(true);
        done(b.dataset.v);
      },
    });
  }
  /* ---- one item, explained and changed */
  function openItem(get, opts) {
    const o = opts || {};
    const first = get();
    if (!first) return;
    if (first.m) Store.loadData('compendium').catch(() => {});
    Sheet.open({
      title: itemInfo(first).name,
      wide: true,
      live: ['chars', 'party', 'homebrew', 'data'],
      render() {
        const it = get();
        if (!it) return html`<p class="hint">It isn’t here any more.</p>`;
        const x = itemInfo(it);
        const ch = o.ch && S.chars.get(o.ch);
        const d = ch && Store.derived(ch);
        const src = x.f ? x.f.id : 'v' + it.id;
        const pools = d ? d.resources.filter((r) => r.key.startsWith('h:' + src + '_')) : [];
        const uses = d ? d.abilities.map((a, i) => [a, i]).filter(([a]) => a.key === 'hb-' + src || a.key.startsWith('hb-' + src + '_')) : [];
        const casts = d ? d.grantedCost.filter((g) => String(g.key).startsWith(src + '_')) : [];
        const boxes = ch ? (ch.inv || []).filter((b) => b.id !== it.id && isBox(b)) : [];
        return html`${itemDetails(it)}
          ${pools.map((r) => poolRow(ch, r, o.edit, 'it-'))}
          ${uses.length || casts.length ? html`<div class="btn-row">${uses.map(([a, i]) => html`<button type="button" class="btn btn-primary btn-sm" data-act="use" data-i="${i}" ${o.edit ? '' : 'disabled'}>${a.roll ? 'Use: roll ' + a.roll : 'Use'}</button>`)}${casts.map((g) => html`<button type="button" class="btn btn-sm" data-act="cast" data-s="${g.id}" ${o.edit ? '' : 'disabled'}>${((D.spellsById && D.spellsById.get(g.id)) || { n: g.id }).n}${g.costN ? ` (${g.costN})` : ''}</button>`)}</div>` : ''}
          ${o.edit ? html`${o.ch ? html`<div class="chips">${x.canEquip ? html`<button type="button" class="chip" data-act="eq" aria-pressed="${!!it.eq}">${it.eq ? 'Equipped' : 'Equip'}</button>` : ''}${x.attune ? html`<button type="button" class="chip" data-act="at" aria-pressed="${!!it.at}">${it.at ? 'Attuned' : 'Attune'}</button>` : ''}<button type="button" class="chip" data-act="box" aria-pressed="${isBox(it)}">Holds other things</button></div>` : ''}
          ${boxes.length ? html`<label class="field"><span>Kept in</span><select id="itIn"><option value="">Carried by hand</option>${boxes.map((b) => html`<option value="${b.id}" ${it.in === b.id ? 'selected' : ''}>${b.n}</option>`)}</select></label>` : ''}
          <details class="fold" data-fold="it-edit"><summary>Change its name, note or weight</summary><div class="fold-in"><label class="field"><span>Name</span><input type="text" id="itemEditName" maxlength="60" value="${it.n || ''}"></label>
          <label class="field"><span>Note</span><input type="text" id="itemEditNote" maxlength="300" value="${it.note || ''}"></label>
          <div class="grid2"><label class="field"><span>How many</span><input type="number" id="itQ" min="0" max="9999" value="${cleanQty(it.q)}"></label><label class="field"><span>Weight of one (lb)</span><input type="number" id="itWt" min="0" max="5000" step="0.1" value="${Math.round(x.wt * 100) / 100}"></label></div></div></details>
          <div class="btn-row end"><button type="button" class="btn btn-ghost btn-sm" data-act="move">${o.ch ? 'Give to the party' : 'Take it'}</button><button type="button" class="btn btn-danger btn-sm" data-act="del">${icon('trash')} Remove</button></div>` : ''}`;
      },
      act(a, b) {
        const it = get();
        const ch = o.ch && S.chars.get(o.ch);
        if (!it) return;
        if (a === 'use') return useAbility(ch, Store.derived(ch), Number(b.dataset.i));
        if (a === 'cast') return openSpell(b.dataset.s, ch);
        if (/^it-res/.test(a)) return resAct(ch, a.slice(3), b);
        if (a === 'eq') return o.set(equip(ch, it));
        if (a === 'at') {
          const n = attune(ch, it);
          return n && o.set(n);
        }
        if (a === 'box') return o.set({ box: isBox(it) ? 0 : 1 });
        if (a === 'move' || a === 'del') {
          Sheet.close(true);
          return o[a](it);
        }
      },
      change(t) {
        const v = String(t.value).trim();
        if (t.id === 'itIn') o.set({ in: v });
        if (t.id === 'itemEditName') v ? o.set({ n: v.slice(0, 60) }) : toast('An item needs a name.', 'warn');
        if (t.id === 'itemEditNote') o.set({ note: v.slice(0, 300) });
        if (t.id === 'itQ') o.set({ q: cleanQty(v) });
        if (t.id === 'itWt') o.set({ wt: Math.max(0, Math.min(5000, Number(v) || 0)) });
      },
    });
  }
  const equip = (ch, it) => ({ eq: it.eq ? 0 : 1 });
  function attune(ch, it) {
    if (!it.at && (ch.inv || []).filter((x) => x.at).length >= 3) {
      toast('A hero can be attuned to 3 items at most.', 'warn');
      return null;
    }
    return { at: it.at ? 0 : 1 };
  }
  // changes one entry of a hero's inventory, looked up again so a change made meanwhile isn't lost
  function setItem(id, itemId, p) {
    const cur = S.chars.get(id);
    if (!cur) return;
    const inv = (Array.isArray(cur.inv) ? cur.inv : []).slice();
    const j = inv.findIndex((x) => x.id === itemId);
    if (j < 0) return;
    // putting on armor or a shield takes the other one off
    if (p.eq) {
      const kind = (x) => {
        const A = itemInfo(x).A;
        return A ? (A.shield ? 'shield' : 'armor') : '';
      };
      const k = kind(inv[j]);
      if (k) inv.forEach((x, i) => i !== j && x.eq && kind(x) === k && (inv[i] = Object.assign({}, x, { eq: 0 })));
    }
    if (p.eq === 0) p = Object.assign({}, p);
    inv[j] = Object.assign({}, inv[j], p);
    if (p.q === 0) inv.splice(j, 1);
    Store.Act.patchChar(id, { inv });
  }
  // 'more' goes in the same save, so an item and its price can't come apart
  const addToHero = (id, list, more) => {
    const cur = S.chars.get(id);
    if (cur) Store.Act.patchChar(id, Object.assign({}, more, { inv: (Array.isArray(cur.inv) ? cur.inv : []).concat(list) }));
  };
  /* ---- everything there is to add, with its explanation */
  function browseItems(onAdd) {
    Store.loadData('compendium').catch(() => toast('Couldn’t load the magic items. Check your connection.', 'warn'));
    const st = { q: '', k: 'all', open: '', n: 40, name: '', wt: '', note: '' };
    const KINDS = [['all', 'All'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['gear', 'Gear'], ['tool', 'Tools'], ['mount', 'Mounts'], ['magic', 'Magic'], ['hb', 'Homebrew'], ['own', 'My own']];
    Sheet.open({
      title: 'Add an item',
      wide: true,
      live: ['data', 'homebrew'],
      render() {
        const q = st.q.toLowerCase().trim();
        const rows = [];
        const want = (n) => !q || n.toLowerCase().includes(q);
        if (st.k === 'all' || st.k === 'hb') S.hb.forEach((f) => f.kind === 'item' && want(f.name || '') && rows.push({ key: 'h:' + f.id, src: { hb: f } }));
        if (st.k !== 'magic' && st.k !== 'hb' && D.gear) D.gear.gear.forEach((g) => (st.k === 'all' || st.k === g.k) && want(g.n) && rows.push({ key: 'g:' + g.i, src: { gear: g } }));
        if ((st.k === 'all' || st.k === 'magic') && D.compendium) D.compendium.magic.forEach((m) => want(m.n) && rows.push({ key: 'm:' + m.i, src: { magic: m } }));
        const cur = rows.slice(0, st.n);
        return html`<input type="search" id="biQ" value="${st.q}" placeholder="Search every item" aria-label="Search items">
          <div class="chips">${KINDS.map(([k, l]) => html`<button type="button" class="chip" data-act="k" data-v="${k}" aria-pressed="${st.k === k}">${l}</button>`)}</div>
          ${st.k === 'own' ? html`<div class="card"><label class="field"><span>Name</span><input type="text" id="biName" maxlength="60" value="${st.name}"></label><div class="grid2"><label class="field"><span>Weight (lb)</span><input type="number" id="biWt" min="0" step="0.1" value="${st.wt}"></label><label class="field"><span>Note</span><input type="text" id="biNote" maxlength="300" value="${st.note}"></label></div><button type="button" class="btn btn-primary" data-act="own">${icon('plus')} Add it</button><p class="hint">For an item with its own rules, bonuses or charges, make it under Homebrew, Magic items.</p></div>`
            : html`<div class="list">${cur.map((r) => {
              const it = newItem(r.src);
              const o = itemInfo(it);
              const on = st.open === r.key;
              return html`<div class="row inv-row"><span class="main"><button type="button" class="linkish" data-act="open" data-v="${r.key}" aria-expanded="${on}">${it.n}</button><span class="sub" style="display:block">${[o.kind, o.wt ? Math.round(o.wt * 100) / 100 + ' lb' : '', priceText(o.cp), o.attune ? 'attunement' : ''].filter(Boolean).join(' · ')}</span></span><button type="button" class="btn btn-sm" data-act="add" data-v="${r.key}">${icon('plus')} Add</button>${on ? html`<div style="flex-basis:100%">${itemDetails(it)}</div>` : ''}</div>`;
            })}</div>${rows.length > st.n ? html`<button type="button" class="btn btn-ghost" data-act="more">Show more (${rows.length - st.n})</button>` : !rows.length ? html`<p class="hint">Nothing by that name. You can still add it under “My own”.</p>` : ''}`}`;
      },
      act(a, b, e, draw) {
        const v = b.dataset.v;
        if (a === 'k') Object.assign(st, { k: v, n: 40, open: '' });
        if (a === 'more') st.n += 60;
        if (a === 'open') st.open = st.open === v ? '' : v;
        if (a === 'own') {
          if (!st.name.trim()) return toast('Type the item’s name first.', 'warn');
          onAdd(Object.assign(newItem({ name: st.name }, 1, st.note), st.wt ? { wt: Math.max(0, Number(st.wt) || 0) } : {}));
          Object.assign(st, { name: '', wt: '', note: '' });
          return draw();
        }
        if (a === 'add') {
          const [k, id] = [v[0], v.slice(2)];
          const src = k === 'h' ? { hb: S.hb.get(id) } : k === 'g' ? { gear: gearBy(id) } : { magic: magicBy(id) };
          const put = (it) => {
            onAdd(it);
            toast(`${it.n} added.`);
          };
          if (src.magic) {
            const bases = basesFor(src.magic);
            if (bases.length > 1) return askBase(src.magic, bases, (base) => put(newItem({ magic: src.magic, base })));
            src.base = bases[0] || '';
          }
          // a pack arrives as the things inside it
          if (src.gear && src.gear.has) {
            unpack(src.gear).forEach(onAdd);
            return toast(`${src.gear.n} added, unpacked.`);
          }
          return put(newItem(src));
        }
        draw();
      },
      input(t, draw) {
        if (t.id === 'biQ') {
          st.q = t.value;
          st.n = 40;
          draw();
        }
        const k = { biName: 'name', biWt: 'wt', biNote: 'note' }[t.id];
        if (k) st[k] = t.value;
      },
    });
  }
  // the things in an equipment pack; the first container holds the rest
  function unpack(g) {
    const list = g.has.map(([i, n]) => gearBy(i) && newItem({ gear: gearBy(i) }, n)).filter(Boolean);
    const box = list.find(isBox);
    if (box) list.forEach((it) => it !== box && (it.in = box.id));
    return list;
  }
  function spendCoins(ch) {
    const st = { n: '', k: 'gp' };
    const go = (dir) => {
      const cur = S.chars.get(ch.id);
      const n = Math.max(0, Number(st.n) || 0);
      if (!cur || !n) return toast('Enter an amount first.', 'warn');
      const c = Object.assign({}, cur.coins || {});
      const worth = Object.fromEntries(COINS.map(([k, , w]) => [k, w]));
      if (dir > 0) c[st.k] = cleanQty(cleanQty(c[st.k]) + n);
      else {
        let owe = Math.round(n * worth[st.k]);
        const have = COINS.reduce((m, [k, , w]) => m + cleanQty(c[k]) * w, 0);
        if (owe > have) return toast(`That’s more than ${ch.name || 'this hero'} has.`, 'warn');
        // the same kind of coin first, then smaller ones, then larger ones with change back
        const order = [st.k].concat(COINS.map((x) => x[0]).filter((k) => worth[k] < worth[st.k]), COINS.map((x) => x[0]).filter((k) => worth[k] > worth[st.k]).reverse());
        order.forEach((k) => {
          const use = Math.min(cleanQty(c[k]), Math.floor(owe / worth[k]));
          c[k] = cleanQty(c[k]) - use;
          owe -= use * worth[k];
        });
        if (owe > 0) {
          const big = COINS.slice().reverse().find(([k, , w]) => cleanQty(c[k]) > 0 && w >= owe);
          c[big[0]] -= 1;
          let back = big[2] - owe;
          [['gp', 100], ['sp', 10], ['cp', 1]].forEach(([k, w]) => {
            c[k] = cleanQty(cleanQty(c[k]) + Math.floor(back / w));
            back %= w;
          });
        }
      }
      patch(ch, { coins: c });
      Sheet.close(true);
      Store.Act.log({ kind: 'sys', who: ch.name, label: `${ch.name || 'Hero'} ${dir > 0 ? 'gets' : 'pays'} ${n} ${st.k}.` });
    };
    Sheet.open({
      title: 'Pay or get paid',
      render: () => html`<div class="grid2"><label class="field"><span>Amount</span><input type="number" id="cuN" min="0" inputmode="numeric" value="${st.n}"></label><div class="field"><span>Coins</span><div class="seg">${COINS.map(([k]) => html`<button type="button" data-act="k" data-v="${k}" aria-pressed="${st.k === k}">${k}</button>`)}</div></div></div><p class="hint">Paying makes change from other coins when it has to.</p><div class="btn-row end"><button type="button" class="btn" data-act="get">Get paid</button><button type="button" class="btn btn-primary" data-act="pay">Pay</button></div>`,
      input: (t) => t.id === 'cuN' && (st.n = t.value),
      act(a, b, e, draw) {
        if (a === 'k') {
          st.k = b.dataset.v;
          return draw();
        }
        go(a === 'get' ? 1 : -1);
      },
    });
  }
  function weightSheet(ch) {
    Sheet.open({
      title: 'Weight rules',
      live: ['chars'],
      render() {
        const c = S.chars.get(ch.id) || ch;
        const cur = c.enc || 'simple';
        return html`${[['simple', 'Simple', 'A hero can carry 15 pounds for each point of Strength.'], ['variant', 'Step by step', 'Slower from 5 pounds for each point of Strength, much slower from 10.'], ['none', 'Off', 'Weight doesn’t matter.']].map(([v, l, h]) => html`<button type="button" class="pick" data-act="enc" data-v="${v}" aria-pressed="${cur === v}"><span class="box">${cur === v ? icon('check') : ''}</span><span class="nm">${l}<span class="sub" style="display:block;white-space:normal">${h}</span></span></button>`)}
          <button type="button" class="chip" data-act="coin" aria-pressed="${!!c.coinWt}">Coins weigh something (50 to a pound)</button>`;
      },
      act(a, b) {
        const c = S.chars.get(ch.id) || ch;
        patch(ch, a === 'enc' ? { enc: b.dataset.v } : { coinWt: c.coinWt ? 0 : 1 });
      },
    });
  }
  // party actions (Heroes list)
  function partyAct(a, b) {
    const items = partyItems();
    const it = b && b.dataset.i !== undefined ? items[Number(b.dataset.i)] : null;
    const add = (n) => {
      const o = Object.assign({}, n, { by: S.me.pk, hb: n.hb || null });
      delete o.id;
      delete o.in;
      Store.Act.partyAdd(o);
    };
    if (a === 'party-add') {
      readNewItem('party', add);
      renderPanel('heroes', true);
      return true;
    }
    if (a === 'party-browse') {
      browseItems(add);
      return true;
    }
    if (!it) return true;
    const take = (x) => {
      const hero = UI.kit.myHero();
      if (!hero || !canEditChar(hero)) return toast('Make or pick your hero first (People and settings, “Playing as”).', 'warn');
      const n = Object.assign({}, x, { id: Store.uid('v'), q: cleanQty(x.q) || 1, note: x.note || '', hb: x.hb || null });
      ['by', 'ts', 'eq', 'at'].forEach((k) => delete n[k]);
      addToHero(hero.id, [n]);
      Store.Act.partyDel(x.id);
      toast(`${hero.name || 'Your hero'} takes ${x.n}.`);
    };
    const del = (x) => confirmSheet(`Remove ${x.n}?`, 'It’s removed from the party inventory for everyone.', 'Remove', () => Store.Act.partyDel(x.id));
    if (a === 'party-q') {
      const q = cleanQty(it.q) + Number(b.dataset.d);
      if (q <= 0) Store.Act.partyDel(it.id);
      else Store.Act.partyPatch(it.id, { q });
    }
    if (a === 'party-open') openItem(() => S.party.get(it.id), { edit: !S.readOnly, set: (p) => (p.q === 0 ? Store.Act.partyDel(it.id) : Store.Act.partyPatch(it.id, p)), move: take, del });
    if (a === 'party-del') del(it);
    if (a === 'party-move') take(it);
    return true;
  }

  /* =================================================== spells */
  // the numbers a hero casts one spell with: the granting feature's ability, or the class whose list has it
  function castFor(ch, d, sp) {
    const g = d.granted.find((x) => x.id === sp.i);
    const plain = (ab, src) => ({ ab, dc: 8 + d.pb + d.mods[ab], atk: d.pb + d.mods[ab], mod: d.mods[ab], src });
    if (g && g.ab) return plain(g.ab, g.src);
    const list = d.casts || [];
    const by = list.find((c) => (ch.spellCls || {})[sp.i] === c.cls) || (g && list.find((c) => c.cls === g.cl)) || list.find((c) => sp.cls.includes(c.list) || sp.cls.includes(c.cls)) || list[0];
    if (by) return Object.assign({}, by, { src: list.length > 1 ? by.n : '' });
    if (d.cast) return d.cast;
    return g ? plain('cha', g.src) : null;
  }
  const spellAct = (sp) => {
    const t = String(sp.time || '').toLowerCase();
    if (/bonus/.test(t)) return 'bonus';
    if (/reaction/.test(t)) return 'reaction';
    if (/^1 action|^action/.test(t)) return 'action';
    return null;
  };
  // every way to pay for casting it: slots, pact slots, a tracker, a free use, nothing
  function castWays(ch, d, sp) {
    const used = ch.slots || {};
    const out = [];
    d.grantedCost.filter((g) => g.id === sp.i).forEach((g) => {
      const r = g.res && d.resources.find((x) => x.key === g.res);
      const src = g.src;
      if (g.costN || g.costRes) out.push({ k: 'res:' + g.res + ':' + g.costN, l: sp.lvl, label: `${costText(ch, d, null, g.costN, g.costRes).replace(/^Costs /, '')} (${src})`, left: r ? Math.floor((r.max - Math.min(r.max, (ch.res || {})[r.key] || 0)) / Math.max(1, g.costN || 1)) : 0, g, pay: () => r && { res: { [r.key]: ((ch.res || {})[r.key] || 0) + Math.max(1, g.costN || 1) } } });
      if (g.free && sp.lvl) {
        const key = 'free:' + sp.i;
        out.push({ k: key, l: sp.lvl, label: `Once per long rest (${src})`, left: 1 - Math.min(1, (ch.res || {})[key] || 0), pay: () => ({ res: { [key]: 1 } }) });
      }
    });
    if (sp.lvl === 0) out.push({ k: 'at-will', l: 0, label: 'Cantrip', left: 1, pay: () => null });
    else if (d.cast) {
      for (let l = sp.lvl; l <= 9; l++) if (d.cast.slots[l - 1]) out.push({ k: 's' + l, l, label: `${ord(l)}-level slot`, left: d.cast.slots[l - 1] - (used[l] || 0), pay: () => ({ slots: { [l]: (used[l] || 0) + 1 } }) });
      const ps = d.cast.pactSlots;
      if (ps && ps.l >= sp.lvl) out.push({ k: 'pact', l: ps.l, label: `Pact slot (${ord(ps.l)})`, left: ps.n - (used.p || 0), pay: () => ({ slots: { p: (used.p || 0) + 1 } }) });
      if (sp.ritual) out.push({ k: 'ritual', l: sp.lvl, label: 'As a ritual, 10 minutes longer', left: 1, pay: () => null });
    }
    return out;
  }
  function openSpell(id, ch) {
    const sp = D.spellsById && D.spellsById.get(id);
    if (!sp) return;
    const { spellDamageAt, spellHealAt } = UI.kit;
    let way = '';
    const cur = () => {
      const hero = ch && S.chars.get(ch.id);
      const d = hero ? Store.derived(hero) : null;
      const ways = d ? castWays(hero, d, sp) : [];
      if (!ways.some((w) => w.k === way)) way = (ways.find((w) => w.left > 0) || ways[0] || { k: '' }).k;
      return { hero, d, ways, w: ways.find((x) => x.k === way), c: d ? castFor(hero, d, sp) : null };
    };
    const lvlTxt = (w) => (sp.lvl > 0 && w ? ` (${ord(w.l)} level)` : '');
    Sheet.open({
      title: sp.n,
      wide: true,
      live: ['chars'],
      render() {
        const { hero, d, ways, w, c } = cur();
        const edit = hero && canEditChar(hero);
        const at = (w && w.l) || sp.lvl || 1;
        const dmg = c ? spellDamageAt(sp, at, d.level, c.mod) : null;
        const heal = c ? spellHealAt(sp, at, c.mod) : null;
        const R = D.rules;
        return html`<div class="tagline"><span class="badge brass">${sp.lvl === 0 ? sp.school + ' cantrip' : ord(sp.lvl) + '-level ' + sp.school.toLowerCase()}</span>${sp.conc ? html`<span class="badge">Concentration</span>` : ''}${sp.ritual ? html`<span class="badge">Ritual</span>` : ''}${sp.area ? html`<span class="badge">${sp.area.size}-ft ${sp.area.kind}</span>` : ''}</div>
          <dl class="kv"><dt>Casting time</dt><dd>${sp.time}</dd><dt>Range</dt><dd>${sp.range}</dd><dt>Components</dt><dd>${sp.comp}${sp.mat ? ` (${sp.mat})` : ''}</dd><dt>Duration</dt><dd>${sp.dur}</dd><dt>Classes</dt><dd>${sp.cls.map((k) => (R.classes[k] ? R.classes[k].n : k)).join(', ') || '—'}</dd></dl>
          ${edit && c ? html`<div class="card">${ways.length > 1 || (ways[0] && ways[0].k !== 'at-will') ? html`<div class="field"><span>Cast with</span><div class="chips">${ways.map((x) => html`<button type="button" class="chip" data-act="way" data-v="${x.k}" aria-pressed="${x.k === way}" ${x.left > 0 ? '' : 'disabled'}>${x.label}${/^(s\d|pact|res)/.test(x.k) ? ` · ${Math.max(0, x.left)} left` : ''}</button>`)}</div></div>` : ''}
            ${!ways.length ? html`<p class="hint">No slots can cast this spell at this level.</p>` : ''}
            <div class="btn-row"><button type="button" class="btn btn-primary" data-act="cast" ${w && w.left > 0 ? '' : 'disabled'}>Cast${w && /^s\d/.test(w.k) ? ` (use a ${ord(w.l)} slot)` : ''}</button>
            ${sp.atk ? html`<button type="button" class="btn" data-act="sp-atk">Spell attack ${fmtMod(c.atk)}</button>` : ''}
            ${dmg ? html`<button type="button" class="btn" data-act="sp-dmg">Damage ${dmg}</button>` : ''}
            ${heal ? html`<button type="button" class="btn btn-heal" data-act="sp-heal">Heal ${heal}</button>` : ''}
            ${sp.area ? html`<button type="button" class="btn" data-act="sp-area">${icon('area')} Place ${sp.area.size}-ft ${sp.area.shape}</button>` : ''}</div>
            ${sp.dc ? html`<p class="hint">Targets make a DC ${c.dc} ${Core.ABIL_NAME[sp.dc.ability]} save${sp.dc.success === 'half' ? ', taking half damage on a success' : sp.dc.success === 'none' ? '; a success avoids the effect' : ''}.</p>` : ''}${c.src ? html`<p class="hint">Cast with ${Core.ABIL_NAME[c.ab]}, from ${c.src}.</p>` : ''}</div>`
          : sp.area ? html`<div class="btn-row"><button type="button" class="btn" data-act="sp-area">${icon('area')} Place ${sp.area.size}-ft ${sp.area.shape}</button></div>` : ''}
          <div class="prose md">${md(sp.desc)}</div>${sp.higher ? html`<div class="prose md">${md('**At higher levels.** ' + sp.higher)}</div>` : ''}`;
      },
      act(a, b, e, draw) {
        const { hero, d, w, c } = cur();
        const who = hero ? hero.name : S.me.nick || 'Someone';
        const at = (w && w.l) || sp.lvl || 1;
        if (a === 'way') {
          way = b.dataset.v;
          return draw();
        }
        if (a === 'cast' && hero && w && w.left > 0) {
          const p = w.pay() || {};
          let note = '';
          if (sp.conc) {
            if (hero.conc && hero.conc.i !== sp.i) note = ` ${hero.conc.n} ends.`;
            p.conc = { i: sp.i, n: sp.n };
          }
          if (Object.keys(p).length) patch(hero, p);
          Store.Act.log({ kind: 'sys', who, label: `${who} casts ${sp.n}${lvlTxt(w)}${w.g ? ' (' + costText(hero, d, null, w.g.costN, w.g.costRes || 'uses') + ')' : ''}.${note}` });
          toast(`${sp.n} cast.${/^s\d/.test(w.k) ? ` One ${ord(w.l)}-level slot used.` : ''}${note}`);
          return draw();
        }
        if (a === 'sp-atk' && c) return rollD20(who, sp.n + ' · spell attack', c.atk, rollMode(d, ['attack']));
        if (a === 'sp-dmg' && c) return rollExpr(who, sp.n + lvlTxt(w) + (sp.dc ? ` · DC ${c.dc} ${Core.ABIL_SHORT[sp.dc.ability]} save` : ''), spellDamageAt(sp, at, d.level, c.mod), sp.dmg.type);
        if (a === 'sp-heal' && c) {
          let ex = spellHealAt(sp, at, c.mod);
          let note = '';
          if (d.disciple && sp.lvl > 0) {
            ex += '+' + (2 + at);
            note = ' · Disciple of Life';
          }
          if (d.supremeHealing) {
            ex = String(Core.maxExpr(ex));
            note += ' · Supreme Healing (max dice)';
          }
          return rollExpr(who, sp.n + lvlTxt(w) + ' · healing' + note, ex);
        }
        if (a === 'sp-area') {
          const tok = hero ? tokenForChar(hero.id) : null;
          const dm = c && sp.dmg ? spellDamageAt(sp, at, d.level, c.mod) : null;
          Sheet.close(true);
          Board.startAim({ shape: sp.area.shape, size: sp.area.size, width: sp.area.width, color: hero ? hero.color : S.me.color, label: sp.n, caster: sp.area.self && tok ? tok.id : null,
            spell: { roll: dm, dc: c ? c.dc : null, save: sp.dc ? sp.dc.ability : null, half: sp.dc ? sp.dc.success === 'half' : false } });
          show('table');
          if (!sp.area.self || !tok) toast('Drag on the map to position the area, then tap Place.');
        }
      },
    });
  }

  /* =================================================== abilities */
  const ACT_TABS = [['action', 'Actions'], ['bonus', 'Bonus'], ['reaction', 'Reactions'], ['other', 'Other']];
  function abilityName(a) {
    return a.name || (a.featId && D.features && D.features[a.featId] ? D.features[a.featId].n : titleCase(String(a.featId || a.key).replace(/^srd-/, '').replace(/-/g, ' ')));
  }
  // "2 Ki points · 3 of 5 left", or "2 superiority dice" when the hero has no tracker by that name
  function costText(ch, d, res, n, resName) {
    if (!n && !res) return '';
    const r = res && d.resources.find((x) => x.key === res);
    // "1 Ki point", "2 Ki points", "1 superiority die"
    const unit = (name, k) => (k === 1 ? String(name).replace(/ points$/i, ' point').replace(/ dice$/i, ' die').replace(/^charges$/i, 'charge') : name);
    if (r && r.reset === 'none') return 'No limit';
    if (r) {
      const left = r.max - Math.min(r.max, (ch.res || {})[r.key] || 0);
      return `${n ? 'Costs ' + n + ' ' + unit(r.n.replace(/\s*\(.*\)$/, ''), n) : 'Uses ' + r.n.replace(/\s*\(.*\)$/, '')} · ${left} of ${r.max} left`;
    }
    return resName ? `Costs ${n || 1} ${unit(resName, n || 1)}` : '';
  }
  const saveText = (a) => (a.save ? `DC ${a.save.dc} ${Core.ABIL_SHORT[a.save.ab]} save` : '');
  const abilityText = (d, a) => (a.featId && D.features && D.features[a.featId] ? D.features[a.featId].d : a.desc || (d.snapBy ? PRIVATE_TEXT : ''));
  function useAbility(ch, d, i) {
    const x = d.abilities[i];
    if (!x || !ch) return;
    const who = ch.name || 'Hero';
    const name = abilityName(x);
    const r = x.res && d.resources.find((rr) => rr.key === x.res);
    if (x.res && x.n !== 0 && !(r && r.reset === 'none')) {
      const cur = ch.res || {};
      const left = r ? r.max - Math.min(r.max, cur[x.res] || 0) : 0;
      const n = Math.max(1, x.n || 1);
      if (left < n) return toast(`Not enough ${r ? r.n.toLowerCase() : x.resName} left.`, 'warn');
      patch(ch, { res: { [x.res]: (cur[x.res] || 0) + n } });
    }
    const tail = [saveText(x), x.heal ? 'healing' : ''].filter(Boolean).join(' · ');
    const ex = rollExprFor(d, x.roll);
    if (ex && Core.parseDice(ex)) {
      const roll = Core.roll(ex);
      postRoll({ who, label: name + (tail ? ' · ' + tail : ''), rolls: [mk(roll, x.heal ? 'Healing' : '')] });
      if (x.heal && roll) healHero(ch, roll.t);
    } else Store.Act.log({ kind: 'sys', who, label: `${who} uses ${name}${tail ? ' (' + tail + ')' : ''}${x.note ? ': ' + x.note : ''}.` });
  }
  function readAbility(ch, d, i, edit) {
    const x = d.abilities[i];
    if (!x) return;
    Sheet.open({
      title: abilityName(x),
      live: ['chars'],
      render() {
        const c = S.chars.get(ch.id) || ch;
        const dd = Store.derived(c) || d;
        const a = dd.abilities.find((y) => y.key === x.key) || x;
        return html`<div class="tagline"><span class="badge brass">${{ action: 'Action', bonus: 'Bonus action', reaction: 'Reaction', other: 'Special' }[a.act]}</span>${a.list ? html`<span class="badge">${a.list}</span>` : ''}</div>
          <p class="small muted">${[costText(c, dd, a.res, a.n, a.resName), saveText(a), a.roll ? 'Roll ' + a.roll : '', a.note].filter(Boolean).join(' · ')}</p>
          <div class="prose md">${md(abilityText(dd, a) || 'No explanation was given for this.')}</div>
          ${edit ? html`<div class="btn-row end"><button type="button" class="btn btn-primary" data-act="use">${a.roll ? 'Use and roll' : 'Use'}</button></div>` : ''}`;
      },
      act() {
        const c = S.chars.get(ch.id) || ch;
        const dd = Store.derived(c);
        useAbility(c, dd, dd.abilities.findIndex((y) => y.key === x.key));
      },
    });
  }
  function actionsCardHtml(ch, d, attacks, edit) {
    const tab = ACT_TABS.some(([k]) => k === H.actTab) ? H.actTab : 'action';
    const known = spellsOf(ch, d);
    const costOf = new Map(d.grantedCost.filter((g) => g.costN || g.costRes).map((g) => [g.id, g]));
    const rows = {};
    ACT_TABS.forEach(([k]) => (rows[k] = []));
    let lastList = {};
    d.abilities.forEach((a, i) => {
      const cost = costText(ch, d, a.res, a.n, a.resName);
      const r = a.res && d.resources.find((x) => x.key === a.res);
      const left = r ? r.max - Math.min(r.max, (ch.res || {})[r.key] || 0) : null;
      const unlimited = r && r.reset === 'none';
      if (a.list && lastList[a.act] !== a.list) {
        rows[a.act].push(html`<div class="label">${a.list}</div>`);
        lastList[a.act] = a.list;
      }
      rows[a.act].push(html`<div class="row act-row"><span class="main"><button type="button" class="linkish" data-act="ab-read" data-i="${i}">${abilityName(a)}</button>
        <span class="sub" style="display:block;white-space:normal">${[cost, saveText(a), a.note, a.roll ? 'Roll ' + a.roll : ''].filter(Boolean).join(' · ')}</span></span>
        <button type="button" class="btn btn-sm" data-act="ab-use" data-i="${i}" ${edit && (unlimited || left == null || left >= Math.max(1, a.n || 0)) ? '' : 'disabled'}>${a.roll ? 'Roll' : 'Use'}</button></div>`);
    });
    known.forEach((sp) => {
      const k = spellAct(sp);
      if (!k) return;
      const g = costOf.get(sp.i);
      const cost = g ? costText(ch, d, g.res, g.costN, g.costRes) : sp.lvl ? ord(sp.lvl) + '-level slot' : 'Cantrip';
      rows[k].push(html`<div class="row act-row"><span class="main"><span class="title" style="display:block">${sp.n}</span><span class="sub" style="display:block;white-space:normal">Spell · ${cost}${sp.conc ? ' · concentration' : ''}</span></span>
        <button type="button" class="btn btn-sm" data-act="spell" data-i="${sp.i}">Cast</button></div>`);
    });
    const count = (k) => d.abilities.filter((a) => a.act === k).length + known.filter((sp) => spellAct(sp) === k).length + (k === 'action' ? attacks.length : 0);
    return html`<div class="card" id="sec-act"><div class="card-title"><h3>Actions</h3><span class="small muted">${d.acNote}${d.critMin < 20 ? ` · crits on ${d.critMin}–20` : ''}${d.extraAttacks ? ` · ${1 + d.extraAttacks} attacks per Attack action` : ''}</span></div>
      ${d.toggles.length ? html`<div class="chips">${d.toggles.map((t) => html`<button type="button" class="chip fx-toggle" data-act="fx" data-k="${t.key}" aria-pressed="${t.on}" ${edit ? '' : 'disabled'}><b>${t.feat}</b> ${t.on ? 'on' : 'off'}${t.text.replace(/, when switched on$/, '').replace(/^no change on .*/, '') ? ' · ' + t.text.replace(/, when switched on$/, '') : ''}</button>`)}</div>` : ''}
      <div class="seg full act-tabs" role="tablist">${ACT_TABS.map(([k, label]) => html`<button type="button" role="tab" data-act="act-tab" data-t="${k}" aria-pressed="${tab === k}" aria-selected="${tab === k}">${label}${count(k) ? ` · ${count(k)}` : ''}</button>`)}</div>
      <div class="list">${tab === 'action' ? attacks : ''}${rows[tab]}${!count(tab) ? html`<p class="hint">${{ action: 'Nothing here yet.', bonus: 'No bonus actions yet.', reaction: 'No reactions yet.', other: 'Nothing here: this is for things like Action Surge, Metamagic or Divine Smite that happen on top of an action.' }[tab]}</p>` : ''}</div>
      ${tab === 'action' ? html`<details class="fold" data-fold="basics"><summary>Things anyone can do <span class="small muted">Dash, Dodge, Help…</span></summary><div class="fold-in">${BASICS.map(([n, t]) => html`<p class="prose small"><b>${n}.</b> ${t}</p>`)}</div></details>${edit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="atk-new">${icon('plus')} Add an attack of your own</button>` : ''}` : ''}</div>`;
  }
  // the actions everyone has (SRD 5.1, "Actions in Combat"), shortened
  const BASICS = [
    ['Attack', 'Make one melee or ranged attack, or more with Extra Attack.'], ['Cast a spell', 'Many spells take one action.'], ['Dash', 'Move your speed again this turn.'], ['Disengage', 'Your movement doesn’t cause opportunity attacks for the rest of the turn.'],
    ['Dodge', 'Until your next turn, attacks against you have disadvantage if you can see the attacker, and you have advantage on Dexterity saves.'], ['Grapple', 'In place of one attack: Strength (Athletics) against the target’s Athletics or Acrobatics. If you win, its speed is 0.'], ['Help', 'A friend gets advantage on their next check for a task, or on their next attack against a foe within 5 feet of you.'],
    ['Hide', 'Make a Dexterity (Stealth) check.'], ['Ready', 'Pick a trigger and what you’ll do; use your reaction when it happens.'], ['Search', 'Look for something: Wisdom (Perception) or Intelligence (Investigation).'], ['Shove', 'In place of one attack: like a grapple, but you push the target 5 feet or knock it prone.'], ['Use an object', 'Your turn already includes one simple interaction; a second one takes your action.'],
    ['Two-weapon fighting', 'After attacking with a light melee weapon, a bonus action attacks with another light one in your other hand, without adding your ability modifier to its damage unless it’s negative.'], ['Opportunity attack', 'As a reaction, one melee attack when a foe you can see leaves your reach.'],
  ];

  /* =================================================== rolls */
  // advantage and disadvantage a hero has for sure (nothing "against poison" or the like) decide a normal roll
  function rollMode(d, keys) {
    const m = takeMode();
    if (m !== 'normal') return m;
    let adv = 0;
    let dis = 0;
    (d.advs || []).forEach((a) => {
      if (a.when || !keys.includes(a.on)) return;
      if (a.k === 'dis') dis = 1;
      else adv = 1;
    });
    return adv === dis ? 'normal' : adv ? 'adv' : 'dis';
  }
  const KEYS = {
    save: (ab) => ['save', 'save:' + ab, 'save:all'], check: (ab) => ['check', 'check:' + ab, 'check:all'],
    skill: (sk, ab) => ['check', 'check:' + ab, 'check:all', 'skill:' + sk], init: () => ['init', 'check', 'check:dex', 'check:all'], death: () => ['death', 'save', 'save:all'],
  };
  const marks = (d, keys) => {
    const list = (d.advs || []).filter((a) => keys.includes(a.on));
    if (!list.length) return '';
    const sure = list.filter((a) => !a.when);
    const t = list.map((a) => `${a.k === 'dis' ? 'Disadvantage' : 'Advantage'}${a.when ? ' ' + a.when : ''} (${a.src})`).join('\n');
    const k = (sure[0] || list[0]).k;
    return html`<span class="advmark ${k}" title="${t}">${k === 'dis' ? 'D' : 'A'}${sure.length ? '' : '*'}</span>`;
  };
  function poolRow(ch, r, edit, pre) {
    const p = pre || '';
    const used = Math.min(r.max, ((ch && ch.res) || {})[r.key] || 0);
    const when = Core.RESET_LABEL[r.reset] || Core.RESET_LABEL.long;
    const part = r.regain && r.reset !== 'none' ? ` (${r.regain} back each time${r.reset === 'short' ? ', all on a long rest' : ''})` : '';
    if (r.reset === 'none') return html`<div class="row"><span class="main"><span class="title" style="display:block">${r.n}</span><span class="sub" style="display:block">Unlimited</span></span></div>`;
    const pips = [];
    if (r.max <= 12) for (let k = 0; k < r.max; k++) pips.push(html`<button type="button" class="slot-pip ${k < used ? 'used' : ''}" data-act="${p}res" data-k="${r.key}" data-n="${k}" aria-label="${r.n} ${k + 1}" ${edit ? '' : 'disabled'}></button>`);
    return html`<div class="row res-row"><span class="main"><span class="title" style="display:block">${r.n}${r.die ? html` <span class="badge brass">${r.die}</span>` : ''}</span><span class="sub" style="display:block;white-space:normal">${r.max - used} of ${r.max} left · ${when}${part}</span></span>${pips.length ? html`<div class="slot-pips res-pips">${pips}</div>` : ''}
      <div class="stepper"><button type="button" data-act="${p}res-step" data-k="${r.key}" data-d="1" aria-label="Use one" ${edit && used < r.max ? '' : 'disabled'}>−</button><span class="val num">${r.max - used}</span><button type="button" data-act="${p}res-step" data-k="${r.key}" data-d="-1" aria-label="Get one back" ${edit && used > 0 ? '' : 'disabled'}>+</button></div>
      ${r.die ? html`<button type="button" class="btn btn-sm" data-act="${p}res-roll" data-k="${r.key}" ${edit && used < r.max ? '' : 'disabled'}>Roll ${r.die}</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-act="${p}res-fill" data-k="${r.key}" ${edit && used > 0 ? '' : 'disabled'}>Refill</button></div>`;
  }
  function resAct(ch, a, b) {
    const k = b.dataset.k;
    const used = num((ch.res || {})[k]);
    if (a === 'res-fill') return patch(ch, { res: { [k]: 0 } });
    if (a === 'res-step') return patch(ch, { res: { [k]: Math.max(0, used + Number(b.dataset.d)) } });
    if (a === 'res') return patch(ch, { res: { [k]: Number(b.dataset.n) < used ? Number(b.dataset.n) : Number(b.dataset.n) + 1 } });
    if (a === 'res-roll') {
      const r = Store.derived(ch).resources.find((x) => x.key === k);
      if (!r || used >= r.max) return;
      patch(ch, { res: { [k]: used + 1 } });
      postRoll({ who: ch.name || 'Hero', label: r.n, rolls: [mk(Core.roll('1' + r.die), '')] });
    }
  }

  /* =================================================== rests */
  function finishRest(ch, d, kind) {
    const who = ch.name || 'Hero';
    const rec = Core.restRecovery(d.resources, ch.res || {}, kind);
    const p = {};
    const lines = rec.lines.slice();
    const slots = ch.slots || {};
    const zero = (o) => Object.fromEntries(Object.keys(o || {}).map((k) => [k, 0]));
    if (Object.keys(rec.res).length) p.res = rec.res;
    if (kind === 'short' && d.cast) {
      if (d.cast.pact && Object.values(slots).some((v) => v > 0)) {
        p.slots = zero(slots);
        lines.push('Pact Magic slots: all back');
      } else if (d.cast.pactSlots && slots.p) {
        p.slots = { p: 0 };
        lines.push('Pact Magic slots: all back');
      }
    }
    if (kind === 'long') {
      const free = Object.keys(ch.res || {}).filter((k) => /^free:/.test(k) && ch.res[k]);
      p.res = Object.assign({}, p.res, Object.fromEntries(free.map((k) => [k, 0])));
      if (!Object.keys(p.res).length) delete p.res;
      Object.assign(p, { hp: null, tmp: 0, slots: zero(slots), death: { s: 0, f: 0 } });
      lines.unshift('Hit points: full' + (Object.values(slots).some((v) => v > 0) ? ', spell slots: all back' : ''));
      // half of all hit dice come back, the largest first
      let back = Math.max(1, Math.floor(d.level / 2));
      const hdu = Object.assign({}, ch.hdu || {});
      let got = 0;
      d.hdPools.slice().sort((x, y) => y.d - x.d).forEach((h) => {
        const n = Math.min(back, num(hdu[h.d]));
        if (!n) return;
        hdu[h.d] -= n;
        back -= n;
        got += n;
      });
      if (got) {
        p.hdu = hdu;
        lines.push(plural(got, 'hit die', 'hit dice') + ' back');
      }
      if (ch.exh) {
        p.exh = Math.max(0, num(ch.exh) - 1);
        lines.push(`Exhaustion ${p.exh ? 'down to ' + p.exh : 'gone'}`);
      }
      if (ch.conc) p.conc = 0;
    }
    if (Object.keys(p).length) patch(ch, p);
    const title = { short: 'takes a short rest', long: 'finishes a long rest', dawn: 'greets the dawn' }[kind];
    Store.Act.log({ kind: 'sys', who, label: `${who} ${title}. ${lines.length ? 'Back: ' + lines.join('; ') + '.' : 'Nothing to refill.'}` });
    toast(lines.length ? `${title[0].toUpperCase() + title.slice(1)}: ${plural(lines.length, 'thing')} back.` : 'Nothing to refill.');
  }
  function shortRest(id) {
    Sheet.open({
      title: 'Short rest',
      live: ['chars'],
      render() {
        const ch = S.chars.get(id);
        const d = ch && Store.derived(ch);
        if (!d) return html`<p class="hint">This hero isn’t here any more.</p>`;
        const hp = Store.heroHp(ch);
        const back = d.resources.filter((r) => r.reset === 'short' && num((ch.res || {})[r.key]) > 0);
        return html`<p class="hint">An hour or more of rest. Spend hit dice to heal: each one gives its roll ${fmtMod(d.mods.con)} hit points.</p>
          <div class="hp-big">${hp.hp}<small> / ${hp.max}</small></div>${hpBar(hp.hp, hp.max)}
          ${d.hdPools.map((h) => {
            const left = h.n - Math.min(h.n, num((ch.hdu || {})[h.d]));
            return html`<div class="row"><span class="main"><span class="title" style="display:block">d${h.d} hit dice</span><span class="sub" style="display:block">${left} of ${h.n} left</span></span><button type="button" class="btn btn-heal btn-sm" data-act="hd" data-d="${h.d}" ${left && hp.hp < hp.max ? '' : 'disabled'}>Spend one</button></div>`;
          })}
          ${d.songOfRest ? html`<button type="button" class="btn btn-sm" data-act="song">Song of Rest: roll ${d.songOfRest} extra healing</button>` : ''}
          <p class="hint">${back.length ? 'Comes back when the rest ends: ' + back.map((r) => r.n).join(', ') + '.' : 'No trackers are waiting for a short rest.'}</p>
          <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="done">Finish the rest</button></div>`;
      },
      act(a, b) {
        const ch = S.chars.get(id);
        const d = ch && Store.derived(ch);
        if (!d) return;
        if (a === 'hd') {
          const k = b.dataset.d;
          const r = Core.roll('1d' + k + Core.exprMod(d.mods.con));
          postRoll({ who: ch.name || 'Hero', label: 'Hit die', rolls: [mk(r, 'Healing')] });
          healHero(ch, Math.max(0, r.t));
          patch(ch, { hdu: { [k]: num((ch.hdu || {})[k]) + 1 } });
        }
        if (a === 'song') postRoll({ who: ch.name, label: 'Song of Rest: each ally who spends a hit die regains this much extra', rolls: [mk(Core.roll('1' + d.songOfRest), 'Extra healing')] });
        if (a === 'done') {
          Sheet.close(true);
          finishRest(ch, d, 'short');
        }
      },
    });
  }
  function longRest(id) {
    Sheet.open({
      title: 'Long rest',
      render() {
        const ch = S.chars.get(id);
        const d = ch && Store.derived(ch);
        if (!d) return html`<p class="hint">This hero isn’t here any more.</p>`;
        return html`<p class="prose">Eight hours of rest. ${ch.name || 'This hero'} gets back all hit points, all spell slots, up to ${Math.max(1, Math.floor(d.level / 2))} hit dice${ch.exh ? ', loses one level of exhaustion' : ''}, and every tracker that refills on a rest.</p>
          <div class="btn-row end"><button type="button" class="btn btn-ghost" data-close>Not now</button><button type="button" class="btn btn-primary" data-act="done">Finish the rest</button></div>`;
      },
      act() {
        const ch = S.chars.get(id);
        Sheet.close(true);
        if (ch) finishRest(ch, Store.derived(ch), 'long');
      },
    });
  }

  /* =================================================== the sheet */
  const EXH = ['', 'Disadvantage on ability checks.', 'Speed halved.', 'Disadvantage on attack rolls and saving throws.', 'Hit point maximum halved.', 'Speed reduced to 0.', 'Death.'];
  function spellsOf(ch, d) {
    return [...new Set([...(ch.spells || []), ...d.granted.map((g) => g.id)])].map((i) => D.spellsById && D.spellsById.get(i)).filter(Boolean);
  }
  // a spell in the list: what one needs to know at a glance, like on a printed card
  function spellRow(ch, d, sp, g) {
    const c = castFor(ch, d, sp);
    const { spellDamageAt, spellHealAt } = UI.kit;
    const at = sp.lvl || 1;
    const roll = c && c.mod != null ? spellDamageAt(sp, at, d.level, c.mod) || spellHealAt(sp, at, c.mod) : null;
    const hit = !c ? '' : sp.dc ? `DC ${c.dc} ${Core.ABIL_SHORT[sp.dc.ability]}` : sp.atk ? fmtMod(c.atk) + ' to hit' : '';
    const how = [String(sp.time).replace(/^1 (action|bonus action|reaction)/, '$1'), String(sp.range).replace(/ feet$/, ' ft').replace(/^(Self|Touch|Sight)$/, (x) => x.toLowerCase()), sp.area ? `${sp.area.size}-ft ${sp.area.kind || sp.area.shape}` : ''].filter(Boolean).join(', ');
    return html`<button type="button" class="spell-row" data-act="spell" data-i="${sp.i}" title="${g ? 'From ' + g.src : ''}"><span class="nm">${sp.n}${sp.conc ? html`<span class="tg" title="Concentration">C</span>` : ''}${sp.ritual ? html`<span class="tg" title="Ritual">R</span>` : ''}${g ? html`<span class="from">${g.always ? 'always ready' : 'from ' + g.src}</span>` : ''}</span><span class="dm">${roll || ''}</span><span class="sub">${how}</span><span class="hit">${hit}</span></button>`;
  }
  function spellCard(ch, d, edit) {
    if (!d.cast && !d.granted.length) return '';
    const by = new Map(d.granted.map((g) => [g.id, g]));
    const known = spellsOf(ch, d);
    const slots = d.cast ? d.cast.slots : [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const lists = d.casts && d.casts.length ? d.casts : d.cast ? [Object.assign({ n: '' }, d.cast)] : (() => {
      const ab = (d.granted.find((g) => g.ab) || {}).ab || 'cha';
      return [{ n: '', ab, dc: 8 + d.pb + d.mods[ab], atk: d.pb + d.mods[ab] }];
    })();
    const used = ch.slots || {};
    const lv = {};
    known.forEach((sp) => (lv[sp.lvl] = lv[sp.lvl] || []).push(sp));
    const pips = (key, total, label) => Array.from({ length: total }, (x, k) => html`<button type="button" class="slot-pip ${k < (used[key] || 0) ? 'used' : ''}" data-act="slot" data-l="${key}" data-k="${k}" aria-label="${label} ${k + 1}" ${edit ? '' : 'disabled'}></button>`);
    const rows = [];
    for (let l = 0; l <= 9; l++) {
      const total = l ? slots[l - 1] || 0 : 0;
      if (!lv[l] && !total) continue;
      rows.push(html`<div class="spell-lvl"><div class="spell-lvl-head"><h4>${l === 0 ? 'Cantrips' : ord(l) + ' level'}${total ? ` · ${total - (used[l] || 0)} of ${total} slots` : ''}</h4>${total ? html`<div class="slot-pips">${pips(l, total, ord(l) + ' level slot')}</div>` : ''}</div>
        ${lv[l] ? html`<div>${lv[l].sort((a, b) => a.n.localeCompare(b.n)).map((sp) => spellRow(ch, d, sp, by.get(sp.i)))}</div>` : html`<p class="hint">No ${l ? ord(l) + '-level spells' : 'cantrips'} chosen.</p>`}</div>`);
    }
    const ps = d.cast && d.cast.pactSlots;
    return html`<div class="card" id="sec-spell"><div class="card-title"><h3>Spellcasting</h3><span class="small muted">${lists.map((c) => Core.ABIL_NAME[c.ab]).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</span></div>
      ${lists.map((c, i) => html`<div class="statline">${lists.length > 1 ? html`<div class="stat"><span class="k">Class</span><span class="v" style="font-size:16px">${c.n}</span></div>` : ''}<div class="stat"><span class="k">Save DC</span><span class="v">${c.dc}</span></div><button type="button" class="stat" data-act="roll-spellatk" data-i="${i}" ${edit ? '' : 'disabled'}><span class="k">Spell attack</span><span class="v">${fmtMod(c.atk)}</span></button>${c.pact ? html`<div class="stat"><span class="k">Pact slots</span><span class="v">${ord(c.maxLvl)}</span></div>` : ''}</div>`)}
      ${ps ? html`<div class="spell-lvl-head"><h4>Pact slots (${ord(ps.l)}) · ${ps.n - (used.p || 0)} of ${ps.n}</h4><div class="slot-pips">${pips('p', ps.n, 'Pact slot')}</div></div>` : ''}
      ${D.spells ? rows : html`<p class="hint">Loading spells…</p>`}
      ${(() => {
        const book = (ch.book || []).filter((i) => !known.some((sp) => sp.i === i)).map((i) => D.spellsById && D.spellsById.get(i)).filter(Boolean);
        return book.length ? html`<details class="fold" data-fold="book"><summary>In the spellbook, not prepared <span class="small muted">${book.length}</span></summary><div class="fold-in"><div class="chips">${book.map((sp) => html`<button type="button" class="chip" data-act="spell" data-i="${sp.i}">${sp.n}${sp.ritual ? ' (ritual)' : ''}</button>`)}</div></div></details>` : '';
      })()}
      ${!known.length ? html`<p class="hint">No spells chosen yet.</p>` : ''}
      ${edit && d.cast ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="spells-edit">${icon('edit')} Change spells</button>` : ''}
      <p class="hint">C needs concentration, R can be cast as a ritual. Tap a spell to read it, cast it, roll it, or place its area on the map.</p></div>`;
  }
  // which choices belong to a feature, and what was chosen, with the whole text of each
  function choiceBits(d, ch, featureId) {
    const m = /^hb-(.+)-(\d+)$/.exec(featureId || '');
    const pre = m ? m[1] + 'f' + m[2] + '_' : null;
    return d.choices.filter((c) => (pre ? String(c.key).startsWith(pre) : builtinHome(c.key, featureId)));
  }
  const HOMES = { 'b-metamagic': /^metamagic/, 'b-invocations': /^eldritch-invocations/, 'b-pact': /^pact-boon/, 'b-prey': /^hunters-prey/, 'b-tactics': /^defensive-tactics/, 'b-multi': /^multiattack/, 'b-shd': /^superior-hunters-defense/, 'b-dragon': /^dragon-ancestor/, 'b-land': /^(natural-recovery|circle-spells)/, 'b-secrets': /^magical-secrets/, 'b-lore': /^(college-of-lore-bonus|bonus-proficiencies|additional-magical-secrets)/ };
  const builtinHome = (key, id) => {
    const k = String(key).replace(/_\d+$/, '');
    return !!own(HOMES, k) && HOMES[k].test(id || '');
  };
  const optName = (o) => o.name || (o.srd && D.features && D.features[o.id] ? D.features[o.id].n.replace(/^[^:]*:\s*/, '') : titleCase(o.id.replace(/-/g, ' ')));
  const optText = (o) => (o.srd && D.features && D.features[o.id] ? D.features[o.id].d : o.desc) || '';
  const spellName = (i) => ((D.spellsById && D.spellsById.get(i)) || { n: titleCase(String(i).replace(/-/g, ' ')) }).n;
  function chosenHtml(ch, c) {
    const cur = ((ch.picks || {})[c.key] || []).slice(0, c.n);
    const left = c.n - cur.length;
    const head = left > 0 ? html`<p class="small warn-text">${c.label}: ${left} still to choose.</p>` : '';
    if (c.kind === 'options') return html`${head}${cur.map((id) => c.options.find((o) => o.id === id)).filter(Boolean).map((o) => html`<div class="chosen"><b>${optName(o)}</b><div class="prose md small">${md(optText(o))}</div></div>`)}`;
    const names = cur.map((v) => (c.kind === 'skills' ? (D.rules.skills[v] || { n: v }).n : c.kind === 'spells' ? spellName(v) : c.kind === 'abilities' ? Core.ABIL_NAME[v] : v));
    return html`${head}${names.length ? html`<p class="small"><b>Chosen:</b> ${names.join(', ')}</p>` : ''}`;
  }
  function featureRow(ch, d, f) {
    const F = D.features && D.features[f.id];
    const name = (F && F.n) || f.n || titleCase(f.id.replace(/-/g, ' '));
    const bits = choiceBits(d, ch, f.id);
    return html`<details class="fold feat" data-fold="f-${f.id}"><summary>${name} <span class="small muted">${f.src}, level ${f.lvl}</span></summary><div class="fold-in">
      <div class="prose md">${md(F ? F.d || 'No explanation was given for this feature.' : d.snapBy ? PRIVATE_TEXT : 'Loading…')}</div>
      ${F && F.fx && F.fx.length ? html`<ul class="ul small">${F.fx.map((l) => html`<li>${l}</li>`)}</ul>` : ''}${bits.map((c) => chosenHtml(ch, c))}</div></details>`;
  }
  function featText(f) {
    const lines = (f.effects || []).map(Core.describeEffect).filter(Boolean);
    return html`${f.req ? html`<p class="small muted">Requires ${f.req}</p>` : ''}<div class="prose md">${md(f.desc || 'No explanation was given for this feat.')}</div>${lines.length ? html`<ul class="ul small">${lines.map((l) => html`<li>${l}</li>`)}</ul>` : ''}`;
  }
  function featuresCard(ch, d) {
    const R = D.rules;
    const traitName = (t) => (R.traits[t] ? R.traits[t].n : (d.traitNames || {})[t] || t);
    const bg = ch.background && R.backgrounds[ch.background];
    const feats = d.feats.filter((f) => (f.kind || 'feat') === 'feat');
    const raceBits = d.choices.filter((c) => /^(r-|rl$)/.test(String(c.key)) || (/^hb-/.test(ch.race || '') && String(c.key).startsWith(ch.race.slice(3) + 'f')) || (/^hb-/.test(ch.subrace || '') && String(c.key).startsWith(ch.subrace.slice(3) + 'f')));
    return html`<div class="card" id="sec-feat"><div class="card-title"><h3>Features and traits</h3></div>
      ${d.features.length ? html`<div class="label">Class</div>${d.features.map((f) => featureRow(ch, d, f))}` : ''}
      ${d.snapBy ? (d.picked || []).map((x) => html`<div class="chosen"><b>${x.k}</b><div class="small">${x.n.join(', ')}</div></div>`) : ''}
      ${d.traits.length ? html`<div class="label">${d.raceName || 'Race'}</div>${d.traits.map((t) => html`<details class="fold feat" data-fold="t-${t}"><summary>${traitName(t)}</summary><div class="fold-in"><div class="prose md">${md(R.traits[t] ? R.traits[t].d : PRIVATE_TEXT)}</div></div></details>`)}${raceBits.map((c) => chosenHtml(ch, c))}` : ''}
      ${feats.length ? html`<div class="label">Feats</div>${feats.map((f) => {
        const full = S.hb.get(f.id) || f;
        return html`<details class="fold feat" data-fold="x-${f.id}"><summary>${f.name}</summary><div class="fold-in">${S.hb.has(f.id) || f.desc ? featText(full) : html`<p class="hint">${d.snapBy ? PRIVATE_TEXT : 'No explanation was given for this feat.'}</p>`}${d.choices.filter((c) => String(c.key).startsWith(f.id + '_')).map((c) => chosenHtml(ch, c))}</div></details>`;
      })}` : ''}
      ${ch.background === 'custom' && ch.bgOwn && ch.bgOwn.d ? html`<div class="label">${ch.bgOwn.n || 'Background'}</div><div class="prose md">${md(ch.bgOwn.d)}</div>` : ''}
      ${bg ? html`<div class="label">${bg.n}</div>${bg.feature && bg.feature.n ? html`<details class="fold feat" data-fold="bg"><summary>${bg.feature.n}</summary><div class="fold-in"><div class="prose md">${md(bg.feature.d)}</div></div></details>` : ''}` : ''}</div>`;
  }
  function trainingCard(d) {
    const p = d.profs || { armor: [], weapons: [], tools: [], langs: [] };
    const row = (l, list) => html`<dt>${l}</dt><dd>${list.length ? list.join(', ') : '—'}</dd>`;
    return html`<div class="card"><div class="card-title"><h3>Proficiencies</h3></div><dl class="kv">${row('Armor', p.armor.map((a) => (a === 'Shield' ? 'Shields' : a + ' armor')))}${row('Weapons', p.weapons)}${row('Tools', p.tools)}${row('Languages', p.langs)}</dl></div>`;
  }
  const STORY = [['align', 'Alignment'], ['faith', 'Faith'], ['life', 'Lifestyle'], ['gender', 'Gender'], ['age', 'Age'], ['height', 'Height'], ['weight', 'Weight'], ['eyes', 'Eyes'], ['hair', 'Hair'], ['skin', 'Skin']];
  const STORY_LONG = [['looks', 'Appearance'], ['traits', 'Personality traits'], ['ideals', 'Ideals'], ['bonds', 'Bonds'], ['flaws', 'Flaws'], ['back', 'Backstory'], ['allies', 'Allies'], ['enemies', 'Enemies'], ['orgs', 'Organizations'], ['other', 'Other']];
  function storyCard(ch, edit) {
    const s = Object.assign({ align: ch.align }, ch.story || {});
    const short = STORY.filter(([k]) => s[k]);
    const long = STORY_LONG.filter(([k]) => s[k]);
    return html`<div class="card" id="sec-story"><div class="card-title"><h3>Story</h3>${edit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="story-edit">${icon('edit')} Edit</button>` : ''}</div>
      ${short.length ? html`<dl class="kv">${short.map(([k, l]) => html`<dt>${l}</dt><dd>${s[k]}</dd>`)}</dl>` : ''}
      ${long.map(([k, l]) => html`<div><div class="label">${l}</div><div class="prose md">${md(s[k])}</div></div>`)}
      ${!short.length && !long.length ? html`<p class="hint">Nothing written yet: looks, personality, backstory, friends and foes.</p>` : ''}</div>`;
  }
  function storyFields(s, act) {
    return html`<div class="grid2">${STORY.map(([k, l]) => html`<label class="field"><span>${l}</span><input type="text" id="st-${k}" data-story="${k}" maxlength="80" value="${s[k] || ''}" ${k === 'align' ? raw('list="alignNames"') : k === 'life' ? raw('list="lifeNames"') : ''}></label>`)}</div>
      ${STORY_LONG.map(([k, l]) => html`<label class="field"><span>${l}</span><textarea id="st-${k}" data-story="${k}" maxlength="${k === 'back' ? 12000 : 3000}" rows="${k === 'back' ? 6 : 2}">${s[k] || ''}</textarea></label>`)}
      <datalist id="alignNames">${(D.gear ? D.gear.aligns.map((a) => a.n) : []).concat(['Unaligned']).map((n) => html`<option value="${n}"></option>`)}</datalist><datalist id="lifeNames">${['Wretched', 'Squalid', 'Poor', 'Modest', 'Comfortable', 'Wealthy', 'Aristocratic'].map((n) => html`<option value="${n}"></option>`)}</datalist>${act || ''}`;
  }
  function petsCard(ch, edit) {
    const pets = Array.isArray(ch.pets) ? ch.pets : [];
    if (!pets.length && !edit) return '';
    return html`<div class="card" id="sec-pets"><div class="card-title"><h3>Companions</h3>${edit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="pet-add">${icon('plus')} Add</button>` : ''}</div>
      ${pets.length ? html`<div class="list">${pets.map((p, i) => {
        const m = D.monstersById && D.monstersById.get(p.m);
        return html`<div class="row inv-row"><span class="main"><button type="button" class="linkish" data-act="pet-open" data-i="${i}">${p.n}</button><span class="sub" style="display:block">${[p.k, m ? `AC ${m.ac}, ${m.speed}` : ''].filter(Boolean).join(' · ')}</span>${hpBar(num(p.hp), num(p.max))}</span>
          <div class="stepper"><button type="button" data-act="pet-hp" data-i="${i}" data-d="-1" aria-label="One hit point fewer" ${edit ? '' : 'disabled'}>−</button><span class="val num">${num(p.hp)}/${num(p.max)}</span><button type="button" data-act="pet-hp" data-i="${i}" data-d="1" aria-label="One hit point more" ${edit ? '' : 'disabled'}>+</button></div>
          ${edit ? html`<button type="button" class="btn btn-sm" data-act="pet-tok" data-i="${i}">On the map</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="pet-del" data-i="${i}" aria-label="Remove ${p.n}">${icon('trash')}</button>` : ''}</div>`;
      })}</div>` : html`<p class="hint">Familiars, pets, mounts, summoned creatures, wild shapes and hired help.</p>`}</div>`;
  }
  function sheet(ch) {
    const R = D.rules;
    const d = Store.derived(ch);
    if (!d) return html`<p class="err">This hero’s data couldn’t be read.</p>`;
    const edit = canEditChar(ch);
    const hp = Store.heroHp(ch);
    const conds = ch.conds || [];
    const tok = tokenForChar(ch.id);
    const mode = H.mode;
    const dis = edit ? '' : 'disabled';
    const snapNote = d.snapBy ? html`<p class="hint">This hero uses book content that only ${Store.accountName(d.snapBy) || 'the person who imported it'} can see. The numbers are right; the text of those entries isn’t shown.</p>`
      : d.noClass ? html`<p class="hint warn-text">This device can’t see this hero’s class, so the numbers may be wrong. If it’s someone’s private book content, they need to open the table once; otherwise the class was deleted.</p>` : '';
    const clsText = d.noClass ? 'unknown class' : (d.classes && d.classes.length > 1 ? d.classes.map((c) => `${c.n} ${c.level}${c.sub ? ` (${c.sub})` : ''}`).join(' / ') : `${d.cls.n}${d.sub ? ` (${d.sub.n})` : ''}`);
    const load1 = burden(ch, d);
    const walk = Math.max(0, d.speed - load1.minus);
    const open = d.choices.reduce((n, c) => n + Math.max(0, c.n - ((ch.picks || {})[c.key] || []).length), 0);
    const xpLvl = levelForXp(ch.xp);
    const byXp = ch.xpMode === 'xp';
    const abil = Core.ABILS.map((ab) => html`<div class="abil"><button type="button" class="stat" data-act="roll-check" data-ab="${ab}" ${dis}>
        <span class="k">${Core.ABIL_SHORT[ab]}</span><span class="v">${fmtMod(d.mods[ab])}</span><span class="score">${d.scores[ab]}</span></button></div>`);
    const saves = Core.ABILS.map((ab) => html`<button type="button" class="skill" data-act="roll-save" data-ab="${ab}" title="${Core.ABIL_NAME[ab]} save" ${dis}><span class="pip ${d.saves[ab].prof ? 'on' : ''}"></span><span class="nm">${Core.ABIL_SHORT[ab]}${marks(d, KEYS.save(ab))}</span><span class="bn">${fmtMod(d.saves[ab].bonus)}</span></button>`);
    const skills = Object.keys(R.skills).map((sk) => {
      const s = d.skills[sk];
      return html`<button type="button" class="skill" data-act="roll-skill" data-sk="${sk}" ${dis}><span class="pip ${s.exp ? 'exp' : s.prof ? 'on' : ''}"></span><span class="nm">${R.skills[sk].n}${marks(d, ['skill:' + sk])}</span><span class="ab">${Core.ABIL_SHORT[s.ab]}</span><span class="bn">${fmtMod(s.bonus)}</span></button>`;
    });
    const attacks = d.attacks.map((a, i) => html`<div class="atk-row"><div style="min-width:0"><div class="title" style="font-weight:700">${a.n}${a.prof ? '' : html` <span class="badge red">not proficient</span>`}</div>
        <div class="sub small muted">${a.dmg} ${a.ty.toLowerCase()}${(a.extra || []).map((x) => ` + ${x[0]} ${x[1]}`).join('')}${a.vers ? ` · two hands ${a.vers}` : ''} · ${a.range}${a.note ? ' · ' + a.note : ''}${a.using && a.using.length ? html` · <b>${a.using.join(', ')}</b>` : ''}</div></div>
        <span class="bonus">${fmtMod(a.hit)}</span>
        <button type="button" class="btn btn-sm" data-act="roll-atk" data-i="${i}" ${dis}>Attack</button>${a.own && edit ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="atk-edit" data-i="${a.id}" aria-label="Edit ${a.n}">${icon('edit')}</button>` : ''}</div>`);
    if (d.breath) {
      const b = d.breath;
      attacks.push(html`<div class="atk-row"><div style="min-width:0"><div class="title" style="font-weight:700">Breath Weapon</div>
        <div class="sub small muted">${b.dmg} ${b.ty.toLowerCase()} · DC ${b.dc} ${Core.ABIL_SHORT[b.save]} save, half on success · ${b.area.size}-ft ${b.area.shape}</div></div>
        <span class="bonus">DC ${b.dc}</span><button type="button" class="btn btn-sm" data-act="breath" ${dis}>Use</button></div>`);
    }
    const death = ch.death || { s: 0, f: 0 };
    const deathHtml = hp.hp === 0 ? html`<div class="card"><div class="card-title"><h3>Death saves</h3><button type="button" class="btn btn-sm" data-act="roll-death" ${dis}>Roll death save</button></div>
      <div class="death"><span class="small">Successes</span><div class="slot-pips ok">${[0, 1, 2].map((k) => html`<button type="button" class="slot-pip ${k < death.s ? 'used' : ''}" data-act="death" data-k="s" data-n="${k}" ${dis}></button>`)}</div>
      <span class="small">Failures</span><div class="slot-pips bad">${[0, 1, 2].map((k) => html`<button type="button" class="slot-pip ${k < death.f ? 'used' : ''}" data-act="death" data-k="f" data-n="${k}" ${dis}></button>`)}</div></div></div>` : '';
    const senses = Object.entries(d.senses || {}).map(([k, v]) => `${titleCase(k)} ${v} ft`);
    const def = (k) => (d.defenses || []).filter((x) => x.k === k).map((x) => x.ty + (x.when ? ' ' + x.when : '')).filter((v, i, a) => a.indexOf(v) === i);
    const more = String(ch.moreDef || '');
    const cond = (d.advs || []).filter((a) => a.when);
    const hdLeft = d.hdPools ? d.hdPools.map((h) => `${h.n - Math.min(h.n, num((ch.hdu || {})[h.d]))}/${h.n}d${h.d}`).join(' ') : d.hitDice;
    const jumps = [['act', 'Actions'], ['skill', 'Skills'], d.cast || d.granted.length ? ['spell', 'Spells'] : null, ['gear', 'Gear'], ['feat', 'Features'], ['story', 'Story'], ['notes', 'Notes']].filter(Boolean);
    return html`<div class="hero-sheet" style="--hero:${safeColor(ch.color) || 'var(--line-2)'}">
      <div class="panel-head"><button type="button" class="btn btn-ghost btn-sm" data-act="hero-back">${icon('back')} Heroes</button>
        <div class="btn-row">${edit ? html`<button type="button" class="btn btn-sm" data-act="place-token">${icon('target')} ${tok ? 'Find token' : 'Place token'}</button><button type="button" class="btn btn-sm" data-act="edit-hero">${icon('edit')} Edit</button>` : ''}<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="hero-more" aria-label="More">${icon('more')}</button></div></div>
      <div class="hero-head">${d.noClass ? '' : emblem(Pics.forClass(ch.cls, d.cls.n))}${disc(ch.name, ch.color, ch.portrait, 'lg')}<div class="main"><div class="hero-name">${ch.name || 'Unnamed hero'}</div>
        <div class="hero-sub">Level ${d.level} ${d.raceName || ''} ${clsText}${d.bgName ? ` · ${d.bgName}` : ''}</div>
        ${byXp ? html`<div class="small muted num">${num(ch.xp).toLocaleString('en-US')} XP${d.level < 20 ? ` · level ${d.level + 1} at ${LEVEL_XP[d.level].toLocaleString('en-US')}` : ''}</div>` : ''}
        ${edit ? html`<div class="btn-row" style="margin-top:6px">${S.myChar !== ch.id && ch.owner === S.me.pk ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="play-as">Play as this hero</button>` : ''}${d.level < 20 ? html`<button type="button" class="btn btn-sm ${byXp && xpLvl > d.level ? 'btn-primary' : 'btn-ghost'}" data-act="level-up">${icon('plus')} Level up</button>` : ''}${byXp ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="xp-add">Add XP</button>` : ''}</div>` : ''}
        ${ch.owner !== S.me.pk && !S.dm ? html`<div class="small muted">Read only: another player’s hero.</div>` : ''}</div></div>
      ${snapNote}
      ${open && edit ? html`<button type="button" class="notice" data-act="choices">${icon('up')} <span>${plural(open, 'choice')} still to make: ${d.choices.filter((c) => c.n > ((ch.picks || {})[c.key] || []).length).map((c) => c.label).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</span></button>` : ''}
      <nav class="jumps" aria-label="Parts of the sheet">${jumps.map(([k, l]) => html`<button type="button" data-act="jump" data-v="${k}">${l}</button>`)}</nav>
      <div class="card hp-card"><div class="hp-box"><div><div class="label">Hit points</div><div class="hp-big">${hp.hp}<small> / ${hp.max}${hp.tmp ? ` · +${hp.tmp} temp` : ''}</small></div></div>
        <div>${hpBar(hp.hp, hp.max)}</div></div>
        ${edit ? html`<div class="hp-ctrl"><input type="number" id="hpAmt" inputmode="numeric" min="0" placeholder="0" aria-label="Amount">
          <button type="button" class="btn btn-danger btn-sm" data-act="hp-dmg">Damage</button><button type="button" class="btn btn-heal btn-sm" data-act="hp-heal">Heal</button><button type="button" class="btn btn-sm" data-act="hp-temp">Temp HP</button></div>
          <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="rest-short">Short rest</button><button type="button" class="btn btn-ghost btn-sm" data-act="rest-long">Long rest</button><button type="button" class="btn btn-ghost btn-sm" data-act="rest-dawn">Dawn</button><span class="small muted">Hit dice ${hdLeft}</span></div>` : ''}</div>
      ${deathHtml}
      ${ch.conc && ch.conc.n ? html`<div class="notice"><span>Concentrating on <b>${ch.conc.n}</b></span>${ch.concDc ? html` · DC ${ch.concDc} save` : ''}${edit ? html`<span class="btn-row"><button type="button" class="btn btn-sm" data-act="conc-save">Roll to keep it</button><button type="button" class="btn btn-ghost btn-sm" data-act="conc-end">End it</button></span>` : ''}</div>` : ''}
      <div class="statline">
        <div class="stat ac" title="Armor class"><span class="k">AC</span><span class="v">${d.ac}</span></div>
        <button type="button" class="stat" data-act="roll-init" ${dis}><span class="k">Initiative${marks(d, KEYS.init())}</span><span class="v">${fmtMod(d.init)}</span></button>
        <div class="stat"><span class="k">Speed</span><span class="v">${walk}<small class="muted"> ft</small></span></div>
        <div class="stat"><span class="k">Proficiency</span><span class="v">${fmtMod(d.pb)}</span></div>
        <button type="button" class="stat" data-act="insp" aria-pressed="${!!ch.insp}" ${dis}><span class="k">Inspiration</span><span class="v">${icon('star')}</span></button></div>
      ${edit ? html`<div class="btn-row"><span class="small muted">Next roll:</span><div class="seg">${['normal', 'adv', 'dis'].map((m) => html`<button type="button" data-act="mode" data-m="${m}" aria-pressed="${mode === m}">${m === 'normal' ? 'Normal' : m === 'adv' ? 'Advantage' : 'Disadvantage'}</button>`)}</div></div>` : ''}
      <div class="card"><div class="card-title"><h3>Abilities</h3><span class="small muted">Tap to roll a check</span></div><div class="abil-grid">${abil}</div></div>
      <div class="card"><div class="card-title"><h3>Saving throws</h3></div><div class="save-list">${saves}</div></div>
      <div class="card" id="sec-skill"><div class="card-title"><h3>Skills</h3></div><div class="skill-list">${skills}</div></div>
      <div class="card"><div class="card-title"><h3>Senses and defenses</h3>${edit ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="tune">${icon('edit')} Adjust</button>` : ''}</div>
        <dl class="kv"><dt>Passive</dt><dd>Perception ${d.passive}${d.passives ? `, Investigation ${d.passives.investigation}, Insight ${d.passives.insight}` : ''}</dd>
        ${senses.length ? html`<dt>Senses</dt><dd>${senses.join(', ')}</dd>` : ''}${Object.keys(d.speeds || {}).length ? html`<dt>Movement</dt><dd>${Object.entries(d.speeds).map(([k, v]) => `${titleCase(k)} ${Math.max(0, v - load1.minus)} ft`).join(', ')}</dd>` : ''}
        ${def('res').length ? html`<dt>Resistant</dt><dd>${def('res').join(', ')}</dd>` : ''}${def('imm').length ? html`<dt>Immune</dt><dd>${def('imm').join(', ')}</dd>` : ''}${def('vul').length ? html`<dt>Vulnerable</dt><dd>${def('vul').join(', ')}</dd>` : ''}${def('cond').length ? html`<dt>Can’t be</dt><dd>${def('cond').join(', ')}</dd>` : ''}${more ? html`<dt>Also</dt><dd>${more}</dd>` : ''}
        ${cond.length ? html`<dt>Rolls</dt><dd>${cond.map((a) => `${a.k === 'dis' ? 'Disadvantage' : 'Advantage'} on ${Core.advText(a.on)} ${a.when}`).filter((v, i, x) => x.indexOf(v) === i).join('; ')}</dd>` : ''}</dl></div>
      ${actionsCardHtml(ch, d, attacks, edit)}
      ${d.resources.length ? html`<div class="card"><div class="card-title"><h3>Trackers</h3></div><div class="list">${d.resources.map((r) => poolRow(ch, r, edit))}</div></div>` : ''}
      ${d.classSpecific.length ? html`<div class="chips">${d.classSpecific.map(([k, v]) => html`<span class="chip locked">${k} <b>${v}</b></span>`)}</div>` : ''}
      ${spellCard(ch, d, edit)}
      ${invCardHtml(ch, d, edit)}
      <div class="card"><div class="card-title"><h3>Conditions</h3></div><div class="chips">${Object.keys(R.conditions).filter((k) => k !== 'exhaustion').map((k) => html`<button type="button" class="chip cond" data-act="cond" data-c="${k}" aria-pressed="${conds.includes(k)}" ${dis}>${condSign(k)}${R.conditions[k].n}</button>`)}</div>
        ${conds.filter((k) => R.conditions[k]).map((k) => html`<div class="prose md small"><b>${R.conditions[k].n}.</b> ${md(R.conditions[k].d)}</div>`)}
        <div class="row"><span class="main"><span class="title" style="display:block">Exhaustion</span><span class="sub" style="display:block;white-space:normal">${num(ch.exh) ? EXH.slice(1, num(ch.exh) + 1).join(' ') : 'None'}</span></span><div class="stepper"><button type="button" data-act="exh" data-d="-1" ${edit && num(ch.exh) > 0 ? '' : 'disabled'} aria-label="Less exhaustion">−</button><span class="val num">${num(ch.exh)}</span><button type="button" data-act="exh" data-d="1" ${edit && num(ch.exh) < 6 ? '' : 'disabled'} aria-label="More exhaustion">+</button></div></div></div>
      ${featuresCard(ch, d)}
      ${trainingCard(d)}
      ${petsCard(ch, edit)}
      ${storyCard(ch, edit)}
      <div class="card" id="sec-notes"><div class="card-title"><h3>Notes</h3></div>${edit ? html`<textarea id="heroNotes" rows="5" maxlength="8000" placeholder="Clues, plans, names to remember…">${ch.notes || ''}</textarea>` : html`<div class="prose md">${md(ch.notes || 'No notes.')}</div>`}</div>
      ${edit ? html`<button type="button" class="btn btn-danger btn-sm" data-act="delete-hero">${icon('trash')} Delete hero</button>` : ''}</div>`;
  }

  /* ---- small editors opened from the sheet */
  function tuneSheet(id) {
    const FIELDS = [['ac', 'Armor class'], ['init', 'Initiative'], ['speed', 'Speed'], ['hp', 'Maximum hit points'], ['passive', 'Passive Perception'], ['spellDc', 'Spell save DC'], ['spellAtk', 'Spell attack']];
    Sheet.open({
      title: 'Adjust the numbers',
      wide: true,
      render() {
        const ch = S.chars.get(id);
        const d = Store.derived(ch);
        const adj = ch.adj || {};
        const over = ch.over || {};
        const R = D.rules;
        return html`<p class="hint">For anything the rules don’t cover: a blessing, a curse, a house rule. A bonus is added on top; “set to” replaces the number.</p>
          <div class="stack">${FIELDS.map(([k, l]) => html`<div class="tune-row"><span class="small">${l}</span><label class="field"><span>Bonus</span><input type="number" id="aj-${k}" data-adj="${k}" value="${adj[k] || ''}" placeholder="0"></label>${['ac', 'init', 'speed', 'hp'].includes(k) ? html`<label class="field"><span>Set to</span><input type="number" id="ov-${k}" data-over="${k}" value="${over[k] == null ? '' : over[k]}"></label>` : html`<span></span>`}</div>`)}</div>
          <div class="label">Ability scores, set to</div><div class="abil-grid">${Core.ABILS.map((a) => html`<label class="field"><span>${Core.ABIL_SHORT[a]}</span><input type="number" id="ov-${a}" data-over="${a}" min="1" max="30" value="${over[a] || ''}" placeholder="${d.scores[a]}"></label>`)}</div>
          <div class="label">Saving throw bonus</div><div class="abil-grid">${Core.ABILS.map((a) => html`<label class="field"><span>${Core.ABIL_SHORT[a]}</span><input type="number" id="aj-save-${a}" data-adj="save-${a}" value="${adj['save-' + a] || ''}" placeholder="0"></label>`)}</div>
          <details class="fold" data-fold="tune-sk"><summary>Skills</summary><div class="fold-in">${Object.keys(R.skills).map((sk) => html`<div class="tune-row"><span class="small">${R.skills[sk].n}</span><select id="sa-${sk}" data-skas="${sk}" aria-label="${R.skills[sk].n} training">${[['', 'As built'], ['none', 'Untrained'], ['half', 'Half'], ['prof', 'Proficient'], ['exp', 'Expertise']].map(([v, l]) => html`<option value="${v}" ${((ch.skillAs || {})[sk] || '') === v ? 'selected' : ''}>${l}</option>`)}</select><input type="number" id="aj-skill-${sk}" data-adj="skill-${sk}" value="${adj['skill-' + sk] || ''}" placeholder="Bonus" aria-label="${R.skills[sk].n} bonus"></div>`)}</div></details>
          <label class="field"><span>More languages</span><input type="text" id="tu-moreLangs" data-hero="moreLangs" maxlength="300" value="${ch.moreLangs || ''}" placeholder="Giant, Sylvan"></label>
          <label class="field"><span>More tools or training</span><input type="text" id="tu-moreTools" data-hero="moreTools" maxlength="300" value="${ch.moreTools || ''}"></label>
          <label class="field"><span>More defenses or senses</span><input type="text" id="tu-moreDef" data-hero="moreDef" maxlength="300" value="${ch.moreDef || ''}" placeholder="Resistant to cold until dawn"></label>`;
      },
      change(t) {
        const x = t.dataset;
        const ch = S.chars.get(id);
        if (!ch) return;
        const v = t.value === '' ? '' : Number(t.value);
        if (x.adj) patch(ch, { adj: { [x.adj]: v || 0 } });
        if (x.over) patch(ch, { over: { [x.over]: v === '' ? null : v } });
        if (x.skas) patch(ch, { skillAs: { [x.skas]: t.value } });
        if (x.hero) patch(ch, { [x.hero]: String(t.value).slice(0, 300) });
      },
    });
  }
  function attackSheet(id, atkId) {
    const ch = S.chars.get(id);
    const list = Array.isArray(ch.attacks) ? ch.attacks : [];
    const old = list.find((a) => 'own-' + a.id === atkId);
    const st = Object.assign({ id: Store.uid('a'), n: '', ab: 'str', prof: true, hit: 0, dmg: '1d8', ty: 'slashing', range: 'reach 5 ft', ranged: false, noMod: false, note: '' }, old);
    const save = (next) => {
      Sheet.close(true);
      patch(ch, { attacks: next });
    };
    Sheet.open({
      title: old ? 'Edit attack' : 'An attack of your own',
      render: () => html`<form class="stack"><label class="field"><span>Name</span><input type="text" id="at-n" maxlength="60" value="${st.n}"></label>
        <div class="grid2"><label class="field"><span>Ability</span><select id="at-ab"><option value="">None</option>${Core.ABILS.map((a) => html`<option value="${a}" ${st.ab === a ? 'selected' : ''}>${Core.ABIL_NAME[a]}</option>`)}</select></label><label class="field"><span>Extra to hit</span><input type="number" id="at-hit" value="${st.hit}"></label></div>
        <div class="grid2"><label class="field"><span>Damage</span><input type="text" id="at-dmg" maxlength="30" value="${st.dmg}"></label><label class="field"><span>Type</span><select id="at-ty">${Core.DAMAGE_TYPES.map((t) => html`<option value="${t}" ${st.ty === t ? 'selected' : ''}>${titleCase(t)}</option>`)}</select></label></div>
        <div class="grid2"><label class="field"><span>Range</span><input type="text" id="at-range" maxlength="40" value="${st.range}"></label><label class="field"><span>Note</span><input type="text" id="at-note" maxlength="200" value="${st.note}"></label></div>
        <div class="chips"><button type="button" class="chip" data-act="prof" aria-pressed="${st.prof !== false}">Proficient</button><button type="button" class="chip" data-act="ranged" aria-pressed="${!!st.ranged}">Ranged</button><button type="button" class="chip" data-act="noMod" aria-pressed="${!!st.noMod}">Damage without the ability</button></div>
        <div class="btn-row end">${old ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Remove</button>` : ''}<button type="submit" class="btn btn-primary">Save</button></div></form>`,
      input(t) {
        if (/^at-/.test(t.id)) st[t.id.slice(3)] = t.id === 'at-hit' ? Number(t.value) || 0 : t.value;
      },
      act(a, b, e, draw) {
        if (a === 'del') return save(list.filter((x) => x !== old));
        st[a] = a === 'prof' ? st.prof === false : !st[a];
        draw();
      },
      submit() {
        if (!st.n.trim()) return toast('Give the attack a name.', 'warn');
        if (!Core.parseDice(st.dmg.replace(/\s+/g, ''))) return toast('The damage needs dice like 1d8 or 2d6.', 'warn');
        save(old ? list.map((x) => (x === old ? st : x)) : list.concat([st]).slice(-30));
      },
    });
  }
  function storySheet(id) {
    Sheet.open({
      title: 'Story',
      wide: true,
      render() {
        const ch = S.chars.get(id);
        return storyFields(Object.assign({ align: ch.align }, ch.story || {}), html`<p class="hint">Saved as you go. Everyone at the table can read a hero’s story.</p>`);
      },
      change(t) {
        const k = t.dataset.story;
        const ch = S.chars.get(id);
        if (!k || !ch) return;
        const v = String(t.value).slice(0, k === 'back' ? 12000 : 3000);
        patch(ch, k === 'align' ? { align: v.slice(0, 30), story: { align: v } } : { story: { [k]: v } });
      },
    });
  }
  function petSheet(id) {
    Store.loadData('monsters').catch(() => {});
    const st = { q: '', k: 'Pet' };
    Sheet.open({
      title: 'Add a companion',
      wide: true,
      live: ['data'],
      render() {
        const q = st.q.toLowerCase();
        const pool = (D.monsters || []).filter((m) => !q || m.n.toLowerCase().includes(q)).filter((m) => st.k !== 'Wild shape' || m.type === 'beast').sort((a, b) => a.cr - b.cr || a.n.localeCompare(b.n)).slice(0, 60);
        return html`<div class="chips">${['Pet', 'Familiar', 'Mount', 'Summoned', 'Wild shape', 'Ally'].map((k) => html`<button type="button" class="chip" data-act="k" data-v="${k}" aria-pressed="${st.k === k}">${k}</button>`)}</div>
          <input type="search" id="petQ" value="${st.q}" placeholder="Search creatures" aria-label="Search creatures">
          <div class="pick-list">${D.monsters ? pool.map((m) => html`<button type="button" class="pick" data-act="add" data-v="${m.i}"><span class="nm">${m.n}</span><span class="small muted">CR ${Core.crLabel(m.cr)} · ${m.type}</span></button>`) : html`<p class="hint">Loading creatures…</p>`}</div>`;
      },
      input(t, draw) {
        if (t.id !== 'petQ') return;
        st.q = t.value;
        draw();
      },
      act(a, b, e, draw) {
        if (a === 'k') {
          st.k = b.dataset.v;
          return draw();
        }
        const m = D.monstersById.get(b.dataset.v);
        const ch = S.chars.get(id);
        Sheet.close(true);
        patch(ch, { pets: (Array.isArray(ch.pets) ? ch.pets : []).concat([{ id: Store.uid('p'), m: m.i, n: m.n, k: st.k, hp: m.hp, max: m.hp }]).slice(-12) });
      },
    });
  }
  function xpSheet(id) {
    Sheet.open({
      title: 'Experience',
      render: () => html`<form class="expr-row"><input type="number" id="xpN" inputmode="numeric" placeholder="XP gained" aria-label="XP gained"><button type="submit" class="btn btn-primary">Add</button></form>`,
      submit() {
        const ch = S.chars.get(id);
        const n = Math.floor(Number(($('#xpN') || {}).value) || 0);
        if (!ch || !n) return;
        const xp = Math.max(0, num(ch.xp) + n);
        patch(ch, { xp });
        Sheet.close(true);
        if (levelForXp(xp) > num(ch.level, 1)) toast(`${ch.name} has enough XP for level ${levelForXp(xp)}.`);
      },
    });
  }
  function moreSheet(ch, edit) {
    Sheet.open({
      title: ch.name || 'Hero',
      render: () => html`<div class="stack"><button type="button" class="btn" data-act="print">Print, or save as a PDF</button><button type="button" class="btn" data-act="file">Save as a file</button>${S.readOnly ? '' : html`<button type="button" class="btn" data-act="copy">${icon('copy')} Make a copy</button>`}
        ${edit ? html`<button type="button" class="btn" data-act="xp">${ch.xpMode === 'xp' ? 'Level by milestones instead of XP' : 'Count experience points'}</button>${S.dm || S.accountsMode ? html`<button type="button" class="btn" data-act="open">${ch.claim ? 'Stop offering this hero' : 'Offer this hero to players'}</button>` : ''}` : ''}</div>`,
      act(a) {
        Sheet.close(true);
        if (a === 'print') printHero(ch);
        if (a === 'file') exportHero(ch);
        if (a === 'xp') patch(ch, { xpMode: ch.xpMode === 'xp' ? '' : 'xp', xp: num(ch.xp) || LEVEL_XP[num(ch.level, 1) - 1] || 0 });
        if (a === 'open') {
          // offered: nobody's hero until a player takes it from the heroes list
          patch(ch, ch.claim ? { claim: 0, owner: S.me.pk } : { claim: 1, owner: '' });
          UI.toast(ch.claim ? 'This hero is yours again.' : 'Players see “Take this hero” in the heroes list.');
        }
        if (a === 'copy') {
          const c = Store.clone(ch);
          ['id', 'snap', 'claim'].forEach((k) => delete c[k]);
          Object.assign(c, { owner: S.me.pk, name: String((c.name || 'Hero') + ' (copy)').slice(0, 60) });
          H.id = Store.Act.saveChar(null, c);
          renderPanel('heroes', true);
        }
      },
    });
  }
  /* ---- a hero as a file, and back */
  function exportHero(ch) {
    const c = Store.clone(ch);
    delete c.id;
    delete c.snap;
    // your own homebrew goes along; private book content stays behind
    const refs = [c.cls, c.subclass, c.race, c.subrace, c.background, ...(c.multi || []).flatMap((m) => [m.cls, m.subclass])].filter((x) => /^hb-/.test(x || '')).map((x) => x.slice(3)).concat(c.feats || [], (c.inv || []).map((i) => i.hb).filter(Boolean));
    const hb = [...new Set(refs)].map((id) => S.hb.get(id)).filter((f) => f && f.origin !== 'official' && f.vis !== 'me').map((f) => Object.assign({ id: f.id }, Store.clone(f)));
    saveFile(`${Core.slug(ch.name) || 'hero'}-${stamp()}.json`, JSON.stringify({ type: 'tavern-table-hero', v: 1, hero: c, homebrew: hb }));
    if (Store.missingHb(ch).length || refs.length > hb.length) toast('Saved. Book content only you can see isn’t in the file.');
  }
  // a hero the DM offers: whoever takes it first plays it
  function take(id) {
    const ch = S.chars.get(id);
    if (!ch || ch.owner) return toast('Someone else took that hero first.', 'warn');
    Store.Act.patchChar(ch.id, { owner: S.me.pk, claim: 0 });
    if (!S.myChar) Store.setMyChar(ch.id);
    toast(`${ch.name || 'This hero'} is yours now.`);
  }
  function importHero(then) {
    pickFile('.json,application/json').then((f) => f && f.text()).then((txt) => {
      if (!txt) return;
      let data;
      try {
        data = JSON.parse(txt);
        if (data.type !== 'tavern-table-hero' || !data.hero || typeof data.hero !== 'object') throw new Error('kind');
      } catch (e) {
        return toast('That file isn’t a Tavern Table hero.', 'warn');
      }
      const c = Object.assign({}, data.hero, { owner: S.me.pk });
      ['id', 'snap', 'claim'].forEach((k) => delete c[k]);
      c.name = String(c.name || 'Hero').slice(0, 60);
      (Array.isArray(data.homebrew) ? data.homebrew : []).slice(0, 200).forEach((h) => {
        if (!h || !/^[A-Za-z0-9_-]{1,80}$/.test(String(h.id)) || S.hb.has(h.id) || h.origin === 'official') return;
        const doc = Object.assign({}, h, { by: S.me.pk, byName: S.me.nick || '' });
        delete doc.id;
        Store.W.set('homebrew/' + h.id, doc);
      });
      H.id = Store.Act.saveChar(null, c);
      H.view = 'sheet';
      if (then) then();
      renderPanel('heroes', true);
      toast(`${c.name} is here.`);
    });
  }
  /* ---- a page made for paper */
  // a printed page never needs to run anything, whatever its hero says
  const NO_SCRIPT = '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'">';
  // the letters of the page itself, where it brings them along (app/head.html); a page saved as a file has the device's own
  const letters = () => [...document.styleSheets].flatMap((s) => {
    try {
      return [...s.cssRules];
    } catch (e) {
      return []; // from another site
    }
  }).filter((r) => r.type === 5).map((r) => r.cssText).join('');
  const PRINT = 'body{font:11.5px/1.42 "Atkinson Hyperlegible Next","Atkinson Hyperlegible",Verdana,sans-serif;color:#111;margin:0;max-width:190mm}h1{font:700 32px/1.05 Grenze,Georgia,serif;margin:0}h2{font-size:14px;border-bottom:1.5px solid #111;margin:15px 0 6px;break-after:avoid}.r{display:flex;gap:7px;flex-wrap:wrap}.b{border:1.2px solid #111;border-radius:2px;text-align:center;flex:1}table{border-collapse:collapse;width:100%}';
  // it waits for the rules text: without it features would have no names and the spells would be missing
  async function printHero(ch) {
    await Promise.all(['features', 'spells', 'gear'].map((n) => Store.loadData(n).catch(() => {})));
    const d = Store.derived(ch);
    const R = D.rules;
    const F = (id) => (D.features && D.features[id]) || { n: id, d: '' };
    const box = (l, v) => `<div class="b"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
    const plain = (t) => val(md(t || ''));
    const hp = Store.heroHp(ch);
    const spells = spellsOf(ch, d).sort((a, b) => a.lvl - b.lvl || a.n.localeCompare(b.n));
    const feats = d.feats.filter((f) => (f.kind || 'feat') === 'feat');
    const opts = d.choices.filter((c) => c.kind === 'options').flatMap((c) => ((ch.picks || {})[c.key] || []).map((id) => c.options.find((o) => o.id === id)).filter(Boolean).map((o) => [c.label, optName(o), optText(o)]));
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8">${NO_SCRIPT}<title>${esc(ch.name || 'Hero')}</title><style>
      ${letters()}@page{margin:14mm}${PRINT}h3{font-size:12px;margin:8px 0 2px;break-after:avoid}.b{padding:4px 6px 5px;min-width:64px}.b b{display:block;font-size:18px;line-height:1.25}.b span{font-size:10px}td,th{border-bottom:1px solid #bbb;padding:2px 4px;text-align:left;vertical-align:top}.c{columns:2;column-gap:18px}.c>*{break-inside:avoid}p{margin:3px 0}.m{color:#555}</style></head><body>
      <h1>${esc(ch.name || 'Unnamed hero')}</h1><p style="font-size:13px;margin:4px 0 12px">${[`Level ${d.level} ${d.raceName || ''} ${d.classes.map((c) => c.n + (d.classes.length > 1 ? ' ' + c.level : '') + (c.sub ? ' (' + c.sub + ')' : '')).join(' / ')}`, d.bgName, ch.align].filter(Boolean).map(esc).join(' · ')}</p>
      <div class="r">${box('Armor class', d.ac)}${box('Hit points', hp.max)}${box('Speed', d.speed + ' ft')}${box('Initiative', fmtMod(d.init))}${box('Proficiency', fmtMod(d.pb))}${box('Passive Perception', d.passive)}${box('Hit dice', d.hitDice)}</div>
      <div class="r" style="margin-top:6px">${Core.ABILS.map((a) => box(Core.ABIL_SHORT[a] + ' ' + d.scores[a] + ' · save ' + fmtMod(d.saves[a].bonus), fmtMod(d.mods[a]))).join('')}</div>
      <h2>Skills</h2><div style="columns:3">${Object.keys(R.skills).map((k) => `<div>${d.skills[k].exp ? '◆' : d.skills[k].prof ? '●' : '○'} ${esc(R.skills[k].n)} <b>${fmtMod(d.skills[k].bonus)}</b></div>`).join('')}</div>
      <h2>Attacks</h2><table><tr><th>Name</th><th>To hit</th><th>Damage</th><th>Range</th></tr>${d.attacks.map((a) => `<tr><td>${esc(a.n)}</td><td>${fmtMod(a.hit)}</td><td>${esc(a.dmg + ' ' + a.ty + (a.extra || []).map((x) => ' + ' + x[0] + ' ' + x[1]).join(''))}</td><td>${esc(a.range)}</td></tr>`).join('')}</table>
      ${d.resources.length ? `<h2>Trackers</h2><table>${d.resources.map((r) => `<tr><td>${esc(r.n)}${r.die ? ' (' + esc(r.die) + ')' : ''}</td><td>${'☐ '.repeat(Math.max(0, Math.min(24, parseInt(r.max, 10) || 0))) || 'No limit'}</td><td class="m">${esc(Core.RESET_LABEL[r.reset] || '')}</td></tr>`).join('')}</table>` : ''}
      <h2>Proficiencies</h2><p><b>Armor:</b> ${esc(d.profs.armor.join(', ') || '—')} · <b>Weapons:</b> ${esc(d.profs.weapons.join(', ') || '—')}</p><p><b>Tools:</b> ${esc(d.profs.tools.join(', ') || '—')} · <b>Languages:</b> ${esc(d.profs.langs.join(', ') || '—')}</p>
      ${spells.length ? `<h2>Spells</h2><p>${d.casts.map((c) => `${esc(c.n)}: save DC ${esc(c.dc)}, attack ${fmtMod(c.atk)}`).join(' · ')}${d.cast ? ' · Slots: ' + (d.cast.slots.map((n, i) => (n ? ord(i + 1) + ' × ' + esc(n) : '')).filter(Boolean).join(', ') || '—') : ''}</p><table>${spells.map((s) => `<tr><td>${esc(s.lvl || 'C')}</td><td><b>${esc(s.n)}</b></td><td>${esc(s.time)}</td><td>${esc(s.range)}</td><td>${esc(s.dur)}</td></tr>`).join('')}</table>` : ''}
      <h2>Inventory</h2><p>${COINS.map(([k]) => cleanQty((ch.coins || {})[k]) + ' ' + k).join(' · ')}</p><div class="c">${(ch.inv || []).map((it) => `<div>${cleanQty(it.q)} × ${esc(it.n)}${it.eq ? ' (equipped)' : ''}${it.note ? ' <span class="m">' + esc(it.note) + '</span>' : ''}</div>`).join('') || '<div>Nothing yet.</div>'}</div>
      <h2>Features and traits</h2><div class="c">${d.features.map((f) => `<div><h3>${esc(F(f.id).n)}</h3>${plain(F(f.id).d)}</div>`).join('')}${opts.map(([l, n, t]) => `<div><h3>${esc(l)}: ${esc(n)}</h3>${plain(t)}</div>`).join('')}${d.traits.map((t) => (R.traits[t] ? `<div><h3>${esc(R.traits[t].n)}</h3>${plain(R.traits[t].d)}</div>` : '')).join('')}${feats.map((f) => `<div><h3>${esc(f.name)}</h3>${plain((S.hb.get(f.id) || f).desc)}</div>`).join('')}</div>
      ${STORY_LONG.concat(STORY).filter(([k]) => (ch.story || {})[k]).length ? `<h2>Story</h2>${STORY.concat(STORY_LONG).filter(([k]) => (ch.story || {})[k]).map(([k, l]) => `<p><b>${l}:</b> ${esc(ch.story[k])}</p>`).join('')}` : ''}
      ${ch.notes ? `<h2>Notes</h2>${plain(ch.notes)}` : ''}</body></html>`;
    printDoc(doc, ch.name);
  }
  // printed from a hidden frame, so no pop-up is needed
  function printDoc(doc, name) {
    if (inClaude()) {
      toast('Printing isn’t possible in here, so this saves the page as a file. Open that file and print it from there.', '', { ms: 9000 });
      return saveFile((Core.slug(name) || 'hero') + '.html', doc);
    }
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    fr.srcdoc = doc;
    fr.onload = async () => {
      try {
        await Promise.race([fr.contentDocument.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
        fr.contentWindow.focus();
        fr.contentWindow.print();
      } catch (e) {
        saveFile((Core.slug(name) || 'hero') + '.html', doc);
      }
      setTimeout(() => fr.remove(), 60000);
    };
    document.body.appendChild(fr);
  }
  // an empty sheet to fill in by hand
  function printBlank() {
    const R = D.rules;
    if (!R) return;
    const line = (l, w) => `<div class="f" style="width:${w}"><i></i><span>${l}</span></div>`;
    const lines = (n) => '<div class="ln"></div>'.repeat(n);
    const sk = Object.values(R.skills);
    const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8">${NO_SCRIPT}<title>Hero sheet</title><style>
      ${letters()}@page{margin:12mm}${PRINT}h2{font-size:13px;margin:12px 0 5px}.f i{display:block;border-bottom:1px solid #111;height:20px}.f span{font-size:10px}.b{padding:3px;min-width:60px}.b i{display:block;height:28px}.b span{font-size:10px}.two{display:grid;grid-template-columns:1fr 1.5fr;gap:14px}.ln{border-bottom:1px solid #aaa;height:18px}td,th{border:1px solid #777;height:20px;font-weight:400;text-align:left;padding:1px 4px;font-size:10px}.pg{break-before:page}</style></head><body>
      <div class="r">${line('Name', '46%')}${line('Class and level', '30%')}${line('Player', '20%')}${line('Race', '30%')}${line('Background', '30%')}${line('Alignment', '20%')}${line('XP', '14%')}</div>
      <div class="r" style="margin-top:10px">${['Armor class', 'Initiative', 'Speed', 'Hit point maximum', 'Current hit points', 'Temporary', 'Hit dice', 'Proficiency', 'Inspiration'].map((x) => `<div class="b"><i></i><span>${x}</span></div>`).join('')}</div>
      <div class="r" style="margin-top:7px">${Core.ABILS.map((x) => `<div class="b"><i></i><i style="height:20px;border-top:1px dotted #777"></i><span>${Core.ABIL_NAME[x]}</span><br><span>○ save ____</span></div>`).join('')}</div>
      <div class="two"><div><h2>Skills</h2>${sk.map((x) => `<div>○ ____ ${esc(x.n)} <small>(${Core.ABIL_SHORT[x.ab] || ''})</small></div>`).join('')}<p>Passive Perception ____</p><h2>Death saves</h2><p>Successes ○ ○ ○ &nbsp; Failures ○ ○ ○</p><h2>Armor, weapons, tools, languages</h2>${lines(6)}</div>
      <div><h2>Attacks</h2><table><tr><th>Name</th><th>To hit</th><th>Damage</th><th>Range</th></tr>${'<tr><td></td><td></td><td></td><td></td></tr>'.repeat(6)}</table><h2>Trackers</h2><table>${'<tr><td style="width:45%"></td><td>☐ ☐ ☐ ☐ ☐ ☐ ☐ ☐</td></tr>'.repeat(5)}</table><h2>Features and traits</h2>${lines(14)}</div></div>
      <div class="pg"><h2>Inventory</h2><p>pp ______ &nbsp; gp ______ &nbsp; ep ______ &nbsp; sp ______ &nbsp; cp ______</p><div style="columns:2">${lines(20)}</div><h2>Spells</h2><p>Ability ________ &nbsp; Save DC ____ &nbsp; Attack ____ &nbsp; Slots: ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ord(n) + ' ___').join(' ')}</p><div style="columns:2">${lines(24)}</div><h2>Story</h2><div class="r">${['Age', 'Height', 'Weight', 'Eyes', 'Hair', 'Skin', 'Faith'].map((x) => line(x, '13%')).join('')}</div>${['Personality', 'Ideals', 'Bonds', 'Flaws', 'Backstory, allies and notes'].map((x, i) => `<p style="margin:8px 0 0">${x}</p>${lines(i === 4 ? 8 : 2)}`).join('')}</div></body></html>`;
    printDoc(doc, 'blank-hero-sheet');
  }

  /* ---- what a tap on the sheet does; true when handled here */
  function act(a, b, ch, d, who) {
    const edit = canEditChar(ch);
    const R = D.rules;
    const inv = Array.isArray(ch.inv) ? ch.inv : [];
    const i = Number(b && b.dataset.i);
    const pets = () => (Array.isArray(ch.pets) ? ch.pets : []).slice();
    switch (a) {
      case 'jump': {
        const el = document.getElementById('sec-' + b.dataset.v);
        if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
        return true;
      }
      case 'roll-check': {
        const ab = b.dataset.ab;
        rollD20(who, Core.ABIL_NAME[ab] + ' check', d.mods[ab] + Math.max(d.joat || 0, (d.halfOn || {})[ab] || 0), rollMode(d, KEYS.check(ab)));
        return true;
      }
      case 'roll-save':
        rollD20(who, Core.ABIL_NAME[b.dataset.ab] + ' save', d.saves[b.dataset.ab].bonus, rollMode(d, KEYS.save(b.dataset.ab)));
        return true;
      case 'roll-skill':
        rollD20(who, R.skills[b.dataset.sk].n, d.skills[b.dataset.sk].bonus, rollMode(d, KEYS.skill(b.dataset.sk, d.skills[b.dataset.sk].ab)));
        return true;
      case 'roll-init': {
        const r = rollD20(who, 'Initiative', d.init, rollMode(d, KEYS.init()));
        if (r) UI.kit.addHeroInit(ch, r.t, d);
        return true;
      }
      case 'roll-spellatk': {
        const c = (d.casts || [])[i || 0] || d.cast;
        const ab = (d.granted.find((g) => g.ab) || {}).ab || 'cha';
        if (c || d.granted.length) rollD20(who, 'Spell attack', c ? c.atk : d.pb + d.mods[ab], rollMode(d, ['attack']));
        return true;
      }
      case 'roll-atk': {
        const at = d.attacks[i];
        // feats switched on are already in at.hit / at.dmg; typed extra damage rolls separately
        if (at) rollAttack(who, at.n + (at.using && at.using.length ? ` (${at.using.join(', ')})` : ''), at.hit, [[at.dmg, at.ty], ...(at.extra || [])], null, rollMode(d, ['attack']), null, d.critMin, { adv: at.adv, gwf: at.gwf, brutal: at.brutal });
        return true;
      }
      case 'rest-short':
        shortRest(ch.id);
        return true;
      case 'rest-long':
        longRest(ch.id);
        return true;
      case 'rest-dawn':
        finishRest(ch, d, 'dawn');
        return true;
      case 'res': case 'res-step': case 'res-fill': case 'res-roll':
        resAct(ch, a, b);
        return true;
      case 'slot': {
        const l = b.dataset.l;
        const k = Number(b.dataset.k);
        const used = num((ch.slots || {})[l]);
        patch(ch, { slots: { [l]: k < used ? k : k + 1 } });
        return true;
      }
      case 'insp':
        patch(ch, { insp: ch.insp ? 0 : 1 });
        return true;
      case 'exh':
        patch(ch, { exh: Core.clamp(num(ch.exh) + Number(b.dataset.d), 0, 6) });
        return true;
      case 'conc-end':
        patch(ch, { conc: 0 });
        return true;
      case 'conc-save':
        concSave(ch, d);
        return true;
      case 'tune':
        tuneSheet(ch.id);
        return true;
      case 'atk-new':
      case 'atk-edit':
        attackSheet(ch.id, b.dataset.i);
        return true;
      case 'story-edit':
        storySheet(ch.id);
        return true;
      case 'xp-add':
        xpSheet(ch.id);
        return true;
      case 'level-up':
        Builder.open(ch, { up: true });
        return true;
      case 'choices':
      case 'spells-edit':
        Builder.open(ch, { step: 'class' });
        return true;
      case 'hero-more':
        moreSheet(ch, edit);
        return true;
      case 'act-tab':
        H.actTab = b.dataset.t;
        renderPanel('heroes', true);
        return true;
      case 'ab-read':
        readAbility(ch, d, i, edit);
        return true;
      case 'ab-use':
        useAbility(ch, d, i);
        return true;
      case 'inv-add':
        readNewItem('inv', (it) => addToHero(ch.id, [it]));
        return true;
      case 'inv-browse':
        browseItems((it) => addToHero(ch.id, [it]));
        return true;
      case 'coins-use':
        spendCoins(ch);
        return true;
      case 'inv-set':
        weightSheet(ch);
        return true;
      case 'inv-eq':
        if (inv[i]) setItem(ch.id, inv[i].id, equip(ch, inv[i]));
        return true;
      case 'inv-at': {
        const p = inv[i] && attune(ch, inv[i]);
        if (p) setItem(ch.id, inv[i].id, p);
        return true;
      }
      case 'inv-q':
        if (inv[i]) setItem(ch.id, inv[i].id, { q: Math.max(0, cleanQty(inv[i].q) + Number(b.dataset.d)) });
        return true;
      case 'inv-open':
        if (inv[i]) openHeroItem(ch, inv[i].id, edit);
        return true;
      case 'pet-add':
        petSheet(ch.id);
        return true;
      case 'pet-open': {
        const p = pets()[i];
        Store.loadData('monsters').then(() => UI.openStatBlock(p.m)).catch(() => {});
        return true;
      }
      case 'pet-hp':
      case 'pet-del': {
        const list = pets();
        if (!list[i]) return true;
        if (a === 'pet-del') list.splice(i, 1);
        else list[i] = Object.assign({}, list[i], { hp: Core.clamp(num(list[i].hp) + Number(b.dataset.d), 0, num(list[i].max, 1)) });
        patch(ch, { pets: list });
        return true;
      }
      case 'pet-tok':
        Store.loadData('monsters').then(async () => {
          const p = pets()[i];
          const m = D.monstersById.get(p.m);
          const scene = await Store.Act.ensureScene();
          const size = Core.SIZE_CELLS[m ? m.size : 'Medium'] || 1;
          const at = Board.freeSpot(size);
          const id = Store.Act.addToken({ scene, kind: 'custom', name: p.n, color: ch.color, hp: num(p.hp), hpMax: num(p.max), ac: m ? m.ac : null, mon: S.dm ? p.m : undefined, c: at.c, r: at.r, size, owner: ch.owner, ts: Date.now() });
          show('table');
          setTimeout(() => Board.focusToken(id), 60);
        }).catch(() => {});
        return true;
    }
    return false;
  }
  function openHeroItem(ch, itemId, edit) {
    const get = () => ((S.chars.get(ch.id) || {}).inv || []).find((x) => x.id === itemId);
    const drop = () => {
      const cur = S.chars.get(ch.id);
      patch(ch, { inv: cur.inv.filter((x) => x.id !== itemId).map((x) => (x.in === itemId ? Object.assign({}, x, { in: '' }) : x)) });
    };
    openItem(get, {
      ch: ch.id, edit, set: (p) => setItem(ch.id, itemId, p), del: drop,
      move(it) {
        const o = Object.assign({}, it, { q: cleanQty(it.q) || 1, note: it.note || '', hb: it.hb || null, by: S.me.pk });
        ['id', 'in', 'eq', 'at'].forEach((k) => delete o[k]);
        Store.Act.partyAdd(o);
        drop();
        toast(`${it.n} goes to the party inventory.`);
      },
    });
  }
  function concSave(ch, d) {
    const dc = num(ch.concDc);
    const r = rollD20(ch.name || 'Hero', `Concentration on ${ch.conc.n}${dc ? ` · DC ${dc}` : ' (DC 10, or half the damage)'}`, d.saves.con.bonus, rollMode(d, ['conc'].concat(KEYS.save('con'))));
    if (dc) patch(ch, { concDc: 0 });
    if (dc && r && r.t < dc) {
      patch(ch, { conc: 0 });
      toast(`${ch.name} loses concentration on ${ch.conc.n}.`, 'warn');
    }
  }
  function input() {}
  function change(t) {
    return t.id === '';
  }

  return {
    sheet, act, input, change, partyCard: partyCardHtml, partyAct, take, importHero, exportHero, printHero, printBlank, openSpell, openHeroItem, openItem, browseItems, newItem, findItem, basesFor, askBase, itemInfo, itemDetails, itemText, itemRow, unpack, gearBy, magicBy, coinsHtml, cleanQty, COINS, priceText,
    costText, abilityName, useAbility, castFor, concSave, choiceBits, optName, optText, spellName, featText, storyFields, STORY, STORY_LONG, LEVEL_XP, levelForXp, itemSuggestions, isBox, setItem, addToHero, rollMode, KEYS, saveText, burden,
  };
})();
window.Hero = Hero;
