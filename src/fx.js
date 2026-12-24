/* ===================================================================
   fx.js — magic effects on the map (particles drawn for this app). Like
   pings they travel with a person's presence, so everyone sees them.
   =================================================================== */
const Fx = (() => {
  'use strict';
  const S = Store.S;
  const B = Board.x;
  const KINDS = {
    explode: 'Explosion', burst: 'Burst', nova: 'Nova', burn: 'Flames', glow: 'Glow', shield: 'Shield', bubbling: 'Bubbles', pooling: 'Pool', splatter: 'Splash', sparkle: 'Sparkles', bomb: 'Bomb',
    beam: 'Beam', breath: 'Breath', missile: 'Missile', rocket: 'Rocket',
  };
  const LINES = ['beam', 'breath', 'missile', 'rocket'];
  const COLORS = {
    fire: ['#ff7a2a', 'Fire', '#ffd34a'], frost: ['#8fd9ff', 'Frost', '#ffffff'], acid: ['#a6e22e', 'Acid', '#e6ff8a'], poison: ['#4fbf5a', 'Poison', '#b6f5a0'], lightning: ['#7fb2ff', 'Lightning', '#ffffff'], holy: ['#ffe68a', 'Holy', '#ffffff'], death: ['#5a4a78', 'Death', '#9fe0a8'],
    magic: ['#b36bff', 'Magic', '#ff9cf5'], charm: ['#ff7ac0', 'Charm', '#ffd0ea'], blood: ['#b3202a', 'Blood', '#ff5a5a'], water: ['#3f9be0', 'Water', '#bfe8ff'], smoke: ['#8c8f94', 'Smoke', '#d6d9dc'], slime: ['#6fae3a', 'Slime', '#d0f07a'],
  };
  let cv = null;
  let cx = null;
  let parts = [];
  let raf = 0;
  let last = 0;
  const seen = new Map();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function canvas() {
    if (cv) return;
    cv = document.createElement('canvas');
    cv.className = 'fx-canvas';
    B.root.insertBefore(cv, B.root.querySelector('.initstrip'));
    cx = cv.getContext('2d');
  }
  function size() {
    const r = B.root.getBoundingClientRect();
    const d = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) {
      cv.width = Math.round(r.width * d);
      cv.height = Math.round(r.height * d);
    }
    return d;
  }
  // distances in grid squares (g), times in seconds
  function play(f) {
    if (!f || !KINDS[f.k] || typeof f.x !== 'number' || typeof f.y !== 'number') return;
    canvas();
    const C = COLORS[f.c] || COLORS.magic;
    const g = B.grid.size * Core.clamp(Number(f.s) || 1, 0.3, 5);
    const calm = still();
    const add = (o) => parts.length < 900 && parts.push(Object.assign({ t: 0, x: f.x, y: f.y, vx: 0, vy: 0, r: g * 0.1, life: 1, c: Math.random() < 0.5 ? C[0] : C[2], delay: 0, drag: 0 }, o));
    const spray = (n, sp, life, r, at) => {
      for (let i = 0; i < (calm ? 0 : n); i++) {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(0.2, 1) * sp * g;
        add(Object.assign({ vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(0.5, 1) * life, r: rnd(0.4, 1) * r * g, drag: 2.2 }, at || {}));
      }
    };
    const ring = (R, life, at) => add(Object.assign({ ring: R * g, life, w: g * 0.12, c: C[0] }, at || {}));
    const x2 = typeof f.x2 === 'number' ? f.x2 : f.x;
    const y2 = typeof f.y2 === 'number' ? f.y2 : f.y;
    const a = Math.atan2(y2 - f.y, x2 - f.x);
    const L = Math.hypot(x2 - f.x, y2 - f.y);
    const boom = (at) => {
      ring(2.2, 0.7, at);
      add(Object.assign({ flash: 1.4 * g, life: 0.35, c: C[2] }, at || {}));
      spray(70, 4, 1, 0.16, at);
    };
    switch (f.k) {
      case 'explode':
        boom();
        break;
      case 'bomb':
        add({ r: g * 0.22, life: 0.7, c: '#22252a', solid: 1 });
        boom({ delay: 0.7 });
        break;
      case 'burst':
        ring(1.3, 0.5);
        spray(36, 3, 0.7, 0.1);
        break;
      case 'nova':
        [0, 0.15, 0.3].forEach((d) => ring(3, 0.9, { delay: d }));
        spray(50, 5, 0.9, 0.08);
        break;
      case 'burn':
        for (let i = 0; i < (calm ? 4 : 90); i++) add({ x: f.x + rnd(-0.6, 0.6) * g, y: f.y + rnd(-0.3, 0.6) * g, vy: -rnd(0.6, 1.8) * g, vx: rnd(-0.2, 0.2) * g, life: rnd(0.5, 1), delay: rnd(0, 2), r: rnd(0.08, 0.22) * g });
        break;
      case 'glow':
        add({ glow: 1.8 * g, life: 2.6, c: C[0] });
        break;
      case 'shield':
        add({ glow: 1.1 * g, life: 1.8, c: C[0] });
        add({ ring: 0.95 * g, still: 1, life: 1.8, w: g * 0.1, c: C[2] });
        break;
      case 'bubbling':
        for (let i = 0; i < (calm ? 4 : 50); i++) add({ x: f.x + rnd(-0.8, 0.8) * g, y: f.y + rnd(-0.5, 0.8) * g, vy: -rnd(0.3, 0.9) * g, life: rnd(0.6, 1.3), delay: rnd(0, 2), r: rnd(0.05, 0.16) * g, hollow: 1 });
        break;
      case 'pooling':
        add({ glow: 1.5 * g, grow: 1, life: 3.2, c: C[0], flat: 1 });
        break;
      case 'splatter':
        for (let i = 0; i < 26; i++) {
          const q = rnd(0, Math.PI * 2);
          const d = rnd(0.1, 1.3) * g;
          add({ x: f.x + Math.cos(q) * d, y: f.y + Math.sin(q) * d, r: rnd(0.04, 0.2) * g, life: 2.6, delay: d / g / 12, solid: 1, c: C[0] });
        }
        break;
      case 'sparkle':
        for (let i = 0; i < (calm ? 5 : 44); i++) add({ x: f.x + rnd(-1, 1) * g, y: f.y + rnd(-1, 1) * g, star: 1, r: rnd(0.08, 0.2) * g, life: rnd(0.4, 0.9), delay: rnd(0, 1.4) });
        break;
      case 'beam':
        add({ beam: [x2, y2], life: 0.8, w: g * 0.28, c: C[0] });
        add({ beam: [x2, y2], life: 0.8, w: g * 0.1, c: C[2] });
        spray(24, 2, 0.6, 0.08, { x: x2, y: y2 });
        break;
      case 'breath':
        for (let i = 0; i < (calm ? 0 : 160); i++) {
          const q = a + rnd(-0.32, 0.32);
          const v = rnd(0.7, 1.1) * Math.max(L, g);
          add({ vx: Math.cos(q) * v, vy: Math.sin(q) * v, life: rnd(0.6, 1), delay: rnd(0, 0.9), r: rnd(0.1, 0.32) * g });
        }
        if (calm) add({ beam: [x2, y2], life: 0.8, w: g * 0.5, c: C[0] });
        break;
      case 'missile':
      case 'rocket': {
        const time = Core.clamp(L / (g * (f.k === 'rocket' ? 7 : 11)), 0.2, 1.4);
        add({ vx: (x2 - f.x) / time, vy: (y2 - f.y) / time, life: time, r: g * (f.k === 'rocket' ? 0.24 : 0.16), c: C[2], solid: 1 });
        for (let i = 0; i < (calm ? 0 : 50); i++) {
          const q = i / 50;
          add({ x: f.x + (x2 - f.x) * q, y: f.y + (y2 - f.y) * q, vx: rnd(-0.3, 0.3) * g, vy: rnd(-0.3, 0.3) * g, delay: q * time, life: 0.45, r: g * 0.1 });
        }
        if (f.k === 'rocket') boom({ x: x2, y: y2, delay: time });
        else {
          ring(0.9, 0.4, { x: x2, y: y2, delay: time });
          spray(22, 2.4, 0.5, 0.08, { x: x2, y: y2, delay: time });
        }
      }
    }
    if (window.Sound) window.Sound.blip(['explode', 'bomb', 'rocket'].includes(f.k) ? 'boom' : 'magic');
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function drawPart(p, k) {
    const fade = 1 - k;
    cx.globalAlpha = fade;
    cx.globalCompositeOperation = p.solid || p.flat ? 'source-over' : 'lighter';
    cx.fillStyle = cx.strokeStyle = p.c;
    cx.beginPath();
    if (p.ring) {
      cx.lineWidth = p.w * (p.still ? 1 : fade + 0.2);
      cx.arc(p.x, p.y, Math.max(0, p.still ? p.ring * (0.95 + 0.05 * Math.sin(p.t * 12)) : p.ring * (1 - (1 - k) ** 3)), 0, 7);
      cx.stroke();
    } else if (p.beam) {
      cx.lineCap = 'round';
      cx.lineWidth = p.w * (0.6 + 0.4 * Math.sin(p.t * 40) ** 2) * fade;
      cx.moveTo(p.x, p.y);
      cx.lineTo(p.beam[0], p.beam[1]);
      cx.stroke();
    } else if (p.glow || p.flash) {
      const R = Math.max(1, (p.glow || p.flash) * (p.grow ? Math.min(1, k * 3) : 1));
      const gr = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
      gr.addColorStop(0, p.c);
      gr.addColorStop(p.flat ? 0.85 : 0.2, p.c);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      cx.globalAlpha = p.flash ? fade : Math.min(1, k * 6) * Math.min(1, fade * 3) * 0.6;
      cx.fillStyle = gr;
      cx.arc(p.x, p.y, Math.max(0, R), 0, 7);
      cx.fill();
    } else if (p.star) {
      const s = p.r * Math.sin(k * Math.PI);
      for (let i = 0; i < 8; i++) {
        const q = (i * Math.PI) / 4;
        const R = i % 2 ? s * 0.3 : s;
        cx[i ? 'lineTo' : 'moveTo'](p.x + Math.cos(q) * R, p.y + Math.sin(q) * R);
      }
      cx.fill();
    } else {
      cx.arc(p.x, p.y, Math.max(0.5, p.r * (p.solid ? 1 : 0.4 + 0.6 * fade)), 0, 7);
      if (p.hollow) {
        cx.lineWidth = p.r * 0.3;
        cx.stroke();
      } else cx.fill();
    }
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const d = size();
    const { z, tx, ty } = B.V;
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, cv.width, cv.height);
    cx.setTransform(z * d, 0, 0, z * d, tx * d, ty * d);
    parts = parts.filter((p) => {
      if (p.delay > 0) {
        p.delay -= dt;
        return true;
      }
      p.t += dt;
      if (p.t >= p.life) return false;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.drag) {
        const f = Math.exp(-p.drag * dt);
        p.vx *= f;
        p.vy *= f;
      }
      drawPart(p, p.t / p.life);
      return true;
    });
    cx.globalAlpha = 1;
    raf = parts.length ? requestAnimationFrame(frame) : 0;
    if (!raf) {
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.clearRect(0, 0, cv.width, cv.height);
    }
  }
  function send(f) {
    const d = Object.assign({ sc: Board.sceneId(), t: Date.now() }, f);
    play(d);
    if (S.room) Store.pushPresence({ fx: d });
  }
  function fromPeers() {
    S.peers.forEach((p) => {
      if (p.sameTab || !p.presence) return;
      const f = p.presence.fx;
      const t = (f && f.t) || 0;
      const was = seen.get(p.peer);
      seen.set(p.peer, t);
      if (was === undefined || !t || t === was) return;
      if (f.sc === Board.sceneId()) play(f);
    });
  }
  return { KINDS, LINES, COLORS, play, send, fromPeers };
})();
