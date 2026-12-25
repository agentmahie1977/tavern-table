/* How fast is the table? The same script measures any version, so "before" and "after" can be compared:
     node tools/bench.js [--root <folder of another version>] [--json out.json] [--only first,again,play,panels,node,php] [--cpu 4]
     node tools/bench.js --compare before.json after.json
     node tools/bench.js --only play --profile          what the time goes into, function by function
   It fills a table the way a long campaign does (8 heroes, 60 tokens, walls, lights, fog, a 4096 × 3072 map, a long chat)
   and plays on it with a computer slowed down 4 times, which is about a mid-range phone. All numbers are medians. */
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');

const arg = (n, d) => (process.argv.includes('--' + n) ? process.argv[process.argv.indexOf('--' + n) + 1] : d);
const has = (n) => process.argv.includes('--' + n);
const ROOT = path.resolve(arg('root', path.join(__dirname, '..')));
const CPU = Number(arg('cpu', 4));
const ONLY = String(arg('only', 'first,again,play,panels,node,php')).split(',');
const out = {};
const note = (k, v, unit) => {
  if (v == null) return;
  out[k] = [Math.round(v * 100) / 100, unit];
  console.log(k.padEnd(58), String(v < 10 ? Math.round(v * 100) / 100 : Math.round(v)).padStart(8), unit);
};
const median = (l) => l.slice().sort((a, b) => a - b)[Math.floor(l.length / 2)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});

if (has('compare')) {
  const i = process.argv.indexOf('--compare');
  const [a, b] = [1, 2].map((k) => JSON.parse(fs.readFileSync(process.argv[i + k], 'utf8')));
  console.log('| | before | after | |\n|---|---|---|---|');
  Object.keys(a).forEach((k) => {
    if (!b[k]) return;
    const [x, u] = a[k];
    const y = b[k][0];
    const more = u === 'fps' || u === '/s';
    const f = more ? y / x : x / y;
    const say = !x || !y || Math.abs(f - 1) < 0.05 ? 'same' : f > 1 ? `${f.toFixed(1)}× ${u === 'KB' || u === 'MB' || u === 'files' ? 'less' : 'faster'}` : `${(1 / f).toFixed(1)}× ${u === 'KB' || u === 'MB' || u === 'files' ? 'more' : 'slower'}`;
    console.log(`| ${k} | ${x} ${u} | ${y} ${u} | ${say} |`);
  });
  process.exit(0);
}

/* ------------------------------------------------------- the website, answered the way GitHub Pages does */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const packed = new Map();
function site() {
  return new Promise((res) => {
    const s = http.createServer((q, r) => {
      const u = new URL(q.url, 'http://x').pathname;
      const f = path.join(ROOT, 'docs', path.normalize(u).replace(/\/$/, '/index.html'));
      if (!fs.existsSync(f)) return r.writeHead(404).end();
      const ext = path.extname(f);
      if (!packed.has(f)) {
        const raw = fs.readFileSync(f);
        packed.set(f, { gz: /png|woff2/.test(ext) ? null : zlib.gzipSync(raw), raw, tag: '"' + raw.length.toString(16) + '-' + zlib.crc32(raw).toString(16) + '"' });
      }
      const x = packed.get(f);
      const h = { 'content-type': TYPES[ext] || 'text/plain', 'cache-control': 'max-age=600', etag: x.tag, vary: 'accept-encoding' };
      if (q.headers['if-none-match'] === x.tag) return r.writeHead(304, h).end();
      r.writeHead(200, x.gz ? Object.assign(h, { 'content-encoding': 'gzip', 'content-length': x.gz.length }) : Object.assign(h, { 'content-length': x.raw.length }));
      r.end(x.gz || x.raw);
    });
    s.listen(0, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
  });
}
const PHONE = { viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1366, height: 768 } };
const ARGS = ['--disable-features=WebRtcHideLocalIpsWithMdns', '--force-prefers-reduced-motion=0'];
const noFonts = (ctx) => ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
const ready = (p) => p.waitForFunction(() => typeof Store !== 'undefined' && Store.S.loaded && !!Store.Data.rules && !!document.querySelector('.tok, .board-msg, #board'), null, { timeout: 60000, polling: 50 });

