/* Writes src/icons.html (the small signs on buttons and tabs) from two sources:
     SVGO_PATH=<svgo>/dist/svgo-node.cjs node tools/prep_icons.js <folder of @iconify-json/game-icons>/icons.json
   - GAME: signs from game-icons.net by Lorc, Delapouite and other artists there, CC BY 3.0
     (https://creativecommons.org/licenses/by/3.0/). Changed here: drawn on a smaller grid. The credit is in People and settings.
   - OWN: our own drawings for what every program has (plus, arrows, play …), on a 24 by 24 grid.
   All of them are solid shapes in the color of the text around them. A page uses one with icon('name'). */
const fs = require('fs');
const path = require('path');
const { optimize } = require(process.env.SVGO_PATH || 'svgo');
const src = process.argv[2];
if (!src) {
  console.error('usage: node tools/prep_icons.js <game-icons>/icons.json');
  process.exit(1);
}
const icons = JSON.parse(fs.readFileSync(src, 'utf8')).icons;

const GAME = {
  // the tabs
  gate: 'dungeon-gate', helm: 'barbute', dragon: 'dragon-head', swords: 'crossed-swords', chat: 'chat-bubble', journal: 'open-book', tools: 'light-backpack', stein: 'beer-stein',
  // under Tools
  book: 'white-book', gear: 'cog', cards: 'poker-hand', dice: 'rolling-dices', shop: 'shop', music: 'musical-notes', box: 'cardboard-box',
  // on the map
  map: 'treasure-map', brush: 'paint-brush', fog: 'fog', burst: 'burning-meteor', wall: 'brick-wall', lamp: 'torch', trap: 'wolf-trap', pin: 'position-marker',
  // here and there
  users: 'backup', crown: 'queen-crown', calendar: 'calendar', hourglass: 'hourglass', scroll: 'scroll-unfurled', chest: 'chest', shelf: 'bookshelf', trash: 'trash-can',
  camp: 'campfire', tent: 'camping-tent', up: 'upgrade', hand: 'hand', star: 'round-star',
};
// s(d, width): a line drawn with a pen, for what is a line by nature
const s = (d, w) => `<path fill="none" stroke="currentColor" stroke-width="${w || 2.6}" d="${d}"/>`;
const f = (d, rule) => `<path${rule ? ' fill-rule="evenodd"' : ''} d="${d}"/>`;
const OWN = {
  move: f('M5 2.5v17.2l4.600-4.100 2.900 6.200 3-1.400-2.900-6.100 6.100-.4z'),
  ruler: `<g transform="rotate(-45 12 12)">${f('M0 7.500h24v9H0zM3.200 7.500V11h1.500V7.500zM7 7.500v5h1.500v-5zM10.800 7.500V11h1.500V7.500zM14.600 7.500v5h1.500v-5zM18.400 7.500V11h1.500V7.500z', 1)}</g>`,
  area: f('M2.500 21.500 9.300 2.900l2 .9L6 18.200 20.200 12.700l.9 2zM12.400 4.400a15 15 0 0 1 7.200 7.200L8.300 15.700z'),
  ping: `${s('M12 4.800a7.200 7.200 0 1 0 0 14.400 7.200 7.200 0 0 0 0-14.400', 2.4)}${f('M12 9.400a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200M10.800 1h2.400v4h-2.400zM10.800 19h2.400v4h-2.400zM1 10.800h4v2.400H1zM19 10.800h4v2.400h-4z')}`,
  fit: s('M4 9.500V4h5.500M14.500 4H20v5.500M20 14.500V20h-5.500M9.500 20H4v-5.500', 2.6),
  // the seven sides of a d20 one sees, with a gap between them
  d20: f('M12 6.900 16.700 15H7.300zM11.200 5.900 6.700 13.600 4 7.500zM12.800 5.900l4.500 7.700L20 7.500zM3.300 9.300l2.800 6.200-2.800.3zM20.700 9.300l-2.800 6.200 2.800.3zM4.500 17.100l3.100-.4 3.100 4zM19.500 17.100l-3.100-.4-3.100 4zM9.200 16.500h5.600L12 20.200zM5.200 6l6-3.500v2.300zM18.800 6l-6-3.500v2.300z'),
  plus: f('M10.600 4h2.800v6.600H20v2.800h-6.600V20h-2.800v-6.600H4v-2.800h6.600z'),
  minus: f('M4 10.600h16v2.800H4z'),
  x: s('M5.500 5.500l13 13M18.500 5.500l-13 13', 2.8),
  back: s('M15.500 4.500 8 12l7.500 7.500', 2.8),
  down: f('M5 8.500h14L12 16.500z'),
  rise: f('M5 16h14L12 8z'),
  link: s('M10 13.700a4 4 0 0 0 5.700.2l3.400-3.400a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10.300a4 4 0 0 0-5.700-.2l-3.400 3.400a4 4 0 0 0 5.700 5.700l1.500-1.500', 2.5),
  check: s('M4 12.800 9.300 18 20 6.500', 3),
  eye: f('M12 5C6.500 5 2.700 9 1 12c1.700 3 5.500 7 11 7s9.300-4 11-7c-1.700-3-5.500-7-11-7m0 2.700a4.300 4.300 0 1 1 0 8.600 4.300 4.300 0 0 1 0-8.600m0 2.100a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400', 1),
  'eye-off': f('M12 5c-1.500 0-2.900.3-4.200.8l2 2a4.300 4.300 0 0 1 6.400 6.400l2.900 2.900c1.800-1.500 3.100-3.400 3.900-5.100-1.700-3-5.500-7-11-7M4.900 7C3 8.500 1.700 10.500 1 12c1.700 3 5.500 7 11 7 1.900 0 3.600-.5 5.100-1.200l-2.700-2.700a4.300 4.300 0 0 1-5.500-5.500zM3.500 2 22 20.500 20.500 22 2 3.500z'),
  grid: f('M3 3h5.200v5.200H3zM9.400 3h5.200v5.200H9.400zM15.800 3H21v5.200h-5.200zM3 9.400h5.200v5.200H3zM9.400 9.400h5.200v5.200H9.400zM15.800 9.400H21v5.200h-5.200zM3 15.800h5.200V21H3zM9.400 15.800h5.200V21H9.400zM15.800 15.800H21V21h-5.200z'),
  upload: f('M12 2l6.500 7h-4.300v7.500H9.800V9H5.500zM3 15h3v4h12v-4h3v7H3z'),
  target: `${s('M12 4.800a7.200 7.200 0 1 0 0 14.400 7.200 7.200 0 0 0 0-14.400', 2.4)}${f('M10.800 1h2.400v8h-2.400zM10.800 15h2.400v8h-2.400zM1 10.800h8v2.400H1zM15 10.800h8v2.400h-8z')}`,
  edit: f('M2 22l1.500-6L14.800 4.700l4.500 4.500L8 20.500zM16.300 3.200 18 1.500 22.500 6l-1.700 1.700z'),
  copy: f('M8 2h13v14h-3V5H8zM3 7h13v15H3z'),
  more: f('M2.500 9.800h4.400v4.400H2.500zM9.800 9.800h4.400v4.400H9.800zM17.100 9.800h4.400v4.400h-4.400z'),
  marquee: `${s('M4.200 8V4.200H8M10.500 4.200h3M16 4.200h3.800V8M19.800 10.500v2M4.200 10.500v3M4.200 16v3.800H8M10.500 19.800h2', 2.4)}${f('M13 12.500l9.500 3.600-4 1.700-1.700 4.200z')}`,
  text: f('M4 3h16v5.200h-2.600V5.700h-4v12.700h2.400V21H8.200v-2.600h2.400V5.700h-4v2.500H4z'),
  image: f('M2 4h20v16H2zM4.400 6.400v9.200L9 10.500l4 4.500 2.700-2.700 3.900 3.900V6.400zM15.700 7.600a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400', 1),
  patch: f('M3 3h18v18H3zM5.400 9.800 9.800 5.400H7.300L5.400 7.300zM5.400 15.200l9.800-9.800h-2.500l-7.300 7.300zM5.400 18.600h2L18.600 7.400v-2h-.5L5.400 18.100zM10.300 18.600l8.300-8.300V12.800l-5.800 5.800zM15.700 18.600l2.900-2.900v2.900z', 1),
  undo: `${f('M9.500 2.500v11L2.500 8z')}${s('M8 8h6.200a5.300 5.300 0 0 1 0 10.600H7', 2.6)}`,
  redo: `${f('M14.500 2.500v11l7-5.500z')}${s('M16 8H9.800a5.300 5.300 0 0 0 0 10.600H17', 2.6)}`,
  play: f('M5.500 3v18L20 12z'),
  pause: f('M5 4h5v16H5zM14 4h5v16h-5z'),
  next: f('M4 4l11 8-11 8zM16 4h4v16h-4z'),
  prev: f('M20 4 9 12l11 8zM4 4h4v16H4z'),
  stop: f('M5 5h14v14H5z'),
  repeat: `${f('M15.500 1.500v8l5-4zM8.500 14.500v8l-5-4z')}${s('M3.700 12V9.500a4 4 0 0 1 4-4h8.300M20.300 12v2.500a4 4 0 0 1-4 4H8', 2.5)}`,
  shuffle: `${f('M17 3v8l5-4zM17 13v8l5-4z')}${s('M2 7h3.500c5 0 6.500 10 11.500 10h.5M2 17h3.500c1.700 0 3-1.200 4-2.900M13 9.900C14.100 8.200 15.300 7 17 7h.5', 2.5)}`,
  vol: `${f('M2 8.500h4.500L13 3v18l-6.500-5.500H2z')}${s('M16 8.500a5 5 0 0 1 0 7M18.600 5.500a9.200 9.200 0 0 1 0 13', 2.3)}`,
  mute: `${f('M2 8.500h4.500L13 3v18l-6.500-5.500H2z')}${s('M16 9l6 6M22 9l-6 6', 2.4)}`,
  wide: f('M2 4h20v16H2zM4.400 6.400v11.200h4.400V6.400zM16.500 8.500v7l-4.500-3.500z', 1),
  filter: f('M2 3.500h20L14.500 12.800V21l-5-2.800v-5.400z'),
};

