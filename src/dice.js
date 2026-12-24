/* ===================================================================
   dice.js — the full dice language: exploding dice, rerolls, counting
   successes, groups, maths, labels, plus the text side of macros
   (questions, hero values, nested macros). No DOM, unit-tested in Node.
   Simple expressions (2d6+3, 4d6kh3) still go through Core.roll.
   =================================================================== */
const Dice5 = (() => {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('./core.js');
  const MAX_DICE = 1000; // in one roll, explosions included
  const MAX_EXPLODE = 100;
  const MAX_LEN = 600;
  const FUNCS = { floor: Math.floor, ceil: Math.ceil, abs: Math.abs, round: Math.round };

  class DiceError extends Error {}
  const fail = (m) => {
    throw new DiceError(m);
  };

  /* ------------------------------------------------------- parser */
  // turns text into a tree; `rest` is whatever follows the expression (a comment)
  function parse(src) {
    const s = String(src == null ? '' : src).replace(/−/g, '-').replace(/×/g, '*').slice(0, MAX_LEN);
    let i = 0;
    let depth = 0;
    const ws = () => {
      while (i < s.length && /\s/.test(s[i])) i++;
    };
    const eat = (t) => {
      if (s.slice(i, i + t.length).toLowerCase() !== t) return false;
      i += t.length;
      return true;
    };
    const num = () => {
      const m = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (!m) return null;
      i += m[0].length;
      return Number(m[0]);
    };
    const int = () => {
      const m = /^\d+/.exec(s.slice(i));
      if (!m) return null;
      i += m[0].length;
      return Number(m[0]);
    };
    // >5, <2, =6 or a bare number
    const point = (bare) => {
      const c = s[i];
      if (c === '>' || c === '<' || c === '=') {
        i++;
        const n = int();
        if (n == null) fail('A number is missing after ' + c);
        return { op: c, n };
      }
      if (bare) {
        const n = int();
        if (n != null) return { op: '=', n };
      }
      return null;
    };
    const label = (node) => {
      for (;;) {
        const keep = i;
        ws();
        if (s[i] === '[' && s[i + 1] !== '[') {
          const e = s.indexOf(']', i);
          if (e < 0) {
            i = keep;
            return node;
          }
          node = { k: 'label', a: node, text: s.slice(i + 1, e).slice(0, 60) };
          i = e + 1;
        } else {
          i = keep;
          return node;
        }
      }
    };
    function mods(group) {
      const out = [];
      for (;;) {
        const at = i;
        if (eat('!!')) out.push({ k: 'comp', p: point(true) });
        else if (eat('!p')) out.push({ k: 'pen', p: point(true) });
        else if (eat('!')) out.push({ k: 'expl', p: point(true) });
        else if (eat('kh')) out.push({ k: 'keep', hi: true, n: int() });
        else if (eat('kl')) out.push({ k: 'keep', hi: false, n: int() });
        else if (eat('dh')) out.push({ k: 'drop', hi: true, n: int() });
        else if (eat('dl')) out.push({ k: 'drop', hi: false, n: int() });
        else if (eat('ro')) out.push({ k: 'reroll', once: true, p: point(true) });
        else if (eat('cs')) out.push({ k: 'cs', p: point(true) });
        else if (eat('cf')) out.push({ k: 'cf', p: point(true) });
        else if (eat('sa')) out.push({ k: 'sort', dir: 1 });
        else if (eat('sd')) out.push({ k: 'sort', dir: -1 });
        else if (eat('mt')) out.push({ k: 'match', total: true, n: int(), p: point(false) });
        else if (/^m(?![a-z])/i.test(s.slice(i)) && eat('m')) out.push({ k: 'match', total: false, n: int(), p: point(false) });
        else if (/^s(?![a-z])/i.test(s.slice(i)) && eat('s')) out.push({ k: 'sort', dir: 1 });
        else if (/^r(?![a-z])/i.test(s.slice(i)) && eat('r')) out.push({ k: 'reroll', once: false, p: point(true) });
        else if (/^k(?![a-z])/i.test(s.slice(i)) && eat('k')) out.push({ k: 'keep', hi: true, n: int() });
        else if (/^d\d/i.test(s.slice(i)) && eat('d')) out.push({ k: 'drop', hi: false, n: int() });
        else if (/^f[<>=\d]/i.test(s.slice(i)) && eat('f')) out.push({ k: 'fail', p: point(true) });
        else if (s[i] === '>' || s[i] === '<' || s[i] === '=') out.push({ k: 'succ', p: point(false) });
        else break;
        if (out.length > 20) fail('Too many dice options');
        if (i === at) break;
      }
      void group;
      return out;
    }
    function primary() {
      ws();
      if (++depth > 40) fail('Too many brackets');
      try {
        if (eat('[[')) {
          const a = sum();
          ws();
          if (!eat(']]')) fail('A ]] is missing');
          return label({ k: 'paren', a });
        }
        if (s[i] === '{') {
          i++;
          const list = [sum()];
          for (;;) {
            ws();
            if (s[i] === ',') {
              i++;
              list.push(sum());
              if (list.length > 40) fail('Too many groups');
            } else break;
          }
          ws();
          if (s[i] !== '}') fail('A } is missing');
          i++;
          return label({ k: 'group', list, mods: mods(true) });
        }
        const fn = /^(floor|ceil|round|abs)\s*\(/i.exec(s.slice(i));
        if (fn) {
          i += fn[0].length;
          const a = sum();
          ws();
          if (s[i] !== ')') fail('A ) is missing');
          i++;
          return label({ k: 'fn', f: fn[1].toLowerCase(), a });
        }
        let count = null;
        if (s[i] === '(') {
          i++;
          const a = sum();
          ws();
          if (s[i] !== ')') fail('A ) is missing');
          i++;
          count = { k: 'paren', a };
        } else {
          const n = num();
          if (n != null) count = { k: 'num', n };
        }
        // a rollable table: 1t[Loot]
        if (/^t\[/i.test(s.slice(i))) {
          i += 2;
          const e = s.indexOf(']', i);
          if (e < 0) fail('A ] is missing');
          const name = s.slice(i, e).trim();
          i = e + 1;
          return label({ k: 'table', count, name });
        }
        if (/^d(\d|%|f(?![a-z])|\()/i.test(s.slice(i))) {
          i++;
          let sides;
          if (s[i] === '%') {
            i++;
            sides = { k: 'num', n: 100 };
          } else if (/^f/i.test(s[i])) {
            i++;
            sides = 'F';
          } else if (s[i] === '(') {
            i++;
            const a = sum();
            ws();
            if (s[i] !== ')') fail('A ) is missing');
            i++;
            sides = { k: 'paren', a };
          } else sides = { k: 'num', n: int() };
          return label({ k: 'dice', count, sides, mods: mods(false) });
        }
        if (count) return label(count);
        return fail('A number or dice were expected');
      } finally {
        depth--;
      }
    }
    function unary() {
      ws();
      if (s[i] === '-') {
        i++;
        return { k: 'neg', a: unary() };
      }
      if (s[i] === '+') {
        i++;
        return unary();
      }
      return primary();
    }
    function power() {
      const a = unary();
      const keep = i;
      ws();
      if (s.slice(i, i + 2) === '**') {
        i += 2;
        return { k: 'op', o: '**', a, b: power() };
      }
      i = keep;
      return a;
    }
    function product() {
      let a = power();
      for (;;) {
        const keep = i;
        ws();
        const c = s[i];
        if ((c === '*' && s[i + 1] !== '*') || c === '/' || c === '%') {
          i++;
          a = { k: 'op', o: c, a, b: power() };
        } else {
          i = keep;
          return a;
        }
      }
    }
    function sum() {
      let a = product();
      for (;;) {
        const keep = i;
        ws();
        const c = s[i];
        if (c === '+' || c === '-') {
          i++;
          const mark = i;
          try {
            a = { k: 'op', o: c, a, b: product() };
          } catch (e) {
            // "1d20 - a comment": the sign belongs to the text
            if (depth === 0 && e instanceof DiceError && /^\s/.test(s.slice(mark))) {
              i = keep;
              return a;
            }
            throw e;
          }
        } else {
          i = keep;
          return a;
        }
      }
    }
    const tree = sum();
    const rest = s.slice(i);
    if (rest.trim() && !/^[\s\\;:,]/.test(rest)) fail('“' + rest.trim().slice(0, 20) + '” isn’t part of a roll');
    return { tree, expr: s.slice(0, i).trim(), rest: rest.replace(/^[\s\\]+/, '').trim() };
  }

  /* ---------------------------------------------------- evaluation */
  const hit = (p, v) => (p.op === '>' ? v >= p.n : p.op === '<' ? v <= p.n : v === p.n);
  function evaluate(node, st) {
    switch (node.k) {
      case 'num':
        return { v: node.n, p: [{ tx: String(node.n) }] };
      case 'paren': {
        const r = evaluate(node.a, st);
        return Object.assign(r, { p: [{ tx: '(' }, ...r.p, { tx: ')' }] });
      }
      case 'label': {
        const r = evaluate(node.a, st);
        return Object.assign(r, { p: [...r.p, { tx: '[' + node.text + ']', lb: 1 }] });
      }
      case 'neg': {
        const r = evaluate(node.a, st);
        return { v: -r.v, p: [{ tx: '−' }, ...r.p] };
      }
      case 'fn': {
        const r = evaluate(node.a, st);
        return { v: FUNCS[node.f](r.v), p: [{ tx: node.f + '(' }, ...r.p, { tx: ')' }] };
      }
      case 'op': {
        const a = evaluate(node.a, st);
        const b = evaluate(node.b, st);
        let v;
        if (node.o === '+') v = a.v + b.v;
        else if (node.o === '-') v = a.v - b.v;
        else if (node.o === '*') v = a.v * b.v;
        else if (node.o === '**') v = a.v ** b.v;
        else {
          if (!b.v) fail('Dividing by zero');
          v = node.o === '/' ? a.v / b.v : a.v % b.v;
        }
        if (!Number.isFinite(v)) fail('That number is too big');
        const sg = { '+': ' + ', '-': ' − ', '*': ' × ', '/': ' ÷ ', '%': ' mod ', '**': ' ^ ' }[node.o];
        return { v, p: [...a.p, { tx: sg }, ...b.p], s: a.s || b.s };
      }
      case 'table': {
        const n = node.count ? Math.floor(evaluate(node.count, st).v) : 1;
        if (!(n >= 1 && n <= 50)) fail('Roll on a table 1 to 50 times');
        if (!st.table) fail('There are no roll tables here');
        const names = [];
        let v = 0;
        for (let k = 0; k < n; k++) {
          const x = st.table(node.name);
          if (!x) fail('No roll table is called “' + node.name + '”');
          names.push(String(x.t));
          if (x.v != null && Number.isFinite(Number(x.v))) v += Number(x.v);
        }
        st.words.push(...names);
        return { v, p: [{ tx: names.join(', '), tb: node.name }] };
      }
      case 'dice':
        return rollDice(node, st);
      case 'group':
        return rollGroup(node, st);
    }
    return fail('That roll can’t be read');
  }
  function die(sides, st) {
    if (++st.dice > MAX_DICE) fail('That’s more than ' + MAX_DICE + ' dice');
    return sides === 'F' ? C.rollDie(3) - 2 : C.rollDie(sides);
  }
  function rollDice(node, st) {
    const n = node.count ? evaluate(node.count, st).v : 1;
    if (!(Number.isInteger(n) && n >= 0 && n <= 500)) fail('Roll 1 to 500 dice at a time');
    const fate = node.sides === 'F';
    const sides = fate ? 'F' : Math.floor(evaluate(node.sides, st).v);
    if (!fate && !(sides >= 1 && sides <= 100000)) fail('A die needs 1 to 100,000 sides');
    const lo = fate ? -1 : 1;
    const hi = fate ? 1 : sides;
    const m = (k) => node.mods.filter((x) => x.k === k);
    // each die: { v: value, d: dropped, n: note }
    let dice = [];
    for (let k = 0; k < n; k++) dice.push({ v: die(sides, st) });
    // rerolls: every matching point (r1r2 rerolls both)
    const rr = m('reroll');
    if (rr.length) {
      const pts = rr.map((x) => x.p || { op: '=', n: lo });
      const once = rr.every((x) => x.once);
      dice.forEach((d) => {
        let tries = 0;
        while (pts.some((p) => hit(p, d.v)) && tries < (once ? 1 : 100)) {
          d.was = (d.was || []).concat([d.v]);
          d.v = die(sides, st);
          tries++;
        }
      });
    }
    const ex = m('expl')[0];
    const pen = m('pen')[0];
    const comp = m('comp')[0];
    const bang = ex || pen || comp;
    if (bang) {
      if (hi === lo) fail('A one-sided die would explode forever');
      const p = bang.p || { op: '=', n: hi };
      if (hit(p, lo) && hit(p, hi) && (p.op === '>' ? p.n <= lo : p.n >= hi)) fail('That die would explode forever');
      const out = [];
      dice.forEach((d) => {
        out.push(d);
        let raw = d.v;
        let k = 0;
        while (hit(p, raw) && k < MAX_EXPLODE) {
          raw = die(sides, st);
          k++;
          if (comp) d.v += raw;
          else out.push({ v: pen ? raw - 1 : raw, e: 1 });
          d.b = 1;
        }
      });
      dice = out;
    }
    keepDrop(dice, node.mods);
    const sort = m('sort')[0];
    if (sort) dice.sort((a, b) => (a.v - b.v) * sort.dir);
    // colours: natural highs and lows unless the roll says otherwise
    const cs = m('cs').map((x) => x.p || { op: '=', n: hi });
    const cf = m('cf').map((x) => x.p || { op: '=', n: lo });
    dice.forEach((d) => {
      if (cs.length ? cs.some((p) => hit(p, d.v)) : d.v === hi) d.c = 1;
      if (cf.length ? cf.some((p) => hit(p, d.v)) : d.v === lo) d.f = 1;
    });
    let v = dice.reduce((a, d) => a + (d.d ? 0 : d.v), 0);
    let s = 0;
    const succ = m('succ');
    if (succ.length) {
      const bad = m('fail').map((x) => x.p);
      v = 0;
      dice.forEach((d) => {
        if (d.d) return;
        if (succ.some((x) => hit(x.p, d.v))) {
          v++;
          d.c = 1;
          d.f = 0;
        } else {
          d.c = 0;
          if (bad.some((p) => p && hit(p, d.v))) {
            v--;
            d.f = 1;
          } else d.f = 0;
        }
      });
      s = 1;
    }
    const match = m('match')[0];
    if (match) {
      const need = Math.max(2, match.n || 2);
      const byV = new Map();
      dice.forEach((d) => {
        if (!d.d && (!match.p || hit(match.p, d.v))) byV.set(d.v, (byV.get(d.v) || []).concat([d]));
      });
      let sets = 0;
      byV.forEach((list) => {
        if (list.length < need) return;
        sets++;
        list.forEach((d) => (d.m = 1));
      });
      if (match.total) {
        v = sets;
        s = 1;
      }
    }
    // a lone kept d20 decides critical hits
    const kept = dice.filter((d) => !d.d);
    if (st.nat == null && sides === 20 && kept.length === 1) st.nat = kept[0].v;
    const mask = (k) => dice.map((d, i) => (d[k] ? i : -1)).filter((i) => i >= 0);
    const part = { s: 1, d: fate ? 'F' : sides, r: dice.map((d) => d.v), n };
    const put = (k, key) => {
      const l = mask(k);
      if (l.length) part[key] = l;
    };
    put('d', 'x');
    put('c', 'c');
    put('f', 'f');
    put('m', 'm');
    if (dice.some((d) => d.b || d.e)) part.b = dice.map((d, i) => (d.b || d.e ? i : -1)).filter((i) => i >= 0);
    return { v, p: [part], s };
  }
  function keepDrop(list, mods) {
    mods.forEach((x) => {
      if (x.k !== 'keep' && x.k !== 'drop') return;
      const live = list.map((d, i) => i).filter((i) => !list[i].d);
      const n = Math.min(live.length, x.n == null ? 1 : x.n);
      const order = live.slice().sort((a, b) => (x.hi ? list[b].v - list[a].v : list[a].v - list[b].v) || a - b);
      const gone = x.k === 'keep' ? order.slice(n) : order.slice(0, n);
      gone.forEach((i) => (list[i].d = 1));
    });
  }
  function rollGroup(node, st) {
    const has = (k) => node.mods.some((x) => x.k === k);
    const rolled = node.list.map((a) => evaluate(a, st));
    // {4d6+3d8}k4 works on the single dice; {4d6, 3d8}k1 works on the totals
    if (rolled.length === 1 && (has('keep') || has('drop') || has('succ'))) {
      const flat = [];
      rolled[0].p.forEach((part) => part.r && part.r.forEach((v, i) => {
        if (!(part.x || []).includes(i)) flat.push({ v, part, i });
      }));
      if (flat.length) {
        keepDrop(flat, node.mods);
        flat.forEach((d) => d.d && (d.part.x = (d.part.x || []).concat([d.i]).sort((a, b) => a - b)));
        const succ = node.mods.filter((x) => x.k === 'succ');
        if (succ.length) {
          const bad = node.mods.filter((x) => x.k === 'fail').map((x) => x.p);
          let v = 0;
          flat.forEach((d) => {
            if (d.d) return;
            if (succ.some((x) => hit(x.p, d.v))) v++;
            else if (bad.some((p) => p && hit(p, d.v))) v--;
          });
          return { v, p: [{ tx: '{' }, ...rolled[0].p, { tx: '}' }], s: 1 };
        }
        // take away what was dropped, keeping flat bonuses
        const v = rolled[0].v - flat.reduce((a, d) => a + (d.d ? d.v : 0), 0);
        return { v, p: [{ tx: '{' }, ...rolled[0].p, { tx: '}' }] };
      }
    }
    const items = rolled.map((r) => ({ v: r.v, r }));
    keepDrop(items, node.mods);
    const succ = node.mods.filter((x) => x.k === 'succ');
    const p = [{ tx: '{' }];
    let v = 0;
    items.forEach((it, i) => {
      if (i) p.push({ tx: ', ' });
      if (it.d) p.push({ tx: C.trimNum(it.v), x: 1 });
      else p.push(...it.r.p, ...(items.length > 1 && it.r.p.length > 1 ? [{ tx: ' = ' + C.trimNum(it.v) }] : []));
      if (it.d) return;
      if (succ.length) v += succ.some((x) => hit(x.p, it.v)) ? 1 : 0;
      else v += it.v;
    });
    p.push({ tx: '}' });
    return { v, p, s: succ.length ? 1 : 0 };
  }

  // Roll anything. opts.table(name) -> {t, v} for roll tables. Returns the same shape as Core.roll
  // ({e, t, p, nat}) plus rest (the comment after the roll), s (counts successes) and w (table results);
  // null when the text isn't a roll. opts.why receives the reason.
  function roll(src, opts) {
    const o = opts || {};
    const text = String(src == null ? '' : src).trim();
    if (!text) return null;
    if (C.parseDice(text)) return C.roll(text);
    try {
      const tree = parse(text);
      const st = { dice: 0, nat: null, table: o.table, words: [] };
      const r = evaluate(tree.tree, st);
      const out = { e: tree.expr, t: Math.round(r.v * 1000) / 1000, p: r.p, nat: st.nat };
      if (JSON.stringify(out.p).length > 12000) out.p = [{ tx: st.dice + ' dice' }];
      if (r.s) out.s = 1;
      if (st.words.length) out.w = st.words;
      if (tree.rest) out.rest = tree.rest.slice(0, 200);
      if (!st.dice && !st.words.length) out.math = 1; // plain arithmetic, no dice
      return out;
    } catch (e) {
      if (o.why) o.why(e instanceof DiceError ? e.message : 'That roll can’t be read');
      if (!(e instanceof DiceError)) throw e;
      return null;
    }
  }
  const isRoll = (src) => {
    const t = String(src || '').trim();
    if (C.parseDice(t)) return true;
    try {
      parse(t);
      return true;
    } catch (e) {
      return false;
    }
  };

  /* ----------------------------------------------------- macro text */
  // ?{How many?|1} and ?{Pick|Longsword,1d8|Dagger,1d4}: every different question once, in order
  function queries(text) {
    const out = [];
    const seen = new Set();
    String(text || '').replace(/\?\{([^{}]*)\}/g, (all, body) => {
      const parts = body.split('|');
      const name = parts[0].trim();
      if (!name || seen.has(name)) return '';
      seen.add(name);
      const q = { name, kind: 'text', def: '' };
      if (parts.length > 2) {
        q.kind = 'pick';
        q.opts = parts.slice(1).map((x) => {
          const j = x.indexOf(',');
          return j < 0 ? { n: x.trim(), v: x.trim() } : { n: x.slice(0, j).trim(), v: x.slice(j + 1).trim() };
        });
        q.def = q.opts[0].v;
      } else if (parts.length === 2) q.def = parts[1].trim();
      out.push(q);
      return '';
    });
    return out;
  }
  function answer(text, answers) {
    return String(text || '').replace(/\?\{([^{}]*)\}/g, (all, body) => {
      const name = body.split('|')[0].trim();
      const v = answers && Object.prototype.hasOwnProperty.call(answers, name) ? answers[name] : (queries(all)[0] || {}).def;
      return String(v == null ? '' : v);
    });
  }
  // @{str_mod}, @{selected|hp}, @{Thorin|ac}, @{target|ac}: look(who, name) -> value or null
  function attrs(text, look, missing) {
    return String(text || '').replace(/@\{([^{}]*)\}/g, (all, body) => {
      const parts = body.split('|').map((x) => x.trim());
      const name = parts.length > 1 ? parts.slice(1).join('|') : parts[0];
      const v = look(parts.length > 1 ? parts[0] : null, name);
      if (v == null) {
        if (missing) missing.push(body);
        return '0';
      }
      return String(v);
    });
  }
  // #name and #{name with spaces}: get(name) -> macro text. Nested up to ten deep.
  function macros(text, get, depth) {
    const d = depth || 0;
    if (d > 10) return String(text || '');
    return String(text || '').replace(/#\{([^{}]+)\}|#([A-Za-z0-9_-]+)/g, (all, a, b) => {
      const m = get(a || b);
      return m == null ? all : macros(m, get, d + 1);
    });
  }
  // inline rolls [[1d20+5]]: the inside ones first. Returns { text with \u0001n\u0002 marks, list of rolls }
  function inline(text, opts) {
    const rolls = [];
    let t = String(text || '');
    for (let guard = 0; guard < 60; guard++) {
      const m = /\[\[((?:\[[^[\]]*\]|(?!\[\[|\]\])[\s\S])*)\]\]/.exec(t);
      if (!m) break;
      // an inner roll becomes its total when it sits inside another roll
      const before = t.slice(0, m.index);
      const nested = (before.match(/\[\[/g) || []).length > (before.match(/\]\]/g) || []).length;
      const r = roll(m[1], opts);
      if (!r) return { err: m[1], text: t, rolls };
      if (nested) t = before + String(r.t) + t.slice(m.index + m[0].length);
      else {
        rolls.push(r);
        t = before + '\u0001' + (rolls.length - 1) + '\u0002' + t.slice(m.index + m[0].length);
      }
    }
    return { text: t, rolls };
  }
  // &{template:default} {{name=Fire Bolt}} {{Attack=[[1d20+5]]}} -> { title, rows: [[label, text]] }
  function template(text) {
    const m = /&\{template:([a-zA-Z0-9_-]+)\}/.exec(String(text || ''));
    if (!m) return null;
    const rows = [];
    let title = '';
    const body = String(text).replace(m[0], '');
    const left = body.replace(/\{\{([\s\S]*?)\}\}/g, (all, x) => {
      const j = x.indexOf('=');
      const k = (j < 0 ? x : x.slice(0, j)).trim();
      const v = j < 0 ? '' : x.slice(j + 1).trim();
      if (k.toLowerCase() === 'name') title = v;
      else rows.push([k.slice(0, 80), v.slice(0, 600)]);
      return '';
    });
    return { kind: m[1], title: title.slice(0, 120), rows: rows.slice(0, 30), rest: left.trim() };
  }
  // pick from a weighted list [{t, w}]
  function pickRow(rows, rnd) {
    const list = (Array.isArray(rows) ? rows : []).filter((r) => r && Number(r.w == null ? 1 : r.w) > 0);
    const total = list.reduce((a, r) => a + Math.floor(Number(r.w == null ? 1 : r.w)), 0);
    if (!total) return null;
    let n = rnd ? rnd(total) : C.rollDie(total);
    for (const r of list) {
      n -= Math.floor(Number(r.w == null ? 1 : r.w));
      if (n <= 0) return r;
    }
    return list[list.length - 1];
  }

  return { roll, isRoll, parse, queries, answer, attrs, macros, inline, template, pickRow };
})();
if (typeof module !== 'undefined') module.exports = Dice5;