/* ------------------------------------------------------- a campaign that has been going for a while */
async function fill(p) {
  await p.evaluate(async () => {
    const A = Store.Act;
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    Store.setNick('Dana');
    Store.setRole(true);
    await Promise.all(['rules', 'spells', 'monsters', 'gear', 'features', 'pictures'].map((n) => Store.loadData(n).catch(() => {})));
    // the map: a drawn floor with noise, about what people upload
    const W = 4096;
    const H = 3072;
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const cx = cv.getContext('2d');
    cx.fillStyle = '#5b5344';
    cx.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) {
      cx.fillStyle = `hsl(${ri(20, 60)} ${ri(8, 30)}% ${ri(18, 58)}%)`;
      cx.fillRect(ri(0, W), ri(0, H), ri(4, 40), ri(4, 40));
    }
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
    const sc = await A.storeGeneratedMap(blob, W, H, 'The old keep', 64);
    const G = 64;
    const walls = [];
    for (let i = 0; i < 26; i++) {
      const [x, y, w, h] = [ri(2, 54) * G, ri(2, 40) * G, ri(4, 9) * G, ri(3, 7) * G];
      walls.push([x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x + G, y + h], [x, y + h, x, y], [x, y + h, x + G, y + h, 'door']);
    }
    await A.patchScene(sc, { walls, light: { mode: 'dark' }, fog: { enabled: true, vision: 60 } });
    for (let i = 0; i < 12; i++) A.addObj({ k: 'light', ly: 'map', scene: sc, x: ri(4, 60) * G, y: ri(4, 44) * G, b: 20, d: 20, color: '#ffc46b' });
    const HEROES = [['Elowen Swiftbrook', 'elf', 'high-elf', 'wizard', 'sage'], ['Brakka', 'half-orc', '', 'barbarian', 'outlander'], ['Tam Underhill', 'halfling', 'lightfoot-halfling', 'rogue', 'criminal'], ['Sister Maelis', 'human', '', 'cleric', 'acolyte'], ['Orin', 'dwarf', 'hill-dwarf', 'paladin', 'noble'], ['Vexa', 'tiefling', '', 'warlock', 'charlatan'], ['Lark', 'half-elf', '', 'bard', 'entertainer'], ['Fenn', 'elf', 'wood-elf', 'ranger', 'hermit']];
    const ids = HEROES.map(([name, race, subrace, cls, background], i) => {
      const spells = [...Store.Data.spells].filter((s) => (s.cl || s.classes || []).includes(cls) && (s.l == null ? s.lvl : s.l) <= 5).slice(0, 24).map((s) => s.id || s.i);
      const inv = ['Longsword', 'Shield', 'Chain Mail', 'Dagger', 'Shortbow', 'Arrows', 'Backpack', 'Bedroll', 'Rations', 'Rope, hempen (50 feet)', 'Torch', 'Tinderbox', 'Waterskin', 'Potion of healing', 'Holy symbol', 'Lute', 'Crowbar', 'Hammer', 'Piton', 'Lantern', 'Oil', 'Mirror', 'Whistle', 'Chalk', 'Letter from home'].map((n, k) => ({ id: 'v' + i + k, n, q: ri(1, 5) }));
      return A.saveChar(null, { name, race, subrace, cls, level: 10, background, owner: Store.S.me.pk, method: 'array', base: { str: 13, dex: 14, con: 14, int: 12, wis: 12, cha: 10 }, asi: {}, skills: [], spells, inv, coins: { gp: 120, sp: 34 } });
    });
    await nap(300);
    ids.forEach((id, i) => A.addToken({ scene: sc, kind: 'pc', char: id, name: HEROES[i][0], c: 20 + (i % 4) * 2, r: 20 + Math.floor(i / 4) * 2, size: 1, owner: Store.S.me.pk }));
    const mons = [...Store.Data.monsters].filter((m) => /goblin|orc|skeleton|zombie|wolf|ogre|troll|bandit|cultist|rat|spider|guard/i.test(m.n)).slice(0, 13);
    const toks = [];
    for (let i = 0; i < 52; i++) {
      const m = mons[i % mons.length];
      toks.push([A.addToken({ scene: sc, kind: 'monster', mon: m.i || m.id, name: m.n, num: 1 + Math.floor(i / mons.length), c: ri(2, 60), r: ri(2, 44), size: 1, hp: ri(3, 30), max: 30, ac: 13, conds: i % 6 ? [] : ['poisoned'] }), m]);
    }
    toks.slice(0, 16).forEach(([id, m], i) => A.initSet(null, { name: m.n, val: ri(1, 22), dex: ri(0, 4), kind: 'monster', tok: id, ts: 1000 + i }));
    ids.forEach((id, i) => A.initSet(null, { name: HEROES[i][0], val: ri(1, 24), dex: 2, kind: 'pc', char: id, ts: 2000 + i }));
    for (let i = 0; i < 80; i++) {
      if (i % 3) A.log({ kind: 'chat', who: HEROES[i % 8][0], text: 'We should **search** the room before the guards come back, [[1d20+' + (i % 7) + ']] or so.' });
      else A.log({ kind: 'sys', who: HEROES[i % 8][0], label: HEROES[i % 8][0] + ' casts Fire Bolt.' });
      if (i % 20 === 19) await nap(60);
    }
    for (let i = 0; i < 40; i++) A.saveEncounter(null, { name: 'Fight ' + i, mons: mons.slice(0, 1 + (i % 4)).map((m) => ({ i: m.i || m.id, n: 1 + (i % 6) })) });
    for (let i = 0; i < 60; i++) A.saveHomebrew(null, { kind: ['feat', 'item', 'spell'][i % 3], name: 'Made by us ' + i, desc: 'Something we made up. '.repeat(12), by: Store.S.me.pk, lvl: 1 });
    for (let i = 0; i < 24; i++) A.put('journal', null, { title: 'Page ' + i, text: 'What happened that day. '.repeat(60), see: 'all', edit: 'dm' });
    for (let i = 0; i < 20; i++) A.addTemplate({ scene: sc, shape: ['circle', 'cone', 'square', 'line'][i % 4], x: ri(4, 60) * G, y: ri(4, 44) * G, size: 20, dir: i * 18, color: '#d46a4c', by: Store.S.me.pk });
    await nap(400);
    const first = [...Store.S.init.values()].sort((a, b) => b.val - a.val)[0];
    await A.setGame({ combat: 1, turn: first.id, round: 1 });
    const t0 = Date.now();
    while (Date.now() - t0 < 12000 && (Store.S.offline || (Store.pending && Store.pending()))) await nap(100);
    await nap(1500);
  });
}
const perf = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

