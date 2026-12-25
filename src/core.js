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

  // how many points of ability bonuses a race and subrace give in all
  function raceTotal(c, R) {
    const race = R.races[c.race];
    const sub = c.subrace && R.subraces[c.subrace];
    const sum = (o) => Object.values(o || {}).reduce((n, v) => n + Math.max(0, v), 0);
    return race ? sum(race.bonus) + (race.choose || 0) + (sub && sub.race === c.race ? sum(sub.bonus) : 0) : 0;
  }
  function racialBonus(c, R) {
    const out = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    const race = R.races[c.race];
    // the player moved the race's bonuses to other abilities: the same total, at most 2 in one ability
    if (c.raceFree && race) {
      let left = raceTotal(c, R);
      ABILS.forEach((ab) => {
        const n = Math.min(left, int(c.raceAb && c.raceAb[ab], 0, 2));
        out[ab] = n;
        left -= n;
      });
      return out;
    }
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
  const EFFECT_TYPES = ['attack', 'ability', 'ac', 'speed', 'init', 'hpPerLevel', 'passive', 'save', 'saveProf', 'skillProf', 'resource', 'crit', 'spells', 'skillChoice', 'expertise', 'extraAttack', 'unarmored', 'armorProf', 'checkHalf', 'options',
    'abilityChoice', 'abilitySet', 'hp', 'speedType', 'sense', 'resist', 'adv', 'weaponProf', 'tool', 'toolChoice', 'lang', 'langChoice', 'spellDc', 'skill', 'carry', 'note'];
  const MOVES = ['fly', 'swim', 'climb', 'burrow'];
  const SENSES = ['darkvision', 'blindsight', 'tremorsense', 'truesight'];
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
  /* ------------------------------------------ numbers that grow with level */
  // "3:4, 7:5, 15:6" is 4 from level 3, 5 from level 7 and 6 from level 15; anything else is itself
  function atLevel(v, level) {
    const t = String(v == null ? '' : v).trim();
    if (!/^\d+\s*:/.test(t)) return t;
    let out = '';
    t.split(',').forEach((part) => {
      const m = /^\s*(\d+)\s*:\s*(.+?)\s*$/.exec(part);
      if (m && level >= Number(m[1])) out = m[2];
    });
    return out;
  }
  // a small sum: numbers, pb, level, half/ability modifiers (str…cha), cast, + - * / ( ), min(a, b), max(a, b)
  function calc(v, ctx) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const x = ctx || {};
    const src = atLevel(v, x.level || 1).toLowerCase().replace(/proficiency( bonus)?|prof\b/g, 'pb').replace(/\b(class )?levels?\b|\blvl\b/g, 'level').replace(/modifier|\bmod\b/g, '').replace(/×/g, '*').replace(/−/g, '-');
    const tk = src.match(/\d+(?:\.\d+)?|[a-z]+|[()+\-*/,]/g) || [];
    let i = 0;
    const word = (w) => {
      if (w === 'pb') return x.pb || 2;
      if (w === 'level') return x.level || 1;
      const ab = ABILS.find((a) => w === a || w === ABIL_NAME[a].toLowerCase());
      if (ab) return (x.mods && x.mods[ab]) || 0;
      if (w === 'cast') return x.cast || 0;
      return 0;
    };
    const atom = () => {
      const t = tk[i++];
      if (t === undefined) return 0;
      if (t === '-') return -atom();
      if (t === '+') return atom();
      if (t === '(') {
        const n = sum();
        if (tk[i] === ')') i++;
        return n;
      }
      if (/^\d/.test(t)) return Number(t);
      if ((t === 'min' || t === 'max') && tk[i] === '(') {
        i++;
        const list = [sum()];
        while (tk[i] === ',') {
          i++;
          list.push(sum());
        }
        if (tk[i] === ')') i++;
        return Math[t](...list);
      }
      return word(t);
    };
    const prod = () => {
      let n = atom();
      while (tk[i] === '*' || tk[i] === '/') n = tk[i++] === '*' ? n * atom() : n / (atom() || 1);
      return n;
    };
    function sum() {
      let n = prod();
      while (tk[i] === '+' || tk[i] === '-') n = tk[i++] === '+' ? n + prod() : n - prod();
      return n;
    }
    const n = Math.floor(sum() + 1e-9);
    return Number.isFinite(n) ? n : 0;
  }
  // a pool's die ("d8", or "3:d8, 10:d10" by level); '' when there's none
  const dieAt = (v, level) => {
    const m = /^1?(d(?:4|6|8|10|12|20|100))$/i.exec(atLevel(v, level));
    return m ? m[1].toLowerCase() : '';
  };
  // DIE in a roll is one die of the pool it spends: "DIE+STR" with d8s becomes "1d8+STR"; "2DIE" is two of them
  const withDie = (roll, die, level) => atLevel(roll, level).replace(/(\d*)\s*DIE\b/g, (m, n) => (die ? (n || '1') + die : ''));
  // flatten feats into checked effects, each with a stable key (featId_index)
  function featEffects(feats) {
    const out = [];
    (feats || []).forEach((f) => {
      if (!f || !Array.isArray(f.effects)) return;
      f.effects.slice(0, 20).forEach((e, i) => {
        if (!e || !EFFECT_TYPES.includes(e.t)) return;
        const x = Object.assign({}, e, { key: String(f.id) + '_' + i, feat: String(f.name || 'Feat').slice(0, 60), src: String(f.id) });
        if (f.cl) x.cl = f.cl;
        if (f.builtin) x.b = 1;
        out.push(x);
      });
    });
    return out;
  }
  const LIMIT = { ac: 10, speed: 60, init: 10, hpPerLevel: 5, passive: 10, save: 10, hp: 200, spellDc: 10, skill: 20 };
  // the fields of an effect that may be a sum or grow with level
  const GROWS = { n: 1, hit: 1, min: 1, count: 1 };
  function settle(e, ctx) {
    const o = Object.assign({}, e);
    for (const k in GROWS) if (typeof o[k] === 'string' && o[k].trim() !== '' && e.t !== 'options' && !/^\s*[+-]?\d+(\.\d+)?\s*$/.test(o[k]) && /[:a-z]/i.test(o[k])) o[k] = calc(o[k], ctx);
    if (typeof o.dmg === 'string' && /:|pb|level/i.test(o.dmg)) o.dmg = atLevel(o.dmg, ctx.level).replace(/\bPB\b/gi, String(ctx.pb)).replace(/\bLEVEL\b/gi, String(ctx.level));
    return o;
  }
  function sumOf(fx, t, pick) {
    let n = 0;
    fx.forEach((e) => {
      if (e.t === t && (!pick || pick(e))) n += int(e.n, -LIMIT[t], LIMIT[t]);
    });
    return n;
  }
  // "3:4, 7:5" in words: "4, then 5 from level 7"
  function growText(v) {
    const t = String(v == null ? '' : v).trim();
    if (!/^\d+\s*:/.test(t)) return txt(t, 60);
    return t.split(',').slice(0, 12).map((p) => /^\s*(\d+)\s*:\s*(.+?)\s*$/.exec(p)).filter(Boolean).map((m, i) => (i ? 'then ' + txt(m[2], 20) + ' from level ' + m[1] : txt(m[2], 20) + (Number(m[1]) > 1 ? ' at level ' + m[1] : ''))).join(', ');
  }
  // what an advantage is on: "save:dex", "skill:stealth", "check:str", "init", "death", "attack", "con-conc"
  function advText(on) {
    const [a, b] = String(on || '').split(':');
    if (a === 'save') return b && b !== 'all' ? (ABIL_NAME[b] || '') + ' saves' : 'saving throws';
    if (a === 'check') return b && b !== 'all' ? (ABIL_NAME[b] || '') + ' checks' : 'ability checks';
    if (a === 'skill') return titleWord(String(b || '').replace(/-/g, ' ')) + ' checks';
    return { init: 'initiative', death: 'death saves', attack: 'attack rolls', conc: 'saves to keep concentration' }[a] || txt(on, 60);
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
      case 'resource': {
        const m = String(e.max == null ? '' : e.max).trim();
        const many = m === 'pb' ? 'proficiency bonus' : ABILS.includes(m) ? ABIL_SHORT[m] + ' modifier (min 1)' : /^\d+$/.test(m) || !m ? String(int(m, 1, 999)) : growText(m);
        return txt(e.name || 'Uses', 60) + ': ' + many + (e.die ? ' (' + growText(e.die) + ')' : '') + (e.reset === 'none' ? ', no limit' : ', ' + (RESET_LABEL[e.reset] || RESET_LABEL.long)) + (cleanRegain(e.regain) ? ' (' + cleanRegain(e.regain) + ' back each time)' : '');
      }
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
      case 'options': return 'Choose ' + (/^\s*\d+\s*:/.test(String(e.n)) ? growText(e.n) : int(e.n, 1, 40) + (String(e.more || '').trim() ? ' (more at higher levels)' : '')) + ' from ' + plural((Array.isArray(e.options) ? e.options : []).length, 'option') + (e.label ? ': ' + txt(e.label, 60) : '');
      case 'abilityChoice': return sg(int(e.n || 1, 1, 4)) + ' to ' + (int(e.count || 1, 1, 6) === 1 ? 'one ability' : int(e.count, 1, 6) + ' abilities') + ' of your choice' + (Array.isArray(e.from) && e.from.length ? ' (' + e.from.filter((a) => ABILS.includes(a)).map((a) => ABIL_SHORT[a]).join(', ') + ')' : '');
      case 'abilitySet': return (ABIL_NAME[e.ab] || 'Ability') + ' becomes ' + int(e.n, 1, 30) + ' if it’s lower';
      case 'hp': return sg(int(e.n, -200, 200)) + ' maximum hit points';
      case 'speedType': return titleWord(e.k) + ' speed ' + (String(e.n || 'walk') === 'walk' ? 'equal to walking speed' : int(e.n, 0, 300) + ' ft');
      case 'sense': return titleWord(e.k) + ' ' + int(e.n, 0, 600) + ' ft';
      case 'resist': return (e.k === 'imm' ? 'Immune to ' : e.k === 'vul' ? 'Vulnerable to ' : e.k === 'cond' ? 'Can’t be ' : 'Resistant to ') + txt(e.ty, 80) + (e.k === 'cond' || !DAMAGE_TYPES.includes(e.ty) ? '' : ' damage') + (e.when ? ' ' + txt(e.when, 80) : '');
      case 'adv': return (e.k === 'dis' ? 'Disadvantage' : 'Advantage') + ' on ' + advText(e.on) + (e.when ? ' ' + txt(e.when, 120) : '');
      case 'weaponProf': return 'Training with ' + txt(e.w, 60).replace(/-/g, ' ') + (/^(simple|martial)$/.test(e.w) ? ' weapons' : '');
      case 'tool': return 'Proficient with ' + txt(e.name, 60);
      case 'toolChoice': return 'Choose ' + plural(int(e.n || 1, 1, 10), 'tool') + ' to be proficient with';
      case 'lang': return 'Speaks ' + txt(e.name, 60);
      case 'langChoice': return 'Choose ' + plural(int(e.n || 1, 1, 10), 'language');
      case 'spellDc': return 'Spell save DC ' + sg(int(e.n, -10, 10));
      case 'skill': return (e.sk === 'all' ? 'All ability checks' : titleWord(String(e.sk || '').replace(/-/g, ' '))) + ' ' + sg(int(e.n, -20, 20));
      case 'carry': return 'Carries ' + int(e.n || 2, 1, 10) + ' times as much';
      case 'note': return txt(e.text, 300);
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
      lines.push(`${r.n.replace(/\s*\(.*\)$/, '')}: ${back} back${how}, now ${r.max - spent + back} of ${r.max}`);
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
    (Array.isArray(features) ? features : []).slice(0, 60).forEach((ft, k) => {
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
      levels.push({ lvl: l, pb: proficiencyBonus(l), asi: [4, 8, 12, 16, 19].filter((x) => x <= l).length, feats: feats[String(l)] || [], slots: slotsAt(l), cantrips: castType === 'none' ? 0 : int(atLevel(f.cantrips, l), 0, 10), cs: {} });
    }
    return {
      n: txt(f.name, 60) || 'Homebrew class', hd: [6, 8, 10, 12].includes(Number(f.hd)) ? Number(f.hd) : 8, saves,
      skills: { choose: int(f.skillsChoose, 0, 6), from: (Array.isArray(f.skills) ? f.skills : []).filter((k) => R.skills[k]) },
      weapons, armor: (Array.isArray(f.armor) ? f.armor : []).filter((a) => ['Light', 'Medium', 'Heavy', 'Shield'].includes(a)),
      cast: castType === 'none' ? null : ABILS.includes(f.castAb) ? f.castAb : 'int', castType, pact: castType === 'pact',
      spellList: f.spellList && f.spellList !== 'own' ? String(f.spellList) : null, subStart: int(f.subLevel || 3, 1, 20), subFlavor: txt(f.subName, 40) || 'Subclass',
      levels, subs: [], hb: true, d: txt(f.desc, 12000), known: castType !== 'none' && f.known ? txt(f.known, 200) : '',
      tools: csv(f.tools), gear: txt(f.gear, 1000), table: cleanTable(f.table),
    };
  }
  const csv = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => txt(x, 60).trim()).filter(Boolean).slice(0, 30);
  const cleanTable = (t) => (Array.isArray(t) ? t : []).slice(0, 8).filter((x) => x && x.n && x.v).map((x) => ({ n: txt(x.n, 40), v: txt(x.v, 200) }));
  // a homebrew subclass's own spellcasting (for a class that has none)
  function subCasting(f) {
    const k = f && f.casting;
    if (!k || typeof k !== 'object' || !['third', 'half', 'full'].includes(k.type)) return null;
    return { type: k.type, ab: ABILS.includes(k.ab) ? k.ab : 'int', list: txt(k.list, 90) || 'wizard', cantrips: txt(k.cantrips, 80), known: txt(k.known, 200) };
  }
  // a homebrew race or subrace, and a homebrew background, in the shape of the SRD ones
  function raceFromHomebrew(f) {
    const bonus = {};
    ABILS.forEach((a) => {
      const n = int(f.bonus && f.bonus[a], -4, 4);
      if (n) bonus[a] = n;
    });
    const traits = (Array.isArray(f.features) ? f.features : []).slice(0, 60).map((x, k) => 'hb-' + f.id + '-' + k);
    const o = { n: txt(f.name, 60) || 'Homebrew race', bonus, traits, hb: true, d: txt(f.desc, 12000) };
    if (f.parent) o.race = String(f.parent);
    else Object.assign(o, { speed: int(f.speed == null || f.speed === '' ? 30 : f.speed, 0, 200), size: SIZES.includes(f.size) ? f.size : 'Medium', subs: [], langs: csv(f.langs) });
    return o;
  }
  function backgroundFromHomebrew(f, R) {
    const ft = (Array.isArray(f.features) && f.features[0]) || {};
    const lines = (v) => String(v || '').split('\n').map((x) => txt(x, 300).trim()).filter(Boolean).slice(0, 12);
    return {
      base: { n: txt(f.name, 60) || 'Homebrew background', skills: (Array.isArray(f.skills) ? f.skills : []).filter((k) => own(R.skills, k)).slice(0, 6), feature: { n: txt(ft.name, 60), d: txt(ft.desc, 8000) }, hb: true, d: txt(f.desc, 12000) },
      more: { langs: int(f.langs, 0, 10), tools: csv(f.tools), gear: [], start: [], gearText: txt(f.gear, 1000), gp: int(f.gp, 0, 10000), traits: lines(f.traits), ideals: lines(f.ideals), bonds: lines(f.bonds), flaws: lines(f.flaws) },
    };
  }
  function spellFromHomebrew(f) {
    const lvl = int(f.lvl, 0, 9);
    const sp = {
      i: 'hb-' + f.id, n: txt(f.name, 60) || 'Homebrew spell', lvl, school: SCHOOLS.includes(f.school) ? f.school : 'Evocation',
      time: txt(f.time, 60) || '1 action', range: txt(f.range, 60) || 'Self', comp: txt(f.comp, 300) || 'V, S', dur: txt(f.dur, 60) || 'Instantaneous',
      cls: (Array.isArray(f.cls) ? f.cls : []).map(String).slice(0, 30), conc: !!f.conc, ritual: !!f.ritual, desc: txt(f.desc, 12000), higher: txt(f.higher, 3000), hb: true,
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
    const rows = (list) => (Array.isArray(list) ? list : []).slice(0, 30).filter((a) => a && a.n).map((a) => {
      const r = { n: txt(a.n, 60), d: txt(a.d, 4000) };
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
      img: typeof f.img === 'string' && /^(data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+|pic:[a-z0-9-]{1,42}(\.[0-9a-f]{6})?)$/.test(f.img) && f.img.length < 120000 ? f.img : null,
    };
    if (Object.keys(saves).length) m.saves = saves;
    if (f.skills) m.skills = txt(f.skills, 200);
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
  // the level, spell or pact each one asks for
  const INVOKE_NEEDS = (() => {
    const o = {};
    const need = (min, req, list) => list.forEach((k) => (o[k] = Object.assign({}, min ? { min } : {}, req ? { req } : {})));
    need(0, 'the eldritch blast cantrip', ['agonizing-blast', 'eldritch-spear', 'repelling-blast']);
    need(0, 'Pact of the Tome', ['book-of-ancient-secrets']);
    need(0, 'Pact of the Chain', ['voice-of-the-chain-master']);
    need(5, '', ['mire-the-mind', 'one-with-shadows', 'sign-of-ill-omen']);
    need(5, 'Pact of the Blade', ['thirsting-blade']);
    need(7, '', ['bewitching-whispers', 'dreadful-word', 'sculptor-of-flesh']);
    need(9, '', ['ascendant-step', 'minions-of-chaos', 'otherworldly-leap', 'whispers-of-the-grave']);
    need(12, 'Pact of the Blade', ['lifedrinker']);
    need(15, 'Pact of the Chain', ['chains-of-carceri']);
    need(15, '', ['master-of-myriad-forms', 'visions-of-distant-realms', 'witch-sight']);
    return o;
  })();
  const DRAGONS = ['black---acid', 'blue---lightning', 'brass---fire', 'bronze---lightning', 'copper---acid', 'gold---fire', 'green---poison', 'red---fire', 'silver---cold', 'white---cold'];
  function srdOptionSources(c, level, cs, sub) {
    const out = [];
    const group = (id, label, n, more, opts) => out.push({ id, name: label, builtin: true, effects: [{ t: 'options', label, n, more, options: opts.map((o) => Object.assign({ srd: true }, o)) }] });
    if (c.cls === 'sorcerer' && level >= 3) group('b-metamagic', 'Metamagic', 2, '10:1, 17:1', Object.keys(META).map((k) => ({ id: 'metamagic-' + k + '-spell', act: 'other', costRes: 'sorcery', costN: META[k], note: META[k] ? 'When you cast a spell' : 'Costs sorcery points equal to the spell’s level' })));
    if (sub && sub.i === 'draconic') group('b-dragon', 'Dragon ancestor', 1, '', DRAGONS.map((k) => ({ id: 'dragon-ancestor-' + k + '-damage' })));
    if (c.cls === 'warlock' && cs.invocations_known) group('b-invocations', 'Eldritch Invocations', cs.invocations_known, '', INVOCATIONS.map((k) => Object.assign({ id: 'eldritch-invocation-' + k }, own(INVOKE_NEEDS, k))));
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
  // how many picks an options effect gives at this level: "3:3, 7:5" (how many in all), or n plus "7:2, 10:1" extras
  function optionCount(e, level) {
    let n = int(atLevel(e.n, level), 0, 60);
    String(e.more || '').split(',').forEach((part) => {
      const m = /^\s*(\d+)\s*:\s*\+?(\d+)\s*$/.exec(part);
      if (m && level >= Number(m[1])) n += Number(m[2]);
    });
    return clamp(n, 0, 60);
  }
  // turn "choose from options" effects into choices, and the chosen options into sources
  function expandOptions(effects, picks, levelOf) {
    const choices = [];
    const sources = [];
    const lvl = typeof levelOf === 'function' ? levelOf : () => levelOf;
    effects.filter((e) => e.t === 'options').forEach((e) => {
      const level = lvl(e);
      const opts = (Array.isArray(e.options) ? e.options : []).slice(0, 120).filter((o) => o && o.id != null);
      const n = optionCount(e, level);
      if (!n || !opts.length) return;
      const cost = (o) => ({ res: o.costRes || e.res || '', n: o.costN != null && o.costN !== '' ? int(o.costN, 0, 99) : o.costRes || e.res ? 1 : 0 });
      let next = null;
      for (let l = level + 1; l <= 20 && !next; l++) if (optionCount(e, l) > n) next = { lvl: l, n: optionCount(e, l) };
      const ch = {
        key: e.key, kind: 'options', n, label: txt(e.label, 60) || e.feat, from: e.feat,
        options: opts.map((o) => {
          const k = cost(o);
          return { id: String(o.id), name: txt(o.name, 60), desc: txt(o.desc, 6000), srd: !!o.srd, act: txt(o.act, 10), res: txt(k.res, 40), costN: k.n, roll: txt(o.roll, 40), min: int(atLevel(o.min, level), 0, 20), req: txt(o.req, 200), effects: (Array.isArray(o.effects) ? o.effects : []).filter((x) => x && EFFECT_TYPES.includes(x.t)).map(describeEffect).filter(Boolean) };
        }),
      };
      if (next) ch.next = next;
      if (e.swap) ch.swap = txt(e.swap, 200);
      if (e.cl) ch.cl = e.cl;
      choices.push(ch);
      const chosen = ch.got = (Array.isArray(picks[e.key]) ? picks[e.key] : []).filter((id) => opts.some((o) => String(o.id) === id)).slice(0, n);
      chosen.forEach((id) => {
        const o = opts.find((x) => String(x.id) === id);
        const k = cost(o);
        // SRD options take their name from the feature text
        const src = { id: e.key + '-' + id, kind: 'option', name: txt(o.name, 60) || (o.srd ? '' : id), desc: txt(o.desc, 6000), act: o.act, costRes: k.res, costN: k.n || o.costN, roll: o.roll, heal: o.heal, save: o.save, saveOn: o.saveOn, dc: o.dc, dcAb: o.dcAb || e.dcAb, note: o.note, list: ch.label, srdFeature: o.srd ? String(o.id) : null, effects: (Array.isArray(o.effects) ? o.effects : []).filter((x) => x && x.t !== 'options') };
        if (e.cl) src.cl = e.cl;
        sources.push(src);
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
    const styles = (Array.isArray(c.styles) ? c.styles : []).filter((x) => (own(STYLES, c.cls) || []).includes(x)).slice(0, styleSlots(c, level, sub));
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

  /* ------------------------------------------------- one or more classes */
  const HALF_CASTERS = ['paladin', 'ranger'];
  // the classes of a hero: the first one takes whatever levels the others (c.multi) don't
  function classParts(c, R) {
    const total = clamp(parseInt(c.level, 10) || 1, 1, 20);
    const extra = [];
    let left = total - 1;
    (Array.isArray(c.multi) ? c.multi : []).slice(0, 12).forEach((m) => {
      const C = m && own(R.classes, m.cls);
      const n = Math.min(left, clamp(parseInt(m && m.level, 10) || 0, 0, 19));
      if (!C || !n || m.cls === c.cls || extra.some((x) => x.key === m.cls)) return;
      left -= n;
      extra.push({ key: m.cls, C, level: n, subclass: m.subclass || '' });
    });
    const C = own(R.classes, c.cls) || Object.values(R.classes)[0];
    const parts = [{ key: c.cls, C, level: total - extra.reduce((n, x) => n + x.level, 0), subclass: c.subclass, main: true }].concat(extra);
    parts.forEach((p) => {
      p.L = p.C.levels[p.level - 1] || {};
      p.cs = p.L.cs || {};
      p.sub = (p.C.subs || []).find((s) => s.i === p.subclass && p.level >= s.start) || null;
      p.c = Object.assign({}, c, { cls: p.key, level: p.level, subclass: p.subclass });
    });
    return parts;
  }
  const castTypeOf = (p) => (p.C.cast ? (p.C.hb ? p.C.castType : p.key === 'warlock' ? 'pact' : HALF_CASTERS.includes(p.key) ? 'half' : 'full') : p.sub && p.sub.casting ? p.sub.casting.type : '');
  function slotRow(R, type, level) {
    const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const row = (k, l) => ((R.classes[k] && R.classes[k].levels[l - 1] && R.classes[k].levels[l - 1].slots) || zero).slice();
    if (type === 'full') return row('wizard', level);
    if (type === 'half') return row('paladin', level);
    if (type === 'pact') return row('warlock', level);
    if (type === 'third' && level >= 3) return row('wizard', Math.ceil(level / 3));
    return zero;
  }
  const topSlot = (slots) => slots.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  // may this hero take a level in that class? The scores each class asks for (from gear.json), in words when not
  function multiclassNeeds(key, scores, R) {
    const M = R.extra && own(R.extra.classes, key);
    if (!M) return '';
    const bad = M.multi.all.filter(([a, n]) => scores[a] < n).map(([a, n]) => ABIL_NAME[a] + ' ' + n);
    if (M.multi.any.length && !M.multi.any.some(([a, n]) => scores[a] >= n)) bad.push(M.multi.any.map(([a, n]) => ABIL_NAME[a] + ' ' + n).join(' or '));
    return bad.join(' and ');
  }

  // what SRD racial traits do to the numbers
  const TRAIT_FX = {
    darkvision: [{ t: 'sense', k: 'darkvision', n: 60 }],
    'dwarven-resilience': [{ t: 'resist', ty: 'poison' }, { t: 'adv', on: 'save:con', when: 'against poison' }],
    'fey-ancestry': [{ t: 'adv', on: 'save', when: 'against being charmed; magic can’t put you to sleep' }],
    brave: [{ t: 'adv', on: 'save', when: 'against being frightened' }],
    'gnome-cunning': ['int', 'wis', 'cha'].map((a) => ({ t: 'adv', on: 'save:' + a, when: 'against magic' })),
    'hellish-resistance': [{ t: 'resist', ty: 'fire' }],
    'relentless-endurance': [{ t: 'resource', name: 'Relentless Endurance', max: '1', reset: 'long' }],
  };
  function traitSources(c, R, level) {
    const out = [];
    const more = (R.extra && R.extra.traits) || {};
    raceTraitIds(c, R).forEach((t) => {
      const tr = R.traits[t];
      const fx = (TRAIT_FX[t] || []).slice();
      if (t === 'damage-resistance' && c.ancestry && R.traits[c.ancestry] && R.traits[c.ancestry].breath) fx.push({ t: 'resist', ty: String(R.traits[c.ancestry].breath.type).toLowerCase() });
      if (t === 'infernal-legacy') fx.push({ t: 'spells', mode: 'fixed', list: ['thaumaturgy'], ab: 'cha' }, { t: 'spells', mode: 'fixed', list: ['hellish-rebuke'], ab: 'cha', free: true, lvl: 3 }, { t: 'spells', mode: 'fixed', list: ['darkness'], ab: 'cha', free: true, lvl: 5 });
      const m = more[t];
      if (m && m.spells) fx.push({ t: 'spells', mode: 'choose', count: m.spells.n, from: 'wizard', maxLvl: 0, ab: 'int' });
      if (m && m.langs) fx.push({ t: 'langChoice', n: m.langs });
      if (m && m.pick) fx.push({ t: 'toolChoice', n: m.pick.n, from: m.pick.tools });
      if (m && m.tools) m.tools.forEach((name) => fx.push({ t: 'tool', name }));
      if (fx.length) out.push({ id: 'r-' + t, name: (tr && tr.n) || t, effects: fx.filter((e) => !(e.lvl > level)), builtin: true });
    });
    return out;
  }

  function derive(c, R, feats) {
    const parts = classParts(c, R);
    const main = parts[0];
    const level = parts.reduce((n, p) => n + p.level, 0);
    const pb = proficiencyBonus(level);
    const lv = (k) => (parts.find((p) => p.key === k) || { level: 0 }).level;
    const csOf = (k) => (parts.find((p) => p.key === k) || { cs: {} }).cs;
    const hasSub = (i) => parts.find((p) => p.sub && p.sub.i === i) || null;
    const cls = main.C;
    const L = main.L;
    const cs = main.cs;
    const sub = main.sub;
    const extra = R.extra || null;
    // a class feature grows with its class's levels, everything else with the hero's
    const levelOf = (e) => (e && e.cl && lv(e.cl)) || level;
    const live = (list) => list.filter((e) => !(int(e.lvl, 0, 20) > levelOf(e)));

    const raw = live(featEffects(feats));
    // choices players make for features and feats (spells, skills, options), stored in c.picks[effect key]
    const picks = c.picks && typeof c.picks === 'object' ? c.picks : {};
    const picked = (key, n, ok) => (Array.isArray(picks[key]) ? picks[key] : []).filter((v) => typeof v === 'string' && (!ok || ok(v))).slice(0, n);
    const ex1 = expandOptions(raw, picks, levelOf);
    raw.push(...live(featEffects(ex1.sources)));
    const toggles = c.fx && typeof c.fx === 'object' ? c.fx : {};
    const over = c.over && typeof c.over === 'object' ? c.over : {};
    const adj = (k) => (c.adj && typeof c.adj === 'object' ? int(c.adj[k], -100, 200) : 0);

    /* ability scores */
    const choices = [];
    const fb = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    const cap = { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 };
    raw.forEach((e) => {
      if (e.t === 'ability' && fb[e.ab] !== undefined) {
        fb[e.ab] += int(typeof e.n === 'string' ? calc(e.n, { level: levelOf(e), pb }) : e.n, -4, 10);
        if (e.cap) cap[e.ab] = Math.max(cap[e.ab], int(e.cap, 20, 30));
      }
      if (e.t === 'abilityChoice') {
        const from = Array.isArray(e.from) && e.from.length ? e.from.filter((a) => ABILS.includes(a)) : ABILS;
        const n = int(e.count || 1, 1, 6);
        choices.push({ key: e.key, kind: 'abilities', n, from, amt: int(e.n || 1, 1, 4), label: e.feat, cl: e.cl });
        picked(e.key, n, (v) => from.includes(v)).forEach((a) => (fb[a] += int(e.n || 1, 1, 4)));
      }
    });
    const race = R.races[c.race] || null;
    const base = Object.assign({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, c.base || {});
    const rb = racialBonus(c, R);
    const asi = c.asi || {};
    const scores = {};
    const mods = {};
    for (const ab of ABILS) {
      const before = (parseInt(base[ab], 10) || 10) + rb[ab];
      const add = (parseInt(asi[ab], 10) || 0) + fb[ab];
      scores[ab] = add > 0 ? Math.max(before, Math.min(cap[ab], before + add)) : before + add;
      raw.forEach((e) => e.t === 'abilitySet' && e.ab === ab && (scores[ab] = Math.max(scores[ab], int(e.n, 1, 30))));
      if (parseInt(over[ab], 10) > 0) scores[ab] = int(over[ab], 1, 30);
      mods[ab] = abMod(scores[ab]);
    }

    /* effects: from feats, items and features, then the built-in ones */
    let stylesLeft = (Array.isArray(c.styles) ? c.styles : []).slice();
    const bi = { sources: traitSources(c, R, level), styles: [] };
    parts.forEach((p) => {
      const got = builtinSources(Object.assign({}, p.c, { styles: stylesLeft }), p.level, p.cs, p.sub, mods);
      got.sources.forEach((x) => (x.cl = p.key));
      bi.sources.push(...got.sources);
      bi.styles.push(...got.styles);
      stylesLeft = stylesLeft.filter((x) => !got.styles.includes(x));
      p.styles = got.styles;
    });
    const biFx = live(featEffects(bi.sources));
    const ex2 = expandOptions(biFx, picks, levelOf);
    biFx.push(...live(featEffects(ex2.sources)));
    const optionSources = ex1.sources.concat(ex2.sources);
    const castMod = (e) => {
      const p = parts.find((x) => x.key === (e && e.cl)) || parts.find((x) => castTypeOf(x));
      const ab = p && (p.C.cast || (p.sub && p.sub.casting && p.sub.casting.ab));
      return ab ? mods[ab] : 0;
    };
    const ctxOf = (e) => ({ level: levelOf(e), pb, mods, cast: castMod(e) });
    const fx = raw.concat(biFx).map((e) => settle(e, ctxOf(e)));
    choices.push(...ex1.choices, ...ex2.choices);
    const has = (t) => fx.filter((e) => e.t === t);

    /* saves */
    const saves = {};
    for (const ab of ABILS) {
      const prof = cls.saves.includes(ab) || fx.some((e) => e.t === 'saveProf' && e.ab === ab);
      saves[ab] = { prof, bonus: mods[ab] + (prof ? pb : 0) + sumOf(fx, 'save', (e) => e.ab === ab || e.ab === 'all') + adj('save-' + ab) };
    }

    /* skills */
    const chosenSkills = [];
    has('skillChoice').forEach((e) => {
      const n = int(e.n, 1, 18);
      const from = Array.isArray(e.from) && e.from.length ? e.from.filter((k) => R.skills[k]) : Object.keys(R.skills);
      choices.push({ key: e.key, kind: 'skills', n, from, label: e.feat, cl: e.cl });
      chosenSkills.push(...picked(e.key, n, (v) => from.includes(v)));
    });
    // a second class brings a skill of its own when the rules give one
    parts.slice(1).forEach((p) => {
      const M = extra && own(extra.classes, p.key);
      ((M && M.multi.pick) || []).forEach((pk, i) => {
        if (!pk.skills) return;
        const key = 'mc-' + p.key + '-' + i;
        choices.push({ key, kind: 'skills', n: pk.n, from: pk.skills, label: p.C.n, cl: p.key });
        chosenSkills.push(...picked(key, pk.n, (v) => pk.skills.includes(v)));
      });
    });
    const profSet = new Set([...(c.skills || []), ...backgroundSkills(c, R), ...racialSkills(c, R), ...has('skillProf').filter((e) => R.skills[e.sk]).map((e) => e.sk), ...chosenSkills]);
    const expSlots = parts.reduce((n, p) => n + expertiseSlots(p.c), 0) + has('expertise').reduce((n, e) => n + int(e.n, 1, 6), 0);
    const expSet = new Set((c.expertise || []).filter((s) => profSet.has(s)).slice(0, expSlots));
    const joat = lv('bard') >= 2 ? Math.floor(pb / 2) : 0;
    // half proficiency on some ability checks (Remarkable Athlete and homebrew like it)
    const halfOn = {};
    has('checkHalf').forEach((e) => (Array.isArray(e.abs) ? e.abs : []).forEach((a) => {
      if (ABILS.includes(a)) halfOn[a] = Math.max(halfOn[a] || 0, e.up === false ? Math.floor(pb / 2) : Math.ceil(pb / 2));
    }));
    const skills = {};
    for (const sk in R.skills) {
      const ab = R.skills[sk].ab;
      const own1 = c.skillAs && c.skillAs[sk]; // set by hand on the sheet: 'none', 'half', 'prof' or 'exp'
      const prof = own1 ? own1 === 'prof' || own1 === 'exp' : profSet.has(sk);
      const exp = own1 ? own1 === 'exp' : prof && expSet.has(sk);
      skills[sk] = { ab, prof, exp, bonus: mods[ab] + (exp ? pb * 2 : prof ? pb : own1 === 'half' ? Math.floor(pb / 2) : own1 === 'none' ? 0 : Math.max(joat, halfOn[ab] || 0)) + sumOf(fx, 'skill', (e) => e.sk === sk || e.sk === 'all') + adj('skill-' + sk) };
    }
    const passive = 10 + skills.perception.bonus + sumOf(fx, 'passive') + adj('passive');
    const passives = { perception: passive, investigation: 10 + skills.investigation.bonus, insight: 10 + skills.insight.bonus };

    /* what is worn and carried ready: from the builder, the inventory and magic items */
    const items = (feats || []).filter((f) => f && f.kind === 'item');
    const inv = (Array.isArray(c.inv) ? c.inv : []).filter((it) => it && it.eq && !it.hb && !it.fx);
    const armorOf = (f) => (f.armorDef && typeof f.armorDef === 'object' && Number(f.armorDef.base) > 0 ? { n: txt(f.name, 60), cat: ['Light', 'Medium', 'Heavy'].includes(f.armorDef.cat) ? f.armorDef.cat : 'Medium', base: int(f.armorDef.base, 5, 30), dex: f.armorDef.dex !== false, max: f.armorDef.max === '' || f.armorDef.max == null ? null : int(f.armorDef.max, 0, 10), str: int(f.armorDef.str, 0, 30) || undefined, stealth: !!f.armorDef.stealth } : own(R.armor, f.armor) || null);
    const wornItem = items.find((f) => ((f.armorDef && Number(f.armorDef.base) > 0) || (f.armor && f.armor !== 'shield')) && armorOf(f));
    const wornInv = inv.find((it) => it.g !== 'shield' && own(R.armor, it.g));
    const armor = wornItem ? Object.assign({}, armorOf(wornItem), { n: txt(wornItem.name, 60) }) : wornInv ? own(R.armor, wornInv.g) : c.armor && c.armor !== ARMORLESS ? own(R.armor, c.armor) || null : null;
    const shield = !!c.shield || inv.some((it) => it.g === 'shield') || items.some((f) => f.armor === 'shield');

    /* armor class */
    let ac;
    let acNote = '';
    const first = parts.find((p) => p.key === 'barbarian' || p.key === 'monk'); // Unarmored Defense counts once
    if (armor) {
      ac = armor.base + (armor.dex ? (armor.max != null ? Math.min(mods.dex, armor.max) : mods.dex) : 0);
      acNote = armor.n;
    } else if (first && first.key === 'barbarian') {
      ac = 10 + mods.dex + mods.con;
      acNote = 'Unarmored Defense';
    } else if (first && first.key === 'monk' && !shield) {
      ac = 10 + mods.dex + mods.wis;
      acNote = 'Unarmored Defense';
    } else {
      ac = 10 + mods.dex;
      acNote = 'No armor';
    }
    if (!armor && hasSub('draconic') && 13 + mods.dex > ac) {
      ac = 13 + mods.dex;
      acNote = 'Draconic Resilience';
    }
    has('unarmored').forEach((e) => {
      if (armor) return;
      const alt = int(e.base || 10, 5, 25) + (e.dex === false ? 0 : mods.dex) + (ABILS.includes(e.ab) && e.ab !== 'dex' ? mods[e.ab] : 0);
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
    ac += (parseInt(c.acBonus, 10) || 0) + sumOf(fx, 'ac') + adj('ac');
    if (parseInt(over.ac, 10) > 0) {
      ac = int(over.ac, 1, 60);
      acNote = 'Set by hand';
    }

    /* speed */
    const exh = int(c.exh, 0, 6);
    let speed = race ? race.speed : 30;
    if (lv('monk') && !armor && !shield && csOf('monk').unarmored_movement) speed += csOf('monk').unarmored_movement;
    if (lv('barbarian') >= 5 && !(armor && armor.cat === 'Heavy')) speed += 10;
    // heavy armor without the Strength it asks for: 10 ft slower (dwarves don't mind)
    if (armor && armor.str && scores.str < armor.str && c.race !== 'dwarf') speed -= 10;
    speed += (parseInt(c.speedBonus, 10) || 0) + sumOf(fx, 'speed') + adj('speed');
    if (parseInt(over.speed, 10) >= 0 && String(over.speed).trim() !== '') speed = int(over.speed, 0, 300);
    const slow = (v) => (exh >= 5 ? 0 : exh >= 2 ? Math.floor(v / 2) : v);
    const speeds = {};
    has('speedType').forEach((e) => {
      if (!MOVES.includes(e.k)) return;
      const v = String(e.n || 'walk') === 'walk' || !(Number(e.n) > 0) ? speed : int(e.n, 0, 300);
      speeds[e.k] = Math.max(speeds[e.k] || 0, slow(v));
    });
    speed = slow(speed);

    /* hit points */
    const hd = cls.hd;
    let hpMax;
    if (c.hpMode === 'manual' && parseInt(c.hpManual, 10) > 0) {
      hpMax = parseInt(c.hpManual, 10);
    } else {
      hpMax = hd + mods.con;
      parts.forEach((p) => {
        // the average for each level, or what the player rolled for it
        for (let i = p.main ? 2 : 1; i <= p.level; i++) hpMax += Math.max(1, ((c.hpMode === 'rolled' && int(c.hpRolls && c.hpRolls[p.key + '-' + i], 0, p.C.hd)) || Math.floor(p.C.hd / 2) + 1) + mods.con);
      });
      if (c.subrace === 'hill-dwarf') hpMax += level;
      if (hasSub('draconic')) hpMax += hasSub('draconic').level;
      has('hpPerLevel').forEach((e) => (hpMax += int(e.n, -LIMIT.hpPerLevel, LIMIT.hpPerLevel) * levelOf(e)));
      hpMax += sumOf(fx, 'hp');
    }
    hpMax = Math.max(1, hpMax + adj('hp'));
    if (parseInt(over.hp, 10) > 0) hpMax = int(over.hp, 1, 9999);
    if (exh >= 4) hpMax = Math.max(1, Math.floor(hpMax / 2));
    const hdPools = [];
    parts.forEach((p) => {
      const at = hdPools.find((x) => x.d === p.C.hd);
      if (at) at.n += p.level;
      else hdPools.push({ d: p.C.hd, n: p.level });
    });

    const init = parseInt(over.init, 10) || over.init === 0 ? int(over.init, -20, 40) : mods.dex + Math.max(joat, halfOn.dex || 0) + sumOf(fx, 'init') + sumOf(fx, 'skill', (e) => e.sk === 'all') + adj('init');

    /* spellcasting: one entry per class that casts, and the slots they share */
    const spellHit = has('attack').filter((e) => e.filter === 'spell' && (e.when !== 'toggle' || toggles[e.key])).reduce((n, e) => n + int(e.hit, -20, 20), 0) + adj('spellAtk');
    const dcMore = sumOf(fx, 'spellDc') + adj('spellDc');
    const casts = [];
    parts.forEach((p) => {
      const type = castTypeOf(p);
      const sc = !p.C.cast && p.sub ? p.sub.casting : null;
      if (!type || (p.C.cast && !p.L.slots)) return;
      const ab = p.C.cast || sc.ab;
      const slots = p.C.cast ? p.L.slots.slice() : slotRow(R, type, p.level);
      if (sc && !topSlot(slots) && !int(atLevel(sc.cantrips, p.level), 0, 10)) return;
      let prepared = null;
      if (['cleric', 'druid', 'wizard'].includes(p.key)) prepared = Math.max(1, mods[ab] + p.level);
      if (p.key === 'paladin') prepared = Math.max(1, mods[ab] + Math.floor(p.level / 2));
      let known = p.L.known || null;
      let cantrips = p.L.cantrips || 0;
      if (p.C.hb) {
        known = p.C.known ? int(atLevel(p.C.known, p.level), 0, 60) || null : null;
        prepared = known ? null : Math.max(1, mods[ab] + (type === 'full' || type === 'pact' ? p.level : Math.floor(p.level / 2)));
      }
      if (sc) {
        cantrips = int(atLevel(sc.cantrips, p.level), 0, 10);
        known = int(atLevel(sc.known, p.level), 0, 60) || null;
        prepared = known ? null : Math.max(1, mods[ab] + Math.floor(p.level / (type === 'full' ? 1 : type === 'half' ? 2 : 3)));
      }
      casts.push({ cls: p.key, n: p.C.n, type, ab, dc: 8 + pb + mods[ab] + dcMore, atk: pb + mods[ab] + spellHit, mod: mods[ab], slots, pact: type === 'pact', maxLvl: topSlot(slots), cantrips, known, prepared, list: (sc ? sc.list : p.C.spellList) || p.key });
    });
    let cast = null;
    if (casts.length) {
      const shared = casts.filter((x) => !x.pact);
      const lead = shared[0] || casts[0];
      cast = Object.assign({}, lead);
      if (shared.length > 1) {
        const eff = parts.reduce((n, p) => {
          const t = castTypeOf(p);
          return n + (t === 'full' ? p.level : t === 'half' ? Math.floor(p.level / 2) : t === 'third' ? Math.floor(p.level / 3) : 0);
        }, 0);
        cast.slots = slotRow(R, 'full', clamp(eff, 1, 20));
        if (!eff) cast.slots = lead.slots;
      }
      const pactCast = casts.find((x) => x.pact);
      if (pactCast && shared.length) cast.pactSlots = { l: pactCast.maxLvl, n: pactCast.slots[pactCast.maxLvl - 1] || 0 };
      cast.maxLvl = Math.max(topSlot(cast.slots), cast.pactSlots ? cast.pactSlots.l : 0);
      if (casts.length > 1) cast.cantrips = casts.reduce((n, x) => n + x.cantrips, 0);
      delete cast.n;
      delete cast.type;
      delete cast.cls;
      delete cast.list;
    }

    /* attacks */
    const attacks = [];
    const strM = mods.str;
    const dexM = mods.dex;
    const mcs = csOf('monk');
    const ma = mcs.martial_arts ? mcs.martial_arts.dice_count + 'd' + mcs.martial_arts.dice_value : null;
    const trained = new Set();
    parts.forEach((p) => {
      const M = !p.main && extra && own(extra.classes, p.key);
      (M ? M.multi.weapons : p.C.weapons).forEach((w) => trained.add(w));
    });
    has('weaponProf').forEach((e) => {
      const w = String(e.w || '').toLowerCase();
      Object.keys(R.weapons).forEach((k) => (k === w || R.weapons[k].cat.toLowerCase() === w) && trained.add(k));
    });
    const knows = (w, W) => trained.has(w) || weaponProficient(w, c, R) || (!own(R.weapons, w) && Object.keys(R.weapons).filter((k) => R.weapons[k].cat === W.cat).every((k) => trained.has(k)));
    const weaponAttack = (w, W, name, src) => {
      const props = Array.isArray(W.props) ? W.props : [];
      const finesse = props.includes('finesse');
      const ranged = W.rng === 'Ranged';
      const monkW = !!ma && (w === 'shortsword' || (W.cat === 'Simple' && !ranged && !props.includes('heavy') && !props.includes('two-handed')));
      const m = ranged ? dexM : finesse || monkW ? Math.max(strM, dexM) : strM;
      const prof = knows(w, W);
      let dice = W.dmg || '1';
      if (monkW && ma) {
        const a = avgExpr(ma);
        const b = avgExpr(dice);
        if (a > b) dice = ma;
      }
      const at = { id: src ? 'item-' + src : w, n: name || W.n, src: src || null, hit: m + (prof ? pb : 0), dmg: dice + exprMod(m), ty: W.ty, prof, tags: [ranged ? 'ranged' : 'melee', ...props.filter((p) => ['heavy', 'finesse', 'light', 'thrown'].includes(p))] };
      if (W.vers) at.vers = W.vers + exprMod(m);
      if (W.range) at.range = W.range.filter(Boolean).join('/') + ' ft';
      else if (W.thrown) at.range = 'thrown ' + W.thrown.filter(Boolean).join('/') + ' ft';
      else at.range = props.includes('reach') ? 'reach 10 ft' : 'reach 5 ft';
      at.W = W;
      return at;
    };
    for (const w of c.weapons || []) if (own(R.weapons, w)) attacks.push(weaponAttack(w, R.weapons[w]));
    inv.forEach((it) => own(R.weapons, it.g) && !attacks.some((a) => a.id === it.g) && attacks.push(Object.assign(weaponAttack(it.g, R.weapons[it.g]), it.n ? { n: txt(it.n, 60) } : {})));
    // an equipped magic item can be a weapon of its own: one from the list, or one it describes itself
    const customWeapon = (f) => {
      const w = f.weaponDef;
      if (!w || typeof w !== 'object' || !parseDice(String(w.dmg || ''))) return null;
      const pair = (v) => (Array.isArray(v) ? v : String(v || '').split(/[/,]/)).map((x) => int(x, 0, 1000)).filter(Boolean).slice(0, 2);
      const props = (Array.isArray(w.props) ? w.props : String(w.props || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 10);
      const ranged = w.rng === 'Ranged';
      const o = { n: txt(f.name, 60), cat: w.cat === 'Simple' ? 'Simple' : 'Martial', rng: ranged ? 'Ranged' : 'Melee', dmg: String(w.dmg).replace(/\s+/g, ''), ty: titleWord(DAMAGE_TYPES.includes(String(w.ty).toLowerCase()) ? String(w.ty).toLowerCase() : 'slashing'), props };
      if (pair(w.range).length) o[ranged ? 'range' : 'thrown'] = pair(w.range);
      if (parseDice(String(w.vers || ''))) o.vers = String(w.vers).replace(/\s+/g, '');
      return o;
    };
    items.forEach((f) => {
      const W = customWeapon(f) || own(R.weapons, f.weapon);
      if (W) attacks.push(weaponAttack(customWeapon(f) ? 'custom-' + f.id : f.weapon, W, String(f.name || W.n).slice(0, 60), String(f.id)));
    });
    const unarmedM = ma ? Math.max(strM, dexM) : strM;
    attacks.push({ id: 'unarmed', n: 'Unarmed Strike', hit: unarmedM + pb, dmg: ma ? ma + exprMod(unarmedM) : String(Math.max(1, 1 + unarmedM)), ty: 'Bludgeoning', prof: true, range: 'reach 5 ft', tags: ['melee', 'unarmed'] });
    // attacks written by hand on the sheet
    (Array.isArray(c.attacks) ? c.attacks : []).slice(0, 30).forEach((a, i) => {
      if (!a || !a.n) return;
      const m = ABILS.includes(a.ab) ? mods[a.ab] : 0;
      const d0 = String(a.dmg || '').replace(/\s+/g, '');
      attacks.push({ id: 'own-' + (a.id || i), n: txt(a.n, 60), hit: m + (a.prof === false ? 0 : pb) + int(a.hit, -20, 20), dmg: (parseDice(d0) ? d0 : '1') + (a.noMod ? '' : exprMod(m)), ty: titleWord(DAMAGE_TYPES.includes(a.ty) ? a.ty : 'bludgeoning'), prof: a.prof !== false, range: txt(a.range, 40) || 'reach 5 ft', tags: [a.ranged ? 'ranged' : 'melee'], own: true, note: txt(a.note, 200) });
    });

    // attack effects: always-on ones change the numbers, toggles only while switched on
    const atkFx = has('attack').map((e) => ({
      key: e.key, feat: e.feat, src: e.src, adv: !!e.adv, filter: ATTACK_FILTERS.includes(e.filter) ? e.filter : 'any', toggle: e.when === 'toggle',
      hit: int(e.hit, -20, 20), dmg: cleanDmg(e.dmg), dmgType: DAMAGE_TYPES.includes(e.dmgType) ? e.dmgType : '', text: describeEffect(e),
    }));
    atkFx.forEach((m) => (m.on = !m.toggle || !!toggles[m.key]));
    const brutalN = (csOf('barbarian').brutal_critical_dice || 0) + (c.race === 'half-orc' ? 1 : 0); // Brutal Critical, Savage Attacks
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
      const W = at.W;
      delete at.W;
      const melee = at.tags.includes('melee') && at.id !== 'unarmed';
      if (melee && W && bi.styles.includes('dueling') && !W.props.includes('two-handed')) at.dmg += '+2';
      if (melee && W && bi.styles.includes('great-weapon-fighting') && (W.props.includes('two-handed') || W.props.includes('versatile'))) at.gwf = true;
      if (melee && W && brutalN) {
        const m = /d(\d+)/.exec(W.dmg || '');
        if (m) at.brutal = brutalN + 'd' + m[1];
      }
    });
    const critMin = Math.min(20, ...has('crit').map((e) => int(e.min, 15, 20)));
    const classExtra = parts.some((p) => ['barbarian', 'monk', 'paladin', 'ranger'].includes(p.key) && p.level >= 5) ? 1 : 0;
    const extraAttacks = Math.max(classExtra, ...parts.map((p) => p.cs.extra_attacks || 0), ...has('extraAttack').map((e) => int(e.n, 1, 3)));
    const armorTraining = [...new Set(has('armorProf').map((e) => e.cat))];

    /* spells from features and feats: always-prepared lists, or the player's picks */
    const granted = [];
    has('spells').forEach((e) => {
      const ab = ABILS.includes(e.ab) ? e.ab : null;
      const grant = (id, always) => {
        const g = { id, key: e.key, src: e.feat, always, ab, free: !!e.free, costRes: e.costRes || '', costN: int(e.costN, 0, 99), note: txt(e.note, 120) };
        if (e.cl) g.cl = e.cl;
        granted.push(g);
      };
      if (e.mode === 'fixed') {
        (Array.isArray(e.list) ? e.list : []).slice(0, 40).forEach((id) => typeof id === 'string' && grant(id, true));
      } else {
        const n = int(e.count, 1, 20);
        const maxLvl = e.maxLvl === 'slot' || e.maxLvl == null || e.maxLvl === '' ? 'slot' : int(e.maxLvl, 0, 9);
        choices.push({ key: e.key, kind: 'spells', n, from: e.from && e.from !== 'any' ? String(e.from) : 'any', maxLvl, label: e.feat, cl: e.cl, list: Array.isArray(e.list) && e.list.length ? e.list : undefined, school: e.school || undefined });
        picked(e.key, n).forEach((id) => grant(id, false));
      }
    });

    /* training: armor, weapons, tools and languages */
    const bgMore = extra && own(extra.backgrounds, c.background);
    const raceMore = extra && own(extra.races, c.race);
    const tools = new Set();
    const langs = new Set(race && Array.isArray(race.langs) ? race.langs : []);
    const pickList = (key, kind, n, from, label, cl) => {
      choices.push({ key, kind, n, from, label, cl });
      return picked(key, n);
    };
    parts.forEach((p) => {
      const M = extra && own(extra.classes, p.key);
      if (p.C.tools) p.C.tools.forEach((t) => tools.add(t));
      if (!M) return;
      const src = p.main ? M : M.multi;
      src.tools.forEach((t) => tools.add(t));
      src.pick.forEach((pk, i) => pk.tools && pickList((p.main ? 'ct-' : 'mt-') + p.key + '-' + i, 'tools', pk.n, pk.tools, p.C.n, p.key).forEach((t) => tools.add(t)));
    });
    if (lv('druid')) langs.add('Druidic');
    if (lv('rogue')) langs.add('Thieves’ Cant');
    if (bgMore && Array.isArray(bgMore.tools)) bgMore.tools.forEach((t) => tools.add(t));
    if (raceMore && raceMore.langs) pickList('rl', 'langs', raceMore.langs, null, race ? race.n : 'Race').forEach((t) => langs.add(t));
    if (bgMore && bgMore.langs) pickList('bl', 'langs', bgMore.langs, null, 'Background').forEach((t) => langs.add(t));
    has('tool').forEach((e) => tools.add(txt(e.name, 60)));
    has('lang').forEach((e) => langs.add(txt(e.name, 60)));
    has('toolChoice').forEach((e) => pickList(e.key, 'tools', int(e.n || 1, 1, 10), Array.isArray(e.from) && e.from.length ? e.from.map((x) => txt(x, 60)) : null, e.feat, e.cl).forEach((t) => tools.add(t)));
    has('langChoice').forEach((e) => pickList(e.key, 'langs', int(e.n || 1, 1, 10), null, e.feat, e.cl).forEach((t) => langs.add(t)));
    String(c.moreTools || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30).forEach((t) => tools.add(txt(t, 60)));
    String(c.moreLangs || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30).forEach((t) => langs.add(txt(t, 60)));
    const armorSet = new Set(armorTraining);
    parts.forEach((p) => {
      const M = !p.main && extra && own(extra.classes, p.key);
      (M ? M.multi.armor : p.C.armor).forEach((a) => armorSet.add(a));
    });
    const wCats = ['Simple', 'Martial'].filter((k) => Object.keys(R.weapons).filter((w) => R.weapons[w].cat === k).every((w) => trained.has(w)));
    const profs = {
      armor: ['Light', 'Medium', 'Heavy', 'Shield'].filter((a) => armorSet.has(a)),
      weapons: wCats.map((k) => k + ' weapons').concat(Object.keys(R.weapons).filter((w) => (trained.has(w) || weaponProficient(w, c, R)) && !wCats.includes(R.weapons[w].cat)).map((w) => R.weapons[w].n)),
      tools: [...tools], langs: [...langs],
    };

    /* senses, resistances, advantages, carrying */
    const senses = {};
    has('sense').forEach((e) => SENSES.includes(e.k) && (senses[e.k] = Math.max(senses[e.k] || 0, int(e.n, 0, 600))));
    const defenses = has('resist').filter((e) => e.ty).map((e) => ({ k: ['imm', 'vul', 'cond'].includes(e.k) ? e.k : 'res', ty: txt(e.ty, 80), when: txt(e.when, 80), src: e.feat, b: e.b ? 1 : 0 }));
    const advs = has('adv').filter((e) => e.on).map((e) => ({ on: txt(e.on, 40), k: e.k === 'dis' ? 'dis' : 'adv', when: txt(e.when, 160), src: e.feat, b: e.b ? 1 : 0 }));
    if (lv('barbarian') >= 2) advs.push({ on: 'save:dex', k: 'adv', when: 'against effects you can see', src: 'Danger Sense', b: 1 });
    if (lv('barbarian') >= 7) advs.push({ on: 'init', k: 'adv', when: '', src: 'Feral Instinct', b: 1 });
    if (armor && armor.stealth) advs.push({ on: 'skill:stealth', k: 'dis', when: '', src: armor.n, b: 1 });
    if (armor && !armorSet.has(armor.cat)) ['str', 'dex'].forEach((a) => advs.push({ on: 'check:' + a, k: 'dis', when: '', src: 'No training with ' + armor.cat.toLowerCase() + ' armor', b: 1 }, { on: 'save:' + a, k: 'dis', when: '', src: 'No training with ' + armor.cat.toLowerCase() + ' armor', b: 1 }));
    if (exh >= 1) advs.push({ on: 'check', k: 'dis', when: '', src: 'Exhaustion', b: 1 });
    if (exh >= 3) advs.push({ on: 'save', k: 'dis', when: '', src: 'Exhaustion', b: 1 }, { on: 'attack', k: 'dis', when: '', src: 'Exhaustion', b: 1 });
    const notes = has('note').map((e) => ({ text: txt(e.text, 300), src: e.feat }));
    const sizeMul = { Tiny: 0.5, Large: 2, Huge: 4, Gargantuan: 8 }[race && race.size] || 1;
    const carry = { max: Math.floor(scores.str * 15 * sizeMul * has('carry').reduce((n, e) => Math.max(n, int(e.n || 2, 1, 10)), 1)) };

    /* dragonborn breath weapon */
    let breath = null;
    if (c.race === 'dragonborn' && c.ancestry && R.traits[c.ancestry] && R.traits[c.ancestry].breath) {
      const b = R.traits[c.ancestry].breath;
      const dice = level >= 16 ? '5d6' : level >= 11 ? '4d6' : level >= 6 ? '3d6' : '2d6';
      const shape = b.shape === 'line' ? 'line' : 'cone';
      breath = { dmg: dice, ty: b.type, dc: 8 + mods.con + pb, save: b.save || 'dex', area: shape === 'line' ? { shape, size: 30, width: 5, self: true } : { shape, size: 15, self: true } };
    }

    /* features */
    const features = [];
    parts.forEach((p) => {
      const more = parts.length > 1 ? { cl: p.key } : {};
      for (let i = 0; i < p.level; i++) {
        for (const f of p.C.levels[i].feats || []) features.push(Object.assign({ id: f, lvl: i + 1, src: p.C.n }, more));
      }
      if (p.sub) {
        for (const l in p.sub.levels) if (parseInt(l, 10) <= p.level) p.sub.levels[l].forEach((f) => features.push(Object.assign({ id: f, lvl: parseInt(l, 10), src: p.sub.n }, more)));
      }
    });
    if (parts.length === 1) features.sort((a, b) => a.lvl - b.lvl);
    const traits = raceTraitIds(c, R);

    /* resources */
    const resources = [];
    // reset: short (short rest, and all back on a long one), long, dawn, never (DM refills), none (no limit)
    const add = (key, n, max, reset, regain) => {
      const had = resources.find((r) => r.key === key);
      if (had) had.max = Math.max(had.max, max);
      else if (max > 0) resources.push({ key, n, max, reset: reset || 'long', regain: regain || '' });
    };
    parts.forEach((p) => {
      const x = p.cs;
      const l = p.level;
      if (p.key === 'barbarian') {
        if (x.rage_count === 9999) resources.push({ key: 'rage', n: 'Rage', max: 0, reset: 'none' });
        else add('rage', 'Rage', x.rage_count || 0, 'long');
      }
      if (p.key === 'monk' && l >= 2) add('ki', 'Ki points', x.ki_points || 0, 'short');
      if (p.key === 'sorcerer' && l >= 2) add('sorcery', 'Sorcery points', x.sorcery_points || 0, 'long');
      if (p.key === 'cleric' && l >= 2) add('channel', 'Channel Divinity', x.channel_divinity_charges || 0, 'short');
      if (p.key === 'paladin' && l >= 3) add('channel', 'Channel Divinity', 1, 'short');
      if (p.key === 'fighter') {
        add('second-wind', 'Second Wind', 1, 'short');
        if (l >= 2) add('surge', 'Action Surge', x.action_surges || 1, 'short');
        if (l >= 9) add('indomitable', 'Indomitable', x.indomitable_uses || 1, 'long');
      }
      if (p.key === 'bard') add('inspiration', 'Bardic Inspiration (' + (x.bardic_inspiration_die ? 'd' + x.bardic_inspiration_die : 'd6') + ')', Math.max(1, mods.cha), l >= 5 ? 'short' : 'long'); // Font of Inspiration at 5
      if (p.key === 'paladin') {
        add('lay-on-hands', 'Lay on Hands (HP pool)', 5 * l, 'long');
        add('divine-sense', 'Divine Sense', 1 + Math.max(0, mods.cha), 'long');
      }
      if (p.key === 'druid' && l >= 2) add('wild-shape', 'Wild Shape', l >= 20 ? 0 : 2, 'short');
      if (p.key === 'wizard') add('arcane-recovery', 'Arcane Recovery', 1, 'long');
    });
    if (breath) add('breath', 'Breath Weapon', 1, 'short');
    for (const r of c.customRes || []) if (r && r.n) resources.push({ key: 'c:' + r.id, n: r.n, max: clamp(parseInt(r.max, 10) || 1, 1, 999), custom: true, reset: RESETS.includes(r.reset) ? r.reset : 'long', regain: cleanRegain(r.regain) });
    const plain = (n) => String(n).toLowerCase().replace(/\s*\(.*\)$/, '').replace(/[^a-z0-9 ]/g, '').trim();
    has('resource').forEach((e) => {
      const m = String(e.max == null ? '' : e.max).trim();
      const max = m === 'pb' ? pb : ABILS.includes(m) ? Math.max(1, mods[m]) : /^\d*$/.test(m) ? int(m, 1, 999) : clamp(calc(m, ctxOf(e)), 0, 999);
      if (!max && e.reset !== 'none') return; // a pool that starts at a later level
      const die = dieAt(e.die, levelOf(e));
      // a feat that adds dice to a pool the hero already has
      const had = e.join && resources.find((r) => plain(r.n) === plain(e.name));
      if (had) {
        had.max += max;
        return;
      }
      const r = { key: 'h:' + e.key, n: txt(e.name || e.feat, 60), max: e.reset === 'none' ? 0 : max, reset: RESETS.includes(e.reset) ? e.reset : 'long', regain: cleanRegain(e.regain), feat: e.feat };
      if (die) r.die = die;
      resources.push(r);
    });

    /* every usable ability: SRD features, chosen options, homebrew feats/features/items, class actions */
    const resolveRes = (r) => {
      if (!r) return null;
      const want = String(r).toLowerCase().trim();
      const single = (x) => plain(x).replace(/\b(dice|die|points?|uses?|charges?)\b/g, '').replace(/s\b/g, '').trim();
      const hit = resources.find((x) => x.key === r) || resources.find((x) => x.n.toLowerCase() === want) ||
        resources.find((x) => { const n = x.n.toLowerCase().replace(/\s*\(.*\)$/, ''); return n.includes(want) || want.includes(n.replace(/ points?$/, '')); }) ||
        resources.find((x) => single(x.n) && single(x.n) === single(r));
      return hit ? hit.key : null;
    };
    const ACTS = ['action', 'bonus', 'reaction', 'other'];
    const abilities = [];
    const seenUse = new Set();
    const addAbility = (a) => {
      if (!ACTS.includes(a.act) || seenUse.has(a.key)) return;
      seenUse.add(a.key);
      const n = int(a.n, 0, 99);
      const res = resolveRes(a.res);
      const pool = resources.find((r) => r.key === res);
      const o = { key: a.key, name: txt(a.name, 60), act: a.act, res, resName: txt(a.res, 40), n, roll: txt(withDie(a.roll, pool && pool.die, levelOf(a)), 40), heal: !!a.heal, note: txt(a.note, 160), featId: a.featId || null, desc: txt(a.desc, 6000), src: a.src || '' };
      if (a.list) o.list = txt(a.list, 60);
      if (ABILS.includes(a.save)) {
        const from = String(a.dcAb || '').toLowerCase().split(/[^a-z]+/).filter((x) => ABILS.includes(x));
        o.save = { ab: a.save, dc: int(a.dc, 0, 40) || 8 + pb + (from.length ? Math.max(...from.map((x) => mods[x])) : castMod(a)), on: a.saveOn === 'half' ? 'half' : 'none' };
      }
      abilities.push(o);
    };
    const useOf = (id) => SRD_USE.find(([pre]) => id === pre || id.startsWith(pre + '-'));
    [...features].reverse().forEach((f) => {
      const u = useOf(f.id);
      if (u && u[0] !== 'second-wind') addAbility({ key: 'srd-' + u[0], featId: f.id, act: u[1], res: u[2], n: u[3], note: u[4], src: f.src });
    });
    const hbSources = (feats || []).filter(Boolean).concat(optionSources);
    hbSources.forEach((f) => {
      if (int(f.lvl, 0, 20) > levelOf(f)) return;
      const u = f.srdFeature ? useOf(f.srdFeature) : null;
      const act = f.act || (u ? u[1] : '');
      addAbility({ key: 'hb-' + f.id, name: f.name, desc: f.desc, featId: f.srdFeature, act, res: f.costRes || (u ? u[2] : ''), n: f.costN != null && f.costN !== '' ? f.costN : u ? u[3] : f.costRes ? 1 : 0, roll: f.roll, heal: f.heal, save: f.save, dc: f.dc, dcAb: f.dcAb, saveOn: f.saveOn, cl: f.cl, list: f.list, note: f.note || (u ? u[4] : ''), src: f.kind === 'option' ? 'option' : f.kind || 'feat' });
    });

    const classSpecific = [];
    parts.forEach((p) => {
      const x = p.cs;
      if (x.sneak_attack) classSpecific.push(['Sneak Attack', x.sneak_attack.dice_count + 'd' + x.sneak_attack.dice_value]);
      if (p.key === 'monk' && ma) classSpecific.push(['Martial Arts', ma]);
      if (x.rage_damage_bonus) classSpecific.push(['Rage damage', '+' + x.rage_damage_bonus]);
      if (x.brutal_critical_dice) classSpecific.push(['Brutal Critical', '+' + x.brutal_critical_dice + ' die']);
      if (p.main && extraAttacks) classSpecific.push(['Attacks per action', String(1 + extraAttacks)]);
      if (p.key === 'bard' && x.song_of_rest_die) classSpecific.push(['Song of Rest', 'd' + x.song_of_rest_die]);
      if (p.main && bi.styles.length) classSpecific.push(['Fighting style', bi.styles.map((s) => s.replace(/-/g, ' ')).join(', ')]);
      if (x.wild_shape_max_cr !== undefined && p.level >= 2) classSpecific.push(['Wild Shape max CR', crLabel(x.wild_shape_max_cr)]);
      if (x.invocations_known) classSpecific.push(['Invocations known', String(x.invocations_known)]);
      if (x.metamagic_known) classSpecific.push(['Metamagic known', String(x.metamagic_known)]);
      if (x.destroy_undead_cr) classSpecific.push(['Destroy Undead CR', crLabel(x.destroy_undead_cr)]);
      if (x.aura_range) classSpecific.push(['Aura range', x.aura_range + ' ft']);
      if (x.favored_enemies) classSpecific.push(['Favored enemies', String(x.favored_enemies)]);
      (p.C.table || []).concat((p.sub && p.sub.table) || []).forEach((t) => {
        const v = atLevel(t.v, p.level);
        if (v) classSpecific.push([txt(t.n, 40), txt(v, 30)]);
      });
    });

    const actions = [];
    parts.forEach((p) => actions.push(...classActions(p.c, p.level, p.cs, p.sub, mods, pb, casts.find((x) => x.cls === p.key) || null).filter((x) => !actions.some((y) => y.key === x.key))));
    const life = hasSub('life');
    const bard = csOf('bard');
    const styleSlotsAll = parts.reduce((n, p) => n + styleSlots(p.c, p.level, p.sub), 0);
    const styleOptions = [];
    parts.forEach((p) => (own(STYLES, p.key) || []).forEach((x) => (p.main || styleSlots(p.c, p.level, p.sub)) && !styleOptions.includes(x) && styleOptions.push(x)));
    return {
      level, pb, scores, mods, saves, skills, passive, passives, init, speed, speeds, hpMax, ac, acNote, cast, casts, attacks, breath,
      raceName: c.subrace && own(R.subraces, c.subrace) ? R.subraces[c.subrace].n : race ? race.n : '', bgName: c.background === 'custom' ? txt(c.bgOwn && c.bgOwn.n, 60) || 'Custom background' : own(R.backgrounds, c.background) ? R.backgrounds[c.background].n : '',
      // the names of options chosen from book content, for people who can't see the entry itself
      picked: choices.filter((x) => x.kind === 'options' && x.got && x.got.length).map((x) => ({ k: x.label, n: x.got.map((id) => (x.options.find((o) => o.id === id) || {}).name).filter(Boolean) })).filter((x) => x.n.length),
      traitNames: Object.fromEntries(traits.map((t) => [t, R.traits[t] ? R.traits[t].n : t])),
      features, traits, resources, classSpecific, hitDice: hdPools.map((p) => p.n + 'd' + p.d).join(' + '), hdPools, hd, sub, cls, race, joat, halfOn,
      classes: parts.map((p) => ({ key: p.key, n: p.C.n, level: p.level, sub: p.sub ? p.sub.n : '' })),
      expertiseSlots: expSlots, asiPoints: parts.reduce((n, p) => n + asiPoints(p.c, R), 0), racial: rb, exh,
      critMin, toggles: atkFx.filter((m) => m.toggle), feats: (feats || []).filter(Boolean), senses, defenses, advs, notes, profs, carry, armor: armor ? armor.n : '', shield,
      choices, granted, armorTraining, styles: bi.styles, styleSlots: styleSlotsAll, styleOptions, extraAttacks,
      actions,
      abilities: abilities.concat(actions.map((x) => ({ key: 'ca-' + x.key, name: x.n, act: x.act, res: x.uses ? resolveRes(x.uses) : null, resName: x.uses || '', n: x.uses ? 1 : 0, roll: x.roll || '', heal: !!x.heal, note: x.text, featId: null, desc: x.text, src: 'class' }))),
      grantedCost: granted.map((g) => Object.assign({}, g, { res: resolveRes(g.costRes) })), disciple: !!life, supremeHealing: !!(life && life.level >= 17),
      songOfRest: bard.song_of_rest_die ? 'd' + bard.song_of_rest_die : null,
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

  // Does this monster suit the party: one alone isn't far too much, and eight of them aren't nothing.
  function fitsParty(party, xp) {
    if (!party.length) return true;
    const one = encounter(party, [{ xp, count: 1 }]);
    return one.adjusted <= one.thresholds[3] * 1.25 && encounter(party, [{ xp, count: 8 }]).adjusted >= one.thresholds[1];
  }
  // A fight as hard as wanted (0 easy … 3 deadly) out of these monsters ({ i, xp, type, sub }).
  // shape: 'one' strong enemy, 'lead' a leader with helpers, 'group' 2–6 of a kind, 'many' 7–12 of a kind, '' any of those.
  // Gives [{ i, n }]: exactly that hard where the numbers allow it, else (slack) close to it; null when nothing is.
  function fillEncounter(party, monsters, want, shape, slack) {
    const pool = monsters.filter((m) => m && m.xp > 0);
    if (!party.length || !pool.length) return null;
    const th = encounter(party, []).thresholds;
    const lo = th[want] / (slack || 1);
    const hi = (want < 3 ? th[want + 1] - 1 : Math.round(th[3] * 1.3)) * (slack || 1);
    const pick = (l) => l[rollDie(l.length) - 1];
    const worth = (...g) => encounter(party, g.map(([m, count]) => ({ xp: m.xp, count }))).adjusted;
    const right = (v) => v >= lo && v <= hi;
    const kind = (from, to) => {
      const out = [];
      pool.forEach((m) => {
        const ns = [];
        for (let n = from; n <= to; n++) if (right(worth([m, n]))) ns.push(n);
        if (ns.length) out.push([m, ns]);
      });
      if (!out.length) return null;
      const [m, ns] = pick(out);
      return [{ i: m.i, n: pick(ns) }];
    };
    // helpers are of the leader's own kind (goblinoids with goblinoids, devils with devils) and clearly weaker
    const lead = () => {
      let bosses = pool.filter((m) => worth([m, 1]) >= lo * 0.2 && worth([m, 1]) <= hi * 0.75);
      while (bosses.length) {
        const b = pick(bosses);
        const out = [];
        pool.forEach((m) => {
          if (m.type !== b.type || (m.sub || '') !== (b.sub || '') || m.xp * 2 > b.xp || m.xp * 25 < b.xp) return;
          for (let n = 2; n <= 6; n++) if (right(worth([b, 1], [m, n]))) out.push([m, n]);
        });
        if (out.length) {
          const [m, n] = pick(out);
          return [{ i: b.i, n: 1 }, { i: m.i, n }];
        }
        bosses = bosses.filter((x) => x !== b);
      }
      return null;
    };
    const ways = { one: () => kind(1, 1), lead, group: () => kind(2, 6), many: () => kind(7, 12) };
    let left = shape ? [shape].filter((k) => ways[k]) : ['lead', 'lead', 'group', 'group', 'one', 'many'];
    while (left.length) {
      const k = pick(left);
      const got = ways[k]();
      if (got) return got;
      left = left.filter((x) => x !== k);
    }
    return slack ? null : fillEncounter(party, monsters, want, shape, 1.4);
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
    const out = [];
    if (!Array.isArray(walls)) return out;
    for (let i = 0; i < walls.length; i++) {
      const sg = walls[i];
      const flat = Array.isArray(sg);
      const x1 = flat ? sg[0] : sg.x1;
      const y1 = flat ? sg[1] : sg.y1;
      const sx = (flat ? sg[2] : sg.x2) - x1;
      const sy = (flat ? sg[3] : sg.y2) - y1;
      const L = sx * sx + sy * sy || 1;
      const t = Math.max(0, Math.min(1, ((ox - x1) * sx + (oy - y1) * sy) / L));
      if (Math.hypot(ox - (x1 + t * sx), oy - (y1 + t * sy)) <= radiusPx) out.push(sg);
    }
    return out;
  }
  // Line-of-sight polygon [[x,y], ...] around (ox,oy), clipped by walls. Hundreds of rays meet every wall near by, for every
  // hero and light, each time something moves: so the walls lie in plain number arrays and the test of raySegmentHit is
  // written out in the loop
  function visibilityPolygon(ox, oy, radiusPx, walls, perimeterSteps) {
    const steps = perimeterSteps || 72;
    const segs = Array.isArray(walls) ? walls : [];
    const n = segs.length;
    const X = new Float64Array(n);
    const Y = new Float64Array(n);
    const SX = new Float64Array(n);
    const SY = new Float64Array(n);
    const angles = [];
    for (let i = 0; i < steps; i++) angles.push((i / steps) * Math.PI * 2 - Math.PI);
    // extra rays just either side of wall ends, to see cleanly around corners
    const r2 = radiusPx * radiusPx * 2.25;
    const corner = (px, py) => {
      const dx = px - ox;
      const dy = py - oy;
      if (dx * dx + dy * dy <= r2) {
        const a = Math.atan2(dy, dx);
        angles.push(a - 0.00015, a, a + 0.00015);
      }
    };
    for (let i = 0; i < n; i++) {
      const sg = segs[i];
      const flat = Array.isArray(sg);
      const x1 = flat ? sg[0] : sg.x1;
      const y1 = flat ? sg[1] : sg.y1;
      const x2 = flat ? sg[2] : sg.x2;
      const y2 = flat ? sg[3] : sg.y2;
      X[i] = x1;
      Y[i] = y1;
      SX[i] = x2 - x1;
      SY[i] = y2 - y1;
      corner(x1, y1);
      corner(x2, y2);
    }
    const A = Float64Array.from(angles).sort();
    const poly = [];
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (let i = 0; i < A.length; i++) {
      const a = A[i];
      if (i > 0 && a - A[i - 1] < 1e-5) continue;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const wide = Math.abs(dx) > Math.abs(dy);
      let best = radiusPx;
      for (let j = 0; j < n; j++) {
        const den = SX[j] * dy - SY[j] * dx;
        if (den < 1e-8 && den > -1e-8) continue;
        const u = (dx * (Y[j] - oy) + dy * (ox - X[j])) / den;
        if (u < -1e-6 || u > 1 + 1e-6) continue;
        const t = wide ? (X[j] + SX[j] * u - ox) / dx : (Y[j] + SY[j] * u - oy) / dy;
        if (t >= 0 && t < best) best = t;
      }
      const x = ox + dx * best;
      const y = oy + dy * best;
      if (x < bx0) bx0 = x;
      if (y < by0) by0 = y;
      if (x > bx1) bx1 = x;
      if (y > by1) by1 = y;
      poly.push([x, y]);
    }
    poly.bbox = [bx0, by0, bx1, by1];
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
  // One token's eyes on a square grid: sees(c, r) says whether it sees that square, within its vision (grid distance,
  // '5' or '5-10') and not behind walls. What it needs is worked out once, so asking for many squares is cheap.
  // near: the walls within visionRadiusPx (wallsNear)
  function eyesOf(tok, grid, near, ft, rad, rule) {
    const g = grid.size || 40;
    const ox = grid.ox || 0;
    const oy = grid.oy || 0;
    const [cx, cy] = tokenCenter(tok, grid);
    const poly = near.length ? visibilityPolygon(cx, cy, rad, near) : null;
    const cells = tokenCells(tok);
    const c0 = cells[0][0];
    const r0 = cells[0][1];
    const last = cells[cells.length - 1];
    const c1 = last[0];
    const r1 = last[1];
    const by10 = rule === '5-10';
    // one row of square centers at a time: where the sight polygon's edges cross that row, sorted, so each square is a
    // binary search instead of a walk around the whole polygon (same even-odd test as inPolygon)
    const rows = new Map();
    const crossings = (r, py) => {
      const xs = [];
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const yi = poly[i][1];
        const yj = poly[j][1];
        if ((yi > py) !== (yj > py)) {
          const xi = poly[i][0];
          xs.push(((poly[j][0] - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
        }
      }
      xs.sort((a, b) => a - b);
      rows.set(r, xs);
      return xs;
    };
    const inPoly = (c, r) => {
      const px = ox + (c + 0.5) * g;
      const py = oy + (r + 0.5) * g;
      const b = poly.bbox;
      if (px < b[0] || px > b[2] || py < b[1] || py > b[3]) return false;
      const xs = rows.get(r) || crossings(r, py);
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
    // the distance to the nearest square the token stands on (they fill a block, so that is a clamp)
    const sees = (c, r) => {
      const a = c < c0 ? c0 - c : c > c1 ? c - c1 : 0;
      const b = r < r0 ? r0 - r : r > r1 ? r - r1 : 0;
      const mx = a > b ? a : b;
      if ((by10 ? 5 * (mx + Math.floor((a > b ? b : a) / 2)) : 5 * mx) > ft) return false;
      return !poly || inPoly(c, r);
    };
    const reachCells = Math.ceil(ft / 5) + Math.max(1, Math.round(tok.size || 1));
    return { sees, c: Math.floor((cx - ox) / g), r: Math.floor((cy - oy) / g), max: reachCells };
  }
  // Grid cells [c, r] that player tokens can see
  function visibleCells(tokens, grid, walls, opts) {
    const list = Array.isArray(tokens) ? tokens : tokens ? [tokens] : [];
    const rule = (opts && opts.rule) || '5';
    const defaultFt = opts && opts.defaultVisionFt != null ? opts.defaultVisionFt : 60;
    const seen = list.length > 1 ? new Set() : null;
    const out = [];
    list.forEach((tok) => {
      if (!tok) return;
      const ft = Math.max(0, Number(tok.vision != null ? tok.vision : defaultFt));
      const [cx, cy] = tokenCenter(tok, grid);
      const rad = visionRadiusPx(tok, grid, defaultFt);
      const eye = eyesOf(tok, grid, wallsNear(cx, cy, rad, walls), ft, rad, rule);
      for (let c = eye.c - eye.max; c <= eye.c + eye.max; c++) {
        for (let r = eye.r - eye.max; r <= eye.r + eye.max; r++) {
          if (!eye.sees(c, r)) continue;
          if (seen) {
            const key = c + ',' + r;
            if (seen.has(key)) continue;
            seen.add(key);
          }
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
    'disciple', 'supremeHealing', 'songOfRest', 'speeds', 'passives', 'casts', 'hdPools', 'classes', 'senses', 'defenses', 'advs', 'profs', 'carry', 'armor', 'shield', 'exh', 'picked', 'traitNames', 'raceName', 'bgName'];
  // the parts of a hero the numbers are worked out from (not hit points, used slots, notes and the like)
  const BUILD_KEYS = ['cls', 'subclass', 'level', 'race', 'subrace', 'background', 'base', 'asi', 'raceChoice', 'raceSkills', 'bgSkills', 'skills', 'expertise', 'armor', 'shield',
    'weapons', 'feats', 'styles', 'picks', 'hpMode', 'hpManual', 'ancestry', 'acBonus', 'speedBonus', 'customRes', 'fx', 'multi', 'adj', 'over', 'exh', 'attacks', 'skillAs', 'moreTools', 'moreLangs', 'hpRolls', 'raceFree', 'raceAb'];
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
    const gear = (Array.isArray(ch.inv) ? ch.inv : []).filter((it) => it && it.eq && !it.hb && (it.g || it.fx)).map((it) => [it.g || '', it.fx || 0]);
    if (gear.length) o.gear = gear;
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
    // what a homebrew entry says about an advantage or resistance is its wording too
    ['advs', 'defenses'].forEach((k) => (o[k] = (d[k] || []).map((x) => (x.b ? x : Object.assign({}, x, { when: '' })))));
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
  // People take a book to any AI chat with the text of bookPrompt, then paste or open the answer here.
  // parseBookAnswer finds the entries in that answer (whole JSON, several code blocks, or an
  // answer cut off part way); bookEntry turns one into a homebrew draft for the review screen and
  // says which parts it refers to but didn't bring along.
  const BOOK_KIND = {
    feat: 'feat', feats: 'feat', item: 'item', items: 'item', magicitem: 'item', magicitems: 'item', wondrousitem: 'item', gear: 'item', equipment: 'item', weapon: 'item', armor: 'item',
    spell: 'spell', spells: 'spell', cantrip: 'spell', cantrips: 'spell', monster: 'monster', monsters: 'monster', creature: 'monster',
    creatures: 'monster', statblock: 'monster', npc: 'monster', npcs: 'monster', subclass: 'subclass', subclasses: 'subclass',
    archetype: 'subclass', class: 'class', classes: 'class', race: 'race', races: 'race', species: 'race', subrace: 'race', subraces: 'race', lineage: 'race', lineages: 'race',
    background: 'background', backgrounds: 'background', list: 'list', lists: 'list', optionlist: 'list',
  };
  const bookKindOf = (k) => own(BOOK_KIND, String(k || '').toLowerCase().replace(/[^a-z]/g, '')) || null;
  function bookPrompt(opts) {
    const o = opts || {};
    const book = String(o.book || '').replace(/["\\\n\r]/g, ' ').trim().slice(0, 80) || 'the book I give you';
    const origin = o.origin === 'official' ? 'official' : 'homebrew';
    return [
      `Tavern Table book file format, version 2. To make the file with an AI chat, give it the book and these instructions. To write it yourself, follow the same shape.`,
      '',
      `Task: read ${book === 'the book I give you' ? book : '"' + book + '"'}, find every feat, item, spell, monster (or NPC stat block), subclass, class, race (species) and background in it, and write each one out WHOLE as JSON in the shape below.`,
      '',
      'Rules:',
      '- Only include what is really in the book. Never invent an entry or a number. If the book doesn\'t give a value, leave that field out.',
      '- Copy game numbers exactly: levels, dice, damage, AC, hit points, ranges, save DCs, challenge ratings.',
      '- Every "desc" explains the entry COMPLETELY, in your own words: each thing it does, with every number, range, duration, action, limit, condition and exception. A player should never need to open the book. Use as many sentences as that takes; don\'t shorten it to a summary, and don\'t copy the book\'s sentences.',
      '- Bring everything an entry refers to. If a subclass gives dice or points to spend, add them as a "resource". If it lets the player choose from a list (maneuvers, runes, totems, techniques, disciplines…), add an "options" effect with EVERY option in that list, each with its own full "desc", even when the list is printed elsewhere in the book.',
      '- Include every level at which a class or subclass gives something, up to 20.',
      '- Skip adventures and general rules text.',
      '- Answer with one JSON code block and nothing else. If you run out of room, stop after a complete entry, and when I say "continue", send the next entries as a new JSON block in the same shape.',
      '',
      'The JSON:',
      `{"type":"tavern-table-book","v":2,"book":"${book === 'the book I give you' ? 'BOOK TITLE' : book}","origin":"${origin}","items":[ ...entries... ]}`,
      '',
      'Each entry has "kind" and "name" plus the fields for its kind:',
      '- feat: {"kind":"feat","name":"","req":"prerequisite, if any","desc":"","act":"action|bonus|reaction|other (only if it is used actively)","effects":[]}',
      '- item (magic items and ordinary gear): {"kind":"item","name":"","desc":"","rarity":"mundane|common|uncommon|rare|very rare|legendary|artifact","type":"Wondrous item","attune":true|false,"attuneBy":"by a wizard","wt":3,"cost":"50 gp","weapon":"longsword (the ordinary weapon it is, if one)","weaponDef":{"dmg":"1d8","vers":"1d10","ty":"slashing","cat":"Simple|Martial","rng":"Melee|Ranged","props":["finesse","light"],"range":"20/60"} (only for a weapon that isn\'t an ordinary one),"armor":"chain-mail (the ordinary armor it is, or shield)","armorDef":{"cat":"Light|Medium|Heavy","base":14,"dex":true,"max":2,"str":13,"stealth":false},"act":"action","costRes":"Charges","costN":1,"roll":"2d6","effects":[ charges as a "resource", bonuses, spells it casts ]}',
      '- spell: {"kind":"spell","name":"","desc":"","lvl":0-9 (0 = cantrip),"school":"Evocation","cls":["wizard","sorcerer"],"time":"1 action","range":"60 feet","comp":"V, S, M (what it needs)","dur":"Instantaneous","conc":false,"ritual":false,"atk":"melee|ranged (only for a spell attack)","save":"str|dex|con|int|wis|cha","saveOn":"half|none","dmg":"8d6","dmgType":"fire","dmgUp":"1d6 (extra per slot level above)","heal":"1d8+MOD","healUp":"1d8","area":"circle|cone|cube|line","areaSize":20,"higher":"casting at higher levels"}',
      '- monster: {"kind":"monster","name":"","desc":"","size":"Tiny|Small|Medium|Large|Huge|Gargantuan","type":"undead","align":"chaotic evil","ac":15,"acn":"natural armor","hp":45,"hd":"6d10+12","speed":"30 ft., fly 60 ft.","abil":[STR,DEX,CON,INT,WIS,CHA],"cr":"1/2","saves":{"dex":5},"skills":"Stealth +5","senses":"darkvision 60 ft., passive Perception 12","lang":"Common","vul":"","res":"","imm":"","cimm":"","traits":[{"n":"","d":""}],"actions":[{"n":"Bite","d":"","hit":5,"dmg":"2d6+3","dmgType":"piercing","save":"dex","dc":13,"saveOn":"half","area":"cone","areaSize":15}],"legend":[{"n":"","d":""}],"react":[{"n":"","d":""}]}',
      '- subclass: {"kind":"subclass","name":"","desc":"","cls":"fighter (the class it belongs to)","casting":{"type":"third|half|full","ab":"int","list":"wizard","cantrips":"3:2, 10:3","known":"3:3, 4:4, 7:5"} (only if it gives spellcasting to a class without it),"features":[FEATURE, ...]}',
      '- class: {"kind":"class","name":"","desc":"","hd":10,"saves":["str","con"],"armor":["Light","Medium","Heavy","Shield"],"weapons":"simple|martial|none","tools":["Smith\'s Tools"],"skillsChoose":2,"skills":["athletics","perception"],"cast":"none|full|half|third|pact","castAb":"int","cantrips":"1:3, 4:4, 10:5","known":"1:4, 2:5 (only if it knows a fixed number of spells)","spellList":"wizard (if it uses another class\'s list)","subLevel":3,"subName":"Path","subLevels":"3, 7, 10, 15, 18","table":[{"n":"a column of the class table","v":"1:d6, 5:d8"}],"gear":"starting equipment","features":[FEATURE, ...]}',
      '- race: {"kind":"race","name":"","parent":"elf (only for a subrace)","desc":"age, looks, size, how they live","speed":30,"size":"Medium","bonus":{"dex":2},"langs":["Common","Elvish"],"features":[{"name":"a trait","desc":"","effects":[]}]}',
      '- background: {"kind":"background","name":"","desc":"","skills":["insight","religion"],"tools":["Disguise Kit"],"langs":1 (how many to choose),"gear":"equipment it gives","gp":15,"features":[{"name":"","desc":""}],"traits":["personality trait"],"ideals":[""],"bonds":[""],"flaws":[""]}',
      '',
      'FEATURE: {"lvl":3,"name":"","desc":"","act":"action|bonus|reaction|other (only if it is used actively)","costRes":"name of the resource it spends","costN":1,"roll":"2d8+WIS","save":"wis","dcAb":"str/dex","saveOn":"half|none","note":"range or limit in a few words","effects":[EFFECT, ...]}',
      '',
      'EFFECT, for feats, items, features and options. Any number may grow with level: "3:4, 7:5, 15:6" means 4 from level 3, 5 from level 7, 6 from level 15. Any effect may have "lvl" (it starts at that level).',
      '{"t":"resource","name":"Lantern dice","max":"3:4, 7:5, 15:6 | pb | wis | 2*level","die":"3:d8, 10:d10 (if it is a pool of dice)","reset":"short|long|dawn|never","regain":"1d6+1 (if not all come back)","join":true (a feat that adds to a pool of the same name)}',
      '{"t":"options","label":"Lantern tricks","n":"3:3, 7:5, 10:7 (how many are known at each level)","swap":"when one may be replaced","res":"Lantern dice (what using one costs)","dcAb":"str/dex","options":[{"name":"Dazzle","desc":"the full rules of this option","act":"action|bonus|reaction|other","costN":1,"roll":"DIE+CHA (DIE = one die of the pool)","save":"con","min":7 (level needed),"req":"other requirement","effects":[]}]}   Use "list":"NAME" in place of "options" to reuse a list that another entry has.',
      '{"t":"spells","list":["bless","shield"],"lvl":3} (always prepared)   {"t":"spells","mode":"choose","count":2,"from":"wizard|any","maxLvl":1,"ab":"int","free":true}   add "costRes":"Charges","costN":2 when casting it spends something',
      '{"t":"ability","ab":"str","n":1}  {"t":"abilityChoice","n":1,"count":1,"from":["str","dex"]}  {"t":"abilitySet","ab":"str","n":19}  {"t":"ac","n":1}  {"t":"unarmored","base":13,"ab":"con"}  {"t":"speed","n":10}  {"t":"speedType","k":"fly|swim|climb|burrow","n":30}  {"t":"init","n":5}  {"t":"hp","n":5}  {"t":"hpPerLevel","n":2}  {"t":"save","ab":"all","n":1}  {"t":"saveProf","ab":"wis"}  {"t":"skillProf","sk":"perception"}  {"t":"skillChoice","n":2,"from":[]}  {"t":"skill","sk":"stealth","n":2}  {"t":"expertise","n":1}  {"t":"passive","n":5}',
      '{"t":"armorProf","cat":"Medium"}  {"t":"weaponProf","w":"martial|longsword"}  {"t":"tool","name":"Thieves\' Tools"}  {"t":"toolChoice","n":1}  {"t":"lang","name":"Elvish"}  {"t":"langChoice","n":1}  {"t":"sense","k":"darkvision|blindsight|tremorsense|truesight","n":60}  {"t":"resist","ty":"fire","k":"res|imm|vul|cond"}  {"t":"adv","on":"save:con|check:str|skill:stealth|init|death|conc","k":"adv|dis","when":"against poison"}',
      '{"t":"attack","when":"always|toggle","filter":"any|melee|ranged|heavy|finesse|light|thrown|unarmed|spell|item (this item only)","hit":1,"dmg":"1d6","dmgType":"fire"}  {"t":"extraAttack","n":1}  {"t":"crit","min":19}  {"t":"spellDc","n":1}  {"t":"carry","n":2}  {"t":"note","text":"anything else worth seeing on the sheet"}',
      '',
      'Before you answer, check each entry: is every option, die, charge, spell and level it mentions really in the JSON?',
    ].join('\n');
  }
  // an invented entry of each kind that uses every part of the format (the sample file)
  function bookSample() {
    return { type: 'tavern-table-book', v: 2, book: 'Sample book', origin: 'homebrew', items: [
      { kind: 'subclass', name: 'Order of the Lantern', desc: 'Fighters who carry a living flame into dark places and shape it in battle.', cls: 'fighter', features: [
        { lvl: 3, name: 'Lantern Fire', desc: 'You keep a small living flame and learn to throw its light into a fight. You have four lantern dice, which are d8s. You spend one whenever you use a lantern trick. You get all of them back when you finish a short or long rest. You have one more die from level 7 and another from level 15, and the dice become d10s at level 10 and d12s at level 18.', effects: [
          { t: 'resource', name: 'Lantern dice', max: '3:4, 7:5, 15:6', die: '3:d8, 10:d10, 18:d12', reset: 'short' },
          { t: 'options', label: 'Lantern tricks', n: '3:2, 7:3, 10:4, 15:5', swap: 'Each time you learn a new trick, you can also swap one you know for another.', res: 'Lantern dice', dcAb: 'str/dex', options: [
            { name: 'Dazzle', desc: 'When you hit a creature with a weapon attack, you can spend one lantern die to add it to the damage. The target makes a Constitution save. If it fails, it is blinded until the end of its next turn.', act: 'other', roll: 'DIE', save: 'con' },
            { name: 'Guiding Glow', desc: 'As a bonus action, spend one lantern die and point at a friend you can see within 60 feet. They add the die to one attack roll they make before your next turn starts.', act: 'bonus', roll: 'DIE' },
            { name: 'Warm Ward', desc: 'When a creature you can see within 30 feet takes damage, use your reaction to spend one lantern die. The damage drops by the die plus your Constitution modifier.', act: 'reaction', roll: 'DIE+CON' },
            { name: 'Flare Step', desc: 'As a bonus action, spend one lantern die to move up to half your speed without opportunity attacks. Until your next turn starts, your armor class goes up by 1.', act: 'bonus' },
            { name: 'Beacon', desc: 'As an action, spend one lantern die to fill a 20-foot radius around you with bright light for 10 minutes. Hidden and invisible creatures inside it are outlined and can’t benefit from being unseen.', act: 'action', min: 7 },
          ] },
        ] },
        { lvl: 3, name: 'Lamp Keeper', desc: 'You learn to work with fire and glass. You are proficient with one kind of artisan’s tools of your choice, and you never lose your way in the dark.', effects: [{ t: 'toolChoice', n: 1 }] },
        { lvl: 7, name: 'Eyes of the Flame', desc: 'You see in darkness out to 60 feet as if it were dim light.', effects: [{ t: 'sense', k: 'darkvision', n: 60 }] },
        { lvl: 10, name: 'Unwavering', desc: 'You have advantage on saving throws against being blinded or frightened.', effects: [{ t: 'adv', on: 'save', when: 'against being blinded or frightened' }] },
        { lvl: 15, name: 'Rekindle', desc: 'When you roll initiative and have no lantern dice left, you get one back.' },
        { lvl: 18, name: 'Undying Light', desc: 'You are resistant to necrotic and radiant damage, and your light can’t be put out by magic.', effects: [{ t: 'resist', ty: 'necrotic' }, { t: 'resist', ty: 'radiant' }] },
      ] },
      { kind: 'feat', name: 'Quick Reflexes', desc: 'You react faster than most. You get +2 to initiative, you raise Dexterity or Wisdom by 1 (up to 20), and once per turn you can stand up from prone using only 5 feet of movement.', effects: [{ t: 'init', n: 2 }, { t: 'abilityChoice', n: 1, count: 1, from: ['dex', 'wis'] }] },
      { kind: 'feat', name: 'Lantern Initiate', desc: 'You pick up a little of the lantern keepers’ art. You learn two lantern tricks of your choice and get one lantern die, a d6, to spend on them. It comes back when you finish a short or long rest. If you already have lantern dice, you have one more of those instead.', effects: [{ t: 'resource', name: 'Lantern dice', max: 1, die: 'd6', reset: 'short', join: true }, { t: 'options', label: 'Lantern tricks', n: 2, res: 'Lantern dice', dcAb: 'str/dex', list: 'Lantern tricks' }] },
      { kind: 'item', name: 'Ember Ring', desc: 'A ring of dull red metal that is always warm. While you wear it and are attuned to it, you get +1 to armor class and are resistant to cold damage. It holds 3 charges. As an action you can spend 1 charge to throw a spark at a creature within 60 feet, which takes 2d6 fire damage. The ring gets 1d3 charges back every day at dawn.', rarity: 'uncommon', type: 'Ring', attune: true, wt: 0, act: 'action', costRes: 'Charges', costN: 1, roll: '2d6', note: 'Range 60 ft, fire', effects: [{ t: 'ac', n: 1 }, { t: 'resist', ty: 'cold' }, { t: 'resource', name: 'Charges', max: 3, reset: 'dawn', regain: '1d3' }] },
      { kind: 'spell', name: 'Spark Bolt', desc: 'A bolt of sparks streaks at one creature in range. Make a ranged spell attack. On a hit the target takes 2d8 lightning damage and can’t take reactions until its next turn starts.', lvl: 1, school: 'Evocation', cls: ['wizard', 'sorcerer'], time: '1 action', range: '60 feet', comp: 'V, S', dur: 'Instantaneous', atk: 'ranged', dmg: '2d8', dmgType: 'lightning', dmgUp: '1d8', higher: 'The damage grows by 1d8 for each slot level above 1st.' },
      { kind: 'monster', name: 'Cinder Rat', desc: 'A rat with smouldering fur that nests in old ovens.', size: 'Tiny', type: 'beast', align: 'unaligned', ac: 12, hp: 7, hd: '2d4+2', speed: '30 ft.', abil: [4, 14, 12, 2, 10, 4], cr: '1/8', senses: 'darkvision 30 ft., passive Perception 10', lang: '—', traits: [{ n: 'Warm Fur', d: 'It takes no damage from mild heat.' }], actions: [{ n: 'Bite', d: 'Melee weapon attack, reach 5 ft., one target.', hit: 4, dmg: '1d4+2', dmgType: 'fire' }] },
      { kind: 'race', name: 'Glowkin', desc: 'Small, quiet people whose skin gives off a faint light. They grow up by the age of 15 and live about 90 years. They stand between 3 and 4 feet tall.', speed: 25, size: 'Small', bonus: { wis: 2, dex: 1 }, langs: ['Common'], features: [{ name: 'Inner Light', desc: 'As a bonus action you can shed bright light for 10 feet and dim light for another 10 feet, or stop.', act: 'bonus' }, { name: 'Night Eyes', desc: 'You see in darkness out to 60 feet.', effects: [{ t: 'sense', k: 'darkvision', n: 60 }] }, { name: 'Many Tongues', desc: 'You speak one more language of your choice.', effects: [{ t: 'langChoice', n: 1 }] }] },
      { kind: 'background', name: 'Lamp Carrier', desc: 'You lit the streets of a town and saw what moved in them at night.', skills: ['perception', 'stealth'], tools: ['Tinker\'s Tools'], langs: 1, gear: 'a hooded lantern, 5 flasks of oil, traveler’s clothes, and a pouch', gp: 10, features: [{ name: 'Night Paths', desc: 'You know the back streets of any town you spend a day in, and can lead friends through them twice as fast as the main road.' }], traits: ['I hum while I work.'], ideals: ['Safety. Nobody should walk home in the dark.'], bonds: ['I still carry my first lamp.'], flaws: ['I can’t sleep without a light.'] },
      { kind: 'class', name: 'Lamplighter', desc: 'A keeper of small, steady magic who guards others through the night.', hd: 8, saves: ['int', 'wis'], armor: ['Light'], weapons: 'simple', tools: ['Tinker\'s Tools'], skillsChoose: 2, skills: ['arcana', 'insight', 'perception'], cast: 'half', castAb: 'int', spellList: 'wizard', subLevel: 3, subName: 'Order', subLevels: '3, 7, 15', table: [{ n: 'Lamp light', v: '1:20 ft, 9:40 ft' }], gear: 'a lantern, a staff and leather armor', features: [{ lvl: 1, name: 'Steady Light', desc: 'You can light or put out any lamp you can see within 60 feet, as often as you like.', act: 'bonus' }, { lvl: 5, name: 'Bright Mind', desc: 'You can add your Intelligence modifier to initiative.', effects: [{ t: 'init', n: 'int' }] }] },
    ] };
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
  // one entry from an AI answer -> { kind, doc, notes, gaps } where doc has only the fields the app knows
  // (the caller lays it over the editor's defaults), notes say what was left out or guessed, and gaps say
  // which parts the entry talks about but didn't bring; or { kind: null, skip } for things it can't take.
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
  const slug = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  // {"3":4,"7":5} or [[3,4],[7,5]] is the same as "3:4, 7:5"
  function growOf(v) {
    if (v && typeof v === 'object') return (Array.isArray(v) ? v : Object.entries(v)).filter((p) => Array.isArray(p) && numStr(p[0], 1, 20)).map((p) => numStr(p[0], 1, 20) + ':' + String(p[1]).trim()).join(', ');
    return String(v == null ? '' : v).trim();
  }
  const SUM_OK = /^(?:\s|\d|[+\-*\/().,:×−]|pb|prof(?:iciency)?(?: bonus)?|(?:class )?levels?|lvl|str(?:ength)?|dex(?:terity)?|con(?:stitution)?|int(?:elligence)?|wis(?:dom)?|cha(?:risma)?|cast|modifier|mod|min|max)*$/i;
  // a roll like "DIE+STR", "2d6+PB" or "1:1d6, 11:2d6"; '' when the app can't roll it
  function rollOf(v) {
    const t = growOf(v).replace(/\s+/g, ' ');
    if (!t || t.length > 120) return '';
    const one = (x) => {
      const s = x.replace(/\s+/g, '').replace(/\d*DIE/g, '1d6').replace(/(?:STR|DEX|CON|INT|WIS|CHA|MOD|CAST|PB|LVL|LEVEL)(?:MOD)?/gi, '1');
      return !!parseDice(s);
    };
    const ok = /^\d+\s*:/.test(t) ? t.split(',').every((p) => { const m = /^\s*\d+\s*:\s*(.+)$/.exec(p); return !!m && one(m[1]); }) : one(t);
    return ok ? t.slice(0, 80) : '';
  }
  const ACT_OF = { action: 'action', 'bonus action': 'bonus', bonus: 'bonus', reaction: 'reaction', other: 'other', special: 'other', free: 'other', 'free action': 'other', none: '' };
  // how something is used: action, cost, roll, save (features, options, feats and items share these fields)
  function useOfRaw(raw, notes, name) {
    const u = { act: own(ACT_OF, String(raw.act || '').toLowerCase().trim()) || '', costRes: txt(raw.costRes || raw.cost && typeof raw.cost === 'string' && raw.act && !/\d\s*[gscep]p/i.test(raw.cost) ? raw.costRes || raw.cost : '', 60), costN: '', roll: '', note: txt(raw.note, 160) };
    if (raw.costN != null && raw.costN !== '') u.costN = numStr(raw.costN, 0, 99);
    if (raw.roll != null && raw.roll !== '') {
      u.roll = rollOf(raw.roll);
      if (!u.roll) notes.push(`“${name}”: the roll “${txt(raw.roll, 24)}” isn’t one the app can make; it’s in the text only.`);
    }
    if (boolOf(raw.heal)) u.heal = true;
    if (raw.save) u.save = abOf(raw.save);
    if (raw.saveOn === 'half' || raw.saveOn === 'none') u.saveOn = raw.saveOn;
    if (raw.dc != null && raw.dc !== '' && numStr(raw.dc, 1, 40)) u.dc = numStr(raw.dc, 1, 40);
    if (raw.dcAb) u.dcAb = String(raw.dcAb).split(/[^A-Za-z]+/).map(abOf).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('/');
    if (!u.act && (u.roll || u.costRes || u.save)) u.act = 'other';
    return u;
  }
  const skillOf = (v, R) => {
    const k = String(v || '').toLowerCase().trim().replace(/[\s_]+/g, '-');
    return R && own(R.skills, k) ? k : '';
  };
  const damageOf = (v) => {
    const t = String(v || '').toLowerCase().replace(/ damage$/, '').trim();
    return DAMAGE_TYPES.includes(t) ? t : '';
  };
  const catOf = (v) => ['Light', 'Medium', 'Heavy', 'Shield'].find((c) => c.toLowerCase() === String(v || '').toLowerCase().replace(/ armors?$/, '').replace(/s$/, '').trim()) || '';
  // options lists named in a set of raw entries ("Lantern tricks" -> its options), so other entries can point at them
  function bookLists(raws) {
    const out = {};
    const keep = (label, list) => {
      const k = String(label || '').toLowerCase().trim();
      if (k && Array.isArray(list) && list.length && !(own(out, k) && out[k].length >= list.length)) out[k] = list;
    };
    const walk = (x, depth) => {
      if (!x || typeof x !== 'object' || depth > 8) return;
      if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
      if (Array.isArray(x.options)) keep(x.label || x.name, x.options);
      ['effects', 'features', 'items'].forEach((k) => walk(x[k], depth + 1));
    };
    walk(raws, 0);
    return out;
  }
  function bookEffects(list, R, notes, ctx, inOption) {
    const c = ctx || {};
    const out = [];
    const gap = (t) => (c.gaps ? c.gaps.push(t) : notes.push(t));
    (Array.isArray(list) ? list : []).slice(0, 24).forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const t = String(raw.t || raw.type || '');
      if (!EFFECT_TYPES.includes(t) || (t === 'options' && inOption)) {
        notes.push(`Left out an effect the app can't read (${txt(t || 'no type', 20)}).`);
        return;
      }
      const e = { t };
      if (numStr(raw.lvl, 1, 20) && raw.lvl != null) e.lvl = Number(numStr(raw.lvl, 1, 20));
      const num = (k, lo, hi, dflt) => {
        const v = growOf(raw[k]);
        if (!v) {
          if (dflt !== undefined) e[k] = dflt;
          return;
        }
        if (/^[+-]?\d+(\.\d+)?$/.test(v)) e[k] = clamp(Math.round(Number(v)), lo, hi);
        else if (SUM_OK.test(v) && v.length <= 80) e[k] = v;
        else e[k] = numStr(v, lo, hi) ? Number(numStr(v, lo, hi)) : dflt === undefined ? 0 : dflt;
      };
      switch (t) {
        case 'resource': {
          e.name = txt(raw.name || 'Uses', 60);
          const m = growOf(raw.max).toLowerCase();
          if (m === 'pb' || /^prof/.test(m)) e.max = 'pb';
          else if (/^\d+$/.test(m)) e.max = String(clamp(Number(m), 1, 999));
          else if (abOf(m) && !/[:+*\/\d]/.test(m)) e.max = abOf(m);
          else if (m && SUM_OK.test(m) && m.length <= 80) e.max = m;
          else {
            e.max = numStr(m, 1, 999) || '1';
            gap(`“${e.name}” came without a number the app can read, so it has ${e.max}. Check it.`);
          }
          e.reset = RESETS.includes(raw.reset) ? raw.reset : 'long';
          if (cleanRegain(raw.regain)) e.regain = cleanRegain(raw.regain);
          const die = growOf(raw.die).replace(/\b1d/gi, 'd');
          if (die && dieAt(die, 20)) e.die = txt(die, 80);
          else if (die) notes.push(`“${e.name}”: the die “${txt(die, 20)}” isn’t one the app knows.`);
          if (boolOf(raw.join)) e.join = true;
          if (raw.desc) e.desc = txt(raw.desc, 1000);
          break;
        }
        case 'options': {
          e.label = txt(raw.label || raw.name || 'Options', 60);
          const n = growOf(raw.n);
          e.n = /^\d+\s*:/.test(n) ? txt(n, 100) : Number(numStr(n, 1, 60) || 1);
          if (/\d+\s*:/.test(growOf(raw.more))) e.more = txt(growOf(raw.more), 80);
          if (raw.swap) e.swap = txt(raw.swap, 300);
          if (raw.res || raw.costRes) e.res = txt(raw.res || raw.costRes, 60);
          if (raw.dcAb) e.dcAb = String(raw.dcAb).split(/[^A-Za-z]+/).map(abOf).filter(Boolean).join('/');
          let opts = Array.isArray(raw.options) ? raw.options : [];
          const ref = raw.list || (typeof raw.options === 'string' ? raw.options : '');
          if (!opts.length && (ref || e.label)) {
            opts = own(c.lists, String(ref || e.label).toLowerCase().trim()) || [];
            if (!opts.length) gap(`The list “${txt(ref || e.label, 60)}” isn’t in this file, so there’s nothing to choose from yet. Ask for that list too.`);
          }
          const seen = {};
          e.options = opts.slice(0, 120).filter((o) => o && (o.name || o.n)).map((o) => {
            const name = txt(o.name || o.n, 60);
            let id = 'o-' + (slug(name) || 'x');
            if (own(seen, id)) id += '-' + ++seen[id];
            else seen[id] = 1;
            const row = Object.assign({ id, name, desc: txt(o.desc || o.d || o.description, 6000) }, useOfRaw(o, notes, name), { effects: bookEffects(o.effects, R, notes, c, true) });
            if (numStr(o.min, 1, 20) && o.min != null) row.min = numStr(o.min, 1, 20);
            if (o.req) row.req = txt(o.req, 200);
            return row;
          });
          const bare = e.options.filter((o) => o.desc.length < 25);
          if (bare.length) gap(`${bare.length === e.options.length ? 'None' : bare.length} of the ${e.options.length} “${e.label}” ${bare.length === e.options.length ? 'have an' : bare.length === 1 ? 'has no' : 'have no'} explanation${bare.length < e.options.length ? ': ' + bare.slice(0, 5).map((o) => o.name).join(', ') + (bare.length > 5 ? '…' : '') : ''}.`);
          const most = Math.max(...Array.from({ length: 20 }, (x, i) => optionCount(e, i + 1)));
          if (e.options.length && most > e.options.length) gap(`Heroes can choose up to ${most} “${e.label}”, but only ${e.options.length} came with it.`);
          break;
        }
        case 'spells': {
          const ids = [];
          const add = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).forEach((x) => {
            const name = txt(typeof x === 'object' && x ? x.name : x, 60).trim();
            if (!name) return;
            const id = c.spellId ? c.spellId(name) : slug(name);
            if (id) ids.push(id);
            else gap(`It gives the spell “${name}”, which isn’t in the app or this file.`);
          });
          const common = () => {
            const o = {};
            if (abOf(raw.ab)) o.ab = abOf(raw.ab);
            if (boolOf(raw.free)) o.free = true;
            if (raw.costRes) o.costRes = txt(raw.costRes, 60);
            if (raw.costN != null && numStr(raw.costN, 0, 99)) o.costN = Number(numStr(raw.costN, 0, 99));
            if (raw.note) o.note = txt(raw.note, 120);
            return o;
          };
          // {"byLevel":{"3":["bless"],"5":["aid"]}}: one always-prepared list for each level
          if (raw.byLevel && typeof raw.byLevel === 'object') {
            Object.keys(raw.byLevel).slice(0, 20).forEach((l) => {
              ids.length = 0;
              add(raw.byLevel[l]);
              if (ids.length) out.push(Object.assign({ t, mode: 'fixed', list: ids.slice(0, 40), lvl: Number(numStr(l, 1, 20) || 1) }, common()));
            });
            return;
          }
          Object.assign(e, common());
          if (raw.mode !== 'choose' && (raw.list || raw.spells)) {
            add(raw.list || raw.spells);
            if (!ids.length) return;
            e.mode = 'fixed';
            e.list = ids.slice(0, 40);
          } else {
            e.mode = 'choose';
            num('count', 1, 20, 1);
            e.from = !raw.from || raw.from === 'any' ? 'any' : classIdOf(raw.from, R, c.classIds) || 'any';
            e.maxLvl = raw.maxLvl == null || raw.maxLvl === 'slot' ? (raw.maxLvl === 'slot' ? 'slot' : '1') : numStr(raw.maxLvl, 0, 9) || '1';
            if (SCHOOLS.includes(titleWord(raw.school))) e.school = titleWord(raw.school);
          }
          break;
        }
        case 'ability': case 'abilitySet':
          e.ab = abOf(raw.ab) || 'str';
          num('n', t === 'ability' ? -4 : 1, 30, 1);
          if (numStr(raw.cap, 20, 30) && raw.cap) e.cap = Number(numStr(raw.cap, 20, 30));
          break;
        case 'abilityChoice':
          num('n', 1, 4, 1);
          num('count', 1, 6, 1);
          if (Array.isArray(raw.from)) e.from = raw.from.map(abOf).filter(Boolean);
          break;
        case 'save': case 'saveProf':
          e.ab = String(raw.ab).toLowerCase() === 'all' && t === 'save' ? 'all' : abOf(raw.ab) || 'str';
          if (t === 'save') num('n', -10, 10, 1);
          break;
        case 'skillProf': case 'skill':
          e.sk = t === 'skill' && String(raw.sk).toLowerCase() === 'all' ? 'all' : skillOf(raw.sk, R);
          if (t === 'skill') num('n', -20, 20, 1);
          if (!e.sk) return notes.push('Left out a skill proficiency the app doesn\'t know.');
          break;
        case 'skillChoice':
          num('n', 1, 18, 1);
          e.from = (Array.isArray(raw.from) ? raw.from : []).map((x) => skillOf(x, R)).filter(Boolean);
          break;
        case 'attack':
          e.when = raw.when === 'toggle' ? 'toggle' : 'always';
          e.filter = ATTACK_FILTERS.includes(raw.filter) ? raw.filter : 'any';
          num('hit', -20, 60, 0);
          if (raw.dmg != null && raw.dmg !== '') e.dmg = txt(growOf(raw.dmg).replace(/^\+/, ''), 60);
          if (raw.dmgType) e.dmgType = damageOf(raw.dmgType);
          if (boolOf(raw.adv)) e.adv = true;
          break;
        case 'crit':
          e.min = String(raw.min) === '18' ? '18' : /^\d+\s*:/.test(growOf(raw.min)) ? txt(growOf(raw.min), 40) : '19';
          break;
        case 'armorProf':
          e.cat = catOf(raw.cat) || 'Light';
          break;
        case 'unarmored':
          e.ab = abOf(raw.ab) || 'dex';
          if (numStr(raw.base, 5, 25) && raw.base) e.base = Number(numStr(raw.base, 5, 25));
          if (raw.dex === false) e.dex = false;
          break;
        case 'checkHalf':
          e.abs = (Array.isArray(raw.abs) ? raw.abs : []).map(abOf).filter(Boolean);
          break;
        case 'speedType':
          if (!MOVES.includes(raw.k)) return notes.push('Left out a way of moving the app doesn’t know.');
          e.k = raw.k;
          e.n = numStr(raw.n, 5, 300) ? Number(numStr(raw.n, 5, 300)) : 'walk';
          break;
        case 'sense':
          if (!SENSES.includes(String(raw.k).toLowerCase())) return notes.push('Left out a sense the app doesn’t know.');
          e.k = String(raw.k).toLowerCase();
          num('n', 5, 600, 60);
          break;
        case 'resist':
          e.k = ['res', 'imm', 'vul', 'cond'].includes(raw.k) ? raw.k : 'res';
          e.ty = damageOf(raw.ty) || txt(raw.ty, 80).toLowerCase();
          if (raw.when) e.when = txt(raw.when, 80);
          if (!e.ty) return;
          break;
        case 'adv':
          e.on = txt(raw.on, 40).toLowerCase().replace(/\s+/g, '-');
          e.k = raw.k === 'dis' ? 'dis' : 'adv';
          if (raw.when) e.when = txt(raw.when, 160);
          if (!e.on) return;
          break;
        case 'weaponProf': {
          const w = String(raw.w || '').toLowerCase().replace(/ weapons?$/, '').trim().replace(/\s+/g, '-');
          if (!/^(simple|martial)$/.test(w) && !(R && own(R.weapons, w))) return notes.push(`Left out training with “${txt(raw.w, 30)}”: the app doesn’t have that weapon.`);
          e.w = w;
          break;
        }
        case 'tool': case 'lang':
          e.name = txt(raw.name, 60);
          if (!e.name) return;
          break;
        case 'toolChoice': case 'langChoice':
          num('n', 1, 10, 1);
          if (Array.isArray(raw.from)) e.from = raw.from.map((x) => txt(x, 60)).filter(Boolean).slice(0, 60);
          break;
        case 'note':
          e.text = txt(raw.text, 300);
          if (!e.text) return;
          break;
        default: // ac, speed, init, hp, hpPerLevel, passive, expertise, extraAttack, spellDc, carry
          num('n', -200, 200, 1);
      }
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
  /* what an item's own words say it does: charges, plain bonuses, attunement. For SRD magic items, and for
     imported ones whose file left the mechanics out. Only sentences that can mean one thing are read. */
  function itemMechanics(name, type, desc) {
    const d = String(desc || '').replace(/\s+/g, ' ');
    const fx = [];
    const out = { effects: fx, attune: /requires attunement/i.test(type + ' ' + d) };
    const ch = /\b(?:has|have|holds|with|contains|containing) (\d+d\d+(?: ?[+-] ?\d+)?|\d+) charges\b/i.exec(d);
    if (ch) {
      const r = { t: 'resource', name: 'Charges', max: String(/d/.test(ch[1]) ? (maxExpr(ch[1].replace(/\s/g, '')) || 1) : Number(ch[1])), reset: 'never' };
      const back = /\bregains? (all|\d+d\d+(?: ?[+-] ?\d+)?|\d+)(?: of its)? (?:expended |spent )?charges?(?: (?:that (?:are|were) (?:expended|spent)))? (?:each day |every day |daily )?at (?:dawn|dusk|the next dawn)/i.exec(d) || /\bregains? (all|\d+d\d+(?: ?[+-] ?\d+)?|\d+) (?:expended |spent )?charges? (?:daily|each day|every day)/i.exec(d);
      if (back) {
        r.reset = 'dawn';
        if (back[1] !== 'all') r.regain = cleanRegain(back[1]);
      }
      fx.push(r);
    }
    // "+1 bonus to attack and damage rolls" with "this magic weapon": the variant's own number wins over a general text
    const plus = /,\s*\+([123])\b/.exec(name);
    const bonus = /\+([123]) bonus to attack and damage rolls (?:made )?with (?:this|the) (?:magic |magical )?(?:weapon|sword|bow|dagger|mace|hammer|axe|staff|item)/i.exec(d);
    const isWeapon = /weapon/i.test(type);
    if (isWeapon && (bonus || (plus && /bonus to attack and damage rolls/i.test(d)))) {
      const n = Number(plus ? plus[1] : bonus[1]);
      fx.push({ t: 'attack', when: 'always', filter: 'item', hit: n, dmg: String(n) });
    }
    const armorAc = /\+([123]) bonus to AC\b(?! (?:against|if))/i.exec(d);
    if (/^armor|armor \(|shield/i.test(type) && (plus || armorAc)) fx.push({ t: 'ac', n: Number(plus ? plus[1] : armorAc[1]) });
    else if (!/^armor|armor \(|shield/i.test(type)) {
      const both = /(?<!to )\byou gain a \+([123]) bonus to AC and saving throws/i.exec(d);
      const ac = both || /(?<!to )\byou gain a \+([123]) bonus to AC\b(?! (?:against|if))/i.exec(d);
      if (ac && !/if you are wearing no armor/i.test(d)) fx.push({ t: 'ac', n: Number(ac[1]) });
      if (both) fx.push({ t: 'save', ab: 'all', n: Number(both[1]) });
    }
    const set = /\byour (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score is (\d+)/i.exec(d) || /\byour (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score (?:becomes|changes to) (\d+)/i.exec(d);
    if (set && /while (?:you )?wear/i.test(d)) fx.push({ t: 'abilitySet', ab: abOf(set[1]), n: Number(set[2]) });
    // one sentence that says it plainly: not after an action, not for a while, not a reward for later
    const more = d.search(/additional properties/i);
    (more < 0 ? d : d.slice(0, more)).split(/(?<=[.!?])\s+/).forEach((q) => {
      const res = /\byou have resistance to (acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder) damage/i.exec(q);
      if (res && /while (?:you )?(?:wear|hold|are wear|are hold|this)|while wearing|while holding/i.test(q) && !/\b(?:action|activate|until|for \d+ (?:minute|hour|round))/i.test(q)) fx.push({ t: 'resist', ty: res[1].toLowerCase() });
    });
    const dark = /\byou have darkvision (?:out to a range|within) of (\d+) feet/i.exec(d) || /\bdarkvision out to a range of (\d+) feet/i.exec(d);
    if (dark && /while wearing/i.test(d)) fx.push({ t: 'sense', k: 'darkvision', n: Number(dark[1]) });
    // "cast one of the following spells …: fireball (5 charges), or shield (1 charge)"
    const at = d.search(/following spells\b/i);
    if (at >= 0 && (more < 0 || at < more) && fx.some((e) => e.t === 'resource')) {
      const tail = d.slice(at, at + 900);
      const by = {};
      [...tail.matchAll(/([a-z][a-z'’\/ -]{2,40}?)\s*\((?:[^()]*?,\s*)?(\d+) charges?(?:[^()]*)\)/gi)].forEach((m) => {
        const nm = m[1].replace(/^(?:.*\b(?:following spells(?: from it)?(?: at will)?|dc|bonus)\b[^a-z]*)?/i, '').replace(/^\s*(?:or|and)\s+/i, '').trim();
        if (nm) (by[m[2]] = by[m[2]] || []).push(nm);
      });
      out.spells = by;
    }
    return out;
  }
  // the spells itemMechanics read, as effects; spellId turns a name into a spell's id ('' when there's none)
  function itemSpells(seen, spellId) {
    return Object.keys(seen.spells || {}).map((n) => ({ t: 'spells', mode: 'fixed', list: seen.spells[n].map(spellId).filter(Boolean), costRes: 'Charges', costN: Number(n) })).filter((e) => e.list.length);
  }
  const COINS_CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
  // "50 gp" -> 5000 (copper); 0 when there's no price in it
  function priceCp(v) {
    const m = /([\d,]+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)\b/i.exec(String(v == null ? '' : v));
    return m ? Math.round(Number(m[1].replace(/,/g, '')) * COINS_CP[m[2].toLowerCase()]) : 0;
  }
  // trackers a hero of a class has anyway, so a feature may spend them without bringing them
  const CLASS_POOLS = { barbarian: ['rage'], bard: ['bardic inspiration', 'inspiration'], cleric: ['channel divinity'], druid: ['wild shape'], fighter: ['second wind', 'action surge', 'indomitable'], monk: ['ki', 'ki point'], paladin: ['channel divinity', 'lay on hands', 'divine sense'], sorcerer: ['sorcery point'], wizard: ['arcane recovery'] };
  const poolName = (v) => String(v || '').toLowerCase().replace(/\bdice\b/g, 'die').replace(/s\b/g, '').replace(/[^a-z ]/g, '').trim();
  // what an entry talks about but didn't bring along
  function bookGaps(kind, doc, gaps, R, c) {
    const each = kind === 'feat' || kind === 'item' ? [doc] : Array.isArray(doc.features) ? doc.features : [];
    const pools = [];
    const costs = [];
    const anyOptions = each.some((ft) => (ft.effects || []).some((e) => e.t === 'options'));
    each.forEach((ft) => {
      const label = kind === 'feat' || kind === 'item' ? '' : `“${ft.name}”`;
      const fx = ft.effects || [];
      fx.forEach((e) => {
        if (e.t === 'resource') pools.push(poolName(e.name));
        if (e.t === 'options') {
          if (e.res) costs.push([e.res, e.label]);
          (e.options || []).forEach((o) => {
            if (o.costRes) costs.push([o.costRes, o.name]);
            (o.effects || []).forEach((x) => x.t === 'resource' && pools.push(poolName(x.name)));
          });
        }
        if (e.t === 'spells' && e.costRes) costs.push([e.costRes, ft.name || doc.name]);
      });
      if (ft.costRes) costs.push([ft.costRes, ft.name || doc.name]);
      const text = String(ft.desc || '');
      const min = label ? 12 : 40;
      if (text.length < min) gaps.push(`${label || 'It'} ${text ? 'has only a few words of explanation' : 'came without an explanation'}.`);
      const picks = fx.some((e) => ['options', 'spells', 'skillChoice', 'abilityChoice', 'toolChoice', 'langChoice', 'expertise'].includes(e.t));
      if (!picks && /\b(?:choose|learn|select|pick|know)\b[^.;:]{0,60}\b(?:one|two|three|four|five|six|\d+)\b[^.;:]{0,60}\b(?:options?|maneuvers?|techniques?|disciplines?|runes?|infusions?|invocations?|shots?|totems?|boons?|tricks?|arts?|styles?|forms?|following)\b/i.test(text)) gaps.push(`${label ? label + ' lets' : 'It lets'} the player choose from a list, but the list didn’t come with it.`);
      else if (!picks && !anyOptions && /\b(?:use|using|fuel|fuels|power|perform|with)\b (?:a|an|one|any|these|those|your|the|each)\b[^.;:,]{0,30}\b(?:maneuver|technique|discipline|rune|infusion|invocation|shot|trick)s?\b/i.test(text)) gaps.push(`${label || 'It'} is used with options to choose from, but they didn’t come with it.`);
      if (!fx.some((e) => e.t === 'resource') && !ft.costRes && /\b(?:regain|recover|get (?:them |it |all |one )?back)\b[^.]{0,60}\b(?:expended|spent|used|uses?|dice|points|charges|when you finish)\b/i.test(text)) gaps.push(`${label || 'It'} ${label ? 'has' : 'has'} uses that run out and come back, but no tracker for them came with it.`);
    });
    costs.forEach(([name, who]) => {
      const n = poolName(name);
      const known = pools.concat(own(CLASS_POOLS, doc.cls) || [], (c.pools || []).map(poolName)).some((p) => p && (p === n || p.includes(n) || n.includes(p)));
      if (!known) {
        const t = `${who ? '“' + who + '” spends' : 'It spends'} “${txt(name, 40)}”, which isn’t in this entry.`;
        if (!gaps.includes(t) && gaps.filter((g) => g.includes('”, which isn’t in this entry')).length < 3) gaps.push(t);
      }
    });
    if (kind === 'subclass' && R) {
      const C = own(R.classes, doc.cls);
      const srd = C && !C.hb && C.subs.find((x) => !x.hb);
      const want = srd ? Object.keys(srd.levels).filter((l) => srd.levels[l].length).map(Number) : [];
      const have = new Set((doc.features || []).map((f) => Number(f.lvl)));
      const miss = want.filter((l) => !have.has(l));
      if (!have.size) gaps.push('No features came with it.');
      else if (miss.length && miss.length < want.length) gaps.push(`Nothing for level ${miss.join(', ')}. Subclasses of this class usually gain something at ${want.join(', ')}.`);
    }
    if (kind === 'class' && !(doc.features || []).length) gaps.push('No features came with it.');
    if (kind === 'spell' && String(doc.desc || '').length < 40) gaps.push(doc.desc ? 'It has only a few words of explanation.' : 'It came without an explanation.');
  }
  function bookEntry(raw, R, ctx) {
    const gaps = [];
    const c = Object.assign({}, ctx || {}, { gaps });
    const notes = [];
    const kind = bookKindOf(raw && raw.kind);
    if (!kind) return { kind: null, skip: String((raw && raw.kind) || 'unknown').slice(0, 30) };
    const name = txt(raw.name || raw.n, 60).trim();
    if (!name) return { kind: null, skip: 'no name' };
    if (kind === 'list') return { kind: null, skip: 'list' };
    const desc = txt(raw.desc || raw.description || raw.d, 12000);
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
    if (kind === 'feat' || kind === 'item') {
      doc.effects = bookEffects(raw.effects, R, notes, c);
      Object.assign(doc, useOfRaw(raw, notes, name));
      if (raw.req || raw.prerequisite) doc.req = txt(raw.req || raw.prerequisite, 200);
    }
    if (kind === 'item') {
      const r = String(raw.rarity || '').toLowerCase().trim();
      const plainGear = /^(mundane|none|ordinary|standard)$/.test(r) || (!r && /^(gear|equipment|weapon|armor)$/i.test(String(raw.kind)));
      doc.rarity = plainGear ? 'mundane' : ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].includes(r) ? r : 'uncommon';
      if (r && !plainGear && doc.rarity !== r) notes.push(`Rarity “${txt(raw.rarity, 20)}” isn't one the app knows; set to uncommon.`);
      doc.attune = boolOf(raw.attune);
      if (raw.type && !bookKindOf(raw.type)) doc.itype = txt(raw.type, 60);
      if (raw.attuneBy) doc.attuneBy = txt(raw.attuneBy, 100);
      const wt = parseFloat(raw.wt != null ? raw.wt : raw.weight);
      if (Number.isFinite(wt) && wt >= 0) doc.wt = Math.min(5000, wt);
      if (priceCp(raw.price || raw.value || raw.cost)) doc.cp = priceCp(raw.price || raw.value || raw.cost);
      const w = String(typeof raw.weapon === 'string' ? raw.weapon : '').toLowerCase().trim().replace(/\s+/g, '-');
      const wd = raw.weaponDef && typeof raw.weaponDef === 'object' ? raw.weaponDef : raw.weapon && typeof raw.weapon === 'object' ? raw.weapon : null;
      if (w && R) {
        const wid = own(R.weapons, w) ? w : Object.keys(R.weapons).find((k) => String(R.weapons[k].n).toLowerCase() === String(raw.weapon).toLowerCase().trim());
        if (wid) doc.weapon = wid;
        else if (!wd) notes.push(`Weapon “${txt(raw.weapon, 30)}” isn't in the app's weapon list, so it's treated as not a weapon.`);
      }
      if (wd && !doc.weapon) {
        const dm = String(wd.dmg || '').replace(/\s+/g, '');
        if (parseDice(dm)) doc.weaponDef = { dmg: dm, vers: parseDice(String(wd.vers || '').replace(/\s+/g, '')) ? String(wd.vers).replace(/\s+/g, '') : '', ty: damageOf(wd.ty || wd.dmgType) || 'slashing', cat: /simple/i.test(wd.cat) ? 'Simple' : 'Martial', rng: /ranged/i.test(wd.rng) ? 'Ranged' : 'Melee', props: (Array.isArray(wd.props) ? wd.props : String(wd.props || '').split(',')).map((x) => txt(x, 20).toLowerCase().trim()).filter(Boolean).slice(0, 10).join(', '), range: txt(Array.isArray(wd.range) ? wd.range.join('/') : wd.range, 20) };
        else gaps.push('It’s a weapon, but its damage dice didn’t come with it.');
      }
      const a = String(typeof raw.armor === 'string' ? raw.armor : '').toLowerCase().trim().replace(/\s+/g, '-');
      if (a && R) {
        const aid = a === 'shield' ? a : own(R.armor, a) ? a : own(R.armor, a + '-armor') ? a + '-armor' : '';
        if (aid) doc.armor = aid;
        else notes.push(`Armor “${txt(raw.armor, 30)}” isn’t in the app’s armor list.`);
      }
      if (raw.armorDef && typeof raw.armorDef === 'object' && numStr(raw.armorDef.base, 5, 30)) {
        const x = raw.armorDef;
        doc.armorDef = { cat: catOf(x.cat) || 'Medium', base: Number(numStr(x.base, 5, 30)), dex: x.dex !== false, max: numStr(x.max, 0, 10) && x.max != null ? Number(numStr(x.max, 0, 10)) : '', str: numStr(x.str, 0, 30) && x.str ? Number(numStr(x.str, 0, 30)) : '', stealth: boolOf(x.stealth) };
      }
      // what the text says but the file left out of the mechanics
      const seen = itemMechanics(name, (doc.itype || '') + (doc.weapon || doc.weaponDef ? ' weapon' : '') + (doc.armor || doc.armorDef ? ' armor' : ''), desc);
      seen.effects.forEach((e) => {
        if (doc.effects.some((x) => x.t === e.t && (e.t !== 'resource' || /charge/i.test(x.name)))) return;
        doc.effects.push(e);
        notes.push(`Read from its text: ${describeEffect(e)}.`);
      });
      if (seen.spells && c.spellId && !doc.effects.some((e) => e.t === 'spells')) itemSpells(seen, c.spellId).forEach((e) => {
        doc.effects.push(e);
        notes.push(`Read from its text: ${plural(e.list.length, 'spell')} for ${plural(e.costN, 'charge')} each.`);
      });
      if (seen.attune) doc.attune = true;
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
      ['time', 'range', 'dur'].forEach((k) => str(k));
      str('comp', 300);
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
      str('higher', 3000);
      if (doc.cls.length === 0) notes.push('No class spell list was given, so no class can pick it in the hero builder until you tag one.');
    }
    if (kind === 'monster') {
      const size = SIZES.find((x) => x.toLowerCase() === String(raw.size || '').toLowerCase().trim());
      if (size) doc.size = size;
      ['type', 'align', 'acn', 'speed', 'senses', 'lang', 'vul', 'res', 'imm', 'cimm'].forEach((k) => str(k, k === 'speed' ? 80 : 160));
      if (raw.skills) doc.skills = txt(typeof raw.skills === 'object' ? Object.entries(raw.skills).map(([k, v]) => titleWord(k) + ' ' + (Number(v) >= 0 ? '+' : '') + Number(v)).join(', ') : raw.skills, 200);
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
      const rows = (list, withRoll) => (Array.isArray(list) ? list : []).slice(0, 30).map((a) => {
        if (!a || !(a.n || a.name)) return null;
        const r = { n: txt(a.n || a.name, 60), d: txt(a.d || a.desc, 4000) };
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
      if (!doc.actions.length) gaps.push('No actions came with it.');
      const bare = doc.traits.concat(doc.legend, doc.react).filter((x) => !x.d);
      if (bare.length) gaps.push(`${bare.map((x) => '“' + x.n + '”').slice(0, 4).join(', ')} came without an explanation.`);
    }
    const features = (noLevel) => (Array.isArray(raw.features) ? raw.features : []).slice(0, 60).map((ft) => {
      if (!ft || !(ft.name || ft.n)) return null;
      const lvl = numStr(ft.lvl == null ? ft.level : ft.lvl, 1, 20);
      const nm = txt(ft.name || ft.n, 60);
      if (!lvl && !noLevel) notes.push(`Feature “${txt(nm, 40)}” had no level; set to 1.`);
      return Object.assign({ lvl: lvl || '1', name: nm, desc: txt(ft.desc || ft.d || ft.description, 8000) }, useOfRaw(ft, notes, nm), { effects: bookEffects(ft.effects, R, notes, c) });
    }).filter(Boolean);
    const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).map((x) => txt(x, 300).trim()).filter(Boolean);
    if (kind === 'subclass') {
      const cid = classIdOf(raw.cls || raw.class, R, c.classIds);
      if (cid) doc.cls = cid;
      else {
        doc.cls = 'fighter';
        notes.push(`The class “${txt(raw.cls || raw.class || 'none given', 30)}” isn't in the app; set to Fighter. Change it before heroes pick this.`);
      }
      const k = raw.casting;
      if (k && typeof k === 'object') {
        doc.casting = { type: ['third', 'half', 'full'].includes(k.type) ? k.type : 'third', ab: abOf(k.ab) || 'int', list: classIdOf(k.list, R, c.classIds) || 'wizard', cantrips: txt(growOf(k.cantrips), 80), known: txt(growOf(k.known), 200) };
      }
      doc.features = features();
    }
    if (kind === 'class') {
      if (['6', '8', '10', '12'].includes(String(raw.hd).replace(/^d/i, ''))) doc.hd = String(raw.hd).replace(/^d/i, '');
      const sv = (Array.isArray(raw.saves) ? raw.saves : []).map(abOf).filter(Boolean).slice(0, 2);
      if (sv.length === 2) doc.saves = sv;
      if (Array.isArray(raw.armor)) doc.armor = raw.armor.map(catOf).filter(Boolean);
      if (['simple', 'martial', 'none'].includes(raw.weapons)) doc.weapons = raw.weapons;
      if (numStr(raw.skillsChoose, 0, 6)) doc.skillsChoose = numStr(raw.skillsChoose, 0, 6);
      if (Array.isArray(raw.skills) && R) doc.skills = raw.skills.map((s) => skillOf(s, R)).filter(Boolean);
      if (['none', 'full', 'half', 'third', 'pact'].includes(raw.cast)) doc.cast = raw.cast;
      if (abOf(raw.castAb)) doc.castAb = abOf(raw.castAb);
      const ct = growOf(raw.cantrips);
      if (/^\d+\s*:/.test(ct)) doc.cantrips = txt(ct, 80);
      else if (numStr(ct, 0, 10)) doc.cantrips = numStr(ct, 0, 10);
      if (raw.known) doc.known = txt(growOf(raw.known), 200);
      if (raw.tools) doc.tools = list(raw.tools).slice(0, 12).join(', ');
      if (raw.gear) doc.gear = txt(Array.isArray(raw.gear) ? raw.gear.join(', ') : raw.gear, 1000);
      if (numStr(raw.subLevel, 1, 20)) doc.subLevel = numStr(raw.subLevel, 1, 20);
      str('subName', 40);
      if (raw.subLevels) doc.subLevels = (Array.isArray(raw.subLevels) ? raw.subLevels.join(', ') : txt(raw.subLevels, 60));
      if (Array.isArray(raw.table)) doc.table = raw.table.slice(0, 8).map((t) => ({ n: txt(t && (t.n || t.name), 40), v: txt(growOf(t && t.v), 200) })).filter((t) => t.n && t.v);
      if (doc.cast && doc.cast !== 'none') doc.spellList = classIdOf(raw.spellList, R, c.classIds) || 'own';
      doc.features = features();
    }
    if (kind === 'race') {
      const base = raw.parent || raw.race;
      if (base && R) {
        const k = own(R.races, String(base).toLowerCase().trim().replace(/\s+/g, '-')) ? String(base).toLowerCase().trim().replace(/\s+/g, '-') : Object.keys(R.races).find((x) => R.races[x].n.toLowerCase() === String(base).toLowerCase().trim()) || own(c.raceIds, String(base).toLowerCase().trim()) || '';
        if (k) doc.parent = k;
        else notes.push(`“${txt(base, 30)}”, the race it belongs to, isn’t in the app, so it stands on its own.`);
      }
      doc.speed = numStr(raw.speed, 0, 200) || '30';
      doc.size = SIZES.find((x) => x.toLowerCase() === String(raw.size || '').toLowerCase().trim()) || 'Medium';
      doc.bonus = {};
      if (raw.bonus && typeof raw.bonus === 'object') Object.keys(raw.bonus).forEach((k) => abOf(k) && numStr(raw.bonus[k], -4, 4) && (doc.bonus[abOf(k)] = numStr(raw.bonus[k], -4, 4)));
      doc.langs = list(raw.langs).filter((x) => !/^\d+$/.test(x)).slice(0, 12).join(', ');
      doc.features = features(true);
      if (!doc.features.length && !doc.parent) gaps.push('No traits came with it.');
    }
    if (kind === 'background') {
      doc.skills = list(raw.skills).map((s) => skillOf(s, R)).filter(Boolean).slice(0, 6);
      doc.tools = list(raw.tools).slice(0, 12).join(', ');
      doc.langs = numStr(raw.langs, 0, 10) || '0';
      doc.gear = txt(Array.isArray(raw.gear) ? raw.gear.join(', ') : raw.gear, 1000);
      doc.gp = numStr(raw.gp, 0, 10000) || '0';
      doc.features = features(true);
      ['traits', 'ideals', 'bonds', 'flaws'].forEach((k) => (doc[k] = (Array.isArray(raw[k]) ? raw[k] : raw[k] ? [raw[k]] : []).map((x) => txt(x, 300)).filter(Boolean).slice(0, 12).join('\n')));
      if (!doc.skills.length) gaps.push('No skills came with it; backgrounds usually give two.');
      if (!doc.features.length) gaps.push('Its feature didn’t come with it.');
    }
    bookGaps(kind, doc, gaps, R, c);
    return { kind, doc, notes, gaps };
  }

  /* ------------------------------------------------- when we play next */
  const GAME_STAYS = 6 * 36e5; // a game counts as "now" until this long after it began
  // how far a time zone is ahead of UTC at a moment, in ms (summer time included); no zone: this device's
  function zoneShift(t, tz) {
    try {
      const p = {};
      new Intl.DateTimeFormat('en-US', Object.assign({ hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }, tz ? { timeZone: tz } : null))
        .formatToParts(new Date(t)).forEach((x) => (p[x.type] = Number(x.value)));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
    } catch (e) {
      return -new Date(t).getTimezoneOffset() * 60000;
    }
  }
  // the same time on the clock, some days on: 19:00 stays 19:00 when summer time starts or ends
  function daysOn(t, days, tz) {
    const wall = t + zoneShift(t, tz) + days * 864e5;
    return wall - zoneShift(wall - zoneShift(t, tz), tz);
  }
  const gameStep = (d) => (d && d.rep === 'week' ? 7 : d && d.rep === '2week' ? 14 : 0);
  // when a date is due: itself, or for a repeating one the next that isn't over yet. 0: over for good.
  function nextGame(d, now) {
    const first = Number(d && d.at) || 0;
    if (!first) return 0;
    const step = gameStep(d);
    let t = first;
    if (step) {
      let n = Math.max(0, Math.floor((now - GAME_STAYS - first) / (step * 864e5)) - 1);
      for (t = daysOn(first, n * step, d.tz); t + GAME_STAYS <= now; ) t = daysOn(first, ++n * step, d.tz);
    }
    return t + GAME_STAYS > now ? t : 0;
  }
  /* ------------------------------------------------- invite links */
  // What someone pasted (a link, the code alone, or a whole message with a link in it): the online table of a friend
  // { join, q }, a campaign at this very address { camp }, or a table somewhere else { url }. here: this page's address.
  function inviteFrom(text, here) {
    const t = String(text || '').trim();
    if (/^tt-[a-z0-9]{8,40}$/i.test(t)) return { join: t.toLowerCase(), q: '' };
    const m = /https?:\/\/[^\s<>"'`]+/i.exec(t);
    let u;
    let h;
    try {
      u = new URL(m[0].replace(/[.,;:!?)\]]+$/, ''));
      h = new URL(here);
    } catch (e) {
      return null;
    }
    const page = (x) => x.origin + x.pathname.replace(/index\.html$/, '').replace(/\/+$/, '');
    const same = page(u) === page(h);
    const j = /^#(?:.*&)?join=(tt-[a-z0-9]{8,40})(?:&|$)/i.exec(u.hash);
    if (j && same) return { join: j[1].toLowerCase(), q: u.search };
    const c = u.searchParams.get('c');
    if (same && /^[a-z0-9-]{1,40}$/.test(c || '')) return { camp: c };
    return same && !j ? null : { url: u.href };
  }
  // a calendar file for phones and computers, with a reminder an hour before
  function icsEvent(o) {
    const z = (n, l) => String(n).padStart(l || 2, '0');
    const utc = (t) => {
      const d = new Date(t);
      return z(d.getUTCFullYear(), 4) + z(d.getUTCMonth() + 1) + z(d.getUTCDate()) + 'T' + z(d.getUTCHours()) + z(d.getUTCMinutes()) + '00';
    };
    const txt = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
    const step = gameStep(o);
    // a repeating one is written as clock time in its own zone, or it would shift by an hour with summer time
    const when = (k, t) => (step && o.tz ? `${k};TZID=${o.tz}:${utc(t + zoneShift(t, o.tz))}` : `${k}:${utc(t)}Z`);
    const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tavern Table//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:' + String(o.id || 'game').replace(/[^\w-]/g, '') + '-' + o.at + '@tavern-table', 'DTSTAMP:' + utc(o.now || o.at) + 'Z', when('DTSTART', o.at), when('DTEND', o.at + (o.len || 4 * 36e5)), 'SUMMARY:' + txt(o.title), o.note ? 'DESCRIPTION:' + txt(o.note) : '', step ? 'RRULE:FREQ=WEEKLY;INTERVAL=' + step / 7 : '', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + txt(o.title), 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean);
    // lines longer than 75 bytes go on in the next one, after a space
    const enc = new TextEncoder();
    const fold = (s) => {
      let out = '';
      let n = 0;
      for (const ch of s) {
        const b = enc.encode(ch).length;
        if (n + b > 74) {
          out += '\r\n ';
          n = 1;
        }
        out += ch;
        n += b;
      }
      return out;
    };
    return l.map(fold).join('\r\n') + '\r\n';
  }

  return {
    ABILS, ABIL_NAME, ABIL_SHORT, SIZE_CELLS, STANDARD_ARRAY, POINT_COST, XP_THRESH, MINUS,
    clamp, abMod, fmtMod, exprMod, rollDie, trimNum, parseDice, termsToExpr, roll, d20Expr, critExpr, avgExpr, maxExpr, cleanExpr,
    proficiencyBonus, racialBonus, raceTotal, asiPoints, pointBuyCost, weaponProficient, racialSkills, backgroundSkills,
    expertiseSlots, derive, encounter, encounterMultiplier, fitsParty, fillEncounter, crLabel, inTemplate, templateCorners, templateBBox,
    templateCells, tokenCells, cellsHit, distanceFt, edgePoint, CONE_HALF,
    EFFECT_TYPES, ATTACK_FILTERS, DAMAGE_TYPES, featEffects, describeEffect, cleanDmg,
    RESETS, RESET_LABEL, cleanRegain, restRecovery, STYLES, LIFE_SPELLS, SRD_USE, optionCount, expandOptions, SCHOOLS, SIZES, SHAPES, CR_LIST, CR_XP, scaleExpr, featureLevels, homebrewClass, spellFromHomebrew, monsterFromHomebrew, crValue,
    buildKey, hashText, stableJson, snapDerived, applySnap,
    bookPrompt, bookSample, parseBookAnswer, bookEntry, bookKindOf, bookLists, itemMechanics, itemSpells, priceCp, slug,
    atLevel, calc, dieAt, withDie, growText, advText, classParts, castTypeOf, multiclassNeeds, subCasting, raceFromHomebrew, backgroundFromHomebrew, raceTraitIds, cleanTable, SENSES, MOVES,
    tokenCenter, visionRadiusPx, wallsNear, raySegmentHit, visibilityPolygon, inPolygon, eyesOf, visibleCells, createFogState, stepFog, tokenVisibleToPlayers,
    zoneShift, daysOn, nextGame, gameStep, icsEvent, GAME_STAYS, inviteFrom,
    _setRng: (f) => { rng = f; },
  };
})();
if (typeof module !== 'undefined') module.exports = Core;
