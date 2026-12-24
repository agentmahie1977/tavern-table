/* ===================================================================
   core.js — pure game logic: dice, 5e character math, encounter math,
   grid geometry. No DOM access, so it can be unit-tested in Node.
   =================================================================== */
const Core = (() => {
  'use strict';
  const ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const ABIL_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  const ABIL_SHORT = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
  const SIZE_CELLS = { Tiny: 0.5, Small: 1, Medium: 1, Large: 2, Huge: 3, Gargantuan: 4 };
  const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
  const POINT_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  const MINUS = '−';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const abMod = (score) => Math.floor(((score || 10) - 10) / 2);
  const fmtMod = (n) => (n >= 0 ? '+' : MINUS) + Math.abs(n);
  const exprMod = (n) => (n === 0 ? '' : n > 0 ? '+' + n : '-' + Math.abs(n));

  // 3.5 stays 3.5, 4.000001 becomes 4
  const trimNum = (n) => String(Math.round((Number(n) || 0) * 1000) / 1000).replace('-', MINUS);

  /* ------------------------------------------------------------ dice */
  let rng = null; // test hook: function(sides) -> 1..sides
  function rollDie(sides) {
    if (rng) return rng(sides);
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / sides) * sides;
    let x;
    do {
      crypto.getRandomValues(buf);
      x = buf[0];
    } while (x >= limit);
    return (x % sides) + 1;
  }

  // Grammar: term (('+'|'-') term)*, term := [N]d(S|%)[kh|kl|dh|dl[N]] | N
  function parseDice(src) {
    const raw = String(src == null ? '' : src).toLowerCase();
    if (/[0-9%]\s+[0-9d]/.test(raw)) return null;
    const s = raw.replace(/\s+/g, '').replace(/−/g, '-');
    if (!s || s.length > 80) return null;
    const re = /([+-]?)(?:(\d*)d(\d+|%)((?:kh|kl|dh|dl|k|d)\d*)?|(\d+))/y;
    const terms = [];
    let i = 0;
    while (i < s.length) {
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m || m[0] === '' || m[0] === '+' || m[0] === '-') return null;
      if (terms.length && !m[1]) return null;
      const sign = m[1] === '-' ? -1 : 1;
      if (m[3] !== undefined) {
        const count = m[2] === '' ? 1 : parseInt(m[2], 10);
        const sides = m[3] === '%' ? 100 : parseInt(m[3], 10);
        if (!(count >= 1 && count <= 100 && sides >= 1 && sides <= 1000)) return null;
        let keep = null;
        if (m[4]) {
          const op = m[4].replace(/\d+$/, '');
          const nRaw = m[4].slice(op.length);
          const n = nRaw === '' ? 1 : parseInt(nRaw, 10);
          if (op === 'kh' || op === 'k') keep = { hi: true, n };
          else if (op === 'kl') keep = { hi: false, n };
          else if (op === 'dl' || op === 'd') keep = { hi: true, n: count - n };
          else if (op === 'dh') keep = { hi: false, n: count - n };
          if (!keep || keep.n < 0 || keep.n > count) return null;
        }
        terms.push({ sign, count, sides, keep });
      } else {
        const value = parseInt(m[5], 10);
        if (!(value <= 100000)) return null;
        terms.push({ sign, value });
      }
      i = re.lastIndex;
    }
    return terms.length ? terms : null;
  }

  function termsToExpr(terms) {
    return terms
      .map((t, i) => {
        const sg = t.sign < 0 ? '-' : i ? '+' : '';
        if (t.value !== undefined) return sg + t.value;
        let k = '';
        if (t.keep) k = (t.keep.hi ? 'kh' : 'kl') + t.keep.n;
        return sg + t.count + 'd' + t.sides + k;
      })
      .join('');
  }

  // Roll an expression. Returns {e, t, p, nat} or null.
  //  p: parts, dice term {s, d, r:[...], x:[dropped idx]} or constant {s, v}
  //  nat: natural value of the first kept d20 (for crit/fumble), else null
  // opts.reroll: reroll dice that land at or below this once and keep the new roll (Great Weapon Fighting)
  function roll(expr, opts) {
    const terms = typeof expr === 'string' ? parseDice(expr) : expr;
    const rr = opts && opts.reroll ? Number(opts.reroll) : 0;
    if (!terms) return null;
    let total = 0;
    let nat = null;
    const parts = terms.map((t) => {
      if (t.value !== undefined) {
        total += t.sign * t.value;
        return { s: t.sign, v: t.value };
      }
      const r = [];
      for (let i = 0; i < t.count; i++) {
        let v = rollDie(t.sides);
        if (rr && t.sides > 2 && v <= rr) v = rollDie(t.sides);
        r.push(v);
      }
      let dropped = [];
      if (t.keep) {
        const idx = r.map((v, i) => i).sort((a, b) => (t.keep.hi ? r[b] - r[a] : r[a] - r[b]) || a - b);
        dropped = idx.slice(t.keep.n).sort((a, b) => a - b);
      }
      let sum = 0;
      r.forEach((v, i) => {
        if (!dropped.includes(i)) sum += v;
      });
      total += t.sign * sum;
      if (nat === null && t.sides === 20 && t.sign > 0) {
        const kept = r.filter((v, i) => !dropped.includes(i));
        if (kept.length === 1) nat = kept[0];
      }
      const part = { s: t.sign, d: t.sides, r };
      if (dropped.length) part.x = dropped;
      return part;
    });
    return { e: termsToExpr(terms), t: total, p: parts, nat };
  }

  function d20Expr(bonus, mode) {
    const base = mode === 'adv' ? '2d20kh1' : mode === 'dis' ? '2d20kl1' : '1d20';
    return base + exprMod(bonus);
  }

  // Double the dice of a damage expression (critical hit)
  function critExpr(expr) {
    const t = parseDice(expr);
    if (!t) return expr;
    // a term over 50 dice stays two terms of its own size, so no single term passes the 100-dice limit
    const out = [];
    t.forEach((x) => {
      if (x.value !== undefined) out.push(x);
      else if (x.count * 2 <= 100) out.push(Object.assign({}, x, { count: x.count * 2, keep: null }));
      else out.push(Object.assign({}, x, { keep: null }), Object.assign({}, x, { keep: null }));
    });
    return termsToExpr(out);
  }

  // Highest possible total of an expression (Supreme Healing)
  function maxExpr(expr) {
    const t = parseDice(expr);
    if (!t) return 0;
    return t.reduce((a, x) => a + x.sign * (x.value !== undefined ? x.value : (x.keep ? x.keep.n : x.count) * x.sides), 0);
  }

  // Average of an expression (for monster HP)
  function avgExpr(expr) {
    const t = parseDice(expr);
    if (!t) return 0;
    let a = 0;
    t.forEach((x) => {
      if (x.value !== undefined) a += x.sign * x.value;
      else a += x.sign * (x.keep ? x.keep.n : x.count) * ((x.sides + 1) / 2);
    });
    return Math.floor(a);
  }

  // Replace "MOD" in SRD heal strings and tidy spacing
  function cleanExpr(s, modVal) {
    // the modifier goes in as a plain number, then the signs are tidied: "+-2" is "-2", "--2" is "+2", a leading "+" goes
    const n = Number(modVal) || 0;
    return String(s).replace(/MOD/g, String(n)).replace(/\s+/g, '').replace(/\+-/g, '-').replace(/--/g, '+').replace(/-\+/g, '-').replace(/^\+/, '');
  }

  /* ---------------------------------------------- character derivation */
  const ARMORLESS = 'none';

  function proficiencyBonus(level) {
    return 2 + Math.floor((clamp(level, 1, 20) - 1) / 4);
  }

  function racialBonus(c, R) {
    const out = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    const race = R.races[c.race];
    if (race) {
      for (const k in race.bonus) out[k] += race.bonus[k];
      if (race.choose && Array.isArray(c.raceChoice)) {
        c.raceChoice.slice(0, race.choose).forEach((ab) => {
          if (out[ab] !== undefined && !race.bonus[ab]) out[ab] += 1;
        });
      }
    }
    const sub = c.subrace && R.subraces[c.subrace];
    if (sub && sub.race === c.race) for (const k in sub.bonus) out[k] += sub.bonus[k];
    return out;
  }

  function asiPoints(c, R) {
    const cls = own(R.classes, c.cls);
    if (!cls) return 0;
    // the most improvements any level up to this one gives (the SRD data counts the rogue's down at some levels)
    let n = 0;
    cls.levels.slice(0, clamp(c.level || 1, 1, 20)).forEach((L) => {
      n = Math.max(n, (L && L.asi) || 0);
    });
    return n * 2;
  }

  function pointBuyCost(base) {
    let total = 0;
    for (const ab of ABILS) {
      const v = base[ab];
      if (POINT_COST[v] === undefined) return null;
      total += POINT_COST[v];
    }
    return total;
  }

  function weaponProficient(widx, c, R) {
    const cls = own(R.classes, c.cls);
    if (cls && cls.weapons.includes(widx)) return true;
    const traits = raceTraitIds(c, R);
    for (const t of traits) {
      const tr = R.traits[t];
      if (!tr || !tr.profs) continue;
      for (const p of tr.profs) {
        const w = p.replace(/s$/, '');
        if (w === widx) return true;
      }
    }
    return false;
  }

  function raceTraitIds(c, R) {
    const out = [];
    const race = R.races[c.race];
    if (race) out.push(...race.traits);
    const sub = c.subrace && R.subraces[c.subrace];
    if (sub && sub.race === c.race) out.push(...sub.traits);
    if (c.race === 'dragonborn' && c.ancestry && R.traits[c.ancestry]) out.push(c.ancestry);
    return out;
  }

  function racialSkills(c, R) {
    const set = new Set();
    for (const t of raceTraitIds(c, R)) {
      const tr = R.traits[t];
      if (tr && tr.profs) tr.profs.forEach((p) => p.startsWith('skill-') && set.add(p.slice(6)));
    }
    if (c.race === 'half-elf' && Array.isArray(c.raceSkills)) c.raceSkills.slice(0, 2).forEach((s) => set.add(s));
    return set;
  }

  function backgroundSkills(c, R) {
    if (c.background && c.background !== 'custom' && R.backgrounds[c.background]) return new Set(R.backgrounds[c.background].skills);
    return new Set((c.bgSkills || []).slice(0, 2));
  }

  function expertiseSlots(c) {
    const lv = c.level || 1;
    if (c.cls === 'rogue') return lv >= 6 ? 4 : 2;
    if (c.cls === 'bard') return lv >= 10 ? 4 : lv >= 3 ? 2 : 0;
    return 0;
  }

  /* ------------------------------------------- homebrew feat effects */
  // A homebrew feat is {id, name, desc, effects:[...]}; shared data, so every field is checked here.
  const EFFECT_TYPES = ['attack', 'ability', 'ac', 'speed', 'init', 'hpPerLevel', 'passive', 'save', 'saveProf', 'skillProf', 'resource', 'crit', 'spells', 'skillChoice', 'expertise', 'extraAttack', 'unarmored', 'armorProf', 'checkHalf', 'options'];
  const ATTACK_FILTERS = ['any', 'melee', 'ranged', 'heavy', 'finesse', 'light', 'thrown', 'unarmed', 'spell', 'item'];
  const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
  const int = (v, lo, hi) => clamp(Math.round(Number(v) || 0), lo, hi);
  // a lookup by name that ignores built-in object names ("constructor", "toString")
  const own = (o, k) => (o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  function cleanDmg(src) {
    const t = parseDice(String(src || ''));
    if (!t || t.some((x) => x.keep)) return '';
    const ex = termsToExpr(t);
    return ex.startsWith('-') ? ex : '+' + ex;
  }
  // flatten feats into checked effects, each with a stable key (featId_index)
  function featEffects(feats) {
    const out = [];
    (feats || []).forEach((f) => {
      if (!f || !Array.isArray(f.effects)) return;
      f.effects.slice(0, 20).forEach((e, i) => {
        if (!e || !EFFECT_TYPES.includes(e.t)) return;
        out.push(Object.assign({}, e, { key: String(f.id) + '_' + i, feat: String(f.name || 'Feat').slice(0, 60), src: String(f.id) }));
      });
    });
    return out;
  }
  const LIMIT = { ac: 10, speed: 60, init: 10, hpPerLevel: 5, passive: 10, save: 10 };
  function sumOf(fx, t, pick) {
    let n = 0;
    fx.forEach((e) => {
      if (e.t === t && (!pick || pick(e))) n += int(e.n, -LIMIT[t], LIMIT[t]);
    });
    return n;
  }
  // a short plain-language line for an effect (sheet, editor preview)
  function describeEffect(e) {
    const sg = (n) => (n >= 0 ? '+' : MINUS) + Math.abs(n);
    const filt = (f) => (f === 'any' || !f ? 'weapon attacks' : f === 'spell' ? 'spell attacks' : f === 'item' ? 'this item’s attacks' : f + ' attacks');
    switch (e.t) {
      case 'attack': {
        const bits = [];
        if (int(e.hit, -20, 20)) bits.push(sg(int(e.hit, -20, 20)) + ' to hit');
        const d = cleanDmg(e.dmg);
        if (d) bits.push(d.replace(/^\+/, '+').replace(/^-/, MINUS) + ' damage' + (e.dmgType && DAMAGE_TYPES.includes(e.dmgType) ? ' (' + e.dmgType + ')' : ''));
        return (bits.join(', ') || 'no change') + ' on ' + filt(e.filter) + (e.when === 'toggle' ? ', when switched on' : '');
      }
      case 'ability': return (ABIL_NAME[e.ab] || 'Ability') + ' ' + sg(int(e.n, -4, 4)) + ' (max 20)';
      case 'ac': return 'Armor class ' + sg(int(e.n, -10, 10));
      case 'speed': return 'Speed ' + sg(int(e.n, -60, 60)) + ' ft';
      case 'init': return 'Initiative ' + sg(int(e.n, -10, 10));
      case 'hpPerLevel': return sg(int(e.n, -5, 5)) + ' hit points per level';
      case 'passive': return 'Passive Perception ' + sg(int(e.n, -10, 10));
      case 'save': return (e.ab === 'all' ? 'All saving throws' : (ABIL_NAME[e.ab] || '') + ' saves') + ' ' + sg(int(e.n, -10, 10));
      case 'saveProf': return 'Proficient in ' + (ABIL_NAME[e.ab] || '') + ' saves';
      case 'skillProf': return 'Proficient in ' + String(e.sk || '').replace(/-/g, ' ');
      case 'resource': return String(e.name || 'Uses') + ': ' + (e.max === 'pb' ? 'proficiency bonus' : ABILS.includes(e.max) ? ABIL_SHORT[e.max] + ' modifier (min 1)' : int(e.max, 1, 99)) + ' per ' + (e.reset === 'short' ? 'short rest' : 'long rest');
      case 'crit': return 'Critical hit on ' + int(e.min, 15, 20) + '–20';
      case 'spells': {
        const lv = e.maxLvl === 'slot' || !e.maxLvl ? 'up to the highest slot level' : int(e.maxLvl, 0, 9) === 0 ? 'cantrips' : 'up to ' + int(e.maxLvl, 0, 9) + (['', 'st', 'nd', 'rd'][int(e.maxLvl, 0, 9)] || 'th') + ' level';
        const from = !e.from || e.from === 'any' ? 'any class’s list' : 'the ' + String(e.from).replace(/^hb-.*/, 'homebrew class') + ' list';
        const base = e.mode === 'fixed' ? plural(Array.isArray(e.list) ? e.list.length : 0, 'spell') + ' always prepared' : 'Choose ' + plural(int(e.count, 1, 20), 'spell') + ' (' + lv + ') from ' + from;
        return base + (ABILS.includes(e.ab) ? ', cast with ' + ABIL_NAME[e.ab] : '') + (e.free ? ', each once per long rest without a slot' : '');
      }
      case 'skillChoice': return 'Choose ' + plural(int(e.n, 1, 18), 'skill') + ' to be proficient in';
      case 'expertise': return plural(int(e.n, 1, 6), 'more Expertise pick') ;
      case 'extraAttack': return 'Attack ' + (1 + int(e.n, 1, 3)) + ' times when you take the Attack action';
      case 'unarmored': return 'Without armor, AC is 10 + Dex' + (ABILS.includes(e.ab) && e.ab !== 'dex' ? ' + ' + ABIL_SHORT[e.ab] : '');
      case 'armorProf': return 'Training with ' + (e.cat === 'Shield' ? 'shields' : String(e.cat || 'Light').toLowerCase() + ' armor');
      case 'options': return 'Choose ' + int(e.n, 1, 20) + (String(e.more || '').trim() ? ' (more at higher levels)' : '') + ' from ' + plural((Array.isArray(e.options) ? e.options : []).length, 'option') + (e.label ? ': ' + txt(e.label, 60) : '');
      case 'checkHalf': return 'Half proficiency (rounded up) on ' + (Array.isArray(e.abs) ? e.abs : []).filter((a) => ABILS.includes(a)).map((a) => ABIL_SHORT[a]).join('/') + ' checks without proficiency';
    }
    return '';
  }

  /* ------------------------------------------------- rests and refills */
  const RESETS = ['short', 'long', 'dawn', 'never', 'none'];
  const RESET_LABEL = { short: 'refills on a short or long rest', long: 'refills on a long rest', dawn: 'refills at dawn', never: 'doesn’t refill (DM refills)', none: 'no limit' };
  // '' = all back; a number; or dice like 1d6+1
  function cleanRegain(v) {
    const t = String(v == null ? '' : v).replace(/\s+/g, '').toLowerCase();
    if (!t || t === 'all') return '';
    if (/^\d{1,3}$/.test(t)) return String(Math.min(999, Number(t)));
    return parseDice(t) ? t : '';
  }
  // What a short rest, long rest or dawn brings back. used: {key: spent}. Returns {res: patch, lines: [...]}
  function restRecovery(resources, used, kind, roller) {
    const out = {};
    const lines = [];
    const rollIt = roller || ((ex) => (roll(ex) || { t: 0 }).t);
    (resources || []).forEach((r) => {
      const spent = Math.min(r.max || 0, (used && used[r.key]) || 0);
      if (!spent) return;
      const rule = RESETS.includes(r.reset) ? r.reset : 'long';
      const due = (kind === 'short' && rule === 'short') || (kind === 'long' && (rule === 'short' || rule === 'long')) || (kind === 'dawn' && rule === 'dawn');
      if (!due) return;
      // a short-rest tracker comes all the way back on a long rest; otherwise its own amount applies
      const amount = kind === 'long' && rule === 'short' ? '' : r.regain || '';
      let back = spent;
      let how = '';
      if (/^\d+$/.test(amount)) back = Math.min(spent, Number(amount));
      else if (amount) {
        const v = Math.max(0, rollIt(amount));
        back = Math.min(spent, v);
        how = ` (rolled ${amount}: ${v})`;
      }
      if (!back) return;
      out[r.key] = spent - back;
      lines.push(`${r.n.replace(/\s*\(.*\)$/, '')} +${back}${how} → ${r.max - spent + back}/${r.max}`);
    });
    return { res: out, lines };
  }

  /* ------------------------------- homebrew classes, spells, monsters */
  // Turn homebrew docs (shared data: check everything) into the same shapes as the SRD data.
  const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];
  const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
  const SHAPES = ['circle', 'cone', 'cube', 'line'];
  const CR_LIST = [0, 0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
  const CR_XP = [10, 25, 50, 100, 200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000, 11500, 13000, 15000, 18000, 20000, 22000, 25000, 33000, 41000, 50000, 62000, 75000, 90000, 105000, 120000, 135000, 155000];
  const txt = (v, n) => String(v == null ? '' : v).slice(0, n || 200);
  const titleWord = (w) => String(w || '').replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  // a dice expression, optionally with MOD (spellcasting modifier); '' if it isn't one
  function cleanSpellDice(src) {
    const v = String(src || '').replace(/\s+/g, '');
    if (!v || v.length > 40 || !parseDice(v.replace(/MOD/gi, '0'))) return '';
    return v.replace(/mod/gi, 'MOD');
  }
  // multiply every dice count and number in an expression by k (2d6+1 x2 -> 4d6+2)
  function scaleExpr(expr, k) {
    const t = parseDice(expr);
    if (!t || k <= 0) return '';
    return termsToExpr(t.map((x) => (x.value !== undefined ? Object.assign({}, x, { value: x.value * k }) : Object.assign({}, x, { count: Math.min(100, x.count * k), keep: null }))));
  }
  function featureLevels(features, prefix) {
    const out = {};
    (Array.isArray(features) ? features : []).slice(0, 40).forEach((ft, k) => {
      const l = String(int(ft && ft.lvl, 1, 20));
      (out[l] = out[l] || []).push(prefix + '-' + k);
    });
    return out;
  }
  function homebrewClass(f, R) {
    if (!f || !R || !R.classes.wizard) return null;
    const castType = ['full', 'half', 'third', 'pact'].includes(f.cast) ? f.cast : 'none';
    const tableOf = (id) => R.classes[id].levels;
    const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const slotsAt = (l) => {
      if (castType === 'full') return tableOf('wizard')[l - 1].slots.slice();
      if (castType === 'half') return (tableOf('paladin')[l - 1].slots || zero).slice();
      if (castType === 'pact') return tableOf('warlock')[l - 1].slots.slice();
      // Eldritch Knight / Arcane Trickster table: from level 3, the wizard row at ceil(level / 3)
      if (castType === 'third') return l >= 3 ? tableOf('wizard')[Math.ceil(l / 3) - 1].slots.slice() : zero.slice();
      return zero.slice();
    };
    const feats = featureLevels(f.features, 'hb-' + f.id);
    const weapons = Object.keys(R.weapons).filter((k) => (f.weapons === 'martial' ? true : f.weapons === 'simple' ? R.weapons[k].cat === 'Simple' : false));
    const saves = (Array.isArray(f.saves) ? f.saves : []).filter((a) => ABILS.includes(a)).slice(0, 2);
    const levels = [];
    for (let l = 1; l <= 20; l++) {
      levels.push({ lvl: l, pb: proficiencyBonus(l), asi: [4, 8, 12, 16, 19].filter((x) => x <= l).length, feats: feats[String(l)] || [], slots: slotsAt(l), cantrips: castType === 'none' ? 0 : int(f.cantrips, 0, 10), cs: {} });
    }
    return {
      n: txt(f.name, 60) || 'Homebrew class', hd: [6, 8, 10, 12].includes(Number(f.hd)) ? Number(f.hd) : 8, saves,
      skills: { choose: int(f.skillsChoose, 0, 6), from: (Array.isArray(f.skills) ? f.skills : []).filter((k) => R.skills[k]) },
      weapons, armor: (Array.isArray(f.armor) ? f.armor : []).filter((a) => ['Light', 'Medium', 'Heavy', 'Shield'].includes(a)),
      cast: castType === 'none' ? null : ABILS.includes(f.castAb) ? f.castAb : 'int', castType, pact: castType === 'pact',
      spellList: f.spellList && f.spellList !== 'own' ? String(f.spellList) : null, subStart: int(f.subLevel || 3, 1, 20), subFlavor: txt(f.subName, 40) || 'Subclass',
      levels, subs: [], hb: true, d: txt(f.desc, 3000),
    };
  }
  function spellFromHomebrew(f) {
    const lvl = int(f.lvl, 0, 9);
    const sp = {
      i: 'hb-' + f.id, n: txt(f.name, 60) || 'Homebrew spell', lvl, school: SCHOOLS.includes(f.school) ? f.school : 'Evocation',
      time: txt(f.time, 60) || '1 action', range: txt(f.range, 60) || 'Self', comp: txt(f.comp, 60) || 'V, S', dur: txt(f.dur, 60) || 'Instantaneous',
      cls: (Array.isArray(f.cls) ? f.cls : []).map(String).slice(0, 30), conc: !!f.conc, ritual: !!f.ritual, desc: txt(f.desc, 6000), higher: txt(f.higher, 2000), hb: true,
    };
    if (f.atk === 'melee' || f.atk === 'ranged') sp.atk = f.atk;
    if (ABILS.includes(f.save)) sp.dc = { ability: f.save, success: f.saveOn === 'none' ? 'none' : 'half' };
    const table = (base, up, grows) => {
      const out = {};
      if (lvl === 0) {
        out['1'] = base;
        if (grows) [[5, 2], [11, 3], [17, 4]].forEach(([l, k]) => (out[String(l)] = scaleExpr(base, k) || base));
      } else {
        for (let l = lvl; l <= 9; l++) {
          const extra = up && l > lvl ? scaleExpr(up, l - lvl) : '';
          out[String(l)] = extra ? base + '+' + extra : base;
        }
      }
      return out;
    };
    const dmg = cleanSpellDice(f.dmg);
    const dmgUp = parseDice(String(f.dmgUp || '').replace(/\s+/g, '')) ? String(f.dmgUp).replace(/\s+/g, '') : '';
    if (dmg) {
      sp.dmg = { type: DAMAGE_TYPES.includes(f.dmgType) ? titleWord(f.dmgType) : 'Force' };
      sp.dmg[lvl === 0 ? 'char' : 'slot'] = table(dmg, dmgUp, lvl === 0 && f.grow !== false && !/MOD/.test(dmg));
    }
    const heal = cleanSpellDice(f.heal);
    const healUp = parseDice(String(f.healUp || '').replace(/\s+/g, '')) ? String(f.healUp).replace(/\s+/g, '') : '';
    if (heal) sp.heal = table(heal, healUp, false);
    if (SHAPES.includes(f.area)) {
      sp.area = { shape: f.area, size: int(f.areaSize, 5, 400), kind: f.area === 'circle' ? 'radius' : f.area };
      if (f.area === 'line') sp.area.width = int(f.areaWidth || 5, 5, 60);
      if (f.areaSelf) sp.area.self = true;
    }
    return sp;
  }
  function crValue(v) {
    const n = typeof v === 'string' && v.includes('/') ? Number(v.split('/')[0]) / Number(v.split('/')[1]) : Number(v);
    return CR_LIST.includes(n) ? n : 1;
  }
  function monsterFromHomebrew(f) {
    const cr = crValue(f.cr);
    const ab = (Array.isArray(f.abil) ? f.abil : []).slice(0, 6);
    while (ab.length < 6) ab.push(10);
    const rows = (list) => (Array.isArray(list) ? list : []).slice(0, 20).filter((a) => a && a.n).map((a) => {
      const r = { n: txt(a.n, 60), d: txt(a.d, 2000) };
      if (a.hit !== '' && a.hit != null && Number.isFinite(Number(a.hit))) r.hit = int(a.hit, -5, 30);
      const dm = String(a.dmg || '').replace(/\s+/g, '');
      if (dm && parseDice(dm)) r.dmg = [[dm, DAMAGE_TYPES.includes(a.dmgType) ? titleWord(a.dmgType) : '']];
      if (ABILS.includes(a.save)) r.dc = [a.save, int(a.dc || 10, 1, 40), a.saveOn === 'none' ? 'none' : 'half'];
      if (SHAPES.includes(a.area)) r.area = Object.assign({ shape: a.area, size: int(a.areaSize, 5, 400) }, a.area === 'line' ? { width: 5 } : {}, a.areaSelf ? { self: true } : {});
      return r;
    });
    const saves = {};
    ABILS.forEach((k) => {
      const v = f.saves && f.saves[k];
      if (v !== '' && v != null && Number.isFinite(Number(v))) saves[k] = int(v, -5, 30);
    });
    const hp = int(f.hp, 1, 9999);
    const hd = String(f.hd || '').replace(/\s+/g, '');
    const m = {
      i: 'hb-' + f.id, n: txt(f.name, 60) || 'Homebrew monster', size: SIZES.includes(f.size) ? f.size : 'Medium', type: txt(f.type, 40).toLowerCase() || 'monstrosity',
      align: txt(f.align, 40) || 'unaligned', ac: int(f.ac, 1, 40), acn: txt(f.acn, 60), hp, hd: hd && parseDice(hd) ? hd : String(hp), speed: txt(f.speed, 80) || '30 ft.',
      abil: ab.map((v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? 10 : int(v, 1, 30))), cr, xp: CR_XP[CR_LIST.indexOf(cr)], pb: cr < 5 ? 2 : cr < 9 ? 3 : cr < 13 ? 4 : cr < 17 ? 5 : cr < 21 ? 6 : cr < 25 ? 7 : cr < 29 ? 8 : 9,
      senses: txt(f.senses, 120), lang: txt(f.lang, 120), vul: txt(f.vul, 120), res: txt(f.res, 160), imm: txt(f.imm, 160), cimm: txt(f.cimm, 160),
      traits: rows(f.traits), actions: rows(f.actions), legend: rows(f.legend), react: rows(f.react), hb: true,
      img: typeof f.img === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(f.img) && f.img.length < 120000 ? f.img : null,
    };
    if (Object.keys(saves).length) m.saves = saves;
    return m;
  }

  /* ---------------------------------------- SRD class mechanics (built in) */
  // Fighting styles each class can learn (SRD 5.1), keyed by the style id used in c.styles
  const STYLES = {
    fighter: ['archery', 'defense', 'dueling', 'great-weapon-fighting', 'protection', 'two-weapon-fighting'],
    paladin: ['defense', 'dueling', 'great-weapon-fighting', 'protection'],
    ranger: ['archery', 'defense', 'dueling', 'two-weapon-fighting'],
  };
  const LIFE_SPELLS = { 1: ['bless', 'cure-wounds'], 3: ['lesser-restoration', 'spiritual-weapon'], 5: ['beacon-of-hope', 'revivify'], 7: ['death-ward', 'guardian-of-faith'], 9: ['mass-cure-wounds', 'raise-dead'] };
  function styleSlots(c, level, sub) {
    if (c.cls === 'fighter') return 1 + (sub && sub.i === 'champion' && level >= 10 ? 1 : 0);
    if ((c.cls === 'paladin' || c.cls === 'ranger') && level >= 2) return 1;
    return 0;
  }
  // How SRD features are used: [feature id prefix, action type, tracker key, cost, short note]. Types:
  // action, bonus (bonus action), reaction, other (free, on a hit, when casting…). Unlisted = always on.
  const SRD_USE = [
    ['rage', 'bonus', 'rage', 1, 'Lasts 1 minute'], ['reckless-attack', 'other', '', 0, 'On your first attack of the turn'], ['frenzy', 'bonus', '', 0, 'While raging: one melee attack'],
    ['intimidating-presence', 'action', '', 0, 'Frighten one creature in 30 ft'], ['retaliation', 'reaction', '', 0, 'When a creature within 5 ft damages you'], ['relentless-rage', 'other', '', 0, 'When rage drops you to 0 HP'],
    ['bardic-inspiration', 'bonus', 'inspiration', 1, 'One creature within 60 ft'], ['cutting-words', 'reaction', 'inspiration', 1, 'Subtract the die from a roll'],
    ['channel-divinity-sacred-weapon', 'action', 'channel', 1, ''], ['channel-divinity-turn-the-unholy', 'action', 'channel', 1, ''],
    ['wild-shape', 'action', 'wild-shape', 1, ''], ['action-surge', 'other', 'surge', 1, 'One extra action this turn'], ['indomitable', 'other', 'indomitable', 1, 'Reroll a failed save'],
    ['flurry-of-blows', 'bonus', 'ki', 1, 'Two unarmed strikes after the Attack action'], ['patient-defense', 'bonus', 'ki', 1, 'Dodge'], ['step-of-the-wind', 'bonus', 'ki', 1, 'Disengage or Dash, jump doubled'],
    ['stunning-strike', 'other', 'ki', 1, 'After a melee hit: Con save or stunned'], ['deflect-missiles', 'reaction', '', 0, 'Reduce ranged weapon damage'], ['slow-fall', 'reaction', '', 0, 'Reduce falling damage'],
    ['wholeness-of-body', 'action', '', 0, 'Heal 3 × monk level, once per long rest'], ['quivering-palm', 'other', 'ki', 3, 'On an unarmed hit'], ['empty-body', 'action', 'ki', 4, 'Invisible and resistant for 1 minute'],
    ['lay-on-hands', 'action', 'lay-on-hands', 0, 'Spend HP from the pool'], ['divine-sense', 'action', 'divine-sense', 1, ''], ['divine-smite', 'other', '', 0, 'After a melee hit: spend a spell slot for 2d8 radiant (+1d8 per slot level)'],
    ['primeval-awareness', 'action', '', 0, 'Spend a spell slot'], ['hide-in-plain-sight', 'action', '', 0, '1 minute to camouflage'], ['vanish', 'bonus', '', 0, 'Hide'],
    ['cunning-action', 'bonus', '', 0, 'Dash, Disengage or Hide'], ['uncanny-dodge', 'reaction', '', 0, 'Halve an attack’s damage'], ['fast-hands', 'bonus', '', 0, 'Cunning Action: item or tools'],
    ['stroke-of-luck', 'other', '', 0, 'Turn a miss into a hit or a failed check into 20'], ['flexible-casting', 'bonus', 'sorcery', 0, 'Turn sorcery points into spell slots'],
    ['arcane-recovery', 'other', 'arcane-recovery', 1, 'During a short rest'], ['second-wind', 'bonus', 'second-wind', 1, ''],
  ];
  // SRD choices players make: [feature id, action type, tracker, cost, note] for each option
  const META = { careful: 1, distant: 1, empowered: 1, extended: 1, heightened: 3, quickened: 2, subtle: 1, twinned: 0 };
  const INVOCATIONS = ['agonizing-blast', 'armor-of-shadows', 'beast-speech', 'beguiling-influence', 'book-of-ancient-secrets', 'devils-sight', 'eldritch-sight', 'eldritch-spear', 'eyes-of-the-rune-keeper', 'fiendish-vigor', 'gaze-of-two-minds', 'mask-of-many-faces', 'misty-visions', 'repelling-blast', 'thief-of-five-fates', 'voice-of-the-chain-master', 'mire-the-mind', 'one-with-shadows', 'sign-of-ill-omen', 'thirsting-blade', 'bewitching-whispers', 'dreadful-word', 'sculptor-of-flesh', 'ascendant-step', 'minions-of-chaos', 'otherworldly-leap', 'whispers-of-the-grave', 'lifedrinker', 'chains-of-carceri', 'master-of-myriad-forms', 'visions-of-distant-realms', 'witch-sight'];
  const DRAGONS = ['black---acid', 'blue---lightning', 'brass---fire', 'bronze---lightning', 'copper---acid', 'gold---fire', 'green---poison', 'red---fire', 'silver---cold', 'white---cold'];
  function srdOptionSources(c, level, cs, sub) {
    const out = [];
    const group = (id, label, n, more, opts) => out.push({ id, name: label, builtin: true, effects: [{ t: 'options', label, n, more, options: opts.map((o) => Object.assign({ srd: true }, o)) }] });
    if (c.cls === 'sorcerer' && level >= 3) group('b-metamagic', 'Metamagic', 2, '10:1, 17:1', Object.keys(META).map((k) => ({ id: 'metamagic-' + k + '-spell', act: 'other', costRes: 'sorcery', costN: META[k], note: META[k] ? 'When you cast a spell' : 'Costs sorcery points equal to the spell’s level' })));
    if (sub && sub.i === 'draconic') group('b-dragon', 'Dragon ancestor', 1, '', DRAGONS.map((k) => ({ id: 'dragon-ancestor-' + k + '-damage' })));
    if (c.cls === 'warlock' && cs.invocations_known) group('b-invocations', 'Eldritch Invocations', cs.invocations_known, '', INVOCATIONS.map((k) => ({ id: 'eldritch-invocation-' + k })));
    if (c.cls === 'warlock' && level >= 3) group('b-pact', 'Pact Boon', 1, '', ['chain', 'blade', 'tome'].map((k) => ({ id: 'pact-of-the-' + k })));
    if (sub && sub.i === 'hunter') {
      group('b-prey', 'Hunter’s Prey', 1, '', ['colossus-slayer', 'giant-killer', 'horde-breaker'].map((k) => ({ id: 'hunters-prey-' + k, act: k === 'giant-killer' ? 'reaction' : '' })));
      if (level >= 7) group('b-tactics', 'Defensive Tactics', 1, '', ['escape-the-horde', 'multiattack-defense', 'steel-will'].map((k) => ({ id: 'defensive-tactics-' + k })));
      if (level >= 11) group('b-multi', 'Multiattack', 1, '', ['volley', 'whirlwind-attack'].map((k) => ({ id: 'multiattack-' + k, act: 'action' })));
      if (level >= 15) group('b-shd', 'Superior Hunter’s Defense', 1, '', ['evasion', 'stand-against-the-tide', 'uncanny-dodge'].map((k) => ({ id: 'superior-hunters-defense-' + k, act: k === 'evasion' ? '' : 'reaction' })));
    }
    if (sub && sub.i === 'land') group('b-land', 'Circle land', 1, '', ['arctic', 'coast', 'desert', 'forest', 'grassland', 'mountain', 'swamp'].map((k) => ({ id: 'circle-of-the-land-' + k })));
    return out;
  }
  // how many picks an options effect gives at this level: n, plus "7:2, 10:1" style extras
  function optionCount(e, level) {
    let n = int(e.n, 0, 40);
    String(e.more || '').split(',').forEach((part) => {
      const m = /^\s*(\d+)\s*:\s*\+?(\d+)\s*$/.exec(part);
      if (m && level >= Number(m[1])) n += Number(m[2]);
    });
    return clamp(n, 0, 40);
  }
  // turn "choose from options" effects into choices, and the chosen options into sources
  function expandOptions(effects, picks, level) {
    const choices = [];
    const sources = [];
    effects.filter((e) => e.t === 'options').forEach((e) => {
      const opts = (Array.isArray(e.options) ? e.options : []).slice(0, 80).filter((o) => o && o.id != null);
      const n = optionCount(e, level);
      if (!n || !opts.length) return;
      choices.push({ key: e.key, kind: 'options', n, label: txt(e.label, 60) || e.feat, options: opts.map((o) => ({ id: String(o.id), name: txt(o.name, 60), desc: txt(o.desc, 3000), srd: !!o.srd })) });
      const chosen = (Array.isArray(picks[e.key]) ? picks[e.key] : []).filter((id) => opts.some((o) => String(o.id) === id)).slice(0, n);
      chosen.forEach((id) => {
        const o = opts.find((x) => String(x.id) === id);
        // SRD options take their name from the feature text
        sources.push({ id: e.key + '-' + id, kind: 'option', name: txt(o.name, 60) || (o.srd ? '' : id), desc: txt(o.desc, 3000), act: o.act, costRes: o.costRes, costN: o.costN, roll: o.roll, note: o.note, srdFeature: o.srd ? String(o.id) : null, effects: (Array.isArray(o.effects) ? o.effects : []).filter((x) => x && x.t !== 'options') });
      });
    });
    return { choices, sources };
  }

  // mechanics of SRD class and subclass features, written as effect sources
  function builtinSources(c, level, cs, sub, mods) {
    const out = [];
    const src = (id, name, effects) => out.push({ id, name, effects, builtin: true });
    if (c.cls === 'barbarian') {
      if (cs.rage_damage_bonus) src('b-rage', 'Rage', [{ t: 'attack', when: 'toggle', filter: 'melee', dmg: String(cs.rage_damage_bonus) }]);
      if (level >= 2) src('b-reckless', 'Reckless Attack', [{ t: 'attack', when: 'toggle', filter: 'melee', adv: true }]);
    }
    if (sub && sub.i === 'champion') {
      src('b-champion', 'Champion', [{ t: 'crit', min: level >= 15 ? 18 : 19 }].concat(level >= 7 ? [{ t: 'checkHalf', abs: ['str', 'dex', 'con'], up: true }] : []));
    }
    if (c.cls === 'bard') {
      const secrets = (level >= 10 ? 2 : 0) + (level >= 14 ? 2 : 0) + (level >= 18 ? 2 : 0);
      if (secrets) src('b-secrets', 'Magical Secrets', [{ t: 'spells', mode: 'choose', count: secrets, from: 'any', maxLvl: 'slot' }]);
    }
    if (sub && sub.i === 'lore') {
      src('b-lore', 'College of Lore', [{ t: 'skillChoice', n: 3 }].concat(level >= 6 ? [{ t: 'spells', mode: 'choose', count: 2, from: 'any', maxLvl: 'slot' }] : []));
    }
    if (sub && sub.i === 'life') {
      const list = [];
      Object.keys(LIFE_SPELLS).forEach((l) => level >= Number(l) && list.push(...LIFE_SPELLS[l]));
      src('b-life', 'Life Domain', [{ t: 'spells', mode: 'fixed', list }, { t: 'armorProf', cat: 'Heavy' }]);
      if (level >= 8) src('b-divine-strike', 'Divine Strike', [{ t: 'attack', when: 'toggle', filter: 'any', dmg: level >= 14 ? '2d8' : '1d8', dmgType: 'radiant' }]);
    }
    // class features that change saving throws
    if (c.cls === 'monk' && level >= 14) src('b-diamond-soul', 'Diamond Soul', ABILS.map((ab) => ({ t: 'saveProf', ab })));
    if (c.cls === 'rogue' && level >= 15) src('b-slippery-mind', 'Slippery Mind', [{ t: 'saveProf', ab: 'wis' }]);
    if (c.cls === 'paladin' && level >= 6 && mods) src('b-aura-protection', 'Aura of Protection', [{ t: 'save', ab: 'all', n: Math.max(1, mods.cha) }]);
    out.push(...srdOptionSources(c, level, cs, sub));
    // fighting styles the player picked
    const styles = (Array.isArray(c.styles) ? c.styles : []).filter((x) => (STYLES[c.cls] || []).includes(x)).slice(0, styleSlots(c, level, sub));
    if (styles.includes('archery')) src('b-archery', 'Archery style', [{ t: 'attack', filter: 'ranged', hit: 2 }]);
    return { sources: out, styles };
  }
  // buttons for SRD class actions on the sheet: what they do, and which tracker they spend
  function classActions(c, level, cs, sub, mods, pb, cast) {
    const out = [];
    const dc = cast ? cast.dc : 8 + pb + mods.wis;
    if (c.cls === 'cleric' && level >= 2) {
      out.push({ key: 'turn-undead', act: 'action', n: 'Turn Undead', uses: 'channel', text: `Channel Divinity · each undead within 30 ft makes a DC ${dc} Wisdom save or is turned for 1 minute` + (cs.destroy_undead_cr ? ` (destroyed if CR ${crLabel(cs.destroy_undead_cr)} or lower)` : '') });
      if (level >= 10) out.push({ key: 'divine-intervention', act: 'action', n: 'Divine Intervention', roll: '1d100', text: level >= 20 ? 'Your deity always answers' : `Succeeds on a d100 roll of ${level} or lower` });
    }
    if (sub && sub.i === 'life' && level >= 2) out.push({ key: 'preserve-life', act: 'action', n: 'Preserve Life', uses: 'channel', text: `Channel Divinity · restore up to ${5 * level} HP, split among creatures within 30 ft (each up to half its max)` });
    if (c.cls === 'fighter') out.push({ key: 'second-wind', act: 'bonus', n: 'Second Wind', uses: 'second-wind', roll: '1d10+' + level, heal: true, text: `Bonus action · regain 1d10+${level} hit points` });
    return out;
  }

  function derive(c, R, feats) {
    const fx = featEffects(feats);
    // choices players make for features and feats (spells, skills, options), stored in c.picks[effect key]
    const picks = c.picks && typeof c.picks === 'object' ? c.picks : {};
    const picked = (key, n, ok) => (Array.isArray(picks[key]) ? picks[key] : []).filter((v) => typeof v === 'string' && (!ok || ok(v))).slice(0, n);
    const lvl0 = clamp(parseInt(c.level, 10) || 1, 1, 20);
    const ex1 = expandOptions(fx, picks, lvl0);
    fx.push(...featEffects(ex1.sources));
    const toggles = c.fx && typeof c.fx === 'object' ? c.fx : {};
    const fb = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    fx.forEach((e) => {
      if (e.t === 'ability' && fb[e.ab] !== undefined) fb[e.ab] += int(e.n, -4, 4);
    });
    const cls = own(R.classes, c.cls) || Object.values(R.classes)[0];
    const level = clamp(parseInt(c.level, 10) || 1, 1, 20);
    const L = cls.levels[level - 1] || {};
    const pb = L.pb || proficiencyBonus(level);
    const race = R.races[c.race] || null;
    const base = Object.assign({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, c.base || {});
    const rb = racialBonus(c, R);
    const asi = c.asi || {};
    const scores = {};
    const mods = {};
    for (const ab of ABILS) {
      const before = (parseInt(base[ab], 10) || 10) + rb[ab];
      const add = (parseInt(asi[ab], 10) || 0) + fb[ab];
      scores[ab] = add > 0 ? Math.max(before, Math.min(20, before + add)) : before + add;
      mods[ab] = abMod(scores[ab]);
    }
    const sub = (cls.subs || []).find((s) => s.i === c.subclass && level >= s.start) || null;
    const csNow = L.cs || {};
    const bi = builtinSources(c, level, csNow, sub, mods);
    const biFx = featEffects(bi.sources);
    fx.push(...biFx);
    const ex2 = expandOptions(biFx, picks, level);
    fx.push(...featEffects(ex2.sources));
    const optionSources = ex1.sources.concat(ex2.sources);

    // saves
    const saves = {};
    for (const ab of ABILS) {
      const prof = cls.saves.includes(ab) || fx.some((e) => e.t === 'saveProf' && e.ab === ab);
      saves[ab] = { prof, bonus: mods[ab] + (prof ? pb : 0) + sumOf(fx, 'save', (e) => e.ab === ab || e.ab === 'all') };
    }

    // skills
    const choices = ex1.choices.concat(ex2.choices);
    const chosenSkills = [];
    fx.filter((e) => e.t === 'skillChoice').forEach((e) => {
      const n = int(e.n, 1, 18);
      const from = Array.isArray(e.from) && e.from.length ? e.from.filter((k) => R.skills[k]) : Object.keys(R.skills);
      choices.push({ key: e.key, kind: 'skills', n, from, label: e.feat });
      chosenSkills.push(...picked(e.key, n, (v) => from.includes(v)));
    });
    const profSet = new Set([...(c.skills || []), ...backgroundSkills(c, R), ...racialSkills(c, R), ...fx.filter((e) => e.t === 'skillProf' && R.skills[e.sk]).map((e) => e.sk), ...chosenSkills]);
    const expSlots = expertiseSlots(c) + fx.filter((e) => e.t === 'expertise').reduce((n, e) => n + int(e.n, 1, 6), 0);
    const expSet = new Set((c.expertise || []).filter((s) => profSet.has(s)).slice(0, expSlots));
    const joat = c.cls === 'bard' && level >= 2 ? Math.floor(pb / 2) : 0;
    // half proficiency on some ability checks (Remarkable Athlete and homebrew like it)
    const halfOn = {};
    fx.filter((e) => e.t === 'checkHalf').forEach((e) => (Array.isArray(e.abs) ? e.abs : []).forEach((a) => {
      if (ABILS.includes(a)) halfOn[a] = Math.max(halfOn[a] || 0, e.up === false ? Math.floor(pb / 2) : Math.ceil(pb / 2));
    }));
    const skills = {};
    for (const sk in R.skills) {
      const ab = R.skills[sk].ab;
      const prof = profSet.has(sk);
      const exp = prof && expSet.has(sk);
      skills[sk] = { ab, prof, exp, bonus: mods[ab] + (exp ? pb * 2 : prof ? pb : Math.max(joat, halfOn[ab] || 0)) };
    }
    const passive = 10 + skills.perception.bonus + sumOf(fx, 'passive');

    // armor & AC
    const armor = c.armor && c.armor !== ARMORLESS ? own(R.armor, c.armor) || null : null;
    const shield = !!c.shield;
    let ac;
    let acNote = '';
    if (armor) {
      ac = armor.base + (armor.dex ? (armor.max != null ? Math.min(mods.dex, armor.max) : mods.dex) : 0);
      acNote = armor.n;
    } else if (c.cls === 'barbarian') {
      ac = 10 + mods.dex + mods.con;
      acNote = 'Unarmored Defense';
    } else if (c.cls === 'monk' && !shield) {
      ac = 10 + mods.dex + mods.wis;
      acNote = 'Unarmored Defense';
    } else if (sub && sub.i === 'draconic') {
      ac = 13 + mods.dex;
      acNote = 'Draconic Resilience';
    } else {
      ac = 10 + mods.dex;
      acNote = 'No armor';
    }
    fx.filter((e) => e.t === 'unarmored').forEach((e) => {
      if (armor) return;
      const alt = 10 + mods.dex + (ABILS.includes(e.ab) && e.ab !== 'dex' ? mods[e.ab] : 0);
      if (alt > ac) {
        ac = alt;
        acNote = e.feat;
      }
    });
    if (shield) {
      ac += 2;
      acNote += ', shield';
    }
    if (armor && bi.styles.includes('defense')) {
      ac += 1;
      acNote += ', Defense';
    }
    ac += (parseInt(c.acBonus, 10) || 0) + sumOf(fx, 'ac');

    // speed
    let speed = race ? race.speed : 30;
    const cs = L.cs || {};
    if (c.cls === 'monk' && !armor && !shield && cs.unarmored_movement) speed += cs.unarmored_movement;
    if (c.cls === 'barbarian' && level >= 5 && !(armor && armor.cat === 'Heavy')) speed += 10;
    // heavy armor without the Strength it asks for: 10 ft slower (dwarves don't mind)
    if (armor && armor.str && scores.str < armor.str && c.race !== 'dwarf') speed -= 10;
    speed += (parseInt(c.speedBonus, 10) || 0) + sumOf(fx, 'speed');

    // hit points
    const hd = cls.hd;
    let hpMax;
    if (c.hpMode === 'manual' && parseInt(c.hpManual, 10) > 0) {
      hpMax = parseInt(c.hpManual, 10);
    } else {
      hpMax = hd + mods.con;
      for (let i = 2; i <= level; i++) hpMax += Math.max(1, Math.floor(hd / 2) + 1 + mods.con);
      if (c.subrace === 'hill-dwarf') hpMax += level;
      if (sub && sub.i === 'draconic') hpMax += level;
      hpMax += level * sumOf(fx, 'hpPerLevel');
      hpMax = Math.max(1, hpMax);
    }

    const init = mods.dex + Math.max(joat, halfOn.dex || 0) + sumOf(fx, 'init');

    // spellcasting
    let cast = null;
    if (cls.cast && L.slots) {
      const ab = cls.cast;
      const slots = L.slots.slice();
      const isPact = c.cls === 'warlock' || !!cls.pact;
      let maxLvl = 0;
      slots.forEach((n, i) => {
        if (n > 0) maxLvl = i + 1;
      });
      let prepared = null;
      if (['cleric', 'druid', 'wizard'].includes(c.cls)) prepared = Math.max(1, mods[ab] + level);
      if (c.cls === 'paladin') prepared = Math.max(1, mods[ab] + Math.floor(level / 2));
      if (cls.hb) prepared = Math.max(1, mods[ab] + (cls.castType === 'full' || cls.castType === 'pact' ? level : Math.floor(level / 2)));
      cast = {
        ab, dc: 8 + pb + mods[ab], atk: pb + mods[ab] + fx.filter((e) => e.t === 'attack' && e.filter === 'spell' && (e.when !== 'toggle' || toggles[e.key])).reduce((n, e) => n + int(e.hit, -20, 20), 0), mod: mods[ab], slots, pact: isPact, maxLvl,
        cantrips: L.cantrips || 0, known: L.known || null, prepared,
      };
    }

    // attacks
    const attacks = [];
    const strM = mods.str;
    const dexM = mods.dex;
    const ma = c.cls === 'monk' && cs.martial_arts ? cs.martial_arts.dice_count + 'd' + cs.martial_arts.dice_value : null;
    const weaponAttack = (w, W, name, src) => {
      const finesse = W.props.includes('finesse');
      const ranged = W.rng === 'Ranged';
      const monkW = !!ma && (w === 'shortsword' || (W.cat === 'Simple' && !ranged && !W.props.includes('heavy') && !W.props.includes('two-handed')));
      let m = ranged ? dexM : finesse || monkW ? Math.max(strM, dexM) : strM;
      const prof = weaponProficient(w, c, R);
      let dice = W.dmg || '1';
      if (monkW && ma) {
        const a = avgExpr(ma);
        const b = avgExpr(dice);
        if (a > b) dice = ma;
      }
      const at = { id: src ? 'item-' + src : w, n: name || W.n, src: src || null, hit: m + (prof ? pb : 0), dmg: dice + exprMod(m), ty: W.ty, prof, tags: [ranged ? 'ranged' : 'melee', ...W.props.filter((p) => ['heavy', 'finesse', 'light', 'thrown'].includes(p))] };
      if (W.vers) at.vers = W.vers + exprMod(m);
      if (W.range) at.range = W.range.filter(Boolean).join('/') + ' ft';
      else if (W.thrown) at.range = 'thrown ' + W.thrown.filter(Boolean).join('/') + ' ft';
      else at.range = W.props.includes('reach') ? 'reach 10 ft' : 'reach 5 ft';
      return at;
    };
    for (const w of c.weapons || []) if (own(R.weapons, w)) attacks.push(weaponAttack(w, R.weapons[w]));
    // an equipped magic item can be a weapon of its own
    (feats || []).forEach((f) => {
      if (f && f.kind === 'item' && own(R.weapons, f.weapon)) attacks.push(weaponAttack(f.weapon, R.weapons[f.weapon], String(f.name || R.weapons[f.weapon].n).slice(0, 60), String(f.id)));
    });
    const unarmedM = ma ? Math.max(strM, dexM) : strM;
    attacks.push({ id: 'unarmed', n: 'Unarmed Strike', hit: unarmedM + pb, dmg: ma ? ma + exprMod(unarmedM) : String(Math.max(1, 1 + unarmedM)), ty: 'Bludgeoning', prof: true, range: 'reach 5 ft', tags: ['melee', 'unarmed'] });

    // homebrew attack effects: always-on ones change the numbers, toggles only while switched on
    const atkFx = fx.filter((e) => e.t === 'attack').map((e) => ({
      key: e.key, feat: e.feat, src: e.src, adv: !!e.adv, filter: ATTACK_FILTERS.includes(e.filter) ? e.filter : 'any', toggle: e.when === 'toggle',
      hit: int(e.hit, -20, 20), dmg: cleanDmg(e.dmg), dmgType: DAMAGE_TYPES.includes(e.dmgType) ? e.dmgType : '', text: describeEffect(e),
    }));
    atkFx.forEach((m) => (m.on = !m.toggle || !!toggles[m.key]));
    attacks.forEach((at) => {
      at.baseHit = at.hit;
      at.extra = [];
      at.using = [];
      atkFx.forEach((m) => {
        if (!m.on || m.filter === 'spell') return;
        if (m.filter === 'item' ? at.src !== m.src : m.filter !== 'any' && !at.tags.includes(m.filter)) return;
        at.hit += m.hit;
        if (m.dmg && m.dmgType) at.extra.push([m.dmg.replace(/^\+/, ''), m.dmgType]);
        else if (m.dmg) at.dmg += m.dmg;
        if (m.adv) at.adv = true;
        if (m.toggle && !at.using.includes(m.feat)) at.using.push(m.feat);
      });
      const W = own(R.weapons, at.src ? ((feats || []).find((f) => String(f.id) === at.src) || {}).weapon : at.id);
      const melee = at.tags.includes('melee') && at.id !== 'unarmed';
      if (melee && W && bi.styles.includes('dueling') && !W.props.includes('two-handed')) at.dmg += '+2';
      if (melee && W && bi.styles.includes('great-weapon-fighting') && (W.props.includes('two-handed') || W.props.includes('versatile'))) at.gwf = true;
      const brutal = c.cls === 'barbarian' ? csNow.brutal_critical_dice || 0 : 0;
      if (melee && W && brutal) {
        const m = /d(\d+)/.exec(W.dmg || '');
        if (m) at.brutal = brutal + 'd' + m[1];
      }
    });
    const critMin = Math.min(20, ...fx.filter((e) => e.t === 'crit').map((e) => int(e.min, 15, 20)));
    const classExtra = ['barbarian', 'monk', 'paladin', 'ranger'].includes(c.cls) && level >= 5 ? 1 : 0;
    const extraAttacks = Math.max(cs.extra_attacks || 0, classExtra, ...fx.filter((e) => e.t === 'extraAttack').map((e) => int(e.n, 1, 3)));
    const armorTraining = [...new Set(fx.filter((e) => e.t === 'armorProf').map((e) => e.cat))];
    // spells from features and feats: always-prepared lists, or the player's picks
    const granted = [];
    fx.filter((e) => e.t === 'spells').forEach((e) => {
      const ab = ABILS.includes(e.ab) ? e.ab : null;
      if (e.mode === 'fixed') {
        (Array.isArray(e.list) ? e.list : []).slice(0, 40).forEach((id) => typeof id === 'string' && granted.push({ id, key: e.key, src: e.feat, always: true, ab, free: !!e.free, costRes: e.costRes || '', costN: int(e.costN, 0, 99), note: txt(e.note, 120) }));
      } else {
        const n = int(e.count, 1, 20);
        const maxLvl = e.maxLvl === 'slot' || e.maxLvl == null || e.maxLvl === '' ? 'slot' : int(e.maxLvl, 0, 9);
        choices.push({ key: e.key, kind: 'spells', n, from: e.from && e.from !== 'any' ? String(e.from) : 'any', maxLvl, label: e.feat });
        picked(e.key, n).forEach((id) => granted.push({ id, key: e.key, src: e.feat, always: false, ab, free: !!e.free, costRes: e.costRes || '', costN: int(e.costN, 0, 99), note: txt(e.note, 120) }));
      }
    });

    // dragonborn breath weapon
    let breath = null;
    if (c.race === 'dragonborn' && c.ancestry && R.traits[c.ancestry] && R.traits[c.ancestry].breath) {
      const b = R.traits[c.ancestry].breath;
      const dice = level >= 16 ? '5d6' : level >= 11 ? '4d6' : level >= 6 ? '3d6' : '2d6';
      const shape = b.shape === 'line' ? 'line' : 'cone';
      breath = { dmg: dice, ty: b.type, dc: 8 + mods.con + pb, save: b.save || 'dex', area: shape === 'line' ? { shape, size: 30, width: 5, self: true } : { shape, size: 15, self: true } };
    }

    // features
    const features = [];
    for (let i = 0; i < level; i++) {
      for (const f of cls.levels[i].feats || []) features.push({ id: f, lvl: i + 1, src: cls.n });
    }
    if (sub) {
      for (const lv in sub.levels) if (parseInt(lv, 10) <= level) sub.levels[lv].forEach((f) => features.push({ id: f, lvl: parseInt(lv, 10), src: sub.n }));
    }
    features.sort((a, b) => a.lvl - b.lvl);
    const traits = raceTraitIds(c, R);

    // resources
    const resources = [];
    // reset: short (short rest, and all back on a long one), long, dawn, never (DM refills), none (no limit)
    const add = (key, n, max, reset, regain) => max > 0 && resources.push({ key, n, max, reset: reset || 'long', regain: regain || '' });
    if (c.cls === 'barbarian') { if (cs.rage_count === 9999) resources.push({ key: 'rage', n: 'Rage', max: 0, reset: 'none' }); else add('rage', 'Rage', cs.rage_count || 0, 'long'); }
    if (c.cls === 'monk' && level >= 2) add('ki', 'Ki points', cs.ki_points || 0, 'short');
    if (c.cls === 'sorcerer' && level >= 2) add('sorcery', 'Sorcery points', cs.sorcery_points || 0, 'long');
    if (c.cls === 'cleric' && level >= 2) add('channel', 'Channel Divinity', cs.channel_divinity_charges || 0, 'short');
    if (c.cls === 'paladin' && level >= 3) add('channel', 'Channel Divinity', 1, 'short');
    if (c.cls === 'fighter') {
      add('second-wind', 'Second Wind', 1, 'short');
      if (level >= 2) add('surge', 'Action Surge', cs.action_surges || 1, 'short');
      if (level >= 9) add('indomitable', 'Indomitable', cs.indomitable_uses || 1, 'long');
    }
    if (c.cls === 'bard') add('inspiration', 'Bardic Inspiration (' + (cs.bardic_inspiration_die ? 'd' + cs.bardic_inspiration_die : 'd6') + ')', Math.max(1, mods.cha), level >= 5 ? 'short' : 'long'); // Font of Inspiration at 5
    if (c.cls === 'paladin') {
      add('lay-on-hands', 'Lay on Hands (HP pool)', 5 * level, 'long');
      add('divine-sense', 'Divine Sense', 1 + Math.max(0, mods.cha), 'long');
    }
    if (c.cls === 'druid' && level >= 2) add('wild-shape', 'Wild Shape', level >= 20 ? 0 : 2, 'short');
    if (c.cls === 'wizard') add('arcane-recovery', 'Arcane Recovery', 1, 'long');
    if (breath) add('breath', 'Breath Weapon', 1, 'short');
    for (const r of c.customRes || []) if (r && r.n) resources.push({ key: 'c:' + r.id, n: r.n, max: clamp(parseInt(r.max, 10) || 1, 1, 999), custom: true, reset: RESETS.includes(r.reset) ? r.reset : 'long', regain: cleanRegain(r.regain) });
    fx.filter((e) => e.t === 'resource').forEach((e) => {
      const max = e.max === 'pb' ? pb : ABILS.includes(e.max) ? Math.max(1, mods[e.max]) : int(e.max, 1, 99);
      resources.push({ key: 'h:' + e.key, n: String(e.name || e.feat).slice(0, 40), max: e.reset === 'none' ? 0 : max, reset: RESETS.includes(e.reset) ? e.reset : 'long', regain: cleanRegain(e.regain), feat: e.feat });
    });

    // every usable ability: SRD features, chosen options, homebrew feats/features/items, class actions
    const resolveRes = (r) => {
      if (!r) return null;
      const want = String(r).toLowerCase().trim();
      const hit = resources.find((x) => x.key === r) || resources.find((x) => x.n.toLowerCase() === want) ||
        resources.find((x) => { const n = x.n.toLowerCase().replace(/\s*\(.*\)$/, ''); return n.includes(want) || want.includes(n.replace(/ points?$/, '')); });
      return hit ? hit.key : null;
    };
    const ACTS = ['action', 'bonus', 'reaction', 'other'];
    const abilities = [];
    const seenUse = new Set();
    const addAbility = (a) => {
      if (!ACTS.includes(a.act) || seenUse.has(a.key)) return;
      seenUse.add(a.key);
      const n = int(a.n, 0, 99);
      abilities.push({ key: a.key, name: txt(a.name, 60), act: a.act, res: resolveRes(a.res), resName: txt(a.res, 40), n, roll: txt(a.roll, 40), heal: !!a.heal, note: txt(a.note, 160), featId: a.featId || null, desc: txt(a.desc, 3000), src: a.src || '' });
    };
    const useOf = (id) => SRD_USE.find(([pre]) => id === pre || id.startsWith(pre + '-'));
    [...features].reverse().forEach((f) => {
      const u = useOf(f.id);
      if (u && u[0] !== 'second-wind') addAbility({ key: 'srd-' + u[0], featId: f.id, act: u[1], res: u[2], n: u[3], note: u[4], src: f.src });
    });
    const hbSources = (feats || []).filter(Boolean).concat(optionSources);
    hbSources.forEach((f) => {
      const u = f.srdFeature ? useOf(f.srdFeature) : null;
      const act = f.act || (u ? u[1] : '');
      addAbility({ key: 'hb-' + f.id, name: f.name, desc: f.desc, featId: f.srdFeature, act, res: f.costRes || (u ? u[2] : ''), n: f.costN != null && f.costN !== '' ? f.costN : u ? u[3] : 0, roll: f.roll, note: f.note || (u ? u[4] : ''), src: f.kind === 'option' ? 'option' : f.kind || 'feat' });
    });

    const classSpecific = [];
    if (cs.sneak_attack) classSpecific.push(['Sneak Attack', cs.sneak_attack.dice_count + 'd' + cs.sneak_attack.dice_value]);
    if (ma) classSpecific.push(['Martial Arts', ma]);
    if (cs.rage_damage_bonus) classSpecific.push(['Rage damage', '+' + cs.rage_damage_bonus]);
    if (cs.brutal_critical_dice) classSpecific.push(['Brutal Critical', '+' + cs.brutal_critical_dice + ' die']);
    if (extraAttacks) classSpecific.push(['Attacks per action', String(1 + extraAttacks)]);
    if (c.cls === 'bard' && cs.song_of_rest_die) classSpecific.push(['Song of Rest', 'd' + cs.song_of_rest_die]);
    if (bi.styles.length) classSpecific.push(['Fighting style', bi.styles.map((x) => x.replace(/-/g, ' ')).join(', ')]);
    if (cs.wild_shape_max_cr !== undefined && level >= 2) classSpecific.push(['Wild Shape max CR', crLabel(cs.wild_shape_max_cr)]);
    if (cs.invocations_known) classSpecific.push(['Invocations known', String(cs.invocations_known)]);
    if (cs.metamagic_known) classSpecific.push(['Metamagic known', String(cs.metamagic_known)]);
    if (cs.destroy_undead_cr) classSpecific.push(['Destroy Undead CR', crLabel(cs.destroy_undead_cr)]);
    if (cs.aura_range) classSpecific.push(['Aura range', cs.aura_range + ' ft']);
    if (cs.favored_enemies) classSpecific.push(['Favored enemies', String(cs.favored_enemies)]);

    return {
      level, pb, scores, mods, saves, skills, passive, init, speed, hpMax, ac, acNote, cast, attacks, breath,
      features, traits, resources, classSpecific, hitDice: level + 'd' + hd, hd, sub, cls, race, joat, halfOn,
      expertiseSlots: expertiseSlots(c), asiPoints: asiPoints(c, R), racial: rb,
      critMin, toggles: atkFx.filter((m) => m.toggle), feats: (feats || []).filter(Boolean),
      choices, granted, armorTraining, styles: bi.styles, styleSlots: styleSlots(c, level, sub), styleOptions: STYLES[c.cls] || [], extraAttacks,
      actions: classActions(c, level, cs, sub, mods, pb, cast),
      abilities: abilities.concat(classActions(c, level, cs, sub, mods, pb, cast).map((x) => ({ key: 'ca-' + x.key, name: x.n, act: x.act, res: x.uses ? resolveRes(x.uses) : null, resName: x.uses || '', n: x.uses ? 1 : 0, roll: x.roll || '', heal: !!x.heal, note: x.text, featId: null, desc: x.text, src: 'class' }))),
      grantedCost: granted.map((g) => Object.assign({}, g, { res: resolveRes(g.costRes) })), disciple: !!(sub && sub.i === 'life'), supremeHealing: !!(sub && sub.i === 'life' && level >= 17),
      songOfRest: c.cls === 'bard' && cs.song_of_rest_die ? 'd' + cs.song_of_rest_die : null,
    };
  }

  /* ---------------------------------------------------- encounter math */
  const XP_THRESH = {
    1: [25, 50, 75, 100], 2: [50, 100, 150, 200], 3: [75, 150, 225, 400], 4: [125, 250, 375, 500],
    5: [250, 500, 750, 1100], 6: [300, 600, 900, 1400], 7: [350, 750, 1100, 1700], 8: [450, 900, 1400, 2100],
    9: [550, 1100, 1600, 2400], 10: [600, 1200, 1900, 2800], 11: [800, 1600, 2400, 3600], 12: [1000, 2000, 3000, 4500],
    13: [1100, 2200, 3400, 5100], 14: [1250, 2500, 3800, 5700], 15: [1400, 2800, 4300, 6400], 16: [1600, 3200, 4800, 7200],
    17: [2000, 3900, 5900, 8800], 18: [2100, 4200, 6300, 9500], 19: [2400, 4900, 7300, 10900], 20: [2800, 5700, 8500, 12700],
  };
  const MULTS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  const DIFF = ['Easy', 'Medium', 'Hard', 'Deadly'];

  function encounterMultiplier(monsterCount, partySize) {
    if (monsterCount <= 0) return 0;
    let i = monsterCount === 1 ? 1 : monsterCount === 2 ? 2 : monsterCount <= 6 ? 3 : monsterCount <= 10 ? 4 : monsterCount <= 14 ? 5 : 6;
    if (partySize > 0 && partySize < 3) i += 1;
    else if (partySize >= 6) i -= 1;
    return MULTS[clamp(i, 0, MULTS.length - 1)];
  }

  // party: array of levels; group: [{xp, count}]
  function encounter(party, group) {
    const th = [0, 0, 0, 0];
    party.forEach((lv) => {
      const t = XP_THRESH[clamp(lv, 1, 20)];
      for (let i = 0; i < 4; i++) th[i] += t[i];
    });
    let count = 0;
    let xp = 0;
    group.forEach((g) => {
      count += g.count;
      xp += g.xp * g.count;
    });
    const mult = encounterMultiplier(count, party.length);
    const adjusted = Math.round(xp * mult);
    let level = -1;
    for (let i = 0; i < 4; i++) if (adjusted >= th[i] && th[i] > 0) level = i;
    const label = count === 0 ? 'Empty' : level < 0 ? 'Trivial' : DIFF[level];
    return { thresholds: th, count, xp, mult, adjusted, level, label, perPlayer: party.length ? Math.floor(xp / party.length) : 0 };
  }

  function crLabel(cr) {
    if (cr === 0.125) return '1/8';
    if (cr === 0.25) return '1/4';
    if (cr === 0.5) return '1/2';
    return String(cr);
  }

  /* ---------------------------------------------------- grid geometry */
  // template t: {shape, x, y, size(ft), width(ft), angle(rad)} in map px; grid g: {size, ox, oy}
  const CONE_HALF = Math.atan(0.5);

  function inTemplate(t, px, py, g) {
    const L = (t.size / 5) * g;
    const dx = px - t.x;
    const dy = py - t.y;
    switch (t.shape) {
      case 'circle':
        return dx * dx + dy * dy <= L * L + 1e-6;
      case 'cube':
        return px >= t.x - 1e-6 && px <= t.x + L + 1e-6 && py >= t.y - 1e-6 && py <= t.y + L + 1e-6;
      case 'cone': {
        const ux = Math.cos(t.angle || 0);
        const uy = Math.sin(t.angle || 0);
        const along = dx * ux + dy * uy;
        if (along <= 0 || along > L + 1e-6) return false;
        return Math.abs(dx * uy - dy * ux) <= along / 2 + 1e-6;
      }
      case 'line': {
        const W = ((t.width || 5) / 5) * g;
        const ux = Math.cos(t.angle || 0);
        const uy = Math.sin(t.angle || 0);
        const along = dx * ux + dy * uy;
        if (along < 0 || along > L + 1e-6) return false;
        return Math.abs(dx * uy - dy * ux) <= W / 2 + 1e-6;
      }
    }
    return false;
  }

  function templateCorners(t, g) {
    const L = (t.size / 5) * g;
    const a = t.angle || 0;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    if (t.shape === 'circle') return [[t.x - L, t.y - L], [t.x + L, t.y + L]];
    if (t.shape === 'cube') return [[t.x, t.y], [t.x + L, t.y + L]];
    const half = t.shape === 'cone' ? L / 2 : (((t.width || 5) / 5) * g) / 2;
    const ex = t.x + ux * L;
    const ey = t.y + uy * L;
    if (t.shape === 'cone') return [[t.x, t.y], [ex - uy * half, ey + ux * half], [ex + uy * half, ey - ux * half]];
    return [[t.x - uy * half, t.y + ux * half], [t.x + uy * half, t.y - ux * half], [ex - uy * half, ey + ux * half], [ex + uy * half, ey - ux * half]];
  }

  function templateBBox(t, g) {
    const pts = templateCorners(t, g);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    });
    return [x0, y0, x1, y1];
  }

  // Squares at least half covered by the area (DMG grid rule)
  function templateCells(t, grid) {
    const g = grid.size;
    const ox = grid.ox || 0;
    const oy = grid.oy || 0;
    const [x0, y0, x1, y1] = templateBBox(t, g);
    const c0 = Math.floor((x0 - ox) / g) - 1;
    const c1 = Math.floor((x1 - ox) / g) + 1;
    const r0 = Math.floor((y0 - oy) / g) - 1;
    const r1 = Math.floor((y1 - oy) / g) + 1;
    const N = 4;
    const cells = [];
    if ((c1 - c0) * (r1 - r0) > 60000) return cells;
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        let n = 0;
        for (let i = 0; i < N; i++) {
          for (let j = 0; j < N; j++) {
            const px = ox + (c + (i + 0.5) / N) * g;
            const py = oy + (r + (j + 0.5) / N) * g;
            if (inTemplate(t, px, py, g)) n++;
          }
        }
        if (n >= (N * N) / 2) cells.push([c, r]);
      }
    }
    return cells;
  }

  function tokenCells(tok) {
    const s = Math.max(1, Math.round(tok.size || 1));
    const out = [];
    for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) out.push([(tok.c || 0) + i, (tok.r || 0) + j]);
    return out;
  }

  function cellsHit(cells, tok) {
    const set = new Set(cells.map(([c, r]) => c + ',' + r));
    return tokenCells(tok).some(([c, r]) => set.has(c + ',' + r));
  }

  function distanceFt(dc, dr, rule) {
    const a = Math.abs(dc);
    const b = Math.abs(dr);
    const mx = Math.max(a, b);
    const mn = Math.min(a, b);
    if (rule === '5-10') return 5 * (mx + Math.floor(mn / 2));
    return 5 * mx;
  }

  // Edge of a square token (side s px, centered at cx,cy) in direction angle a
  function edgePoint(cx, cy, s, a) {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const k = s / 2 / Math.max(Math.abs(ux), Math.abs(uy), 1e-6);
    return [cx + ux * k, cy + uy * k];
  }

  /* ---------------------------------------------------- fog of war */
  // Pixel center [cx, cy] of a token on the grid (tok.px/tok.py override it during a live drag)
  function tokenCenter(tok, grid) {
    const g = grid.size || 40;
    const s = Math.max(0.5, Number(tok.size) || 1);
    const cx = typeof tok.px === 'number' ? tok.px : (grid.ox || 0) + ((tok.c || 0) + s / 2) * g;
    const cy = typeof tok.py === 'number' ? tok.py : (grid.oy || 0) + ((tok.r || 0) + s / 2) * g;
    return [cx, cy];
  }
  // A token's vision in feet (default 60) as a pixel radius from its center
  function visionRadiusPx(tok, grid, defaultFt) {
    const g = grid.size || 40;
    const ft = Math.max(0, Number(tok.vision != null ? tok.vision : defaultFt != null ? defaultFt : 60));
    return (ft / 5) * g + (Math.max(1, Math.round(tok.size || 1)) * g) / 2;
  }
  // Ray (ox,oy) + t*(dx,dy) against wall {x1,y1,x2,y2} or [x1,y1,x2,y2]: {x,y,t} or null
  function raySegmentHit(ox, oy, dx, dy, maxDist, seg) {
    const x1 = Array.isArray(seg) ? seg[0] : seg.x1;
    const y1 = Array.isArray(seg) ? seg[1] : seg.y1;
    const sx = (Array.isArray(seg) ? seg[2] : seg.x2) - x1;
    const sy = (Array.isArray(seg) ? seg[3] : seg.y2) - y1;
    const denom = sx * dy - sy * dx;
    if (Math.abs(denom) < 1e-8) return null;
    const u = (dx * (y1 - oy) + dy * (ox - x1)) / denom;
    if (u < -1e-6 || u > 1 + 1e-6) return null;
    const t = Math.abs(dx) > Math.abs(dy) ? (x1 + sx * u - ox) / dx : (y1 + sy * u - oy) / dy;
    if (t < 0 || t > maxDist) return null;
    return { x: ox + dx * t, y: oy + dy * t, t };
  }
  // Walls that can block sight within radiusPx of (ox,oy); farther walls can't change anything
  function wallsNear(ox, oy, radiusPx, walls) {
    if (!Array.isArray(walls) || !walls.length) return [];
    return walls.filter((sg) => {
      const x1 = Array.isArray(sg) ? sg[0] : sg.x1;
      const y1 = Array.isArray(sg) ? sg[1] : sg.y1;
      const x2 = Array.isArray(sg) ? sg[2] : sg.x2;
      const y2 = Array.isArray(sg) ? sg[3] : sg.y2;
      const L = (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((ox - x1) * (x2 - x1) + (oy - y1) * (y2 - y1)) / L));
      return Math.hypot(ox - (x1 + t * (x2 - x1)), oy - (y1 + t * (y2 - y1))) <= radiusPx;
    });
  }
  // Line-of-sight polygon [[x,y], ...] around (ox,oy), clipped by walls
  function visibilityPolygon(ox, oy, radiusPx, walls, perimeterSteps) {
    const steps = perimeterSteps || 72;
    const segs = Array.isArray(walls) ? walls : [];
    const angles = [];
    for (let i = 0; i < steps; i++) angles.push((i / steps) * Math.PI * 2 - Math.PI);
    // extra rays just either side of wall ends, to see cleanly around corners
    const r2 = radiusPx * radiusPx;
    segs.forEach((sg) => {
      const pts = Array.isArray(sg) ? [[sg[0], sg[1]], [sg[2], sg[3]]] : [[sg.x1, sg.y1], [sg.x2, sg.y2]];
      pts.forEach(([px, py]) => {
        const dx = px - ox;
        const dy = py - oy;
        if (dx * dx + dy * dy <= r2 * 2.25) {
          const a = Math.atan2(dy, dx);
          angles.push(a - 0.00015, a, a + 0.00015);
        }
      });
    });
    angles.sort((a, b) => a - b);
    const poly = [];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      if (i > 0 && a - angles[i - 1] < 1e-5) continue;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let bestT = radiusPx;
      let bx = ox + dx * radiusPx;
      let by = oy + dy * radiusPx;
      for (const sg of segs) {
        const hit = raySegmentHit(ox, oy, dx, dy, bestT, sg);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bx = hit.x;
          by = hit.y;
        }
      }
      poly.push([bx, by]);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    poly.forEach(([x, y]) => {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    });
    poly.bbox = [x0, y0, x1, y1];
    return poly;
  }
  // Point in polygon (even-odd rule)
  function inPolygon(poly, px, py) {
    if (poly.bbox) {
      const b = poly.bbox;
      if (px < b[0] || px > b[2] || py < b[1] || py > b[3]) return false;
    }
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
    }
    return inside;
  }
  // Grid cells [c, r] that player tokens can see: within vision (grid distance, '5' or '5-10') and not behind walls
  function visibleCells(tokens, grid, walls, opts) {
    const list = Array.isArray(tokens) ? tokens : tokens ? [tokens] : [];
    const g = grid.size || 40;
    const ox = grid.ox || 0;
    const oy = grid.oy || 0;
    const rule = (opts && opts.rule) || '5';
    const defaultFt = opts && opts.defaultVisionFt != null ? opts.defaultVisionFt : 60;
    const seen = new Set();
    const out = [];
    list.forEach((tok) => {
      if (!tok) return;
      const ft = Math.max(0, Number(tok.vision != null ? tok.vision : defaultFt));
      const [cx, cy] = tokenCenter(tok, grid);
      const rad = visionRadiusPx(tok, grid, defaultFt);
      const near = wallsNear(cx, cy, rad, walls);
      const poly = near.length ? visibilityPolygon(cx, cy, rad, near) : null;
      const tCells = tokenCells(tok); // once per token, not once per cell
      const maxCells = Math.ceil(ft / 5) + Math.max(1, Math.round(tok.size || 1));
      const baseC = Math.floor((cx - ox) / g);
      const baseR = Math.floor((cy - oy) / g);
      // one row of square centers at a time: where the sight polygon's edges cross that row, sorted,
      // so each square is a binary search instead of a walk around the whole polygon (same even-odd test as inPolygon)
      const rowCross = new Map();
      const crossings = (py) => {
        let xs = rowCross.get(py);
        if (xs) return xs;
        xs = [];
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const xi = poly[i][0];
          const yi = poly[i][1];
          const xj = poly[j][0];
          const yj = poly[j][1];
          if ((yi > py) !== (yj > py)) xs.push(((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
        }
        xs.sort((a, b) => a - b);
        rowCross.set(py, xs);
        return xs;
      };
      const inPoly = (px, py) => {
        const b = poly.bbox;
        if (b && (px < b[0] || px > b[2] || py < b[1] || py > b[3])) return false;
        const xs = crossings(py);
        // how many crossings lie to the right of px (px < x): odd means inside
        let lo = 0;
        let hi = xs.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (xs[mid] <= px) lo = mid + 1;
          else hi = mid;
        }
        return (xs.length - lo) % 2 === 1;
      };
      for (let dc = -maxCells; dc <= maxCells; dc++) {
        for (let dr = -maxCells; dr <= maxCells; dr++) {
          const c = baseC + dc;
          const r = baseR + dr;
          const key = c + ',' + r;
          if (seen.has(key)) continue;
          let best = Infinity;
          for (let k = 0; k < tCells.length && best > ft; k++) best = Math.min(best, distanceFt(c - tCells[k][0], r - tCells[k][1], rule));
          if (best > ft) continue;
          if (poly && !inPoly(ox + (c + 0.5) * g, oy + (r + 0.5) * g)) continue;
          seen.add(key);
          out.push([c, r]);
        }
      }
    });
    return out;
  }
  // Persistent fog: { enabled, explored, visible, ManualReveal, ManualHide, polygons, history }
  const FOG_HISTORY_MAX = 400;
  function createFogState(initial) {
    return Object.assign({ enabled: true, explored: {}, visible: {}, ManualReveal: {}, ManualHide: {}, polygons: [], history: [] }, initial || {});
  }
  function stepFog(state, playerTokens, grid, walls, opts) {
    const st = state || createFogState();
    const list = (Array.isArray(playerTokens) ? playerTokens : playerTokens ? [playerTokens] : []).filter(Boolean);
    const defaultFt = opts && opts.defaultVisionFt != null ? opts.defaultVisionFt : 60;
    st.visible = {};
    st.polygons = [];
    list.forEach((tok) => {
      const [cx, cy] = tokenCenter(tok, grid);
      const r = visionRadiusPx(tok, grid, defaultFt);
      const poly = visibilityPolygon(cx, cy, r, wallsNear(cx, cy, r, walls));
      st.polygons.push({ id: tok.id || null, cx, cy, r, poly });
      // breadcrumb when this token (not just any token) has moved 4px or its vision changed
      let prev = null;
      for (let i = st.history.length - 1; i >= 0; i--) {
        if (st.history[i].id === (tok.id || null)) {
          prev = st.history[i];
          break;
        }
      }
      if (!prev || Math.hypot(prev.cx - cx, prev.cy - cy) > 4 || prev.r !== r) st.history.push({ id: tok.id || null, cx, cy, r, poly });
    });
    if (st.history.length > FOG_HISTORY_MAX) st.history.splice(0, st.history.length - FOG_HISTORY_MAX); // keep it bounded
    visibleCells(list, grid, walls, opts).forEach(([c, r]) => {
      const k = c + ',' + r;
      if (!st.ManualHide[k]) {
        st.visible[k] = true;
        st.explored[k] = true;
      }
    });
    Object.keys(st.ManualReveal).forEach((k) => {
      st.visible[k] = true;
      st.explored[k] = true;
    });
    return st;
  }
  // Whether a monster/NPC token is in sight of any player (always true when fog is off)
  function tokenVisibleToPlayers(tok, fogState) {
    if (!fogState || !fogState.enabled) return true;
    if (tok.player || tok.ally || tok.alwaysVisible) return true;
    return tokenCells(tok).some(([c, r]) => !!fogState.visible[c + ',' + r]);
  }

  /* ------------------------------ finished numbers for heroes that use private homebrew */
  // A hero can use entries only their owner sees (official book content, vis "me"). Everyone else gets the
  // finished numbers from the hero (ch.snap, a JSON string): names and numbers, never the entries' text.
  const SNAP_KEYS = ['level', 'pb', 'scores', 'mods', 'saves', 'skills', 'passive', 'init', 'speed', 'hpMax', 'ac', 'acNote', 'cast', 'attacks', 'breath', 'features',
    'traits', 'resources', 'classSpecific', 'hitDice', 'hd', 'joat', 'halfOn', 'critMin', 'toggles', 'granted', 'styles', 'extraAttacks', 'abilities', 'grantedCost',
    'disciple', 'supremeHealing', 'songOfRest'];
  // the parts of a hero the numbers are worked out from (not hit points, used slots, notes and the like)
  const BUILD_KEYS = ['cls', 'subclass', 'level', 'race', 'subrace', 'background', 'base', 'asi', 'raceChoice', 'raceSkills', 'bgSkills', 'skills', 'expertise', 'armor', 'shield',
    'weapons', 'feats', 'styles', 'picks', 'hpMode', 'hpManual', 'ancestry', 'acBonus', 'speedBonus', 'customRes', 'fx'];
  function stableJson(v) {
    if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hashText(s) {
    let a = 0x811c9dc5;
    let b = 5381;
    for (let i = 0; i < s.length; i++) {
      a = Math.imul(a ^ s.charCodeAt(i), 16777619) >>> 0;
      b = (Math.imul(b, 33) + s.charCodeAt(i)) >>> 0;
    }
    return a.toString(36) + b.toString(36);
  }
  function buildKey(ch) {
    const o = {};
    BUILD_KEYS.forEach((k) => (o[k] = ch[k]));
    o.worn = (Array.isArray(ch.inv) ? ch.inv : []).filter((it) => it && it.hb && it.eq).map((it) => [it.hb, !!it.at]);
    return hashText(stableJson(o));
  }
  function snapDerived(d, featureName) {
    const o = {};
    SNAP_KEYS.forEach((k) => {
      if (d[k] !== undefined) o[k] = d[k];
    });
    o.features = d.features.map((f) => Object.assign({}, f, { n: featureName ? featureName(f.id) : '' }));
    // an ability from homebrew keeps its name, cost and roll; its wording stays with the owner
    o.abilities = d.abilities.map((a) => Object.assign({}, a, { desc: a.featId || a.src === 'class' ? a.desc : '', note: a.featId || a.src === 'class' ? a.note : '' }));
    o.granted = d.granted.map((g) => Object.assign({}, g, { note: '' }));
    o.grantedCost = d.grantedCost.map((g) => Object.assign({}, g, { note: '' }));
    o.cls = { n: d.cls.n };
    o.sub = d.sub ? { n: d.sub.n } : null;
    o.feats = d.feats.map((f) => ({ id: f.id, kind: f.kind || 'feat', name: txt(f.name, 60), effects: [] }));
    return o;
  }
  // lay a hero's saved numbers over what this device works out itself; anything of the wrong shape is ignored
  function applySnap(live, snap) {
    const d = Object.assign({}, live);
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const nullable = { cast: 1, breath: 1, sub: 1, songOfRest: 1 };
    SNAP_KEYS.concat(['cls', 'sub', 'feats']).forEach((k) => {
      const v = snap[k];
      if (v === undefined) return;
      if (nullable[k]) {
        if (v === null || (k === 'songOfRest' ? typeof v === 'string' : isObj(v))) d[k] = v;
      } else if (Array.isArray(live[k])) {
        if (Array.isArray(v)) d[k] = v.filter((x) => x != null);
      } else if (isObj(live[k])) {
        if (isObj(v)) d[k] = Object.assign({}, k === 'cls' ? null : live[k], v);
      } else if (live[k] == null || typeof v === typeof live[k]) d[k] = v;
    });
    if (d.cast && !Array.isArray(d.cast.slots)) d.cast = live.cast;
    d.choices = [];
    return d;
  }

  /* ------------------------------------------- book import (any AI chat) */
  // People take a book to any AI chat with BOOK_PROMPT, then paste or open the answer here.
  // parseBookAnswer finds the entries in that answer (whole JSON, several code blocks, or an
  // answer cut off part way); bookEntry turns one into a homebrew draft for the review screen.
  const BOOK_KIND = {
    feat: 'feat', feats: 'feat', item: 'item', items: 'item', magicitem: 'item', magicitems: 'item', wondrousitem: 'item',
    spell: 'spell', spells: 'spell', cantrip: 'spell', cantrips: 'spell', monster: 'monster', monsters: 'monster', creature: 'monster',
    creatures: 'monster', statblock: 'monster', npc: 'monster', npcs: 'monster', subclass: 'subclass', subclasses: 'subclass',
    archetype: 'subclass', class: 'class', classes: 'class',
  };
  const bookKindOf = (k) => BOOK_KIND[String(k || '').toLowerCase().replace(/[^a-z]/g, '')] || null;
  function bookPrompt(opts) {
    const o = opts || {};
    const book = String(o.book || '').replace(/["\\\n\r]/g, ' ').trim().slice(0, 80) || 'the book I give you';
    const origin = o.origin === 'official' ? 'official' : 'homebrew';
    return [
      `Tavern Table book file format. To make the file with an AI chat, give it the book and these instructions. To write it yourself, follow the same shape.`,
      '',
      `Task: read ${book === 'the book I give you' ? book : '"' + book + '"'}, find every feat, magic item, spell, monster (or NPC stat block), subclass and class in it, and write them out as JSON in exactly the shape below.`,
      '',
      'Rules:',
      '- Only include what is really in the book. Never invent an entry or a number. If the book doesn\'t give a value, leave that field out.',
      '- Copy game numbers exactly: levels, dice, damage, AC, hit points, ranges, save DCs, challenge ratings.',
      '- For "desc", write a short summary of what it does in your own words (at most about 120 words). Don\'t copy the book\'s text.',
      '- Skip races, backgrounds, ordinary equipment, adventures and rules text. The app doesn\'t take them yet.',
      '- Answer with one JSON code block and nothing else. If you run out of room, stop after a complete entry, and when I say "continue", send the next entries as a new JSON block in the same shape.',
      '',
      'The JSON:',
      `{"type":"tavern-table-book","v":1,"book":"${book === 'the book I give you' ? 'BOOK TITLE' : book}","origin":"${origin}","items":[ ...entries... ]}`,
      '',
      'Each entry has "kind" and "name" plus the fields for its kind:',
      '- feat: {"kind":"feat","name":"","desc":"","effects":[]}',
      '- item (magic item): {"kind":"item","name":"","desc":"","rarity":"common|uncommon|rare|very rare|legendary|artifact","attune":true|false,"weapon":"longsword (only if it is a weapon)","effects":[]}',
      '- spell: {"kind":"spell","name":"","desc":"","lvl":0-9 (0 = cantrip),"school":"Evocation","cls":["wizard","sorcerer"],"time":"1 action","range":"60 feet","comp":"V, S, M","dur":"Instantaneous","conc":false,"ritual":false,"atk":"melee|ranged (only for a spell attack)","save":"str|dex|con|int|wis|cha","saveOn":"half|none","dmg":"8d6","dmgType":"fire","dmgUp":"1d6 (extra per slot level above)","heal":"1d8+MOD","healUp":"1d8","area":"circle|cone|cube|line","areaSize":20,"higher":"short note on casting at higher levels"}',
      '- monster: {"kind":"monster","name":"","desc":"","size":"Tiny|Small|Medium|Large|Huge|Gargantuan","type":"undead","align":"chaotic evil","ac":15,"acn":"natural armor","hp":45,"hd":"6d10+12","speed":"30 ft., fly 60 ft.","abil":[STR,DEX,CON,INT,WIS,CHA],"cr":"1/2","saves":{"dex":5},"senses":"darkvision 60 ft., passive Perception 12","lang":"Common","vul":"","res":"","imm":"","cimm":"","traits":[{"n":"","d":""}],"actions":[{"n":"Bite","d":"","hit":5,"dmg":"2d6+3","dmgType":"piercing","save":"dex","dc":13,"saveOn":"half","area":"cone","areaSize":15}],"legend":[{"n":"","d":""}],"react":[{"n":"","d":""}]}',
      '- subclass: {"kind":"subclass","name":"","desc":"","cls":"fighter (the class it belongs to)","features":[{"lvl":3,"name":"","desc":"","act":"action|bonus|reaction|other"}]}',
      '- class: {"kind":"class","name":"","desc":"","hd":10,"saves":["str","con"],"armor":["Light","Medium","Heavy","Shield"],"weapons":"simple|martial|none","skillsChoose":2,"skills":["athletics","perception"],"cast":"none|full|half|third|pact","castAb":"int","cantrips":0,"subLevel":3,"subName":"Path","subLevels":"3, 7, 10, 15, 18","features":[{"lvl":1,"name":"","desc":""}]}',
      '',
      'Optional "effects" (only when the book clearly says so), for feats, magic items and features:',
      '{"t":"ability","ab":"str","n":1}  {"t":"ac","n":1}  {"t":"speed","n":10}  {"t":"init","n":5}  {"t":"save","ab":"all","n":1}  {"t":"saveProf","ab":"wis"}  {"t":"skillProf","sk":"perception"}  {"t":"resource","name":"Uses","max":"pb|1|2|3|str|dex|con|int|wis|cha","reset":"short|long|dawn"}  {"t":"extraAttack","n":1}  {"t":"armorProf","cat":"Medium"}  {"t":"attack","when":"always","filter":"melee","hit":1,"dmg":"1"}',
    ].join('\n');
  }
  // every balanced {...} in some text, outermost first; used when the answer isn't valid JSON as a whole
  function jsonObjects(text) {
    const out = [];
    const stack = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') stack.push(i);
      else if (ch === '}' && stack.length) {
        const s = stack.pop();
        out.push([s, i + 1]);
      }
    }
    return out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  }
  // strict JSON first, so text inside strings is never touched; only then forgive trailing commas
  const looseJson = (s) => {
    const t = String(s).replace(/^\uFEFF/, '');
    try {
      return JSON.parse(t);
    } catch (e) {
      return JSON.parse(t.replace(/,\s*([}\]])/g, '$1'));
    }
  };
  function parseBookAnswer(text) {
    const src = String(text || '').slice(0, 5000000);
    const res = { entries: [], book: '', origin: '', cut: false, blocks: 0 };
    const meta = (o) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return;
      if (!res.book && typeof o.book === 'string') res.book = o.book.slice(0, 80);
      if (!res.origin && (o.origin === 'official' || o.origin === 'homebrew')) res.origin = o.origin;
    };
    const take = (x, hint) => {
      if (Array.isArray(x)) return x.forEach((y) => take(y, hint));
      if (!x || typeof x !== 'object') return;
      meta(x);
      if (Array.isArray(x.items)) return take(x.items, hint);
      if ((typeof x.name === 'string' || typeof x.n === 'string') && (x.kind || x.type || hint)) {
        const k = x.kind || (x.type && bookKindOf(x.type) ? x.type : '') || hint;
        return res.entries.push(Object.assign({}, x, { kind: k }));
      }
      // grouped by kind: {"spells":[...], "monsters":[...]}
      Object.keys(x).forEach((key) => {
        if (Array.isArray(x[key]) && bookKindOf(key)) take(x[key], bookKindOf(key));
      });
    };
    const fences = [...src.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)(?:```|$)/g)].map((m) => m[1]).filter((s) => /[{[]/.test(s));
    const parts = fences.length ? fences : [src];
    // a file nested thousands of levels deep is not a book: stop instead of running out of stack
    const safeTake = (x, hint) => {
      try {
        take(x, hint);
        return true;
      } catch (e) {
        if (e instanceof RangeError) return false;
        throw e;
      }
    };
    for (const part of parts) {
      res.blocks++;
      const s = part.trim();
      const start = Math.max(0, Math.min(...['{', '['].map((c) => (s.indexOf(c) < 0 ? Infinity : s.indexOf(c)))));
      const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
      // the whole block, then the block without any chat before or after it
      let whole = null;
      for (const piece of [s.slice(start), end > start ? s.slice(start, end + 1) : null]) {
        if (piece === null || whole) continue;
        try {
          whole = { v: looseJson(piece) };
        } catch (e) { /* not whole: an answer cut off, or text around it */ }
      }
      if (whole) {
        safeTake(whole.v);
        continue;
      }
      if (s.length > 2000000) continue; // too big to search piece by piece
      // salvage every complete entry; anything inside an entry already taken is skipped
      const m = s.match(/"origin"\s*:\s*"(official|homebrew)"/);
      if (m && !res.origin) res.origin = m[1];
      const b = s.match(/"book"\s*:\s*"([^"\\]{1,80})"/);
      if (b && !res.book) res.book = b[1];
      let until = -1;
      let found = 0;
      for (const [a, z] of jsonObjects(s)) {
        if (a < until) continue;
        let o;
        try {
          o = looseJson(s.slice(a, z));
        } catch (e) {
          continue;
        }
        const named = o && typeof o === 'object' && (typeof o.name === 'string' || typeof o.n === 'string');
        // an entry without "kind" inside a list like "spells": [...] takes its kind from that list's name
        let hint = '';
        if (named && !o.kind && !(o.type && bookKindOf(o.type))) {
          const keys = [...s.slice(Math.max(0, a - 20000), a).matchAll(/"([A-Za-z ]{1,30})"\s*:\s*\[/g)];
          hint = keys.length ? bookKindOf(keys[keys.length - 1][1]) || '' : '';
        }
        if (o && typeof o === 'object' && (Array.isArray(o.items) || (named && (o.kind || (o.type && bookKindOf(o.type)) || hint)))) {
          safeTake(o, hint || undefined);
          until = z;
          found++;
        }
      }
      // cut off only when an entry starts after the last one that was read whole
      const rest = until < 0 ? s : s.slice(until);
      if (/"(kind|name)"\s*:/.test(rest)) res.cut = true;
    }
    return res;
  }
  // one entry from an AI answer -> { kind, doc, notes } where doc has only the fields the app knows
  // (the caller lays it over the editor's defaults), or { kind: null, skip } for things it can't take.
  const abOf = (v) => {
    const s = String(v || '').toLowerCase().trim();
    return ABILS.find((a) => s === a || s === ABIL_NAME[a].toLowerCase() || s.slice(0, 3) === a) || '';
  };
  const boolOf = (v) => v === true || /^(yes|true|y|1)$/i.test(String(v == null ? '' : v).trim());
  const numStr = (v, lo, hi) => {
    // the first number only: "12 (15 with mage armor)" is 12, "40 (9d8)" is 40, "15-foot" is 15
    const m = /[+-]?\d+(\.\d+)?/.exec(String(v == null ? '' : v));
    const n = m ? Number(m[0]) : NaN;
    return Number.isFinite(n) ? String(clamp(Math.round(n), lo, hi)) : '';
  };
  const SAFE_FX = { ability: ['ab', 'n'], ac: ['n'], speed: ['n'], init: ['n'], hpPerLevel: ['n'], passive: ['n'], save: ['ab', 'n'], saveProf: ['ab'], skillProf: ['sk'], resource: ['name', 'max', 'reset'], extraAttack: ['n'], armorProf: ['cat'], attack: ['when', 'filter', 'hit', 'dmg', 'dmgType'], crit: ['min'] };
  function bookEffects(list, R, notes) {
    const out = [];
    (Array.isArray(list) ? list : []).slice(0, 20).forEach((raw) => {
      const t = raw && (raw.t || raw.type);
      if (!SAFE_FX[t]) {
        if (raw) notes.push(`Left out an effect the app can't read (${String(t || 'no type').slice(0, 20)}).`);
        return;
      }
      const e = { t };
      for (const k of SAFE_FX[t]) {
        const v = raw[k];
        if (v == null || v === '') continue;
        if (k === 'n' || k === 'hit') e[k] = clamp(Math.round(Number(v) || 0), -20, 60);
        else if (k === 'ab') e[k] = String(v).toLowerCase() === 'all' && t === 'save' ? 'all' : abOf(v) || 'str';
        else if (k === 'sk') e[k] = R && R.skills[String(v).toLowerCase().replace(/\s+/g, '-')] ? String(v).toLowerCase().replace(/\s+/g, '-') : '';
        else if (k === 'max') e[k] = ['pb', '1', '2', '3', '4', '5'].includes(String(v)) ? String(v) : abOf(v) || 'pb';
        else if (k === 'reset') e[k] = RESETS.includes(v) ? v : 'long';
        else if (k === 'cat') e[k] = ['Light', 'Medium', 'Heavy', 'Shield'].find((c) => c.toLowerCase() === String(v).toLowerCase().replace(/ armor$/, '').replace(/s$/, '')) || 'Light';
        else if (k === 'when') e[k] = v === 'toggle' ? 'toggle' : 'always';
        else if (k === 'filter') e[k] = ATTACK_FILTERS.includes(v) ? v : 'any';
        else if (k === 'dmgType') e[k] = DAMAGE_TYPES.includes(String(v).toLowerCase()) ? String(v).toLowerCase() : '';
        else if (k === 'min') e[k] = String(v) === '18' ? '18' : '19';
        else e[k] = String(v).slice(0, 40);
      }
      if (t === 'skillProf' && !e.sk) return notes.push('Left out a skill proficiency the app doesn\'t know.');
      out.push(e);
    });
    return out;
  }
  // a class (SRD or homebrew) by its id or name
  function classIdOf(v, R, extra) {
    const s = String(v || '').toLowerCase().trim();
    if (!s || !R) return '';
    if (Object.prototype.hasOwnProperty.call(R.classes, s)) return s;
    for (const k in R.classes) if (String(R.classes[k].n).toLowerCase() === s) return k;
    return extra && Object.prototype.hasOwnProperty.call(extra, s) && typeof extra[s] === 'string' ? extra[s] : '';
  }
  function bookEntry(raw, R, ctx) {
    const c = ctx || {};
    const notes = [];
    const kind = bookKindOf(raw && raw.kind);
    if (!kind) return { kind: null, skip: String((raw && raw.kind) || 'unknown').slice(0, 30) };
    const name = txt(raw.name || raw.n, 60).trim();
    if (!name) return { kind: null, skip: 'no name' };
    const desc = txt(raw.desc || raw.description || raw.d, kind === 'spell' ? 6000 : 3000);
    const origin = raw.origin === 'official' || raw.origin === 'homebrew' ? raw.origin : c.origin === 'official' ? 'official' : 'homebrew';
    const doc = { kind, name, desc, origin, src: txt(raw.book || raw.src || c.book, 80) };
    const str = (k, n) => {
      if (raw[k] != null && raw[k] !== '') doc[k] = txt(raw[k], n || 60);
    };
    const dice = (k, label) => {
      const v = String(raw[k] == null ? '' : raw[k]).replace(/\s+/g, '');
      if (!v) return;
      if (parseDice(v.replace(/MOD/gi, '0'))) doc[k] = v.replace(/mod/g, 'MOD');
      else notes.push(`${label} “${txt(raw[k], 20)}” isn't dice the app can roll, so it was left out.`);
    };
    if (kind === 'feat' || kind === 'item') doc.effects = bookEffects(raw.effects, R, notes);
    if (kind === 'item') {
      const r = String(raw.rarity || '').toLowerCase().trim();
      doc.rarity = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].includes(r) ? r : 'uncommon';
      if (r && doc.rarity !== r) notes.push(`Rarity “${txt(raw.rarity, 20)}” isn't one the app knows; set to uncommon.`);
      doc.attune = boolOf(raw.attune);
      const w = String(raw.weapon || '').toLowerCase().trim().replace(/\s+/g, '-');
      if (w && R) {
        const wid = Object.prototype.hasOwnProperty.call(R.weapons, w) ? w : Object.keys(R.weapons).find((k) => String(R.weapons[k].n).toLowerCase() === String(raw.weapon).toLowerCase().trim());
        if (wid) doc.weapon = wid;
        else notes.push(`Weapon “${txt(raw.weapon, 30)}” isn't in the app's weapon list, so it's treated as not a weapon.`);
      }
    }
    if (kind === 'spell') {
      const lv = String(raw.lvl == null ? raw.level == null ? '' : raw.level : raw.lvl).toLowerCase();
      const n = /cantrip/.test(lv) ? 0 : parseInt(lv, 10);
      if (Number.isFinite(n) && n >= 0 && n <= 9) doc.lvl = String(n);
      else notes.push('The spell level was missing; set to 1st. Check it.');
      const sc = SCHOOLS.find((x) => x.toLowerCase() === String(raw.school || '').toLowerCase().trim());
      if (sc) doc.school = sc;
      else if (raw.school) notes.push(`School “${txt(raw.school, 20)}” isn't one of the eight; set to Evocation.`);
      const cls = (Array.isArray(raw.cls) ? raw.cls : Array.isArray(raw.classes) ? raw.classes : String(raw.cls || raw.classes || '').split(/[,;/]/)).map((x) => classIdOf(x, R, c.classIds)).filter(Boolean);
      doc.cls = cls.filter((x, i) => cls.indexOf(x) === i);
      ['time', 'range', 'comp', 'dur'].forEach((k) => str(k));
      doc.conc = boolOf(raw.conc || raw.concentration);
      doc.ritual = boolOf(raw.ritual);
      if (raw.atk === 'melee' || raw.atk === 'ranged') doc.atk = raw.atk;
      if (raw.save) doc.save = abOf(raw.save);
      if (raw.saveOn === 'none') doc.saveOn = 'none';
      dice('dmg', 'Damage');
      dice('dmgUp', 'Extra damage');
      dice('heal', 'Healing');
      dice('healUp', 'Extra healing');
      if (raw.dmgType) {
        const t = String(raw.dmgType).toLowerCase().trim();
        if (DAMAGE_TYPES.includes(t)) doc.dmgType = t;
        else notes.push(`Damage type “${txt(raw.dmgType, 20)}” isn't one the app knows.`);
      }
      const area = { sphere: 'circle', radius: 'circle', circle: 'circle', emanation: 'circle', cylinder: 'circle', cone: 'cone', cube: 'cube', square: 'cube', line: 'line' }[String(raw.area || '').toLowerCase().trim()];
      if (area) {
        doc.area = area;
        if (numStr(raw.areaSize, 5, 400)) doc.areaSize = numStr(raw.areaSize, 5, 400);
      }
      str('higher', 2000);
      if (doc.cls.length === 0) notes.push('No class spell list was given, so no class can pick it in the hero builder until you tag one.');
    }
    if (kind === 'monster') {
      const size = SIZES.find((x) => x.toLowerCase() === String(raw.size || '').toLowerCase().trim());
      if (size) doc.size = size;
      ['type', 'align', 'acn', 'speed', 'senses', 'lang', 'vul', 'res', 'imm', 'cimm'].forEach((k) => str(k, k === 'speed' ? 80 : 160));
      if (numStr(raw.ac, 1, 40)) doc.ac = numStr(raw.ac, 1, 40);
      else notes.push('Armor class was missing; check it.');
      if (numStr(raw.hp, 1, 9999)) doc.hp = numStr(raw.hp, 1, 9999);
      else notes.push('Hit points were missing; check them.');
      const hd = String(raw.hd || '').replace(/\s+/g, '');
      if (hd && parseDice(hd)) doc.hd = hd;
      const ab = Array.isArray(raw.abil) ? raw.abil : raw.abil && typeof raw.abil === 'object' ? ABILS.map((a) => raw.abil[a]) : ABILS.map((a) => raw[a]);
      if (ab.filter((v) => numStr(v, 1, 30)).length === 6) doc.abil = ab.map((v) => numStr(v, 1, 30));
      else notes.push('Some ability scores were missing; they show as 10.');
      const cr = String(raw.cr == null ? '' : raw.cr).trim();
      const crN = cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr);
      if (cr && CR_LIST.includes(crN)) doc.cr = String(crN);
      else notes.push('Challenge rating was missing or unusual; set to 1. Check it.');
      const saves = {};
      if (raw.saves && typeof raw.saves === 'object') Object.keys(raw.saves).forEach((k) => {
        const a = abOf(k);
        if (a && Number.isFinite(Number(raw.saves[k]))) saves[a] = String(Math.round(Number(raw.saves[k])));
      });
      doc.saves = saves;
      const rows = (list, withRoll) => (Array.isArray(list) ? list : []).slice(0, 20).map((a) => {
        if (!a || !(a.n || a.name)) return null;
        const r = { n: txt(a.n || a.name, 60), d: txt(a.d || a.desc, 2000) };
        if (!withRoll) return r;
        Object.assign(r, { hit: '', dmg: '', dmgType: '', save: '', dc: '', saveOn: 'half', area: '', areaSize: '15' });
        if (a.hit !== '' && a.hit != null && Number.isFinite(Number(String(a.hit).replace('+', '')))) r.hit = String(Math.round(Number(String(a.hit).replace('+', ''))));
        const dm = String(a.dmg || '').replace(/\s+/g, '');
        if (dm && parseDice(dm)) r.dmg = dm;
        else if (dm) notes.push(`“${r.n}”: damage “${txt(a.dmg, 20)}” isn't one roll the app can make; it's in the text only.`);
        if (DAMAGE_TYPES.includes(String(a.dmgType || '').toLowerCase())) r.dmgType = String(a.dmgType).toLowerCase();
        if (abOf(a.save)) {
          r.save = abOf(a.save);
          r.dc = numStr(a.dc, 1, 40) || '10';
          r.saveOn = a.saveOn === 'none' ? 'none' : 'half';
        }
        const ar = { sphere: 'circle', radius: 'circle', circle: 'circle', cone: 'cone', cube: 'cube', square: 'cube', line: 'line' }[String(a.area || '').toLowerCase()];
        if (ar) {
          r.area = ar;
          r.areaSize = numStr(a.areaSize, 5, 400) || '15';
        }
        return r;
      }).filter(Boolean);
      doc.traits = rows(raw.traits);
      doc.actions = rows(raw.actions, true);
      doc.legend = rows(raw.legend || raw.legendary);
      doc.react = rows(raw.react || raw.reactions);
    }
    const features = () => (Array.isArray(raw.features) ? raw.features : []).slice(0, 40).map((ft) => {
      if (!ft || !(ft.name || ft.n)) return null;
      const lvl = numStr(ft.lvl == null ? ft.level : ft.lvl, 1, 20);
      if (!lvl) notes.push(`Feature “${txt(ft.name || ft.n, 40)}” had no level; set to 1.`);
      return {
        lvl: lvl || '1', name: txt(ft.name || ft.n, 60), desc: txt(ft.desc || ft.d, 3000), act: ['action', 'bonus', 'reaction', 'other'].includes(ft.act) ? ft.act : '',
        costRes: '', costN: '', roll: '', note: '', effects: bookEffects(ft.effects, R, notes),
      };
    }).filter(Boolean);
    if (kind === 'subclass') {
      const cid = classIdOf(raw.cls || raw.class, R, c.classIds);
      if (cid) doc.cls = cid;
      else {
        doc.cls = 'fighter';
        notes.push(`The class “${txt(raw.cls || raw.class || 'none given', 30)}” isn't in the app; set to Fighter. Change it before heroes pick this.`);
      }
      doc.features = features();
    }
    if (kind === 'class') {
      if (['6', '8', '10', '12'].includes(String(raw.hd).replace(/^d/i, ''))) doc.hd = String(raw.hd).replace(/^d/i, '');
      const sv = (Array.isArray(raw.saves) ? raw.saves : []).map(abOf).filter(Boolean).slice(0, 2);
      if (sv.length === 2) doc.saves = sv;
      if (Array.isArray(raw.armor)) doc.armor = raw.armor.map((a) => ['Light', 'Medium', 'Heavy', 'Shield'].find((x) => x.toLowerCase() === String(a).toLowerCase().replace(/ armor$/, '').replace(/s$/, ''))).filter(Boolean);
      if (['simple', 'martial', 'none'].includes(raw.weapons)) doc.weapons = raw.weapons;
      if (numStr(raw.skillsChoose, 0, 6)) doc.skillsChoose = numStr(raw.skillsChoose, 0, 6);
      if (Array.isArray(raw.skills) && R) doc.skills = raw.skills.map((s) => String(s).toLowerCase().trim().replace(/\s+/g, '-')).filter((s) => R.skills[s]);
      if (['none', 'full', 'half', 'third', 'pact'].includes(raw.cast)) doc.cast = raw.cast;
      if (abOf(raw.castAb)) doc.castAb = abOf(raw.castAb);
      if (numStr(raw.cantrips, 0, 10)) doc.cantrips = numStr(raw.cantrips, 0, 10);
      if (numStr(raw.subLevel, 1, 20)) doc.subLevel = numStr(raw.subLevel, 1, 20);
      str('subName', 40);
      if (raw.subLevels) doc.subLevels = (Array.isArray(raw.subLevels) ? raw.subLevels.join(', ') : txt(raw.subLevels, 60));
      if (doc.cast && doc.cast !== 'none') doc.spellList = 'own';
      doc.features = features();
    }
    return { kind, doc, notes };
  }

  return {
    ABILS, ABIL_NAME, ABIL_SHORT, SIZE_CELLS, STANDARD_ARRAY, POINT_COST, XP_THRESH, MINUS,
    clamp, abMod, fmtMod, exprMod, rollDie, trimNum, parseDice, termsToExpr, roll, d20Expr, critExpr, avgExpr, maxExpr, cleanExpr,
    proficiencyBonus, racialBonus, asiPoints, pointBuyCost, weaponProficient, racialSkills, backgroundSkills,
    expertiseSlots, derive, encounter, encounterMultiplier, crLabel, inTemplate, templateCorners, templateBBox,
    templateCells, tokenCells, cellsHit, distanceFt, edgePoint, CONE_HALF,
    EFFECT_TYPES, ATTACK_FILTERS, DAMAGE_TYPES, featEffects, describeEffect, cleanDmg,
    RESETS, RESET_LABEL, cleanRegain, restRecovery, STYLES, LIFE_SPELLS, SRD_USE, optionCount, expandOptions, SCHOOLS, SIZES, SHAPES, CR_LIST, CR_XP, scaleExpr, featureLevels, homebrewClass, spellFromHomebrew, monsterFromHomebrew, crValue,
    buildKey, hashText, stableJson, snapDerived, applySnap,
    bookPrompt, parseBookAnswer, bookEntry, bookKindOf,
    tokenCenter, visionRadiusPx, wallsNear, raySegmentHit, visibilityPolygon, inPolygon, visibleCells, createFogState, stepFog, tokenVisibleToPlayers,
    _setRng: (f) => { rng = f; },
  };
})();
if (typeof module !== 'undefined') module.exports = Core;
