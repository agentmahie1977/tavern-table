/* Draws the app's icons (app/icon*.png and app/icon.svg) from the sign in src/body.html, so there is one drawing of it.
     node tools/make_icons.js        (needs Playwright; CHROMIUM_PATH as in the other checks)
   The "mask" icons and the one for iPhones fill the whole square: the phone cuts its own shape out of them.
   In a browser's tab there is only room for the board itself, without the bar it hangs from.
   icon-share.png is the picture chats show under a link to the table. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'app');
const sign = (/<symbol id="i-sign" viewBox="0 0 60 68">([\s\S]*?)<\/symbol>/.exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'body.html'), 'utf8')) || [])[1];
if (!sign) throw new Error('No sign in src/body.html');
// size: how much of the square's height the sign takes (0 to 1)
const svg = (round, size) => {
  const k = (512 * size) / 68;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${round}" fill="#2a2c30"/><g transform="translate(${(512 - 60 * k) / 2} ${(512 - 68 * k) / 2}) scale(${k})">${sign}</g></svg>`;
};
const tab = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 12 56 56">${sign.replace(/^<path[^>]*\/>/, '')}</svg>`;

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) });
  const p = await b.newPage();
  const shot = async (name, size, s) => {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${s}`);
    await p.screenshot({ path: path.join(OUT, name + '.png'), omitBackground: true });
  };
  for (const n of [192, 512]) await shot('icon-' + n, n, svg(70, 0.78));
  await shot('icon-32', 32, tab);
  // everything important stays inside the middle 80%
  for (const n of [192, 512]) await shot('icon-mask-' + n, n, svg(0, 0.62));
  await shot('icon-180', 180, svg(0, 0.74));
  fs.writeFileSync(path.join(OUT, 'icon.svg'), tab);
  const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(OUT, f)).toString('base64');
  await p.setViewportSize({ width: 1200, height: 630 });
  await p.setContent(`<style>@font-face{font-family:T;src:url(${font('font-title.woff2')})}@font-face{font-family:B;src:url(${font('font-text.woff2')})}
    body{margin:0;height:630px;background:#1a1b1d;color:#f1f0ed;display:grid;grid-template-columns:auto 1fr;gap:76px;align-items:center;padding:0 90px;box-sizing:border-box}
    svg{width:300px;height:340px}h1{font:700 124px/1 T;margin:0 0 26px}p{font:38px/1.35 B;margin:0;color:#c9c9c7}</style>
    <svg viewBox="0 0 60 68">${sign}</svg><div><h1>Tavern Table</h1><p>A battle map, character sheets<br>and dice for playing 5e with friends</p></div>`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(OUT, 'icon-share.png') });
  await b.close();
  fs.readdirSync(OUT).filter((f) => /^icon/.test(f)).forEach((f) => console.log(f, fs.statSync(path.join(OUT, f)).size, 'bytes'));
})();
