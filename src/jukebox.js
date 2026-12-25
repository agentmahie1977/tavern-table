/* ===================================================================
   jukebox.js — plays the table's music on this device: uploaded files
   and links, the app's own background sounds, and YouTube or SoundCloud
   in a small window. What plays is decided in music.js (the DM's side);
   every device follows along at its own volume.
   =================================================================== */
const Jukebox = (() => {
  'use strict';
  const S = Store.S;
  const LS = Store.LS;
  const set = Sound.set;
  // music/<id>: { name, url | ref | syn, vol, loop, mix, list, o, dur, who, lic, page, play: { on, at, pos } }
  const live = new Map(); // track id → its player here: { m, s, note, time(), level(), follow(m), stop(), wake() }
  const closed = new Set(); // "not for me": what this person closed, until the DM stops it
  const FADE = 600;
  const now = () => performance.now() / 1000;
  const web = /^https?:$/.test(location.protocol);
  const inClaude = () => UI.kit.inClaude();
  // iPhone and iPad: a page can't set how loud something plays, only the buttons on the side can
  const fixedVol = (() => {
    const a = new Audio();
    a.volume = 0.5;
    return a.volume !== 0.5;
  })();
  let hush = 0; // while the DM listens to something before adding it, the table's music goes quiet for them
  const levelOf = (m) => (set.mute ? 0 : Math.max(0, Math.min(1, (m.vol == null ? 0.7 : Number(m.vol) || 0) * set.music)) * (hush ? 0.08 : 1));

  // where everyone is in a track, by the clock they share
  const guess = Tunes.timer();
  const clock = () => Store.now() + guess.skew;
  const spotOf = (m, d) => Tunes.spot(m, d, clock());

  /* --------------------------------------- one window of this browser */
  // Someone with two windows of the same table (the map, and the screen that only watches) must hear the music once.
  // The window looked at last plays; when it's closed, another one takes over.
  let mine = true;
  let asked = false;
  const quietWindow = Store.WATCH || /[?&]panel=/.test(location.search);
  function claim(steal) {
    const name = ['tt.music', location.pathname, location.hash, S.camp].join(' ');
    let got = false;
    try {
      navigator.locks.request(name, steal ? { steal: true } : {}, () => {
        got = true;
        mine = true;
        sync();
        return new Promise(() => {}); // held until the window closes or another one takes it
      }).catch(() => {
        mine = !got; // taken by another window, or this browser won't say: then just play
        sync();
        if (got) claim(false);
      });
    } catch (e) {
      mine = true;
    }
  }
  function firstClaim() {
    asked = true;
    if (!navigator.locks || inClaude()) return;
    mine = false;
    claim(!quietWindow && document.visibilityState === 'visible');
  }

  /* ------------------------------------------------ what should sound */
  const srcKey = (m) => [m.url || '', (m.ref || {}).mapId || '', m.syn || ''].join('|');
  function wanted() {
    const want = new Map();
    if (S.cold) return want; // opened without a connection: what was on back then isn't on now
    let frame = null; // only one small window at a time (YouTube's rule, and there is no room for more): the newest
    S.music.forEach((m, id) => {
      if (!m.play || !m.play.on) return;
      if (!Tunes.framed(m)) want.set(id, m);
      else if (!frame || (Number(m.play.at) || 0) > (Number(frame.play.at) || 0)) frame = m;
    });
    if (frame) want.set(frame.id, frame);
    return want;
  }
  function sync() {
    if (S.skew == null && S.mode === 'remote' && !S.dm) guess.hear(S.music, Date.now()); // claude.ai
    const want = wanted();
    if (want.size && !asked) firstClaim();
    closed.forEach((id) => !want.has(id) && closed.delete(id));
    closed.forEach((id) => want.delete(id));
    // a player who turned the music off doesn't load it either; the DM's page keeps going, it notices when a track ends
    if (!mine || (set.mute && !S.dm)) want.clear();
    live.forEach((x, id) => {
      const m = want.get(id);
      if (!m || x.key !== srcKey(m) || (x.frame && x.dm !== !!S.dm)) { // (a DM's window has buttons, a player's doesn't)
        live.delete(id);
        x.stop();
      } else x.follow(m);
    });
    want.forEach((m, id) => !live.has(id) && start(id, m));
    tidy();
  }
  function start(id, m) {
    const k = Tunes.tuneOf(m).k;
    let x = null;
    if (k === 'syn') x = synPlayer(m);
    else if (k === 'yt' || k === 'sc') x = framePlayer(id, m, k);
    else if (k === 'file') x = filePlayer(id, m);
    if (!x) return;
    x.id = id;
    x.m = m;
    x.key = srcKey(m);
    live.set(id, x);
    x.go();
  }
  const moved = (a, b) => (a.play || {}).at !== (b.play || {}).at || (a.play || {}).pos !== (b.play || {}).pos;
  // how long a track is, once a player knows: the list shows it, and a playlist goes on even if this device can't play it
  function learn(x, d) {
    if (x.told || !S.dm || S.readOnly || !isFinite(d) || d < 1) return;
    x.told = 1;
    if (Math.abs((Number(x.m.dur) || 0) - d) > 2) Store.Act.patch('music', x.id, { dur: Math.round(d) });
  }
  function over(x) {
    if (x.s === 'over') return;
    x.s = 'over';
    ended(x);
  }
  // told a moment later: what follows changes the list of players, which may be being walked through right now
  const ended = (x) => setTimeout(() => live.get(x.id) === x && Store.emit('trackend', x.id));
  function fail(x, why) {
    if (x.s === 'err') return;
    x.s = 'err';
    x.note = why;
    if (S.dm && live.get(x.id) === x) {
      UI.toast(`“${x.m.name || 'That track'}”: ${why}`, 'warn');
      ended(x); // a playlist goes on with the next one
    }
  }

  /* -------------------------------------------------- the first touch */
  // Browsers let a page make sound by itself only after a touch, and iPhones only with players a touch has started:
  // a few are kept ready, and used again.
  const spare = [];
  let primed = false;
  let blocked = false;
  let nagged = 0;
  let nag = null; // the message on the screen
  function silence() {
    const n = 800;
    const b = new Uint8Array(44 + n).fill(128);
    const v = new DataView(b.buffer);
    const put = (o, t) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
    put(0, 'RIFF');
    v.setUint32(4, 36 + n, true);
    put(8, 'WAVEfmt ');
    [[16, 16], [24, 8000], [28, 8000], [40, n]].forEach(([o, x]) => v.setUint32(o, x, true));
    [[20, 1], [22, 1], [32, 1], [34, 8]].forEach(([o, x]) => v.setUint16(o, x, true));
    put(36, 'data');
    return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...b));
  }
  function prime() {
    if (primed) return;
    primed = true;
    const u = silence();
    for (let i = 0; i < 4; i++) {
      const a = new Audio(u);
      const p = a.play();
      if (p && p.then) p.then(() => {
        a.pause();
        spare.push(a);
      }, () => (primed = false));
    }
  }
  const take = () => spare.pop() || new Audio();
  function give(a) {
    a.pause();
    a.removeAttribute('src');
    a.load();
    if (spare.length < 6) spare.push(a);
  }
  function needTap(x) {
    x.s = 'tap';
    blocked = true;
    if (Date.now() - nagged < 60000) return;
    nagged = Date.now();
    nag = UI.toast(x.frame ? 'Music is playing at the table. Tap the video to hear it.' : 'Music is playing at the table. Tap anywhere to hear it.');
  }
  function calm() {
    if (nag) nag.remove();
    nag = null;
  }
  // (of a copy: waking one can put a new player in its place, which would be woken again, and again)
  const wakeAll = (which) => [...live.values()].forEach((x) => which(x) && x.wake && x.wake());
  ['touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, () => {
    prime();
    if (!blocked) return;
    blocked = false;
    calm();
    sync();
    wakeAll((x) => x.s === 'tap');
  }, true));
  // a call, another app or headphones pulled out can stop a phone's music: take it up again when the page is back
  let backAt = -9;
  const away = () => document.visibilityState !== 'visible' || now() - backAt < 2; // news from while it was away can come late
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    backAt = now();
    if (!mine && !quietWindow) claim(true);
    wakeAll(() => true);
  });

  /* -------------------------------------------------- the app's own sounds */
  function synPlayer(m) {
    const ac = Sound.ctx();
    if (!Sound.AMB[m.syn]) return null;
    if (!ac) {
      const x = { s: 'load', go: () => needTap(x), wake: () => live.delete(x.id) && sync(), level() {}, follow() {}, stop() {} };
      return x;
    }
    const amb = Sound.ambience(m.syn);
    const x = {
      s: 'play',
      go: () => x.level(),
      level: () => amb.gain.gain.setTargetAtTime(levelOf(x.m), ac.currentTime, 0.4),
      follow(n) {
        x.m = n;
        x.level();
      },
      stop: () => amb.stop(),
    };
    return x;
  }

  /* ------------------------------------------------- files and links */
  function glide(a, to, ms, done) {
    clearInterval(a._glide);
    a._glide = 0;
    if (fixedVol || ms <= 0) {
      if (!fixedVol) a.volume = to;
      return done && done();
    }
    const from = a.volume;
    const t0 = performance.now();
    a._glide = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      a.volume = from + (to - from) * k;
      if (k < 1) return;
      clearInterval(a._glide);
      a._glide = 0;
      if (done) done();
    }, 40);
  }
  const host = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '');
    } catch (e) {
      return 'that site';
    }
  };
  const again = new Map(); // uploaded files whose pieces didn't come: tried again twice
  function filePlayer(id, m) {
    let src = m.url;
    if (!src) {
      const f = S.maps.get(m.ref.mapId);
      if (!f) Store.fetchMap(m.ref); // plays once its pieces have arrived
      else if (f.status === 'error' && !f.again && (again.get(m.ref.mapId) || 0) < 2) {
        f.again = 1;
        again.set(m.ref.mapId, (again.get(m.ref.mapId) || 0) + 1);
        setTimeout(() => S.music.has(id) && Store.fetchMap(m.ref), 4000);
      }
      if (!f || f.status !== 'ready') return null;
      src = f.url;
    }
    const a = take();
    const ears = new AbortController();
    const on = (ev, fn) => a.addEventListener(ev, fn, { signal: ears.signal });
    const x = { s: 'load', note: '' };
    const effect = m.mix && !m.loop; // a door that slams doesn't fade in
    let faded = false;
    let tries = 0;
    // to the spot where the others are
    const place = (exact) => {
      const d = a.duration;
      if (!d || !isFinite(d)) return;
      // a few sites only send a file from its beginning; asked for the middle, a browser would start it again
      x.fix = a.seekable.length && a.seekable.end(a.seekable.length - 1) < Math.min(1, d) ? 1 : 0;
      const p = spotOf(x.m, d);
      if (p == null) {
        a.pause();
        return over(x);
      }
      if (!x.fix && Math.abs(p - a.currentTime) > (exact ? 0.7 : 2)) a.currentTime = p; // less isn't worth a jump that everyone hears
    };
    x.go = () => {
      const p = a.play();
      if (p && p.catch) p.catch((e) => e && e.name === 'NotAllowedError' && live.get(id) === x && needTap(x));
    };
    x.level = () => {
      const v = levelOf(x.m);
      a.loop = !!x.m.loop;
      a.muted = !v;
      if (faded || effect) glide(a, v, a.paused ? 0 : 150);
    };
    x.follow = (n) => {
      const jump = moved(x.m, n);
      x.m = n;
      x.level();
      if (!jump || x.s === 'err') return;
      x.s = 'load';
      place(true);
      if (x.s !== 'over') x.go();
    };
    x.wake = () => {
      if (!a.paused || x.s === 'over' || x.s === 'err') return;
      place(true);
      if (x.s !== 'over') x.go();
    };
    x.time = () => ({ t: a.currentTime || 0, d: isFinite(a.duration) ? a.duration || 0 : 0 });
    x.stop = () => {
      ears.abort();
      glide(a, 0, a.paused || effect ? 0 : FADE, () => give(a));
    };
    on('loadedmetadata', () => {
      learn(x, a.duration);
      place();
    });
    on('playing', () => {
      x.s = 'play';
      x.note = '';
      if (faded) return;
      faded = true;
      glide(a, levelOf(x.m), effect || !levelOf(x.m) ? 0 : FADE);
    });
    on('waiting', () => x.s === 'play' && (x.s = 'load'));
    // a jump inside what is loaded already doesn't always say "playing" again
    on('timeupdate', () => x.s === 'load' && !a.paused && !a.seeking && a.readyState > 2 && (x.s = 'play'));
    on('ended', () => over(x));
    on('error', () => {
      if (live.get(id) !== x) return;
      if (m.url && tries++ < 1) {
        // a busy site answers the second time
        return setTimeout(() => {
          if (live.get(id) !== x) return;
          a.src = src;
          a.load();
          x.go();
        }, 2500);
      }
      if (m.ref && !m.url && !again.get(m.ref.mapId)) {
        // the copy this page had may be gone (its file was moved): get it from the table again
        again.set(m.ref.mapId, 1);
        S.maps.delete(m.ref.mapId);
        live.delete(id);
        x.stop();
        return sync();
      }
      fail(x, m.url ? `it couldn’t be loaded from ${host(m.url)}.` : 'this device can’t play that kind of file. MP3 works everywhere.');
    });
    a.preload = 'auto';
    a.loop = !!m.loop;
    a.muted = !levelOf(m);
    if (!fixedVol) a.volume = effect ? levelOf(m) : 0;
    a.src = src;
    return x;
  }
  // big files don't stay in a phone's memory for the whole evening (the browser still has their pieces when a server sent them)
  const heard = [];
  function tidy() {
    if (!S.server) return;
    live.forEach((x) => {
      const id = !x.m.url && x.m.ref && x.m.ref.mapId;
      if (!id || heard[heard.length - 1] === id) return;
      if (heard.includes(id)) heard.splice(heard.indexOf(id), 1);
      heard.push(id);
    });
    while (heard.length > 4) {
      const id = heard.shift();
      const f = S.maps.get(id);
      if ([...live.values()].some((x) => x.m.ref && x.m.ref.mapId === id)) continue;
      if (f && f.url) setTimeout(() => URL.revokeObjectURL(f.url), 2000);
      S.maps.delete(id);
    }
  }

  /* ---------------------------------------- YouTube and SoundCloud */
  // Their own players in a frame, spoken to with messages (what their own scripts do; those aren't loaded, so nothing of
  // theirs runs in this page). YouTube asks for a player that is at least 200 by 200, in sight, with nothing over it.
  const YT = 'https://www.youtube.com';
  const SC = 'https://w.soundcloud.com';
  function makeFrame(url, name) {
    const f = document.createElement('iframe');
    f.referrerPolicy = 'strict-origin-when-cross-origin'; // our pages don't tell others where they are; YouTube won't play without it
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.title = name;
    f.src = url;
    return f;
  }
  function talk(f, kind, hear) {
    const to = kind === 'yt' ? YT : SC;
    let timer = 0;
    const t = { on: false };
    const post = (o) => {
      try {
        f.contentWindow.postMessage(JSON.stringify(o), to);
      } catch (e) { /* the frame is gone */ }
    };
    const hello = () => (kind === 'yt' ? post({ event: 'listening', id: 1, channel: 'widget' }) : post({ method: 'addEventListener', value: 'ready' }));
    t.cmd = (what, ...args) => (kind === 'yt' ? post({ event: 'command', func: what, args, id: 1, channel: 'widget' }) : post(args.length ? { method: what, value: args[0] } : { method: what }));
    const ear = (e) => {
      if (e.source !== f.contentWindow || e.origin !== to) return;
      let j = null;
      try {
        j = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch (er) {
        return;
      }
      if (!j || typeof j !== 'object') return;
      if (!t.on) {
        t.on = true;
        clearInterval(timer);
        if (kind === 'yt') ['onReady', 'onStateChange', 'onError', 'onAutoplayBlocked'].forEach((ev) => t.cmd('addEventListener', ev));
      }
      if (kind === 'yt') t.hear(j.event, j.info);
      else t.hear(j.method, j.value);
    };
    t.hear = hear;
    window.addEventListener('message', ear);
    f.addEventListener('load', () => {
      let n = 0;
      clearInterval(timer);
      hello();
      timer = setInterval(() => (t.on || ++n > 60 ? clearInterval(timer) : hello()), 250);
    });
    t.end = () => {
      clearInterval(timer);
      window.removeEventListener('message', ear);
    };
    return t;
  }

  /* the small window itself: in a corner, moved by its title bar */
  const CORNERS = ['tl', 'tr', 'br', 'bl'];
  const Win = { el: null, kind: '', talk: null, x: null, end: 0 };
  function build() {
    const el = document.createElement('section');
    el.id = 'tune';
    el.setAttribute('aria-label', 'Music player');
    el.innerHTML = `<div class="tune-head"><span class="tune-name"></span><button type="button" data-t="move" aria-label="Move to another corner">${UI.kit.icon('move').__html}</button><button type="button" data-t="mute"></button><button type="button" data-t="close" aria-label="Close it for me only">${UI.kit.icon('x').__html}</button></div><div class="tune-box"></div><p class="tune-note" hidden></p>`;
    const saved = LS.get('tt.tune', '');
    corner(el, CORNERS.includes(saved) ? saved : UI.kit.isWide() ? 'bl' : 'tl');
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      if (b.dataset.t === 'mute') {
        Sound.save({ mute: set.mute ? 0 : 1 });
        Store.emit('music'); // the Music tab shows it too
      }
      if (b.dataset.t === 'move') corner(el, CORNERS[(CORNERS.indexOf(el.dataset.c) + 1) % 4], true);
      if (b.dataset.t === 'close' && Win.x) hide(Win.x.id);
    });
    const head = el.querySelector('.tune-head');
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.button) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      head.setPointerCapture(e.pointerId);
      el.classList.add('moving'); // the frame would swallow the finger
      const move = (ev) => (el.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`);
      const drop = () => {
        const r = el.getBoundingClientRect();
        head.removeEventListener('pointermove', move);
        el.classList.remove('moving');
        el.style.transform = '';
        corner(el, (r.top + r.height / 2 < innerHeight / 2 ? 't' : 'b') + (r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r'), true);
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', drop, { once: true });
      head.addEventListener('pointercancel', drop, { once: true });
    });
    document.body.append(el);
    return el;
  }
  function corner(el, c, keep) {
    el.dataset.c = c;
    if (keep) LS.set('tt.tune', c);
    if (Win.el) place();
  }
  // panels and sheets leave room for the window on a phone (see style.css)
  function place() {
    const on = !!(Win.el && !Win.el.hidden);
    document.body.classList.toggle('tune-on', on);
    ['t', 'b', 'l', 'r'].forEach((k) => document.body.classList.toggle('tune-' + k, on && Win.el.dataset.c.includes(k)));
  }
  function paintWin() {
    const x = Win.x;
    if (!Win.el || !x) return;
    Win.el.querySelector('.tune-name').textContent = x.m.name || 'Music';
    const mu = Win.el.querySelector('[data-t=mute]');
    mu.innerHTML = UI.kit.icon(set.mute ? 'mute' : 'vol').__html;
    mu.setAttribute('aria-label', set.mute ? 'Sound on' : 'Sound off for me');
    const n = Win.el.querySelector('.tune-note');
    const text = x.s === 'tap' ? 'Tap the video to hear it.' : x.s === 'err' ? x.note : x.hint > now() ? 'Only the DM can stop it. The speaker turns it off for you.'
      : x.s === 'paused' ? 'Paused, only for you. Tap the video to go on.' : '';
    n.textContent = text;
    n.hidden = !text;
  }
  function loadWin(kind, url, x) {
    clearTimeout(Win.end);
    Win.el = Win.el || build();
    Win.el.hidden = false;
    Win.el.dataset.k = kind;
    Win.x = x;
    if (Win.talk) Win.talk.end();
    const f = makeFrame(url, kind === 'yt' ? 'YouTube' : 'SoundCloud');
    Win.kind = kind;
    Win.dm = x.dm;
    Win.talk = talk(f, kind, x.hear);
    Win.el.querySelector('.tune-box').replaceChildren(f);
    place();
    paintWin();
  }
  // the window stays a moment: the next video of a playlist goes on in it (on an iPhone that saves another tap)
  function leaveWin(x) {
    if (Win.x !== x) return;
    Win.x = null;
    clearTimeout(Win.end);
    Win.end = setTimeout(() => {
      if (Win.talk) Win.talk.end();
      Win.talk = null;
      Win.kind = '';
      Win.el.querySelector('.tune-box').replaceChildren();
      Win.el.hidden = true;
      place();
    }, 1500);
  }
  function framePlayer(id, m, kind) {
    const tune = Tunes.tuneOf(m);
    const x = { s: 'load', note: '', frame: 1, dm: !!S.dm, hint: 0 };
    const yt = kind === 'yt';
    const isSet = !yt && /\/sets\//.test(tune.url);
    let st = -1; // YouTube's numbers: -1 not started, 0 over, 1 playing, 2 paused, 3 loading, 5 ready to go
    let t = 0;
    let d = Number(m.dur) || 0;
    let seen = 0; // when it last said where it is
    let sure = !yt; // it's our video that it talks about, not the one before
    let onAir = false; // a live broadcast has no spot to go to
    let fixes = 0;
    let fixed = 0;
    let wait = 0;
    let held = false; // the phone paused it, not the person
    let stops = []; // when a player paused it
    const cmd = (...a) => Win.x === x && Win.talk && Win.talk.cmd(...a);
    const jump = (p) => (yt ? cmd('seekTo', p, true) : cmd('seekTo', Math.round(p * 1000)));
    const play = () => cmd(yt ? 'playVideo' : 'play');
    const set2 = (s) => {
      x.s = s;
      paintWin();
    };
    x.time = () => ({ t: t + (st === 1 ? Math.max(0, now() - seen) : 0), d });
    let said = -1; // only what changes is sent: someone may have used the player's own buttons
    x.level = () => {
      const v = Math.round(levelOf(x.m) * 100);
      paintWin();
      if (v === said) return;
      if (yt && (said < 0 || !v !== !said)) cmd(v ? 'unMute' : 'mute');
      if (v || !yt) cmd('setVolume', v);
      said = v;
    };
    // to where the others are. After an advert, or on a slow line, it falls behind; it isn't pushed around endlessly
    const align = (exact) => {
      if (st !== 1 || onAir || isSet || !d) return;
      const p = spotOf(x.m, d);
      if (p == null) return end();
      if (Math.abs(p - x.time().t) < (exact ? 1 : 3)) {
        if (now() - fixed > 20) fixes = 0; // it kept up: whatever moves it next is something new
        return;
      }
      if (!exact && (fixes > 3 || now() - fixed < 6)) return;
      fixes++;
      fixed = now();
      t = p;
      seen = now();
      jump(p);
    };
    const end = () => {
      if (!x.m.loop) return over(x);
      st = -1;
      jump(0);
      play();
    };
    const state = (s) => {
      if (s === st || (s === 0 && !sure)) return;
      st = s;
      if (s === 1) {
        clearTimeout(wait);
        calm();
        held = false;
        fixes = 0;
        set2('play');
        seen = now();
        align();
      } else if (s === 0) end();
      else if (s === 3) patience(20000, tapPlease); // it is loading
      else if (s === 2) {
        held = away();
        set2('paused');
        if (held && document.visibilityState === 'visible') x.wake();
        else if (!held && !x.dm) goOn();
      }
      else if (s === 5) play();
    };
    // What plays is up to the DM: a player who taps the video hears it go on a moment later, where the others are, and
    // is told what does turn it off. When it is stopped over and over, something on this device needs that: it stays so.
    const goOn = () => {
      stops = stops.filter((at) => now() - at < 30).concat([now()]);
      if (stops.length > 3) return;
      x.hint = now() + 6;
      paintWin();
      setTimeout(paintWin, 6100);
      setTimeout(() => live.get(id) === x && x.s === 'paused' && !held && play(), 1000);
    };
    const tapPlease = () => {
      needTap(x);
      paintWin();
    };
    const patience = (ms, fn) => {
      clearTimeout(wait);
      wait = setTimeout(() => live.get(id) === x && x.s === 'load' && fn(), ms);
    };
    const begin = () => {
      said = -1;
      x.level();
      play();
      patience(7000, tapPlease);
    };
    x.hear = (ev, v) => {
      if (yt) {
        if (ev === 'onError') return broken(Tunes.ytProblem(Number(v)));
        if (ev === 'onAutoplayBlocked') return tapPlease();
        if (ev === 'onReady') return begin();
        if (ev === 'onStateChange') return state(Number(v));
        if (!v || typeof v !== 'object') return;
        const vd = v.videoData;
        if (vd && vd.video_id) {
          sure = vd.video_id === tune.id;
          onAir = !!vd.isLive;
          if (sure && vd.title && S.dm && !S.readOnly && x.m.name === 'YouTube video') Store.Act.patch('music', id, { name: String(vd.title).slice(0, 60) });
        }
        if (!sure) return;
        if (v.duration > 0 && !onAir) learn(x, (d = v.duration));
        if (typeof v.currentTime === 'number') {
          t = v.currentTime;
          seen = now();
        }
        if (typeof v.playerState === 'number') state(v.playerState);
        return align();
      }
      if (ev === 'ready') {
        ['play', 'pause', 'finish', 'playProgress', 'error'].forEach((e) => cmd('addEventListener', e));
        cmd('getDuration');
        return begin();
      }
      if (ev === 'getDuration' && v > 0 && !isSet) learn(x, (d = v / 1000));
      if (ev === 'playProgress' && v && typeof v.currentPosition === 'number') {
        t = v.currentPosition / 1000;
        seen = now();
        state(1);
        align();
      }
      if (ev === 'play') state(1);
      if (ev === 'pause') state(2);
      if (ev === 'error') broken('SoundCloud couldn’t play it here.');
      if (ev === 'finish') {
        st = -1;
        if (!isSet) return end();
        set2('load');
        patience(5000, end); // a set goes on by itself
      }
    };
    const broken = (why) => {
      clearTimeout(wait);
      fail(x, why);
      paintWin();
    };
    x.go = () => {
      if (inClaude()) return broken('videos and links from other sites don’t play inside Claude. They do on the table’s own website.');
      const from = spotOf(m, Number(m.dur) || 0);
      if (from == null) return over(x);
      if (yt && Win.kind === 'yt' && Win.dm === x.dm && Win.talk && Win.talk.on) {
        clearTimeout(Win.end);
        Win.x = x;
        Win.talk.hear = x.hear;
        cmd('loadVideoById', { videoId: tune.id, startSeconds: Math.floor(from) });
        return begin();
      }
      loadWin(kind, Tunes.frameUrl(tune, { origin: web ? location.origin : '', start: from, mute: !levelOf(m), bare: !x.dm }), x);
      patience(15000, () => broken(`${yt ? 'YouTube' : 'SoundCloud'} can’t be reached from this device.`));
    };
    x.follow = (n) => {
      const hop = moved(x.m, n);
      x.m = n;
      x.level();
      if (!hop) return;
      fixes = 0;
      if (x.s === 'err') return;
      if (x.s === 'over' || x.s === 'paused') {
        set2('load');
        st = -1;
        jump(spotOf(n, d) || 0);
        return play();
      }
      align(true);
    };
    x.wake = () => {
      if (x.s !== 'tap' && !held) return;
      held = false;
      play();
    };
    x.stop = () => {
      clearTimeout(wait);
      const v = levelOf(x.m) * 100;
      const steps = st === 1 && v ? 5 : 0;
      for (let i = 1; i < steps; i++) setTimeout(() => (!Win.x || Win.x === x) && Win.talk && Win.talk.cmd('setVolume', Math.round((v * (steps - i)) / steps)), i * 90);
      setTimeout(() => !Win.x && Win.talk && Win.talk.cmd(yt ? 'pauseVideo' : 'pause'), steps * 90);
      leaveWin(x);
    };
    return x;
  }
  function hide(id) {
    closed.add(id);
    sync();
    Store.emit('music');
    UI.toast('Closed for you. The others still hear it. You can open it again under Tools, Music.');
  }
  function show(id) {
    closed.delete(id);
    sync();
  }

  /* --------------------------------------------- before it is added */
  let pre = null;
  function quiet(on) {
    if (!!hush === !!on) return;
    hush = on ? 1 : 0;
    level();
  }
  // listen to something first, only on this device. hear('play' | 'err' | 'end')
  function preview(src, hear) {
    stopPreview();
    const a = take();
    const ears = new AbortController();
    const on = (ev, fn) => a.addEventListener(ev, fn, { signal: ears.signal });
    pre = { a, ears, hear };
    quiet(true);
    on('playing', () => hear('play'));
    on('ended', () => stopPreview());
    on('error', () => {
      hear('err');
      stopPreview();
    });
    a.loop = false;
    a.muted = false;
    if (!fixedVol) a.volume = Math.max(0.2, set.music);
    a.src = src;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  }
  function stopPreview() {
    if (!pre) return;
    const o = pre;
    pre = null;
    o.ears.abort();
    give(o.a);
    quiet(false);
    o.hear('end');
  }
  // can this browser play that address, and how long is it? { ok, dur, slow }
  function probe(url, ms) {
    return new Promise((res) => {
      const a = document.createElement('audio');
      let timer = 0;
      const done = (r) => {
        clearTimeout(timer);
        a.onerror = a.onloadedmetadata = null;
        a.removeAttribute('src');
        a.load();
        res(r);
      };
      timer = setTimeout(() => done({ ok: 0, slow: 1 }), ms || 12000);
      a.preload = 'metadata';
      a.muted = true;
      a.onloadedmetadata = () => done({ ok: 1, dur: isFinite(a.duration) ? Math.round(a.duration) : 0 });
      a.onerror = () => done({ ok: 0 });
      a.src = url;
    });
  }
  // YouTube's own answer about a video: { name, who }, { bad } when other sites may not show it, or null
  async function aboutVideo(id) {
    try {
      const r = await fetch(`${YT}/oembed?format=json&url=` + encodeURIComponent(`${YT}/watch?v=${id}`), { credentials: 'omit' });
      if (r.status === 401 || r.status === 403) return { bad: 'Its owner doesn’t let other sites play this video. Pick another one.' };
      if (r.status === 400 || r.status === 404) return { bad: 'This video was removed or is private.' };
      const j = await r.json();
      return { name: String(j.title || '').slice(0, 60), who: String(j.author_name || '').slice(0, 60) };
    } catch (e) {
      return null; // no answer: it may still play
    }
  }
  // the videos of a playlist, as its own player lists them; it is shown in `box` and doubles as a preview
  function readList(list, box) {
    return new Promise((res, rej) => {
      const f = makeFrame(Tunes.frameUrl({ k: 'ytl', list }, { cue: 1, origin: web ? location.origin : '' }), 'YouTube');
      let t = null;
      const done = (fn, v) => {
        clearTimeout(timer);
        t.end();
        fn(v);
      };
      const timer = setTimeout(() => done(rej, new Error('YouTube didn’t answer. Try again, or paste the videos one by one.')), 15000);
      t = talk(f, 'yt', (ev, v) => {
        if (v && Array.isArray(v.playlist) && v.playlist.length) done(res, v.playlist.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id)));
        else if (ev === 'onError') done(rej, new Error('That playlist is private, or its first video isn’t allowed on other sites. Paste its videos one by one.'));
      });
      box.replaceChildren(f);
    });
  }

  /* ------------------------------------------------- for the Music tab */
  // where a track is on this device: s = off | load | play | tap | paused | err | over | closed | mute | other;
  // fix: it can only play from its beginning
  function state(id) {
    const m = S.music.get(id);
    const d = Number(m && m.dur) || 0;
    if (!m || !m.play || !m.play.on || S.cold) return { s: 'off', t: Number(m && m.play && m.play.pos) || 0, d };
    const p = spotOf(m, d);
    const out = { s: 'load', t: p == null ? d : p, d };
    const x = live.get(id);
    if (x) {
      const c = x.time ? x.time() : null;
      if (c && (c.t || c.d)) Object.assign(out, { t: c.t, d: c.d || d });
      return Object.assign(out, { s: x.s, note: x.note, fix: x.fix || 0 });
    }
    if (closed.has(id)) out.s = 'closed';
    else if (set.mute && !S.dm) out.s = 'mute';
    else if (!mine) out.s = 'other';
    else if (m.ref && !m.url) {
      const f = S.maps.get(m.ref.mapId) || {};
      if (f.status === 'error') Object.assign(out, { s: 'err', note: 'the file couldn’t be loaded.' });
      else out.p = f.progress || 0;
    }
    return out;
  }
  const posOf = (id) => {
    const x = live.get(id);
    return x && x.time && x.s === 'play' ? x.time() : null;
  };
  function level() {
    live.forEach((x) => x.level());
  }
  // The end of a track is noticed by the DM's own player. Where that one can't play it (closed, blocked, not allowed),
  // the clock does it, so a playlist never gets stuck.
  setInterval(() => {
    if (!S.dm || S.readOnly) return;
    S.music.forEach((m, id) => {
      if (!m.play || !m.play.on || m.loop || m.syn || !m.dur) return;
      const x = live.get(id);
      if (Tunes.at(m.play, clock()) > m.dur + 4 && !(x && x.s === 'play')) Store.emit('trackend', id);
    });
  }, 3000);
  Store.on('music', sync);
  Store.on('warm', sync);
  // somebody becomes the DM, or a player again
  let asDm = null;
  Store.on('me', () => {
    if (asDm === !!S.dm) return;
    asDm = !!S.dm;
    sync();
  });
  Store.on('maps', () => S.music.size && sync());
  // the volume was changed in another window of this browser
  window.addEventListener('storage', (e) => {
    if (!e.key || !/tt\.sound$/.test(e.key)) return;
    Object.assign(set, LS.get('tt.sound', {}));
    sync();
    level();
  });

  return { sync, level, quiet, framed: () => !!Win.x, state, posOf, hide, show, preview, stopPreview, probe, aboutVideo, readList, claim: () => claim(true), now: clock, fixedVol, _live: live, _win: Win };
})();
window.Jukebox = Jukebox;