/* ------------------------------------------------------- opening the page */
async function openings() {
  const s = await site();
  const one = async (dir, q, seed) => {
    const ctx = await chromium.launchPersistentContext(dir, Object.assign({ args: ARGS }, PHONE));
    await noFonts(ctx);
    const p = ctx.pages()[0] || (await ctx.newPage());
    if (seed) {
      await p.goto(s.url + q);
      await ready(p);
      await fill(p);
      await ctx.close();
      return null;
    }
    const cdp = await ctx.newCDPSession(p);
    let bytes = 0;
    let files = 0;
    await cdp.send('Network.enable');
    await cdp.send('Performance.enable');
    cdp.on('Network.loadingFinished', (e) => ((bytes += e.encodedDataLength), files++));
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 1.2e6, uploadThroughput: 4e5 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await p.addInitScript(() => {
      window.__long = [];
      new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: true });
    });
    await p.goto(s.url + q, { waitUntil: 'commit' });
    await ready(p);
    const table = await p.evaluate(() => performance.now());
    const full = !q ? await wait(3000) : await p.waitForFunction(() => document.querySelectorAll('.tok').length > 5 && [...document.querySelectorAll('.map-img, #board img')].some((i) => i.complete && i.naturalWidth > 3000), null, { timeout: 15000, polling: 50 }).then(() => p.evaluate(() => performance.now()), () => 0);
    await wait(2500);
    await cdp.send('HeapProfiler.collectGarbage');
    const m = await perf(cdp);
    const r = await p.evaluate(() => ({ fcp: (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || 0, block: window.__long.reduce((a, d) => a + Math.max(0, d - 50), 0) }));
    await ctx.close();
    return Object.assign(r, { table, full, bytes: bytes / 1024, files, busy: m.TaskDuration * 1000, script: m.ScriptDuration * 1000, heap: m.JSHeapUsedSize / 1048576, nodes: m.Nodes });
  };
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tt-bench-'));
  const dirs = [];
  const cold = [];
  const again = [];
  for (let i = 0; i < 5 && ONLY.includes('first'); i++) {
    const d = tmp();
    dirs.push(d);
    cold.push(await one(d, ''));
  }
  if (ONLY.includes('again')) {
    const full = tmp();
    dirs.push(full);
    await one(full, '?app', true); // (?app: the helper that keeps the page on the phone also works in this browser)
    await one(full, '?app');
    for (let i = 0; i < 5; i++) again.push(await one(full, '?app'));
  }
  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  s.close();
  const of = (l, k) => (l.length ? median(l.map((x) => x[k])) : null);
  note('open the first time: first picture', of(cold, 'fcp'), 'ms');
  note('open the first time: table ready', of(cold, 'table'), 'ms');
  note('open the first time: frozen', of(cold, 'block'), 'ms');
  note('open the first time: downloaded', of(cold, 'bytes'), 'KB');
  note('open again, full campaign: first picture', of(again, 'fcp'), 'ms');
  note('open again, full campaign: table ready', of(again, 'table'), 'ms');
  note('open again, full campaign: map and tokens there', of(again, 'full'), 'ms');
  note('open again, full campaign: frozen', of(again, 'block'), 'ms');
  note('open again, full campaign: work', of(again, 'busy'), 'ms');
  note('open again, full campaign: memory', of(again, 'heap'), 'MB');
}

