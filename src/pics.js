/* ===================================================================
   pics.js — ready-made pictures: creatures for tokens and portraits
   (data/pictures.json) and things for the map (data/scenery.json).
   A picture is written as "pic:goblin", in another color as
   "pic:goblin.a8322a", a thing for the map as "pic:m-tree"; it is drawn
   here on the device, so nothing has to be uploaded or sent around.
   "pic:k-prone" is a small white sign for the corner of a token.
   A token without a picture gets one from the words in its name.
   =================================================================== */
const Pics = (() => {
  'use strict';
  const S = Store.S;
  const ID = /^pic:(m-)?([a-z0-9-]{1,40}?)(?:\.([0-9a-f]{6}))?$/;
  const COLORS = ['a8322a', 'c4662a', 'c4932a', '4f8a3c', '2c7f7b', '2f6aa8', '2a4570', '6b459e', 'b0568c', '80593a', '66727d', '23262d', 'dbe2e6'];
  const got = {}; // the two files, once they are here
  const asked = {}; // and while they are on their way
  const made = new Map(); // id -> address of the finished picture, null while it's being made, false if there's no such one
  const ours = new Set(); // those addresses
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const is = (v) => typeof v === 'string' && ID.test(v);
  const fileOf = (m) => (m[1] ? 'scenery' : 'pictures');

  /* ---------------------------------------------------- the two files */
  // Not needed to start playing, so they wait until the table is there and the page has a quiet moment.
  function need(name, now) {
    if (got[name]) return got[name];
    if (asked[name] && !(now && asked[name] === 'wait')) return null;
    const go = () => {
      if (got[name] || asked[name] === 'load') return;
      asked[name] = 'load';
      Store.loadData(name, true).then((d) => {
        got[name] = d;
        tell();
        run();
      }, () => {
        asked[name] = 'fail';
        tell();
        setTimeout(() => {
          if (asked[name] !== 'fail') return;
          asked[name] = null;
          if (todo.length) need(name);
        }, 30000);
      });
    };
    if (now) {
      go();
      return null;
    }
    asked[name] = 'wait';
    const quiet = () => {
      if (!S.loaded) return setTimeout(quiet, 250);
      if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 });
      else setTimeout(go, 200);
    };
    quiet();
    return null;
  }
  let telling = 0;
  function tell() {
    if (telling) return;
    telling = setTimeout(() => {
      telling = 0;
      Store.emit('maps');
      Store.emit('pics');
    }, 40);
  }

  /* ------------------------------------------------------- one picture */
  const bright = (hex) => (parseInt(hex.slice(0, 2), 16) * 0.3 + parseInt(hex.slice(2, 4), 16) * 0.59 + parseInt(hex.slice(4, 6), 16) * 0.11) / 255;
  const sign = (d, id) => (id.slice(0, 2) === 'k-' && d.mk && has(d.mk, id.slice(2)) ? d.mk[id.slice(2)] : null);
  // the picture as SVG text, or null: only ever built from our own files and a checked color
  function svg(id) {
    const m = ID.exec(id);
    const d = m && got[fileOf(m)];
    if (!d) return null;
    if (m[1]) {
      if (!has(d.art, m[2])) return null;
      const a = d.art[m[2]];
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${a[2] * 100} ${a[3] * 100}">${a[4]}</svg>`;
    }
    const k = sign(d, m[2]);
    if (k) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="#fff" d="${k[1]}"/></svg>`;
    if (!has(d.ic, m[2])) return null;
    const [, , base, path] = d.ic[m[2]];
    const c = m[3] || base;
    const dark = bright(c) > 0.58;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><circle cx="256" cy="256" r="256" fill="#${c}"/><circle cx="256" cy="256" r="248" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="16"/><g transform="translate(66 66) scale(.742)"><path d="${path}" fill="${dark ? '#fff' : '#000'}" opacity="${dark ? 0.35 : 0.42}" transform="translate(9 14)"/><path d="${path}" fill="${dark ? '#1d1e20' : '#fbfaf6'}"/></g></svg>`;
  }
  // width and height in map squares
  function size(id) {
    const m = ID.exec(id);
    const d = m && m[1] && got.scenery;
    return d && has(d.art, m[2]) ? [d.art[m[2]][2], d.art[m[2]][3]] : [1, 1];
  }
  function label(id) {
    const m = ID.exec(id);
    const d = m && got[fileOf(m)];
    const a = d && (m[1] ? d.art : d.ic);
    return a && has(a, m[2]) ? a[m[2]][0] : d && !m[1] && sign(d, m[2]) ? sign(d, m[2])[0] : '';
  }
  // the color of a creature picture, for what stands around it ('' for the drawings, which have many)
  function tint(id) {
    const m = ID.exec(id);
    const d = m && !m[1] && got[fileOf(m)];
    return d && has(d.ic, m[2]) ? '#' + (m[3] || d.ic[m[2]][2]) : '';
  }
  // only the shape of one, in the color of the text around it
  function shape(id) {
    const m = ID.exec(id || '');
    const d = m && !m[1] && need('pictures');
    const p = d && (sign(d, m[2]) ? sign(d, m[2])[1] : has(d.ic, m[2]) ? d.ic[m[2]][3] : '');
    return p ? `<svg aria-hidden="true"><use href="#${once(m[2], p)}"/></svg>` : '';
  }
  // the drawing itself stands on the page once: a panel that is written again and again only names it
  const drawn = new Set();
  let sprite = null;
  function once(k, p) {
    const id = 'pk-' + k;
    if (drawn.has(id)) return id;
    drawn.add(id);
    const NS = 'http://www.w3.org/2000/svg';
    if (!sprite) {
      sprite = document.body.appendChild(document.createElementNS(NS, 'svg'));
      sprite.setAttribute('aria-hidden', 'true');
      sprite.style.cssText = 'position:absolute;width:0;height:0';
    }
    const s = sprite.appendChild(document.createElementNS(NS, 'symbol'));
    s.id = id;
    s.setAttribute('viewBox', '0 0 512 512');
    s.appendChild(document.createElementNS(NS, 'path')).setAttribute('d', p);
    return id;
  }
  const shelfOf = (id) => {
    const m = ID.exec(id);
    const d = m && got[fileOf(m)];
    const a = d && (m[1] ? d.art : d.ic);
    return a && has(a, m[2]) ? a[m[2]][1] : '';
  };

  /* ------------------------------ from drawing to picture, one at a time */
  // A drawing is worked out again at every zoom step, a picture isn't: with thirty trees that is the difference
  // between a smooth map and a slow one.
  const todo = [];
  let busy = false;
  function url(id) {
    const v = made.get(id);
    if (v) return v;
    if (v === undefined && is(id)) {
      made.set(id, null);
      todo.push(id);
      run();
    }
    return null;
  }
  async function run() {
    if (busy) return;
    busy = true;
    let fresh = 0;
    for (let i = 0; i < todo.length;) {
      const id = todo[i];
      if (!need(fileOf(ID.exec(id)))) {
        i++;
        continue;
      }
      todo.splice(i, 1);
      let u = false;
      try {
        u = await make(id);
      } catch (e) {
        console.warn('picture', id, e);
      }
      made.set(id, u);
      if (u) ours.add(u);
      if (++fresh % 12 === 0) tell();
    }
    busy = false;
    if (fresh % 12) tell();
  }
  // (webp: a tenth of the size and a third of the work; a browser that can't write it gives a png)
  const asFile = (cv) => new Promise((ok) => cv.toBlob(ok, 'image/webp', 0.9)).then((b) => (b ? URL.createObjectURL(b) : null));
  // a creature picture, the same as svg() makes it: drawn here it costs a fifth of what the browser needs for an SVG file
  function face(id) {
    const m = ID.exec(id);
    const d = m && !m[1] && got[fileOf(m)];
    if (!d || typeof Path2D !== 'function') return null;
    const cv = document.createElement('canvas');
    const k = sign(d, m[2]);
    if (k) {
      cv.width = cv.height = 96;
      const x = cv.getContext('2d');
      x.scale(96 / 512, 96 / 512);
      x.fillStyle = '#fff';
      x.fill(new Path2D(k[1]));
      return cv;
    }
    if (!has(d.ic, m[2])) return null;
    const [, , base, path] = d.ic[m[2]];
    const c = m[3] || base;
    const dark = bright(c) > 0.58;
    cv.width = cv.height = 256;
    const x = cv.getContext('2d');
    x.scale(0.5, 0.5);
    x.fillStyle = '#' + c;
    x.beginPath();
    x.arc(256, 256, 256, 0, 7);
    x.fill();
    x.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    x.lineWidth = 16;
    x.beginPath();
    x.arc(256, 256, 248, 0, 7);
    x.stroke();
    x.translate(66, 66);
    x.scale(0.742, 0.742);
    const p = new Path2D(path);
    x.save();
    x.translate(9, 14);
    x.globalAlpha = dark ? 0.35 : 0.42;
    x.fillStyle = dark ? '#fff' : '#000';
    x.fill(p);
    x.restore();
    x.fillStyle = dark ? '#1d1e20' : '#fbfaf6';
    x.fill(p);
    return cv;
  }
  async function make(id) {
    try {
      const cv = face(id);
      const u = cv && (await asFile(cv));
      if (u) return u;
    } catch (e) { /* then the long way */ }
    let text = svg(id);
    if (!text) return false;
    const [w, h] = size(id);
    const px = /^pic:m-/.test(id) ? Math.min(160, 640 / Math.max(w, h)) : 256;
    const W = Math.max(48, Math.round(w * px));
    const H = Math.max(48, Math.round((W * h) / w));
    text = text.replace('<svg ', `<svg width="${W}" height="${H}" `);
    const src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    const im = new Image();
    await new Promise((ok, no) => {
      im.onload = ok;
      im.onerror = () => no(new Error('not drawn'));
      im.src = src;
    });
    try {
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      cv.getContext('2d').drawImage(im, 0, 0, W, H);
      const u = await asFile(cv);
      if (u) {
        URL.revokeObjectURL(src);
        return u;
      }
    } catch (e) { /* a browser that doesn't hand the pixels back: the drawing itself will do */ }
    return src;
  }

  /* ------------------------------------------ signs in the corner of a token */
  const mark = (k) => {
    const d = need('pictures');
    return d && d.mk && has(d.mk, k) ? url('pic:k-' + k) : null;
  };
  const markName = (k) => label('pic:k-' + k);
  // the ones people put on tokens themselves
  const marks = () => {
    const d = need('pictures', true);
    return d && d.mk ? Object.keys(d.mk).filter((k) => d.mk[k][2]) : [];
  };

  /* --------------------------------------- the picture a name gets by itself */
  let rules = null;
  const names = new Map();
  // "wolf" also stands for wolves, "harpy" for harpies, "rat" for rats
  const many = (w) => w.replace(/y(?=$|\|)/g, '(?:y|ie)').replace(/f(?=$|\|)/g, '(?:f|ve)');
  function forName(name) {
    const d = need('pictures');
    if (!d) return null;
    const key = String(name || '').toLowerCase().slice(0, 80);
    let id = names.get(key);
    if (id === undefined) {
      if (!rules) rules = d.kw.map(([w, k]) => [new RegExp('(?:^|[^a-z])(?:' + many(w) + ')(?:e?s)?(?![a-z])'), 'pic:' + k]);
      const hit = key && rules.find((r) => r[0].test(key));
      id = hit ? hit[1] : null;
      if (names.size > 3000) names.clear();
      names.set(key, id);
    }
    return id;
  }
  // a class has its own, or the one its name brings up (homebrew)
  const CLS = { rogue: 'thief', sorcerer: 'fire' };
  const forClass = (k, name) => {
    const d = need('pictures');
    return d && has(d.ic, CLS[k] || k) ? 'pic:' + (CLS[k] || k) : forName(name);
  };
  const on = () => (S.game.opts || {}).pics !== 0;
  // Only the name everyone sees counts: a lich the DM calls "Old man" keeps its letters.
  const auto = (name) => (on() ? forName(name) : null);

  /* ------------------------------------------------- the shelves in a picker */
  // st = { q, tab: 'ic' | 'art', g: {ic, art}, c: color }; the sheet calls shelf() to draw and shelfAct() on a tap
  const shelfState = (tab, group) => ({ q: '', tab: tab || 'ic', g: { ic: tab === 'ic' && group ? group : 'people', art: tab === 'art' && group ? group : 'nature' }, c: '' });
  function groupFor(type) {
    const d = got.pictures;
    const t = String(type || '').toLowerCase();
    const k = d && Object.keys(d.ty).find((x) => t.includes(x));
    return k ? d.ty[k] : 'monsters';
  }
  function find(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    const best = forName(q);
    if (best) out.push(best);
    [['ic', got.pictures], ['art', got.scenery]].forEach(([k, d]) => d && Object.keys(d[k]).forEach((key) => {
      const id = (k === 'art' ? 'pic:m-' : 'pic:') + key;
      const text = (d[k][key][0] + ' ' + key + ' ' + d.g[d[k][key][1]]).toLowerCase();
      if (id !== best && words.every((w) => text.includes(w))) out.push(id);
    }));
    return out.slice(0, 80);
  }
  function shelf(st) {
    const { html, raw } = UI.kit;
    const q = st.q.trim();
    const wait = (name) => !need(name, true);
    const files = q ? ['pictures', 'scenery'] : [st.tab === 'art' ? 'scenery' : 'pictures'];
    const missing = files.filter(wait);
    if (missing.some((f) => asked[f] === 'fail')) return html`<p class="hint">The pictures couldn’t be loaded. Check the connection and try again.</p><div class="btn-row"><button type="button" class="btn btn-sm" data-act="pk-again">Try again</button></div>`;
    if (missing.length === files.length) return html`<p class="hint">Loading the pictures…</p>`;
    const d = got[files[0]];
    const list = q ? find(q) : Object.keys(st.tab === 'art' ? d.art : d.ic).filter((k) => (st.tab === 'art' ? d.art : d.ic)[k][1] === st.g[st.tab]).map((k) => (st.tab === 'art' ? 'pic:m-' : 'pic:') + k);
    const tint = (id) => (st.c && !/^pic:m-/.test(id) ? id.replace(/\..*$/, '') + '.' + st.c : id);
    return html`${q ? '' : html`<div class="chips" role="group" aria-label="Kind of picture">${Object.entries(d.g).map(([k, l]) => html`<button type="button" class="chip" data-act="pk-g" data-v="${k}" aria-pressed="${st.g[st.tab] === k}">${l}</button>`)}</div>`}
      ${list.some((id) => !/^pic:m-/.test(id)) ? html`<div class="swatches pk-col" role="group" aria-label="Color"><button type="button" class="chip" data-act="pk-c" data-v="" aria-pressed="${!st.c}">As drawn</button>${COLORS.map((c) => html`<button type="button" class="swatch" style="--c:#${c}" data-act="pk-c" data-v="${c}" aria-pressed="${st.c === c}" aria-label="Color #${c}"></button>`)}</div>` : ''}
      ${list.length ? html`<div class="pic-grid pk-grid">${list.map((x) => tint(x)).map((id) => html`<button type="button" class="pic rm" data-act="pk" data-v="${id}" title="${label(id)}">${raw(svg(id) || '')}<span>${label(id)}</span></button>`)}</div>` : html`<p class="hint">Nothing by that name.</p>`}`;
  }
  // gives the id that was chosen, true if the tap was for the shelves, false if not
  function shelfAct(a, b, st, draw) {
    const v = b.dataset.v;
    if (a === 'pk') return is(v) ? v : true;
    if (a === 'pk-g') st.g[st.tab] = v;
    else if (a === 'pk-c') st.c = COLORS.includes(v) ? v : '';
    else if (a === 'pk-again') Object.keys(asked).forEach((k) => asked[k] === 'fail' && (asked[k] = null));
    else return false;
    draw();
    return true;
  }
  const ref = (id) => {
    const [w, h] = size(id);
    return { mapId: id, chunks: 0, w: Math.round(w * 100), h: Math.round(h * 100) };
  };

  return { is, url, ours, svg, size, label, tint, mark, markName, marks, shape, forClass, shelfOf, forName, auto, on, need, shelfState, shelf, shelfAct, groupFor, ref, COLORS, credit: () => (got.pictures || {}).credit || '' };
})();
