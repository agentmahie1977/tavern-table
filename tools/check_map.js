#!/usr/bin/env node
/* Browser check of every map tool with real drags and taps, on a computer and again on a phone-sized touch screen.
   Run: node tools/check_map.js [--phone] [--shots dir]   (needs Playwright, like check_accounts.js) */
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const ROOT = path.join(__dirname, '..');
const PHONE = process.argv.includes('--phone');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (c, m) => {
  if (!c) throw new Error(m);
};
const results = [];
let kill = null;
(async () => {
  const PORT = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const q = s.address().port;
      s.close(() => res(q));
    });
  });
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-map-'));
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', String(PORT), '--data', DATA], { stdio: ['ignore', 'pipe', 'pipe'] });
  kill = () => srv.kill();
  await new Promise((res) => srv.stdout.on('data', (d) => String(d).includes('running') && res()));
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) } : {});
  const ctx = await browser.newContext(PHONE ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true } : { viewport: { width: 1360, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e.stack || e).slice(0, 300)));
  p.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load/.test(m.text()) && errs.push(m.text().slice(0, 200)));
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction('typeof Store !== "undefined" && Store.S.loaded && !!Store.Data.rules', null, { timeout: 15000 });
  await p.waitForSelector('#nickFirst');
  await p.fill('#nickFirst', 'Dana');
  await p.press('#nickFirst', 'Enter');
  await wait(300);
  await p.evaluate(async () => {
    if (UI.kit.Sheet.cur) UI.kit.Sheet.close(true);
    if (!Store.S.dm) await Store.Act.setGame({ dms: { [Store.S.me.pk]: 1 } });
    const id = await Store.Act.newBlankScene(24, 18, 'Test hall');
    Store.Act.setGame({ scene: id });
  });
  await wait(700);
  if (PHONE) await p.click('[data-tab=table] >> visible=true');
  const box = await p.evaluate(() => {
    const r = (document.querySelector('.board') || document.querySelector('#board')).getBoundingClientRect();
    return [r.left, r.top, r.width, r.height];
  });
  const at = (fx, fy) => [Math.round(box[0] + box[2] * fx), Math.round(box[1] + box[3] * fy)];
  const drag = async (a, b) => {
    const [x1, y1] = at(...a);
    const [x2, y2] = at(...b);
    await p.mouse.move(x1, y1);
    await p.mouse.down();
    for (let i = 1; i <= 6; i++) await p.mouse.move(x1 + ((x2 - x1) * i) / 6, y1 + ((y2 - y1) * i) / 6);
    await p.mouse.up();
    await wait(150);
  };
  const tap = async (fx, fy) => {
    const [x, y] = at(fx, fy);
    if (PHONE) await p.touchscreen.tap(x, y);
    else await p.mouse.click(x, y);
    await wait(180);
  };
  const tool = async (t) => {
    if (!(await p.isVisible('.tb-grid'))) await p.click('[data-act=toolbox] >> visible=true');
    await wait(80);
    if ((await p.getAttribute(`.tb-grid [data-t=${t}]`, 'aria-pressed')) !== 'true') await p.click(`.tb-grid [data-t=${t}]`);
    await wait(120);
    if (!PHONE && (await p.isVisible('.tb-grid'))) await p.click('.toolbox [data-act=toolbox]');
    await wait(80);
  };
  const off = async () => {
    const b = await p.$('.aimbar button:text-is("Done")');
    if (b) await b.click();
    await wait(100);
  };
  const opt = (act, v) => p.click(`.aimbar [data-act=${act}]${v === undefined ? '' : `[data-v="${v}"]`}`).then(() => wait(80));
  const objs = (k) => p.evaluate((q) => [...Store.S.objs.values()].filter((o) => o.k === q), k);
  const scene = () => p.evaluate(() => Store.activeScene());
  const step = async (name, fn) => {
    try {
      const v = await fn();
      results.push(['ok', name, v === undefined ? '' : JSON.stringify(v).slice(0, 120)]);
    } catch (e) {
      results.push(['FAIL', name, String(e.message || e).split('\n')[0].slice(0, 240)]);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `map${PHONE ? '-phone' : ''}-fail-${results.length}.png`) }).catch(() => {});
      await p.evaluate(() => UI.kit.Sheet.cur && UI.kit.Sheet.close(true)).catch(() => {});
    }
  };
  const shot = (n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, `map${PHONE ? '-phone' : ''}-${n}.png`) }) : null);

  await step('draw: freehand, box and an arrow', async () => {
    await tool('draw');
    await opt('o-draw', 'free');
    await drag([0.3, 0.2], [0.45, 0.3]);
    await opt('o-draw', 'rect');
    await drag([0.5, 0.2], [0.65, 0.3]);
    await opt('o-draw', 'arrow');
    await drag([0.3, 0.35], [0.45, 0.4]);
    const l = await objs('draw');
    expect(l.length === 3, 'drawings: ' + l.length);
    await shot('draw');
  });
  await step('undo and redo', async () => {
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    if (!(await p.isVisible('.toolbox [data-act=undo]'))) await p.click('[data-act=toolbox] >> visible=true');
    await p.click('.toolbox [data-act=undo]');
    await wait(250);
    expect((await objs('draw')).length === 2, 'undo kept the arrow');
    await p.click('.toolbox [data-act=redo]');
    await wait(250);
    expect((await objs('draw')).length === 3, 'redo lost the arrow');
    await p.click('.toolbox [data-act=toolbox]');
  });
  await step('walls: a line, a room and a door that opens', async () => {
    await tool('walls');
    await opt('o-wallHow', 'line');
    await opt('o-wall', 'w');
    await drag([0.3, 0.45], [0.5, 0.45]);
    await opt('o-wall', 'd');
    await drag([0.5, 0.45], [0.6, 0.45]);
    let w = (await scene()).walls;
    expect(w.length === 2 && w[1][4] === 'd', 'walls: ' + JSON.stringify(w));
    await opt('o-wall', 'w');
    await opt('o-wallHow', 'rect');
    await drag([0.3, 0.5], [0.45, 0.62]);
    w = (await scene()).walls;
    expect(w.length === 6, 'a room is four walls: ' + w.length);
    await tap(0.55, 0.45);
    await p.waitForSelector('.aimbar [data-act=w-open]');
    await shot('walls');
    await p.click('.aimbar [data-act=w-open]');
    await wait(250);
    const s = await scene();
    expect(s.open && Object.values(s.open).some(Boolean), 'the door stayed shut');
    await off();
  });
  await step('lights: place a torch', async () => {
    await tool('light');
    await p.selectOption('.aimbar [data-sel=lamp]', '1');
    await tap(0.7, 0.3);
    if (await p.$('.sheet [data-close]')) await p.click('.sheet [data-close]');
    const l = await objs('light');
    expect(l.length === 1 && Number(l[0].b) === 20, JSON.stringify(l));
    await off();
  });
  await step('fog: cover everything, then show a part', async () => {
    await tool('fog');
    await p.click('.aimbar [data-act=fog-cover]');
    await wait(250);
    if (await p.$('.sheet .btn-primary, .sheet .btn-danger')) await p.click('.sheet .btn-primary, .sheet .btn-danger');
    await opt('o-fogMode', 'reveal');
    await opt('o-fogHow', 'rect');
    await drag([0.3, 0.2], [0.6, 0.5]);
    await wait(400);
    const m = await p.evaluate(() => JSON.stringify(Store.activeScene().fog));
    await shot('fog');
    expect(m && m.length > 4, 'nothing saved: ' + m);
    await off();
    return m.slice(0, 60);
  });
  await step('pin and trap', async () => {
    await tool('pin');
    await tap(0.7, 0.45);
    await wait(200);
    expect(await p.$('.sheet'), 'no sheet for a new pin');
    await p.click('.sheet .btn-primary');
    await wait(250);
    if (await p.$('.sheet [data-close]')) await p.click('.sheet [data-close]');
    expect((await objs('pin')).length === 1, 'no pin');
    await tool('trap');
    await drag([0.65, 0.5], [0.75, 0.56]);
    await wait(200);
    if (await p.$('.sheet .btn-primary')) await p.click('.sheet .btn-primary');
    await wait(250);
    expect((await objs('trap')).length === 1, 'no trap');
    if (await p.$('.sheet [data-close]')) await p.click('.sheet [data-close]');
    await off();
  });
  await step('words, a coloured area and a magic effect', async () => {
    await tool('text');
    await tap(0.4, 0.68);
    await p.fill('.sheet textarea, .sheet input[type=text]', 'Beware');
    await p.click('.sheet .btn-primary');
    await wait(250);
    expect((await objs('text')).length === 1, 'no words');
    await tool('patch');
    await opt('o-area', 'circle');
    await drag([0.55, 0.6], [0.62, 0.64]);
    expect((await objs('shape')).length === 1, 'no area');
    await tool('fx');
    await tap(0.5, 0.35);
    await off();
  });
  await step('pick a thing, copy it and remove the copy', async () => {
    const n = (await objs('shape')).length;
    await tap(0.585, 0.62);
    await p.waitForSelector('.pickbar');
    await shot('pick');
    await p.click('.pickbar [data-act=pk-dup]');
    await wait(300);
    expect((await objs('shape')).length === n + 1, 'no copy');
    await p.click('.pickbar [data-act=pk-del]');
    await wait(300);
    expect((await objs('shape')).length === n, 'the copy stayed');
  });
  await step('measure and line up the grid', async () => {
    await p.click('.rail [data-tool=measure]');
    await wait(100);
    await drag([0.3, 0.3], [0.6, 0.3]);
    await shot('measure');
    await p.click('.rail [data-tool=select]');
    const before = await scene();
    await tool('align');
    await drag([0.35, 0.25], [0.55, 0.35]);
    await wait(900);
    if (await p.$('.sheet .btn-primary')) await p.click('.sheet .btn-primary');
    await wait(400);
    const s = await scene();
    expect(JSON.stringify(before.grid) !== JSON.stringify(s.grid), 'the grid stayed as it was: ' + JSON.stringify([before.grid, s.grid, before.id, s.id]));
    return [before.grid, s.grid];
  });
  await step('a map file with walls, doors and lights (Universal VTT) comes in whole', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const f = path.join(DATA, 'made-up.dd2vtt');
    fs.writeFileSync(f, JSON.stringify({ format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 70 }, line_of_sight: [[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }]], portals: [{ position: { x: 5, y: 5 }, bounds: [{ x: 5, y: 4 }, { x: 5, y: 6 }], rotation: 0, closed: true, freestanding: false }], lights: [{ position: { x: 3, y: 3 }, range: 4, intensity: 1, color: 'ffffaa55', shadows: true }], environment: { baked_lighting: false }, image: png }));
    const before = await p.evaluate(() => Store.S.scenes.size);
    await p.evaluate(() => Scenes.open());
    await p.setInputFiles('#mapFile', f);
    await wait(400);
    await shot('uvtt');
    if (await p.isVisible('.sheet [data-act=add]')) await p.click('.sheet [data-act=add]');
    await p.waitForFunction((n) => Store.S.scenes.size > n, before, { timeout: 8000 });
    await wait(700);
    const s = await p.evaluate(() => {
      const l = [...Store.S.scenes.values()].find((x) => (x.walls || []).length === 3);
      return l && [l.cols, l.rows, l.walls.map((w) => w[4] || 'w').join(''), [...Store.S.objs.values()].filter((o) => o.scene === l.id && o.k === 'light').length];
    });
    expect(s && s[2].includes('d') && s[3] === 1, JSON.stringify(s));
    return s;
  });
  results.push([errs.length ? 'FAIL' : 'ok', 'no page errors', errs.slice(0, 3).join(' | ')]);
  results.forEach((r) => console.log(r.join(' | ')));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`map check${PHONE ? ' (phone)' : ''}: ${results.length - failed} ok, ${failed} failed`);
  await browser.close();
  srv.kill();
  fs.rmSync(DATA, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  if (kill) kill();
  console.error(e);
  process.exit(1);
});
