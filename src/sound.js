/* ===================================================================
   sound.js — short table sounds and background ambience made on the
   spot (no sound files), the shared music player, and 3D dice drawn on
   a canvas over the map.
   =================================================================== */
const Sound = (() => {
  'use strict';
  const S = Store.S;
  const LS = Store.LS;
  const set = Object.assign({ on: 1, vol: 0.5, music: 0.6, dice3d: 1 }, LS.get('tt.sound', {}));
  const save = (p) => {
    Object.assign(set, p);
    LS.set('tt.sound', set);
    applyVolume();
  };
  let ac = null;
  let out = null;
  let touched = false;
  // browsers only let a page make sound after the person has touched it
  function ctx() {
    if (!touched) return null;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ac = new AC();
        out = ac.createGain();
        out.connect(ac.destination);
        out.gain.value = set.vol;
      } catch (e) {
        return null;
      }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => {
    if (touched) return;
    touched = true;
    setTimeout(sync, 60);
  }, true));
  function applyVolume() {
    if (out) out.gain.value = set.vol;
    live.forEach((x) => x.level && x.level());
  }

  /* ---------------------------------------------------- short sounds */
  function tone(t0, f, len, vol, type, f2) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + len);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + len + 0.03);
  }
  let noiseBuf = null;
  function noise() {
    if (noiseBuf) return noiseBuf;
    const n = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function hiss(t0, len, vol, freq, q, f2) {
    const s = ac.createBufferSource();
    s.buffer = noise();
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, t0);
    if (f2) f.frequency.exponentialRampToValueAtTime(f2, t0 + len);
    f.Q.value = q || 1;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    s.connect(f).connect(g).connect(out);
    s.start(t0, Math.random());
    s.stop(t0 + len + 0.02);
  }
  const BLIPS = {
    dice: (t) => [0, 0.07, 0.13, 0.22, 0.34, 0.5].forEach((d, i) => hiss(t + d + Math.random() * 0.03, 0.05, 0.5 - i * 0.07, 1800 + Math.random() * 1600, 4)),
    msg: (t) => tone(t, 660, 0.12, 0.12),
    whisper: (t) => { tone(t, 520, 0.1, 0.1); tone(t + 0.09, 780, 0.14, 0.1); },
    turn: (t) => { tone(t, 587, 0.5, 0.2, 'triangle'); tone(t + 0.14, 880, 0.8, 0.2, 'triangle'); },
    door: (t) => { tone(t, 190, 0.3, 0.12, 'sawtooth', 110); hiss(t + 0.22, 0.16, 0.6, 220, 1); },
    boom: (t) => { tone(t, 120, 0.7, 0.5, 'sine', 32); hiss(t, 0.6, 0.6, 500, 0.6, 90); },
    magic: (t) => [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.06, f, 0.4, 0.09, 'triangle')),
    card: (t) => hiss(t, 0.12, 0.35, 3200, 1.2, 1200),
    coin: (t) => { tone(t, 1900, 0.12, 0.1, 'square'); tone(t + 0.07, 2500, 0.22, 0.08, 'square'); },
    hand: (t) => { tone(t, 440, 0.16, 0.16); tone(t + 0.13, 554, 0.16, 0.16); tone(t + 0.26, 659, 0.3, 0.16); },
  };
  function blip(name) {
    if (!set.on || !BLIPS[name] || !ctx()) return;
    try {
      BLIPS[name](ac.currentTime + 0.01);
    } catch (e) { /* no sound is fine */ }
  }

  /* ------------------------------------------------------- ambience */
  // endless background sounds built from filtered noise and slow tones
  const AMB = { rain: 'Rain', storm: 'Storm', wind: 'Wind', sea: 'Sea', stream: 'Stream', fire: 'Campfire', cave: 'Dripping cave', dread: 'Dread', wonder: 'Wonder', crickets: 'Night insects' };
  function ambience(kind) {
    const g = ac.createGain();
    g.gain.value = 0;
    g.connect(ac.destination);
    const nodes = [];
    const timers = [];
    const loop = (type, f, q, vol, lfo, depth) => {
      const s = ac.createBufferSource();
      s.buffer = noise();
      s.loop = true;
      const b = ac.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      const v = ac.createGain();
      v.gain.value = vol;
      s.connect(b).connect(v).connect(g);
      s.start(0, Math.random());
      nodes.push(s);
      if (lfo) {
        const o = ac.createOscillator();
        o.frequency.value = lfo;
        const og = ac.createGain();
        og.gain.value = depth;
        o.connect(og).connect(type === 'bandpass' ? b.frequency : v.gain);
        o.start();
        nodes.push(o);
      }
    };
    const pad = (fs, vol, type) => fs.forEach((f, i) => {
      const o = ac.createOscillator();
      o.type = type || 'sine';
      o.frequency.value = f;
      const v = ac.createGain();
      v.gain.value = vol;
      const l = ac.createOscillator();
      l.frequency.value = 0.05 + i * 0.023;
      const lg = ac.createGain();
      lg.gain.value = vol * 0.8;
      l.connect(lg).connect(v.gain);
      o.connect(v).connect(g);
      o.start();
      l.start();
      nodes.push(o, l);
    });
    // now and then: a drop, a crackle, thunder
    const often = (min, max, fn) => {
      const next = () => timers.push(setTimeout(() => {
        const old = out;
        out = g; // through this ambience's own volume
        try {
          fn(ac.currentTime + 0.01);
        } catch (e) { /* skip one */ }
        out = old;
        next();
      }, min + Math.random() * (max - min)));
      next();
    };
    if (kind === 'rain' || kind === 'storm') {
      loop('highpass', 1200, 0.3, 0.16);
      loop('lowpass', 500, 0.3, 0.14);
    }
    if (kind === 'storm') {
      loop('bandpass', 420, 1.5, 0.3, 0.11, 200);
      often(7000, 22000, (t) => { hiss(t, 2.6, 1.2, 130, 0.5, 45); tone(t, 60, 2.2, 0.5, 'sine', 28); });
    }
    if (kind === 'wind') {
      loop('bandpass', 420, 2.2, 0.45, 0.09, 230);
      loop('bandpass', 900, 4, 0.12, 0.17, 420);
    }
    if (kind === 'sea') loop('lowpass', 650, 0.4, 0.28, 0.11, 0.22);
    if (kind === 'stream') {
      loop('bandpass', 1100, 0.8, 0.2, 0.7, 260);
      loop('highpass', 3000, 0.4, 0.05);
    }
    if (kind === 'fire') {
      loop('lowpass', 260, 0.5, 0.32, 0.3, 0.1);
      often(60, 420, (t) => hiss(t, 0.03 + Math.random() * 0.04, 0.3 + Math.random() * 0.6, 1500 + Math.random() * 3000, 3));
    }
    if (kind === 'cave') {
      loop('lowpass', 180, 0.6, 0.3, 0.07, 0.12);
      often(700, 3600, (t) => { const f = 900 + Math.random() * 900; tone(t, f, 0.16, 0.24, 'sine', f * 1.7); tone(t + 0.21, f, 0.12, 0.08, 'sine', f * 1.6); });
    }
    if (kind === 'dread') {
      pad([55, 58.27, 82.41, 87.31], 0.12, 'sawtooth');
      loop('lowpass', 120, 0.6, 0.35, 0.05, 0.15);
    }
    if (kind === 'wonder') pad([220, 277.18, 329.63, 415.3, 554.37], 0.055, 'triangle');
    if (kind === 'crickets') {
      loop('lowpass', 300, 0.3, 0.08);
      often(300, 1300, (t) => [0, 0.05, 0.1, 0.15].forEach((d) => tone(t + d, 4200 + Math.random() * 120, 0.035, 0.1, 'sine')));
    }
    return {
      gain: g,
      stop() {
        timers.forEach(clearTimeout);
        timers.length = 0;
        g.gain.setTargetAtTime(0, ac.currentTime, 0.3);
        setTimeout(() => nodes.forEach((n) => {
          try { n.stop(); } catch (e) { /* stopped already */ }
        }), 1500);
        setTimeout(() => g.disconnect(), 1800);
      },
    };
  }

  /* -------------------------------------------------- shared music */
  // music/<id>: { name, url | ref | syn, vol, loop, list, play: { on, at, pos } }. The DM starts and stops; every
  // device plays along at its own volume.
  const live = new Map();
  let nagged = false;
  function sync() {
    const want = new Map();
    S.music.forEach((m) => m.play && m.play.on && want.set(m.id, m));
    live.forEach((x, id) => {
      const m = want.get(id);
      if (!m || x.key !== keyOf(m)) {
        x.stop();
        live.delete(id);
      } else {
        x.m = m;
        x.level();
      }
    });
    want.forEach((m, id) => !live.has(id) && start(id, m));
  }
  const keyOf = (m) => [m.url || '', (m.ref || {}).mapId || '', m.syn || '', m.play && m.play.at].join('|');
  const levelOf = (m) => Math.max(0, Math.min(1, (m.vol == null ? 0.7 : Number(m.vol) || 0) * set.music));
  function start(id, m) {
    const x = { key: keyOf(m), m };
    if (m.syn) {
      if (!AMB[m.syn] || !ctx()) return nag();
      x.amb = ambience(m.syn);
      x.level = () => x.amb.gain.gain.setTargetAtTime(levelOf(x.m), ac.currentTime, 0.4);
      x.stop = () => x.amb.stop();
      x.level();
      live.set(id, x);
      return;
    }
    const url = m.url ? (/^https:\/\//.test(m.url) ? m.url : null) : null;
    const file = !url && m.ref && m.ref.mapId ? S.maps.get(m.ref.mapId) : null;
    if (!url && m.ref && !file) Store.fetchMap(m.ref); // plays once its pieces have arrived
    const src = url || (file && file.status === 'ready' && file.url);
    if (!src) return;
    const a = new Audio();
    a.preload = 'auto';
    a.src = src;
    a.loop = !!m.loop;
    x.el = a;
    x.level = () => {
      a.volume = levelOf(x.m);
      a.loop = !!x.m.loop;
    };
    x.stop = () => {
      a.pause();
      a.removeAttribute('src');
    };
    x.level();
    live.set(id, x);
    const seek = () => {
      const p = (m.play.pos || 0) + Math.max(0, (Date.now() - (Number(m.play.at) || Date.now())) / 1000);
      if (a.duration && isFinite(a.duration)) {
        if (p < a.duration) a.currentTime = p > 2 ? p : 0;
        else if (m.loop) a.currentTime = p % a.duration;
      }
    };
    a.addEventListener('loadedmetadata', seek, { once: true });
    a.addEventListener('ended', () => Store.emit('trackend', id));
    a.addEventListener('error', () => S.dm && x.el && live.get(id) === x && !x.warned && ((x.warned = 1), UI.toast(`“${m.name || 'That track'}” couldn’t be played. The address has to be a sound file this site may load.`, 'warn')));
    const p = a.play();
    if (p && p.catch) p.catch((e) => {
      if (e && e.name === 'NotAllowedError') {
        live.delete(id);
        nag();
      }
    });
  }
  function nag() {
    if (nagged || touched) return;
    nagged = true;
    UI.toast('Music is playing at the table. Tap anywhere to hear it.');
  }
  Store.on('music', sync);
  Store.on('maps', () => S.music.size && sync());
  const posOf = (id) => {
    const x = live.get(id);
    return x && x.el ? { t: x.el.currentTime || 0, d: isFinite(x.el.duration) ? x.el.duration : 0 } : null;
  };

  return { blip, set, save, sync, AMB, posOf, levelOf };
})();
window.Sound = Sound;

