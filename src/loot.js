/* ===================================================================
   loot.js — random treasure and shop stock. No DOM: it only picks what
   goes in; table.js turns the picks into items. The amounts, names and
   gem and art lists are this app's own. Things from the free rules and
   the table's homebrew are handed in by the caller.
   =================================================================== */
const Loot = (() => {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('./core.js');
  let rng = null; // tests put their own numbers here: () => 0…1
  const rnd = () => (rng ? rng() : (C.rollDie(1000000) - 1) / 1000000);
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const listOf = (x) => (Array.isArray(x) ? x : []);
  const clampLvl = (l) => Math.max(1, Math.min(20, Math.round(Number(l) || 1)));
  const tierOf = (l) => (l <= 4 ? 0 : l <= 10 ? 1 : l <= 16 ? 2 : 3);
  // one of [[thing, weight], …]
  function weighted(l) {
    let x = rnd() * l.reduce((a, y) => a + y[1], 0);
    for (const y of l) if ((x -= y[1]) < 0) return y[0];
    return l[l.length - 1][0];
  }
  const take = (l) => l.splice(Math.floor(rnd() * l.length), 1)[0];
  // a price people would write on a tag: 137 -> 135, 4381 -> 4400
  const tidy = (gp) => {
    if (gp < 1) return Math.max(0.1, Math.round(gp * 10) / 10);
    const step = gp < 20 ? 1 : gp < 200 ? 5 : gp < 1000 ? 10 : gp < 5000 ? 50 : gp < 50000 ? 100 : 1000;
    return Math.max(1, Math.round(gp / step) * step);
  };

  /* --------------------------------------------------- how much is in it */
  const SIZES = [['pocket', 'Pockets', 0.12], ['small', 'Small', 0.4], ['chest', 'Chest', 1], ['big', 'Big', 2.5], ['hoard', 'Hoard', 7]];
  // gold pieces in an ordinary chest for a party of this level
  const chestGp = (lvl) => 50 * Math.pow(1.4, clampLvl(lvl) - 1);

  /* ------------------------------------------------------ gems and art */
  const GEMS = [['clear quartz', 9], ['turquoise', 11], ['tiger’s eye', 12], ['moss agate', 14], ['obsidian', 9], ['malachite', 13], ['lapis lazuli', 18], ['rose quartz', 16], ['jasper', 32], ['carnelian', 38], ['citrine', 46], ['moonstone', 60], ['onyx', 48], ['zircon', 65], ['coral', 80], ['amber', 90], ['amethyst', 105], ['jade', 110], ['garnet', 120], ['pearl', 130], ['tourmaline', 150], ['spinel', 170], ['peridot', 340], ['aquamarine', 420], ['topaz', 460], ['black pearl', 520], ['opal', 880], ['emerald', 1100], ['sapphire', 1200], ['fire opal', 1300], ['star ruby', 1700], ['ruby', 3600], ['black sapphire', 4400], ['diamond', 5200]];
  const CUTS = [['rough', 0.5], ['small', 0.7], ['cloudy', 0.8], ['', 1], ['', 1], ['well-cut', 1.3], ['large', 1.5], ['flawless', 1.9]];
  const STUFF = [['carved bone', 0.4], ['painted wood', 0.4], ['brass', 0.5], ['pewter', 0.5], ['copper', 0.6], ['glass', 0.7], ['silver', 1.6], ['black iron and silver', 2], ['gilded', 2.4], ['enamelled silver', 3], ['gold', 6], ['gold and jade', 9], ['gold and garnet', 11], ['platinum', 16], ['gold and sapphire', 26], ['platinum and diamond', 60]];
  const THINGS = [['comb', 12], ['hairpin', 10], ['cup', 18], ['brooch', 22], ['ring', 24], ['belt buckle', 16], ['bracelet', 30], ['hand mirror', 34], ['candlestick', 28], ['figurine', 36], ['bowl', 26], ['snuffbox', 24], ['goblet', 40], ['letter opener', 20], ['small bell', 18], ['necklace', 60], ['pitcher', 56], ['picture frame', 44], ['drinking horn', 48], ['jewel box', 70], ['mask', 75], ['music box', 95], ['circlet', 110], ['chess set', 140], ['crown', 260]];
  const MARKS = ['Shaped like a leaping fish', 'Shows a hunting scene', 'Engraved with ivy', 'Bears a lost king’s crest', 'Has a secret compartment', 'Has a dragon’s-head handle', 'Covered in tiny stars', 'Has someone’s initials on it', 'Shows two dancing foxes', 'Has a map of an unknown island on it', 'Always warm to the touch', 'Hums on windy nights', 'Made by dwarves', 'Made by elves', 'Has a chip out of the edge', 'Smells faintly of roses', 'Has a prayer to a forgotten god on it', 'Wrapped in old velvet', 'Has a crow for a clasp', 'Worn smooth by many hands'];
  const PLAIN = [['A roll of fine silk', 90], ['A small painting of a stormy sea', 65], ['A tapestry of a feast', 160], ['A bundle of rare furs', 75], ['A sealed bottle of very old wine', 45], ['A book of poems with a jewelled cover', 130], ['A carpet with a garden pattern', 190], ['A box of costly spices', 55], ['A bolt of purple cloth', 80], ['A portrait of a stern noble', 110], ['A carved door from a lost temple', 240], ['A set of silver cutlery for twelve', 210], ['A pouch of saffron', 35], ['A jar of blue pigment', 40]];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function gem() {
    const [n, v] = pick(GEMS);
    const [c, k] = pick(CUTS);
    return { n: cap((c ? c + ' ' : '') + n), gp: tidy(v * k), t: 'Gem' };
  }
  function art() {
    if (rnd() < 0.22) {
      const [n, v] = pick(PLAIN);
      return { n, gp: tidy(v * (0.8 + rnd() * 0.5)), t: 'Art object' };
    }
    const [m, k] = pick(STUFF);
    const [o, v] = pick(THINGS);
    return { n: cap(m + ' ' + o), d: pick(MARKS), gp: tidy(v * k * (0.8 + rnd() * 0.5)), t: 'Art object' };
  }
  // the one of many that comes closest to an amount
  function near(make, gp, seen) {
    let best = null;
    for (let i = 0; i < 40; i++) {
      const x = make();
      if (seen && seen.has(x.n)) continue;
      if (!best || Math.abs(Math.log(x.gp / gp)) < Math.abs(Math.log(best.gp / gp))) best = x;
    }
    if (best && seen) seen.add(best.n);
    return best;
  }
  function valuables(gp, max) {
    const out = [];
    const seen = new Set();
    let left = gp;
    const n = Math.max(1, Math.min(max, int(1, Math.max(1, Math.round(max * 0.8)))));
    for (let i = 0; i < n && left >= 5; i++) {
      const aim = i === n - 1 ? left : left * (0.3 + rnd() * 0.4);
      const x = near(rnd() < 0.55 ? gem : art, aim, seen);
      if (!x || x.gp > left * 1.35) continue;
      left -= x.gp;
      // several small stones of one kind instead of one
      if (x.t === 'Gem' && x.gp <= left / 2 && rnd() < 0.4) {
        x.q = Math.min(6, 1 + int(1, Math.floor(left / x.gp)));
        left -= x.gp * (x.q - 1);
      }
      out.push(x);
    }
    return { list: out, left: Math.max(0, left) };
  }

  /* -------------------------------------------------------------- coins */
  function coins(gp, lvl) {
    const cp = Math.max(1, Math.round(gp * 100));
    const parts = lvl <= 4 ? [['cp', 1, 0.03], ['sp', 10, 0.2]] : lvl <= 10 ? [['sp', 10, 0.06], ['pp', 1000, 0.18]] : [['pp', 1000, 0.45]];
    const c = { pp: 0, gp: 0, sp: 0, cp: 0 };
    let rest = cp;
    parts.forEach(([k, v, share]) => {
      const n = Math.floor((cp * share * (0.6 + rnd() * 0.8)) / v);
      c[k] += n;
      rest -= n * v;
    });
    c.gp += Math.floor(rest / 100);
    rest %= 100;
    c.sp += Math.floor(rest / 10);
    c.cp += rest % 10;
    return c;
  }

  /* -------------------------------------------------------- magic items */
  const RAR = ['common', 'uncommon', 'rare', 'very rare', 'legendary'];
  const rarOf = (r) => RAR.indexOf(String(r || '').toLowerCase());
  // how often each rarity turns up, by how far the heroes are
  const ODDS = [[45, 50, 5, 0, 0], [20, 50, 28, 2, 0], [5, 25, 43, 25, 2], [0, 10, 35, 42, 13]];
  const oddsAt = (lvl) => (lvl < 3 ? [50, 50, 0, 0, 0] : ODDS[tierOf(lvl)]);
  const USEDUP = /^(potion|oil|philter|elixir|spell scroll|scroll|dust|bead of|ammunition|arrow of|.*feather token|restorative)/i;
  const usedUp = (m) => USEDUP.test(m.n) || /^(potion|scroll|ammunition)$/i.test(m.k || '');
  // left out of anything random: they curse their owner, end campaigns, or are one of a kind
  const NEVER = /^(deck of many things|sphere of annihilation|bag of devouring|orb of dragonkind)$/i;
  const okMagic = (m) => rarOf(m.r) >= 0 && !NEVER.test(m.n) && !/\bcursed?\b/i.test(m.d || '');
  // a pool sorted by rarity; homebrew items join in with their own rarity
  function pools(src) {
    const once = [[], [], [], [], []];
    const keep = [[], [], [], [], []];
    listOf(src.magic).filter(okMagic).forEach((m) => (usedUp(m) ? once : keep)[rarOf(m.r)].push({ magic: m }));
    listOf(src.hb).forEach((f) => rarOf(f.rarity) >= 0 && (USEDUP.test(f.name || '') || /potion|scroll|consumable/i.test(f.itype || '') ? once : keep)[rarOf(f.rarity)].push({ hb: f }));
    return { once, keep };
  }
  function fromPool(pool, odds, top) {
    const l = pool.map((p, i) => [i, p.length && i <= top ? odds[i] : 0]).filter((x) => x[1] > 0);
    // nothing fits (a small homebrew-only pool): the lowest rarity there is
    const i = l.length ? weighted(l) : pool.findIndex((p, k) => p.length && k <= top);
    return i < 0 ? null : take(pool[i]);
  }
  const SCROLL = /^spell scroll \((cantrip|\d)/i;
  // a scroll says which spell is on it
  function withSpell(x, spells) {
    const m = x && x.magic && SCROLL.exec(x.magic.n);
    if (!m) return x;
    const lvl = /cantrip/i.test(m[1]) ? 0 : Number(m[1]);
    const l = listOf(spells).filter((s) => Number(s.lvl) === lvl);
    return l.length ? Object.assign({}, x, { spell: pick(l) }) : x;
  }

  /* ----------------------------------------------------------- treasure */
  // o: { level, size, coins, gems, gear, potions, magic (0 none, 1 some, 2 plenty) }
  // src: { gear, magic, spells, hb }. Gives a list of { coins } | { val } | { gear, q } | { magic, spell } | { hb }
  function treasure(o, src) {
    o = o || {};
    src = src || {};
    const lvl = clampLvl(o.level);
    const tier = tierOf(lvl);
    const si = Math.max(0, SIZES.findIndex((x) => x[0] === (o.size || 'chest')));
    const on = (k) => o[k] !== false && o[k] !== 0;
    const total = chestGp(lvl) * SIZES[si][2] * (0.75 + rnd() * 0.5);
    const out = [];
    let money = total;
    let goods = [];
    if (on('gems')) {
      const share = on('coins') ? (si < 2 ? 0.25 : 0.45) * (0.7 + rnd() * 0.6) : 1;
      const v = valuables(total * share, [1, 2, 4, 6, 10][si]);
      goods = v.list.map((x) => ({ val: x }));
      money = total * (1 - share) + v.left;
    }
    if (on('coins') && money > 0) out.push({ coins: coins(money, lvl) });
    out.push(...goods);
    if (on('gear')) {
      const most = Math.max(200, Math.min(7500, 100 * chestGp(lvl) * 0.5));
      const l = listOf(src.gear).filter((g) => g.cp && g.cp <= most && !g.has && ['weapon', 'armor', 'gear', 'tool'].includes(g.k));
      for (let n = [int(0, 1), int(0, 2), int(1, 2), int(1, 3), int(2, 4)][si]; n > 0 && l.length; n--) {
        const g = take(l);
        out.push({ gear: g, q: g.per ? undefined : g.cp <= 100 ? int(1, 3) : 1 });
      }
    }
    const P = pools(src);
    const some = (chance, extra) => (rnd() < chance ? 1 + (extra ? int(0, extra) : 0) : 0);
    if (on('potions')) {
      for (let n = [some(0.15), some(0.4), some(0.75, 1), int(1, 3), int(2, 5)][si]; n > 0; n--) {
        const x = fromPool(P.once, oddsAt(lvl), 4);
        if (x) out.push(withSpell(x, src.spells));
      }
    }
    const mg = o.magic == null ? 1 : Number(o.magic);
    if (mg > 0) {
      const k = mg > 1 ? 2.2 : 1;
      let n = [some(0.03 * k), some(0.1 * k), some((tier ? 0.35 : 0.22) * k), some(0.7 * k, 1), int(1, 2) + (tier > 1 ? 1 : 0)][si];
      if (mg > 1) n += [0, 0, 1, 1, 2][si];
      for (; n > 0; n--) {
        const x = fromPool(P.keep, oddsAt(lvl), 4);
        if (x) out.push(x);
      }
    }
    // never an empty chest
    if (!out.length) out.push(on('coins') ? { coins: coins(Math.max(1, total), lvl) } : { val: near(gem, Math.max(5, total)) });
    return out;
  }

  /* -------------------------------------------------------------- shops */
  const SHOPS = [['general', 'General store'], ['smith', 'Weapons'], ['armor', 'Armor'], ['potions', 'Potions'], ['books', 'Books and scrolls'], ['magic', 'Magic shop'], ['jewels', 'Jeweler'], ['stable', 'Stable'], ['tavern', 'Tavern']];
  const HOW = [['few', 'A little', 8], ['some', 'Normal', 15], ['lots', 'Packed', 28]];
  // food, drink and beds: the free rules' prices, and a few dishes of our own (in copper)
  const MENU = [['Ale, mug', 4], ['Ale, gallon', 20], ['Common wine, pitcher', 20], ['Fine wine, bottle', 1000], ['Loaf of bread', 2], ['Hunk of cheese', 10], ['Chunk of meat', 30], ['Feast for one', 1000], ['Simple meals for a day', 30], ['Good meals for a day', 50], ['Bed in the common room, one night', 10], ['Room, one night', 50], ['Comfortable room, one night', 80], ['Best room, one night', 200], ['Mushroom stew', 6], ['Honey cake', 5], ['Roast chicken', 25], ['Spiced cider, mug', 6], ['Dwarven stout, mug', 12], ['Elven berry wine, glass', 60], ['Hot bath', 15], ['Pickled eggs', 3], ['Fish pie', 14], ['Mystery soup', 2], ['Stabling for a horse, one night', 50]];
  const PRICE = [[60, 130], [250, 650], [2500, 6500], [18000, 45000], [90000, 200000]]; // gold for a magic item, by rarity; things used up cost half
  function magicPrice(rarity, once) {
    const [a, b] = PRICE[Math.max(0, rarOf(rarity))];
    return Math.round(tidy((a + rnd() * (b - a)) * (once ? 0.5 : 1)) * 100);
  }
  // o: { kind, how, top (best rarity for sale, -1 none) }; gives the same picks with cp (price) and q (null: as many as you like)
  function stock(o, src) {
    o = o || {};
    src = src || {};
    const kind = o.kind || 'general';
    const n = (HOW.find((x) => x[0] === (o.how || 'some')) || HOW[1])[2];
    const top = o.top == null ? 1 : Math.min(4, Number(o.top));
    const gear = listOf(src.gear).filter((g) => g.cp);
    const line = (g) => ({ gear: g, cp: g.cp, q: g.cp <= 500 ? null : g.cp <= 10000 ? int(1, 4) : 1 });
    const many = (l, m) => {
      const pool = l.slice();
      const out = [];
      while (out.length < m && pool.length) out.push(take(pool));
      return out;
    };
    const P = pools(src);
    const odds = [40, 35, 17, 6, 2];
    const magic = (pool, m, once, test) => {
      const p = pool.map((l) => l.filter((x) => !test || test(x)));
      const out = [];
      for (let i = 0; i < m; i++) {
        const x = top >= 0 ? fromPool(p, odds, top) : null;
        if (!x) break;
        const r = x.magic ? x.magic.r : x.hb.rarity;
        out.push(Object.assign(withSpell(x, src.spells), { cp: (x.hb && Number(x.hb.cp)) || magicPrice(r, once), q: once && rarOf(r) < 2 ? int(1, 4) : 1 }));
      }
      return out;
    };
    const isK = (re) => (x) => re.test(x.magic ? x.magic.k + ' ' + x.magic.n : (x.hb.itype || '') + ' ' + (x.hb.name || ''));
    const mundane = listOf(src.hb).filter((f) => !f.rarity || f.rarity === 'mundane').map((f) => ({ hb: f, cp: Number(f.cp) || 100, q: null }));
    const by = (test) => gear.filter(test);
    const named = (re) => by((g) => re.test(g.n));
    switch (kind) {
      case 'smith': return many(by((g) => g.k === 'weapon' || g.sub === 'Ammunition'), n).map(line).concat(magic(P.keep, Math.round(n / 8), false, isK(/^weapon/i)), magic(P.once, Math.round(n / 14), true, isK(/^ammunition/i)));
      case 'armor': return many(by((g) => g.k === 'armor'), Math.max(6, Math.round(n * 0.7))).map(line).concat(magic(P.keep, Math.round(n / 6), false, isK(/^armor|shield/i)));
      case 'potions': return many(named(/healer|herbalism|antitoxin|acid|alchemist|vial|flask|poison|soap|perfume|oil/i), Math.round(n / 3)).map(line).concat(magic(P.once, Math.round(n * 0.7), true, isK(/^potion|oil of|philter|dust of|elixir/i)));
      case 'books': return many(named(/book|ink|paper|parchment|quill|pen\b|case, map|sealing|spyglass|magnifying|abacus|chalk|candle/i), Math.round(n / 3)).map(line).concat(magic(P.once, Math.round(n * 0.6), true, isK(/^scroll|scroll/i)), magic(P.keep, Math.round(n / 14), false, isK(/tome|manual|book/i)));
      case 'magic': return magic(P.once, Math.round(n * 0.4), true).concat(magic(P.keep, Math.round(n * 0.6), false));
      case 'jewels': {
        const seen = new Set();
        return Array.from({ length: n }, () => {
          const x = near(rnd() < 0.6 ? gem : art, [15, 40, 90, 250, 700][int(0, 4)], seen);
          return x ? { val: x, cp: Math.round(x.gp * 110), q: x.t === 'Gem' && x.gp < 200 ? int(1, 5) : 1 } : null;
        }).filter(Boolean);
      }
      case 'stable': return many(by((g) => g.k === 'mount' && !/waterborne/i.test(g.sub || '') && !/^barding/i.test(g.n)), n).map(line).concat(many(by((g) => /^barding/i.test(g.n)), Math.round(n / 6)).map(line));
      case 'tavern': return many(MENU, Math.min(MENU.length, n)).map(([name, cp]) => ({ own: name, cp, q: null })).sort((a, b) => a.cp - b.cp);
      default: return many(by((g) => (g.k === 'gear' && !/foci|symbols/i.test(g.sub || '')) || (g.k === 'tool' && g.cp <= 2500)), n).map(line).concat(many(mundane, 3), magic(P.once, Math.round(n / 12), true, isK(/^potion of healing|healing/i)));
    }
  }

  /* -------------------------------------------------------------- names */
  const ADJ = ['Copper', 'Crooked', 'Laughing', 'Silver', 'Sleepy', 'Golden', 'Rusty', 'Wandering', 'Lucky', 'Old', 'Merry', 'Hidden', 'Black', 'Red', 'Dancing', 'Honest', 'Thirsty', 'Moonlit', 'Broken', 'Seventh'];
  const NOUN = { general: ['Lantern', 'Barrel', 'Wagon', 'Backpack', 'Rope'], smith: ['Hammer', 'Blade', 'Anvil', 'Axe', 'Spear'], armor: ['Shield', 'Helm', 'Gauntlet', 'Buckler'], potions: ['Kettle', 'Bottle', 'Cauldron', 'Newt', 'Mushroom'], books: ['Quill', 'Candle', 'Owl', 'Scroll', 'Inkpot'], magic: ['Wand', 'Star', 'Raven', 'Crystal', 'Hat'], jewels: ['Magpie', 'Ring', 'Pearl', 'Crown'], stable: ['Mule', 'Horseshoe', 'Pony', 'Saddle'], tavern: ['Dragon', 'Goose', 'Goblin', 'Unicorn', 'Boar', 'Mermaid', 'Giant'] };
  const HOLD = ['Iron-bound chest', 'Dusty strongbox', 'Hollow log', 'Cracked urn', 'Hidden wall safe', 'Old sea chest', 'Moss-covered coffer', 'Leather satchel', 'Loose floorboard', 'Stone coffer'];
  const shopName = (kind) => `The ${pick(ADJ)} ${pick(NOUN[kind] || NOUN.general)}`;
  const chestName = (size) => (size === 'pocket' ? 'Pockets and pouches' : size === 'hoard' ? pick(['The hoard', 'A dragon-sized pile', 'The treasure room']) : pick(HOLD));

  return { SIZES, SHOPS, HOW, RAR, treasure, stock, shopName, chestName, chestGp, coins, gem, art, usedUp, magicPrice, tierOf, _setRng: (f) => (rng = f) };
})();
if (typeof module !== 'undefined') module.exports = Loot;