const out = [];
const body = (name) => {
  if (!icons[name]) throw new Error('no sign called ' + name);
  const r = optimize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${icons[name].body.replace(/<path /g, '<path transform="scale(.5)" ')}</svg>`, {
    floatPrecision: 0, plugins: [{ name: 'preset-default', params: { overrides: { convertPathData: { floatPrecision: 0, transformPrecision: 5 } } } }],
  }).data;
  if (/transform=|<g|<circle|<rect|fill-rule|opacity/.test(r)) throw new Error(name + ' needs more than paths: ' + r.slice(0, 200));
  return `<path d="${[...r.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join('')}"/>`;
};
Object.keys(GAME).forEach((k) => out.push(`<symbol id="i-${k}" viewBox="0 0 256 256">${body(GAME[k])}</symbol>`));
Object.keys(OWN).forEach((k) => out.push(`<symbol id="i-${k}" viewBox="0 0 24 24">${OWN[k].replace(/(\.\d*?)0+(?=[^\d.]|$)/g, '$1')}</symbol>`));
const file = path.join(__dirname, '..', 'src', 'icons.html');
fs.writeFileSync(file, '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>\n' + out.join('\n') + '\n</defs></svg>\n');
console.log('src/icons.html', fs.statSync(file).size, 'bytes,', out.length, 'signs');