/* ------------------------------------------------------------ 3D dice */
// The result is decided first (by the same roller as always); the dice then tumble and come to rest showing it.
const Dice3D = (() => {
  'use strict';
  const SHAPES = {};
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const app = (A, v) => A.map((r) => dot(r, v));
  function turn(ax, th) {
    const [x, y, z] = unit(ax);
    const c = Math.cos(th);
    const s = Math.sin(th);
    const t = 1 - c;
    return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  }
  // the flat faces of a convex solid, found from its corners
  function solid(pts) {
    const max = Math.max(...pts.map((p) => Math.hypot(...p)));
    const v = pts.map((p) => p.map((x) => x / max));
    const faces = [];
    const seen = new Set();
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) for (let k = j + 1; k < v.length; k++) {
      let n = crs(sub(v[j], v[i]), sub(v[k], v[i]));
      if (Math.hypot(...n) < 1e-6) continue;
      n = unit(n);
      let d = dot(n, v[i]);
      if (d < 0) {
        n = n.map((x) => -x);
        d = -d;
      }
      if (v.some((p) => dot(n, p) > d + 1e-4)) continue;
      const on = v.map((p, q) => (Math.abs(dot(n, p) - d) < 1e-4 ? q : -1)).filter((q) => q >= 0);
      const key = on.join();
      if (seen.has(key)) continue;
      seen.add(key);
      const c = on.reduce((a, q) => [a[0] + v[q][0], a[1] + v[q][1], a[2] + v[q][2]], [0, 0, 0]).map((x) => x / on.length);
      // up on the face: towards its farthest corner
      const far = on.slice().sort((a, b) => Math.hypot(...sub(v[b], c)) - Math.hypot(...sub(v[a], c)))[0];
      const up = unit(sub(v[far], c));
      const right = crs(up, n);
      const ang = (q) => Math.atan2(dot(sub(v[q], c), up), dot(sub(v[q], c), right));
      faces.push({ i: on.sort((a, b) => ang(a) - ang(b)), n, c, up, r: Math.min(...on.map((q, z) => {
        const a = v[q];
        const b = v[on[(z + 1) % on.length]];
        return Math.hypot(...crs(sub(c, a), unit(sub(b, a))));
      })) });
    }
    return { v, faces };
  }
  function shape(s) {
    const k = s === 4 ? 4 : s === 'F' || s <= 6 ? 6 : s === 8 || s === 7 ? 8 : s === 10 || s === 9 || s === 100 ? 10 : s === 12 || s === 11 ? 12 : 20;
    if (SHAPES[k]) return SHAPES[k];
    const g = (1 + Math.sqrt(5)) / 2;
    let p = [];
    const pm = [-1, 1];
    if (k === 4) p = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    if (k === 6) pm.forEach((a) => pm.forEach((b) => pm.forEach((c) => p.push([a, b, c]))));
    if (k === 8) p = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    if (k === 10) {
      const c = Math.cos(Math.PI / 5);
      const H = 1.05;
      const h = (H * (1 - c)) / (1 + c);
      p = [[0, 0, H], [0, 0, -H]];
      for (let i = 0; i < 10; i++) p.push([Math.cos((i * Math.PI) / 5), Math.sin((i * Math.PI) / 5), i % 2 ? h : -h]);
    }
    if (k === 12) {
      pm.forEach((a) => pm.forEach((b) => {
        pm.forEach((c) => p.push([a, b, c]));
        p.push([0, a / g, b * g], [a / g, b * g, 0], [a * g, 0, b / g]);
      }));
    }
    if (k === 20) pm.forEach((a) => pm.forEach((b) => p.push([0, a, b * g], [a, b * g, 0], [a * g, 0, b])));
    return (SHAPES[k] = solid(p));
  }
  let cv = null;
  let cx = null;
  let raf = 0;
  let dice = [];
  const label = (s, v, tens) => (s === 'F' ? (v > 0 ? '+' : v < 0 ? '−' : ' ') : tens ? String(v).padStart(2, '0') : String(v) + (s !== 6 && (v === 6 || v === 9) ? '.' : ''));
  const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function make(s, v, opt) {
    const sh = shape(s);
    const face = Math.floor(Math.random() * sh.faces.length);
    const f = sh.faces[face];
    // rest: that face towards the eye, its number upright
    const right = crs(f.up, f.n);
    const lean = (Math.random() - 0.5) * 0.5;
    const rest = mul(turn([0, 0, 1], lean), [right, f.up, f.n]);
    const max = s === 'F' ? 1 : s;
    const lo = s === 'F' ? -1 : 1;
    const nums = sh.faces.map((_, i) => (i === face ? v : opt.tens ? 10 * Math.floor(Math.random() * 10) : opt.ones ? Math.floor(Math.random() * 10) : lo + Math.floor(Math.random() * (max - lo + 1))));
    return Object.assign({ sh, s, v, face, rest, nums, ax: unit([Math.random() - 0.5, Math.random() - 0.5, 0.3 + Math.random()]), spin: (6 + Math.random() * 6) * (Math.random() < 0.5 ? -1 : 1), delay: Math.random() * 160 }, opt);
  }
  // show an entry's dice; returns how long until they rest (0: nothing to show)
  function show(e) {
    if (!Sound.set.dice3d || still() || document.hidden) return 0;
    const list = [];
    UI.kit.listOf(e.rolls).forEach((r) => UI.kit.listOf(r && r.p).forEach((p) => {
      if (!p || !Array.isArray(p.r) || (p.d !== 'F' && !(p.d >= 2 && p.d <= 100))) return;
      p.r.forEach((v, i) => {
        if (typeof v !== 'number') return;
        const o = { gone: Array.isArray(p.x) && p.x.includes(i), color: e.col };
        if (p.d === 100) {
          list.push(make(10, Math.floor((v % 100) / 10) * 10, Object.assign({ tens: 1 }, o)), make(10, v % 10, Object.assign({ ones: 1 }, o)));
        } else list.push(make(p.d, v, o));
      });
    }));
    if (!list.length || list.length > 24) return 0;
    const board = document.getElementById('board');
    if (!board || !board.clientWidth) return 0;
    if (!cv) {
      cv = document.createElement('canvas');
      cv.className = 'dice3d';
      cv.setAttribute('aria-hidden', 'true');
      cx = cv.getContext('2d');
      board.appendChild(cv);
    }
    if (!cx) return 0;
    const W = board.clientWidth;
    const H = board.clientHeight;
    const k = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) {
      cv.width = Math.round(W * k);
      cv.height = Math.round(H * k);
    }
    const R = Math.max(20, Math.min(40, Math.min(W, H) / (list.length > 10 ? 18 : 12)));
    const per = Math.max(1, Math.min(list.length, Math.floor((W * 0.8) / (R * 2.6)), Math.ceil(Math.sqrt(list.length * 2))));
    const t0 = performance.now();
    const rows = Math.ceil(list.length / per);
    const side = Math.random() < 0.5 ? -1 : 1;
    list.forEach((d, i) => {
      const inRow = Math.min(per, list.length - Math.floor(i / per) * per);
      d.x = W / 2 + ((i % per) - (inRow - 1) / 2) * R * 2.6 + (Math.random() - 0.5) * R * 0.4;
      d.y = H * 0.5 + (Math.floor(i / per) - (rows - 1) / 2) * R * 2.5 + (Math.random() - 0.5) * R * 0.4;
      d.x0 = side < 0 ? -R * 2 : W + R * 2;
      d.y0 = H * (0.55 + Math.random() * 0.4);
      d.R = R;
      d.t0 = t0 + d.delay;
    });
    dice = dice.filter((d) => performance.now() - d.t0 < 1200).concat(list).slice(-60);
    Sound.blip('dice');
    if (!raf) raf = requestAnimationFrame(frame);
    return 950;
  }
  const ROLL = 900;
  const STAY = 1500;
  const FADE = 400;
  function hex(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(UI.kit.safeColor(c) || '#d9a647') || [0, 'd9a647'];
    return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  }
  function frame(now) {
    const k = cv.width / Math.max(1, cv.clientWidth);
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, cv.width, cv.height);
    dice = dice.filter((d) => now - d.t0 < ROLL + STAY + FADE);
    dice.forEach((d) => {
      const t = Math.max(0, now - d.t0);
      const p = Math.min(1, t / ROLL);
      const e = 1 - Math.pow(1 - p, 3);
      const x = d.x0 + (d.x - d.x0) * e;
      const hop = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * d.R * 2.2;
      const y = d.y0 + (d.y - d.y0) * e;
      const m = p < 1 ? mul(d.rest, turn(d.ax, d.spin * (1 - e) * 1.6)) : d.rest;
      const fade = t > ROLL + STAY ? 1 - (t - ROLL - STAY) / FADE : 1;
      const a = Math.max(0, fade) * (d.gone && p === 1 ? 0.35 : 1);
      const [r, g, b] = hex(d.color);
      const lum = (r * 299 + g * 587 + b * 114) / 1000;
      cx.globalAlpha = a * 0.35;
      cx.setTransform(k, 0, 0, k, 0, 0);
      cx.fillStyle = '#000';
      cx.beginPath();
      cx.ellipse(x + 3 + hop * 0.3, y + d.R * 0.35 + 4, d.R * 0.95, d.R * 0.75, 0, 0, 7);
      cx.fill();
      cx.globalAlpha = a;
      const pts = d.sh.v.map((v) => app(m, v));
      const X = (v) => [x + v[0] * d.R, y - hop - v[1] * d.R];
      d.sh.faces.forEach((f, i) => {
        const n = app(m, f.n);
        if (n[2] <= 0.02) return;
        const shade = 0.45 + 0.55 * Math.max(0, dot(n, [-0.35, 0.5, 0.79]));
        cx.setTransform(k, 0, 0, k, 0, 0);
        cx.fillStyle = `rgb(${Math.round(r * shade)},${Math.round(g * shade)},${Math.round(b * shade)})`;
        cx.strokeStyle = 'rgba(0,0,0,.35)';
        cx.lineWidth = 1;
        cx.beginPath();
        f.i.forEach((q, z) => {
          const [px, py] = X(pts[q]);
          if (z) cx.lineTo(px, py);
          else cx.moveTo(px, py);
        });
        cx.closePath();
        cx.fill();
        cx.stroke();
        if (n[2] < 0.25) return;
        const c = X(app(m, f.c));
        const up = app(m, f.up);
        const rt = app(m, crs(f.up, f.n));
        cx.setTransform(k * rt[0], -k * rt[1], -k * up[0], k * up[1], k * c[0], k * c[1]);
        cx.fillStyle = lum > 130 ? '#1b1408' : '#fff';
        cx.font = `700 ${Math.max(7, f.r * d.R * (d.tens ? 0.95 : 1.15))}px system-ui, sans-serif`;
        cx.textAlign = 'center';
        cx.textBaseline = 'middle';
        cx.fillText(label(d.s, d.nums[i], d.tens), 0, 1);
      });
    });
    cx.globalAlpha = 1;
    if (dice.length) raf = requestAnimationFrame(frame);
    else {
      raf = 0;
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.clearRect(0, 0, cv.width, cv.height);
    }
  }
  return { show };
})();
window.Dice3D = Dice3D;