/* ------------------------------------------------------- playing on it */
async function table(shape) {
  const s = await site();
  const b = await chromium.launch({ args: ARGS });
  const ctx = await b.newContext(shape);
  await noFonts(ctx);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 200)));
  await p.goto(s.url);
  await ready(p);
  await fill(p);
  await p.waitForFunction(() => document.querySelectorAll('.tok').length > 50, null, { timeout: 15000 });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  if (has('profile')) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  }
  return { p, cdp, end: async () => { if (p.errs.length) console.log('PAGE ERRORS', p.errs.slice(0, 3)); await b.close(); s.close(); } };
}
async function profiled(t, name, fn) {
  if (!has('profile')) return fn();
  await t.cdp.send('Profiler.start');
  await fn();
  const { profile } = await t.cdp.send('Profiler.stop');
  const self = new Map();
  const by = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  const own = new Map();
  profile.samples.forEach((id, i) => own.set(id, (own.get(id) || 0) + dt[i] / 1000));
  const total = new Map();
  const walk = (n, stack) => {
    const f = `${n.callFrame.functionName || '(anonymous)'}:${n.callFrame.lineNumber + 1}`;
    const me = own.get(n.id) || 0;
    self.set(f, (self.get(f) || 0) + me);
    let sum = me;
    const again = stack.has(f);
    if (!again) stack.add(f);
    (n.children || []).forEach((c) => (sum += walk(by.get(c), stack)));
    if (!again) {
      stack.delete(f);
      total.set(f, (total.get(f) || 0) + sum);
    }
    return sum;
  };
  walk(profile.nodes[0], new Set());
  const top = (m) => [...m].filter(([f]) => !/^\((root|idle)\)/.test(f)).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([f, v]) => `${f} ${Math.round(v)}`).join(' · ');
  console.log(`\n== ${name}\n  own:   ${top(self)}\n  total: ${top(total)}\n`);
}
// a gesture at 60 events a second: how many pictures a second come out, and how much work each step is
async function gesture(t, name, steps, step) {
  const { p, cdp } = t;
  const runs = [];
  await profiled(t, name, async () => {
    for (let k = 0; k < 3; k++) {
      await p.evaluate(() => {
        window.__fr = [];
        window.__go = true;
        const f = (at) => (window.__fr.push(at), window.__go && requestAnimationFrame(f));
        requestAnimationFrame(f);
      });
      const a = await perf(cdp);
      const t0 = Date.now();
      for (let i = 0; i < steps; i++) {
        await step(i, k);
        const left = t0 + (i + 1) * 16.7 - Date.now();
        if (left > 1) await wait(left);
      }
      const z = await perf(cdp);
      const fr = await p.evaluate(() => ((window.__go = false), window.__fr));
      const gaps = fr.slice(1).map((x, i) => x - fr[i]);
      runs.push({ fps: (1000 * gaps.length) / gaps.reduce((x, y) => x + y, 0), worst: gaps.slice().sort((x, y) => y - x)[Math.floor(gaps.length * 0.05)] || 0, work: ((z.TaskDuration - a.TaskDuration) * 1000) / steps, script: ((z.ScriptDuration - a.ScriptDuration) * 1000) / steps });
      await wait(150);
    }
  });
  note(name + ': pictures a second', median(runs.map((r) => r.fps)), 'fps');
  note(name + ': work for each step', median(runs.map((r) => r.work)), 'ms');
}
// one tap: the work until the new picture is there
async function tap(t, name, fn, n, before) {
  const { p, cdp } = t;
  const l = [];
  const parts = [];
  await profiled(t, name, async () => {
    for (let i = 0; i < (n || 5); i++) {
      if (before) await p.evaluate(before, i);
      await wait(120);
      const a = await perf(cdp);
      await p.evaluate(fn, i);
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
      const z = await perf(cdp);
      l.push((z.TaskDuration - a.TaskDuration) * 1000);
      parts.push(['ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'].map((k) => (z[k] - a[k]) * 1000));
    }
  });
  note(name, median(l), 'ms');
  if (has('split')) console.log('   ' + ['script', 'style', 'layout'].map((k, i) => `${k} ${median(parts.map((x) => x[i])).toFixed(1)}`).join('   '));
}
async function play() {
  const t = await table(DESK);
  const { p } = t;
  await p.evaluate(() => (UI.kit.Sheet.close(true), Board.getView && 0));
  const at = await p.evaluate(() => {
    const e = [...document.querySelectorAll('.tok.kind-pc')][0].getBoundingClientRect();
    const b = document.getElementById('board').getBoundingClientRect();
    return { x: e.x + e.width / 2, y: e.y + e.height / 2, bx: b.x + b.width / 2, by: b.y + b.height / 2 };
  });
  // nothing should happen while nobody does anything (it empties a phone's battery)
  await p.mouse.move(at.bx, 4);
  await wait(800);
  const quiet = await perf(t.cdp);
  await wait(4000);
  note('nobody touches anything: work each second', ((await perf(t.cdp)).TaskDuration - quiet.TaskDuration) * 250, 'ms');
  // moving the map
  await p.mouse.move(at.bx, at.by);
  await p.mouse.down({ button: 'middle' });
  await gesture(t, 'move the map', 60, (i) => p.mouse.move(at.bx + Math.sin(i / 9) * 160, at.by + Math.cos(i / 9) * 90));
  await p.mouse.up({ button: 'middle' });
  await gesture(t, 'zoom the map', 40, (i) => p.mouse.wheel(0, i % 20 < 10 ? -60 : 60));
  // a hero's token: every square it crosses is a new view
  const tok = () => p.evaluate(() => {
    const e = [...document.querySelectorAll('.tok.kind-pc')][0].getBoundingClientRect();
    return [e.x + e.width / 2, e.y + e.height / 2];
  });
  let [x, y] = await tok();
  await p.mouse.move(x, y);
  await p.mouse.down();
  await gesture(t, 'drag a token', 60, (i) => p.mouse.move(x + Math.sin(i / 10) * 140, y + Math.sin(i / 6) * 90));
  await p.mouse.up();
  // friends move theirs at the same time
  await gesture(t, 'three friends drag tokens', 60, (i) => p.evaluate((k) => {
    const S = Store.S;
    const l = [...S.tokens.values()].filter((q) => q.kind === 'monster').slice(0, 3);
    const mine = S.peers.filter((q) => q.isMe);
    S.peers = mine.concat(l.map((q, n) => ({ peer: 'x' + n, isMe: false, presence: { nm: 'F' + n, cp: S.camp, pk: 'x' + n, dr: { id: q.id, sc: q.scene, x: 600 + k * 8 + n * 90, y: 700 + n * 120 } } })));
    Store.emit('peers');
  }, i));
  await p.evaluate(() => {
    Store.S.peers = Store.S.peers.filter((q) => q.isMe);
    Store.emit('peers');
  });
  await wait(300);
  await tap(t, 'a hero takes a step (new view, light, fog)', (i) => {
    const q = [...Store.S.tokens.values()].find((z) => z.kind === 'pc');
    Board.moveToken ? Board.moveToken(q, q.c + (i % 2 ? 1 : -1), q.r) : Store.Act.patchToken(q.id, { c: q.c + (i % 2 ? 1 : -1) });
  }, 9);
  await tap(t, 'a monster loses hit points', (i) => {
    const q = [...Store.S.tokens.values()].find((z) => z.kind === 'monster');
    Store.Act.patchToken(q.id, { hp: 20 - i });
  }, 7);
  await tap(t, 'open or close a door', (i) => {
    const s = Store.activeScene();
    const w = s.walls.find((q) => q[4] === 'door');
    Store.Act.patchScene(s.id, { open: { [w.slice(0, 4).join('_')]: i % 2 ? 0 : 1 } });
  }, 7);
  await tap(t, 'next turn', () => {
    const l = UI.initOrder();
    const i = l.findIndex((e) => e.id === Store.S.game.turn);
    Store.Act.setGame({ turn: l[(i + 1) % l.length].id });
  }, 7);
  await t.end();
}
async function panels() {
  const t = await table(DESK);
  const { p } = t;
  for (const [id, name] of [['heroes', 'Heroes'], ['encounter', 'Encounter'], ['combat', 'Combat'], ['log', 'Chat'], ['journal', 'Journal'], ['tools', 'Tools'], ['homebrew', 'Homebrew']]) {
    if (!(await p.evaluate((k) => !!UI.kit.panels[k], id))) continue;
    await p.evaluate((k) => UI.kit.show(k), id);
    await wait(500);
    await p.evaluate(() => UI.kit.show('table'));
    await tap(t, `open the panel ${name}`, `UI.kit.show('${id}')`, 5, `UI.kit.show('${id === 'heroes' ? 'log' : 'heroes'}')`);
  }
  await p.evaluate(() => UI.kit.show('log'));
  await tap(t, 'a new line in the chat', (i) => Store.Act.log({ kind: 'chat', who: 'Tam', text: 'Line ' + i }), 9);
  await p.evaluate(() => UI.kit.show('heroes'));
  await wait(300);
  await tap(t, 'open a hero’s sheet', () => {
    const b = document.querySelector('#p-heroes [data-act="open-hero"]');
    window.__open = b.dataset.id;
    b.click();
  }, 5, () => {
    const b = document.querySelector('#p-heroes [data-act="hero-back"]');
    b && b.click();
  });
  await wait(300);
  await tap(t, 'this hero loses hit points, sheet open', (i) => Store.Act.patchChar(window.__open, { hp: 30 - i }), 9);
  await tap(t, 'another hero loses hit points, sheet open', (i) => {
    const c = [...Store.S.chars.values()].find((x) => x.id !== window.__open);
    Store.Act.patchChar(c.id, { hp: 30 - i });
  }, 9);
  await tap(t, 'a book page with 300 monsters: type a letter', (i) => {
    const q = document.querySelector('#p-encounter input[type=search]');
    if (!q) return;
    q.focus();
    q.value = 'dragon'.slice(0, 1 + (i % 6));
    q.dispatchEvent(new Event('input', { bubbles: true }));
  }, 6, () => UI.kit.currentPanel() !== 'encounter' && UI.kit.show('encounter'));
  await tap(t, 'a friend changes a hero, chat open', (i) => {
    const c = [...Store.S.chars.values()][1];
    Store.Act.patchChar(c.id, { hp: 30 - i });
  }, 7, () => UI.kit.currentPanel() !== 'log' && UI.kit.show('log'));
  await t.end();
}

