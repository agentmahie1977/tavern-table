/* Draws the app's icons (app/icon*.png and app/icon.svg): a golden d20 on green felt.
     node tools/make_icons.js        (needs Playwright; CHROMIUM_PATH as in the other checks)
   The "mask" icons and the one for iPhones fill the whole square: the phone cuts its own shape out of them. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'app');
const P = [[256, 70], [417, 163], [417, 349], [256, 442], [95, 349], [95, 163]];
const [A, B, C] = [[256, 158], [345, 320], [167, 320]];
const faces = [
  [P[5], P[0], A, '#f0c768'], [P[0], P[1], A, '#e2b350'], [P[5], A, C, '#dbab48'], [P[1], A, B, '#c89338'],
  [P[5], P[4], C, '#b88531'], [P[1], P[2], B, '#a37326'], [P[4], P[3], C, '#a07227'], [P[2], P[3], B, '#8a5f1d'],
  [B, C, P[3], '#b5822f'], [A, B, C, '#f7d98b'],
];
function die(scale) {
  return `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)"><path d="M${P.map((p) => p.join(' ')).join('L')}z" fill="#000" opacity=".35" transform="translate(0 14)"/>`
    + `<g stroke="#2b1f08" stroke-width="7" stroke-linejoin="round">${faces.map(([a, b, c, f]) => `<path d="M${a.join(' ')}L${b.join(' ')}L${c.join(' ')}z" fill="${f}"/>`).join('')}</g>`
    + '<g fill="none" stroke="#3a2a0b" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path d="M213 249c0-29 40-29 40-1 0 21-22 29-40 53h42"/><ellipse cx="288" cy="264" rx="17" ry="37"/></g></g>';
}
const svg = (round, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="g" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#2f5d50"/><stop offset=".6" stop-color="#17332c"/><stop offset="1" stop-color="#091512"/></radialGradient></defs>`
  + `<rect width="512" height="512" rx="${round}" fill="url(#g)"/>${die(scale)}</svg>`;

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: (process.env.CHROMIUM_ARGS || '').split(' ').filter(Boolean) });
  const p = await b.newPage();
  const shot = async (name, size, s) => {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${s}`);
    await p.screenshot({ path: path.join(OUT, name + '.png'), omitBackground: true });
  };
  const plain = svg(108, 1.02);
  for (const n of [32, 192, 512]) await shot('icon-' + n, n, plain);
  // everything important stays inside the middle 80%
  for (const n of [192, 512]) await shot('icon-mask-' + n, n, svg(0, 0.78));
  await shot('icon-180', 180, svg(0, 0.9));
  fs.writeFileSync(path.join(OUT, 'icon.svg'), plain);
  await b.close();
  fs.readdirSync(OUT).filter((f) => /^icon/.test(f)).forEach((f) => console.log(f, fs.statSync(path.join(OUT, f)).size, 'bytes'));
})();