/* ------------------------------------------------------- the servers */
const call = (port, method, p, body, cookie, agent) => new Promise((res, rej) => {
  const t0 = process.hrtime.bigint();
  const data = body === undefined ? null : JSON.stringify(body);
  const q = http.request({ host: '127.0.0.1', port, method, path: p, agent, headers: Object.assign({ 'accept-encoding': 'gzip', origin: `http://127.0.0.1:${port}` }, data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}, cookie ? { cookie } : {}) }, (r) => {
    const l = [];
    r.on('data', (d) => l.push(d));
    r.on('end', () => {
      const raw = Buffer.concat(l);
      const text = (r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw).toString();
      let j = null;
      try { j = JSON.parse(text); } catch (e) { /* not json */ }
      res({ status: r.statusCode, size: raw.length, ms: Number(process.hrtime.bigint() - t0) / 1e6, j, head: r.headers });
    });
  });
  q.on('error', rej);
  q.end(data || undefined);
});
// server.js sends everything as the first message of a stream that stays open
const events = (port, cookie) => new Promise((res, rej) => {
  const t0 = process.hrtime.bigint();
  const q = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { cookie, 'accept-encoding': 'gzip', accept: 'text/event-stream' } }, (r) => {
    let size = 0;
    let text = '';
    r.on('data', (d) => (size += d.length));
    const body = r.headers['content-encoding'] === 'gzip' ? r.pipe(zlib.createGunzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH })) : r;
    body.on('error', () => {});
    body.on('data', (d) => {
      text = (text + d).slice(-60);
      if (!/\n\n$/.test(text) || size < 3000) return;
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      q.destroy();
      res({ ms, size });
    });
  });
  q.on('error', (e) => e.code !== 'ECONNRESET' && rej(e));
});
async function servers(kind) {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-bench-'));
  let srv;
  if (kind === 'node') {
    srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', String(port), '--data', dir, '--accounts'], { stdio: 'ignore' });
  } else {
    const conf = path.join(dir, 'config.php');
    fs.writeFileSync(conf, `<?php return array('accounts' => true, 'data_dir' => ${JSON.stringify(path.join(dir, 'db'))});`);
    srv = spawn('php', ['-d', 'opcache.enable_cli=1', '-S', '127.0.0.1:' + port, '-t', path.join(ROOT, 'dist-php'), path.join(ROOT, 'php/router.php')], { stdio: 'ignore', env: Object.assign({}, process.env, { TT_CONFIG: conf, PHP_CLI_SERVER_WORKERS: '4' }) });
  }
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
  try {
    for (let i = 0; i < 60; i++) if (await call(port, 'GET', '/api/hello').then((r) => r.status === 200, () => false)) break; else await wait(100);
    const cookieOf = (r) => String((r.head['set-cookie'] || [])[0] || '').split(';')[0];
    const dm = await call(port, 'POST', '/api/register', { name: 'Dana', password: 'owlbear-12' });
    const pl = await call(port, 'POST', '/api/register', { name: 'Pip', password: 'owlbear-12' });
    const D = cookieOf(dm);
    const P = cookieOf(pl);
    const op = (c, t, p, d) => call(port, 'POST', '/api/write', { t, p, d }, c, agent);
    // the same campaign: 400 documents, a map in 14 pieces
    const jobs = [];
    let seed = 11;
    const WORDS = 'the old keep stands on a hill above river and nobody goes there after dark because guards say that something walks in cellar we found three silver coins a torn letter key made of bone door which will not open until moon is full captain owes us forty gold pieces for wolves'.split(' ');
    const words = (n) => Array.from({ length: n }, () => WORDS[(seed = (seed * 16807) % 2147483647) % WORDS.length]).join(' ');
    const put = (p, d) => jobs.push([p, d]);
    put('scenes/s1', { name: 'The old keep', w: 4096, h: 3072, mapId: 'm1', chunks: 14, walls: Array.from({ length: 130 }, (_, i) => [i * 20, 40, i * 20 + 60, 200]), fog: { enabled: true, explored: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`${i % 60},${Math.floor(i / 60)}`, 1])) } });
    for (let i = 0; i < 60; i++) put('tokens/t' + i, { scene: 's1', kind: i < 8 ? 'pc' : 'monster', name: 'Token ' + i, c: i, r: 3, size: 1, hp: 12, max: 20, hidden: i % 9 ? 0 : 1 });
    for (let i = 0; i < 8; i++) put('chars/c' + i, { name: 'Hero ' + i, cls: 'wizard', level: 10, owner: 'x', spells: Array.from({ length: 24 }, (_, k) => 'spell-' + k), inv: Array.from({ length: 25 }, (_, k) => ({ id: 'v' + k, n: 'Thing ' + k, q: 1 })), notes: words(240) });
    for (let i = 0; i < 80; i++) put('log/l' + i, { kind: 'chat', who: 'Dana', text: words(16), ts: 1000 + i });
    for (let i = 0; i < 120; i++) put('homebrew/h' + i, { kind: 'feat', name: 'Made by us ' + i, desc: words(70) });
    for (let i = 0; i < 40; i++) put('encounters/e' + i, { name: 'Fight ' + i, mons: [{ i: 'goblin', n: 4 }] });
    for (let i = 0; i < 24; i++) put('journal/j' + i, { title: 'Page ' + i, text: words(220), see: i % 3 ? 'all' : 'dm', edit: 'dm' });
    const piece = 'A'.repeat(190000);
    for (let i = 0; i < 14; i++) put('mapchunks/m1-' + i, { d: piece });
    const t0 = Date.now();
    for (const [p, d] of jobs) {
      const r = await op(D, 'set', p, d);
      if (r.status !== 200) throw new Error(`${p}: ${r.status} ${JSON.stringify(r.j)}`);
    }
    note(`${kind} server: write ${jobs.length} documents one after the other`, Date.now() - t0, 'ms');
    const many = async (n, fn) => {
      const l = [];
      for (let i = 0; i < n; i++) l.push((await fn(i)).ms);
      return median(l);
    };
    const all = () => (kind === 'node' ? events(port, P) : call(port, 'GET', `/api/poll?since=0&ps=0&pv=2&peer=${peer}`, undefined, P, agent));
    const first = kind === 'php' ? (await call(port, 'GET', '/api/poll?since=0&ps=0&pv=2', undefined, P, agent)).j : null;
    const peer = first && first.hello.peer;
    note(`${kind} server: the whole table for one player`, await many(9, all), 'ms');
    note(`${kind} server: the whole table, size on the way`, (await all()).size / 1024, 'KB');
    note(`${kind} server: a token moves`, await many(60, (i) => op(D, 'upd', 'tokens/t20', { c: i, r: 4 })), 'ms');
    if (kind === 'php') {
      const now = (await call(port, 'GET', `/api/poll?since=${first.seq}&ps=0&pv=2&peer=${peer}`, undefined, P, agent)).j;
      const idle = `/api/poll?since=${now.seq}&ps=${now.pseq}&pv=2&peer=${peer}`;
      const none = await call(port, 'GET', idle, undefined, P, agent);
      if (none.status !== 200 || none.j.docs.length || none.j.peers) throw new Error('not idle: ' + JSON.stringify(none.j).slice(0, 200));
      note('php server: "anything new?", nothing is', await many(60, () => call(port, 'GET', idle, undefined, P, agent)), 'ms');
      const t1 = Date.now();
      let n = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (Date.now() - t1 < 2500) {
          await call(port, 'GET', idle, undefined, P, agent);
          n++;
        }
      }));
      note('php server: answers for six players at once', (n * 1000) / (Date.now() - t1), '/s');
    } else {
      const t1 = Date.now();
      let n = 0;
      await Promise.all(Array.from({ length: 6 }, async (_, k) => {
        while (Date.now() - t1 < 2500) {
          await op(D, 'upd', 'tokens/t' + (20 + k), { c: n % 50, r: k });
          n++;
        }
      }));
      note('node server: moves a second from six people', (n * 1000) / (Date.now() - t1), '/s');
    }
  } finally {
    agent.destroy();
    srv.kill();
    await wait(100);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  if (ONLY.includes('first') || ONLY.includes('again')) await openings();
  if (ONLY.includes('play')) await play();
  if (ONLY.includes('panels')) await panels();
  if (ONLY.includes('node')) await servers('node');
  if (ONLY.includes('php')) await servers('php');
  if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(Object.assign(fs.existsSync(arg('json')) ? JSON.parse(fs.readFileSync(arg('json'), 'utf8')) : {}, out), null, 1));
  process.exit(0);
})().catch((e) => {
  console.error('BENCH FAILED', e);
  process.exit(1);
});
