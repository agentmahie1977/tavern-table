/* ===================================================================
   tunes.js — what a music link is and how it can be played: YouTube,
   SoundCloud, the Internet Archive, Dropbox, plain sound files, and
   why some sites can't. No DOM, no network; unit-tested in Node.
   =================================================================== */
const Tunes = (() => {
  'use strict';
  const EXT = /\.(mp3|ogg|oga|opus|m4a|m4b|aac|wav|flac|webm|weba)$/i;
  const YT_ID = /^(?!videoseries$|live_stream$)[A-Za-z0-9_-]{11}$/; // those two are pages of their own, as long as an id
  const YT = /^(?:[a-z]+\.)?(?:youtube\.com|youtube-nocookie\.com)$/;
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);
  const dec = (s) => {
    try {
      return decodeURIComponent(s);
    } catch (e) {
      return s;
    }
  };

  // "90", "90s", "1m30s", "1h2m3s", "1:30" in seconds
  function secs(v) {
    const s = String(v || '').trim().toLowerCase();
    if (/^\d+(\.\d+)?s?$/.test(s)) return Math.floor(parseFloat(s));
    if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((a, b) => a * 60 + Number(b), 0);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(s);
    return m && s ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
  }
  // 75 → "1:15", 3700 → "1:01:40"
  function clock(t) {
    const s = Math.max(0, Math.floor(Number(t) || 0));
    const p = (n) => String(n).padStart(2, '0');
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
  }
  const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  // a readable name from a file name or address: "538_Wildwood_Clan.mp3" → "538 Wildwood Clan"
  const bare = (n) => cut(dec(String(n || '')).split(/[?#]/)[0].split('/').pop().replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_+]+/g, ' ').replace(/(\S)-(?=\S)/g, '$1 ').replace(/\s+/g, ' ').trim(), 60);

  /* --------------------------------------------------- reading a link */
  // The address inside what someone pasted: a bare link, a sentence with a link in it, or "embed" code.
  function addressIn(text) {
    const s = String(text || '').trim();
    const src = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(s);
    let a = src ? src[1].replace(/&amp;/g, '&') : (/https?:\/\/[^\s<>"]+/i.exec(s) || [])[0];
    if (!a && /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(s) && !EXT.test(s.split('/')[0])) a = 'https://' + s;
    if (!a) return null;
    if (a.startsWith('//')) a = 'https:' + a;
    try {
      a = a.replace(/[\].,;!'’]+$/, '');
      if (a.endsWith(')') && !a.includes('(')) a = a.slice(0, -1); // "(see https://…)"
      const u = new URL(a);
      if (u.protocol === 'http:') u.protocol = 'https:'; // a page on https may only load https
      return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? u : null;
    } catch (e) {
      return null;
    }
  }
  const NOT_HERE = [
    [/(^|\.)spotify\.com$|^spotify\.link$/, 'Spotify', 'Spotify only plays inside its own app. Look for the same song on YouTube and paste that link.'],
    [/(^|\.)(music|itunes)\.apple\.com$/, 'Apple Music', 'Apple Music only plays inside its own app. Look for the same song on YouTube and paste that link.'],
    [/(^|\.)(tidal|deezer|pandora)\.com$|(^|\.)music\.amazon\.[a-z.]+$/, 'That music service', 'It only plays inside its own app. Look for the same song on YouTube and paste that link.'],
    [/^(drive|docs)\.google\.com$/, 'Google Drive', 'Google Drive doesn’t play its files on other pages. Download the file, then add it under “My files”.'],
    [/^(1drv\.ms|onedrive\.live\.com)$|(^|\.)sharepoint\.com$/, 'OneDrive', 'OneDrive doesn’t play its files on other pages. Download the file, then add it under “My files”.'],
    [/^(on\.soundcloud\.com|soundcloud\.app\.goo\.gl)$/, 'That short SoundCloud link', 'Open it in a browser first, then copy the long address (soundcloud.com/artist/song).'],
  ];
  // What a pasted text is: { k, … }
  //   yt   a video { id, start, list? }          ytl  a playlist { list }
  //   sc   SoundCloud                            ia   an Internet Archive item { id, file? }
  //   file a sound file { name }                 tta  Tabletop Audio's own page
  //   page any other page                        no   can't work, and why { site, why }
  //   bad  not a link
  // `url` is the address to keep.
  function read(text) {
    const u = addressIn(text);
    if (!u) return { k: 'bad' };
    const host = u.hostname.toLowerCase();
    const path = u.pathname;
    const seg = path.split('/').filter(Boolean);
    const q = u.searchParams;

    if (YT.test(host) || host === 'youtu.be') {
      const id = host === 'youtu.be' ? seg[0] : q.get('v') || (/^(shorts|live|embed|v|e)$/.test(seg[0] || '') ? seg[1] : '');
      const list = q.get('list') || '';
      // mixes (RD…), "watch later" and "liked" belong to one person's account: nobody else can open them
      const shared = /^(PL|OL|UU|FL|EC)[A-Za-z0-9_-]{8,}$/.test(list) ? list : '';
      if (YT_ID.test(id || '')) {
        const start = secs(q.get('t') || q.get('start') || (/^#t=(.+)$/.exec(u.hash) || [])[1]);
        return Object.assign({ k: 'yt', id, start, url: `https://www.youtube.com/watch?v=${id}${start ? '&t=' + start + 's' : ''}` }, shared ? { list: shared } : null);
      }
      if (shared) return { k: 'ytl', list: shared, url: 'https://www.youtube.com/playlist?list=' + shared };
      return { k: 'no', site: 'YouTube', why: list ? 'That playlist is private to one person’s YouTube account. Make a playlist that others can open, or paste one video.' : 'That’s a YouTube page, not a video. Open the video or playlist, then copy its address.' };
    }
    if (host === 'w.soundcloud.com' && q.get('url')) {
      const inner = addressIn(q.get('url'));
      if (inner && /(^|\.)soundcloud\.com$/.test(inner.hostname)) return { k: 'sc', url: inner.origin + inner.pathname, name: 'SoundCloud' };
    }
    if (/^(www\.|m\.)?soundcloud\.com$/.test(host)) {
      if (seg.length < 2 || /^(discover|search|you|stream|upload|charts)$/.test(seg[0])) return { k: 'no', site: 'SoundCloud', why: 'Open the song itself, then copy its address.' };
      const name = titled(seg[1] === 'sets' && seg[2] ? seg[2] : seg[1]);
      return { k: 'sc', url: 'https://soundcloud.com/' + seg.slice(0, 4).join('/'), name, who: titled(seg[0]) };
    }
    const no = NOT_HERE.find(([re]) => re.test(host));
    if (no) return { k: 'no', site: no[1], why: no[2] };
    if (/^(www\.)?archive\.org$/.test(host) && /^(details|download|embed)$/.test(seg[0] || '') && seg[1]) {
      const file = seg.slice(2).map(dec).join('/');
      if (seg[0] !== 'details' && EXT.test(file)) return { k: 'file', url: iaFile(dec(seg[1]), file), name: bare(file), page: 'https://archive.org/details/' + seg[1] };
      return Object.assign({ k: 'ia', id: dec(seg[1]), url: 'https://archive.org/details/' + seg[1] }, file ? { file } : null);
    }
    if (/(^|\.)dropbox\.com$/.test(host)) {
      if (/\/(fo|sh)\//.test(path) && !EXT.test(path)) return { k: 'no', site: 'Dropbox', why: 'That’s a whole folder. Copy the link of one sound file inside it.' };
      q.delete('dl');
      q.set('raw', '1');
      return { k: 'file', url: u.href, name: bare(path), page: '' };
    }
    if (host === 'sounds.tabletopaudio.com' && EXT.test(path)) return Object.assign({ k: 'file', url: u.origin + path }, ttaCredit(seg[seg.length - 1]));
    if (/(^|\.)tabletopaudio\.com$/.test(host)) return { k: 'tta', url: 'https://tabletopaudio.com/' };
    if (/^(cdn|media)\.discordapp\.(com|net)$/.test(host) && EXT.test(path)) return { k: 'file', url: u.href, name: bare(path), warn: 'Discord’s links stop working after about a day. Save the file and add it under “My files” to keep it.' };
    if (EXT.test(path)) return { k: 'file', url: u.href, name: bare(path), page: u.origin + '/' };
    return { k: 'page', url: u.href, name: host.replace(/^www\./, '') };
  }
  // what the table's server saw on a page, as whole addresses: one for each sound (a page often has it as mp3 and as ogg)
  function found(list, base) {
    const out = new Map();
    const mp3 = (x) => /\.mp3(\?|$)/i.test(x);
    (Array.isArray(list) ? list : []).slice(0, 200).forEach((x) => {
      let u = null;
      try {
        u = addressIn(new URL(String(x), base).href);
      } catch (e) { /* not an address */ }
      if (!u || !EXT.test(u.pathname)) return;
      const key = (u.host + u.pathname).replace(/\.\w+$/, '');
      const old = out.get(key);
      if (!old || (mp3(u.href) && !mp3(old.url))) out.set(key, { name: bare(u.pathname) || 'Sound', url: u.href });
    });
    return [...out.values()];
  }
  function titled(slug) {
    const s = dec(String(slug || '')).replace(/[-_]+/g, ' ').trim();
    return cut(cap(s), 60);
  }

  /* --------------------------------------------------- a kept track */
  // music/<id>: which player it needs: syn (made by the app) | file | yt | sc
  const seen = new Map();
  function tuneOf(m) {
    if (!m) return { k: '' };
    if (m.syn) return { k: 'syn' };
    if (!m.url) return { k: m.ref && m.ref.mapId ? 'file' : '' };
    let t = seen.get(m.url);
    if (!t) {
      t = read(m.url);
      // anything that isn't a known player is tried as a sound: a radio station's address has no ending
      if (t.k !== 'yt' && t.k !== 'sc') t = /^https:\/\//.test(m.url) ? { k: 'file', url: m.url } : { k: '' };
      if (seen.size > 500) seen.clear();
      seen.set(m.url, t);
    }
    return t;
  }
  const framed = (m) => /^(yt|sc)$/.test(tuneOf(m).k); // plays in a small window of the site it comes from
  function sourceOf(m) {
    const k = tuneOf(m).k;
    return k === 'syn' ? 'Made by the app' : k === 'yt' ? 'YouTube' : k === 'sc' ? 'SoundCloud' : m.ref ? 'Your file' : 'From the web';
  }
  // the address of the small window. o: { origin, start, mute, cue }
  function frameUrl(t, o) {
    const x = o || {};
    if (t.k === 'sc') return 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(t.url) + `&auto_play=${x.cue ? 'false' : 'true'}&hide_related=true&show_comments=false&show_teaser=false&visual=false`;
    const p = new URLSearchParams({ enablejsapi: '1', autoplay: x.cue ? '0' : '1', playsinline: '1', rel: '0', fs: '0' });
    if (x.origin) p.set('origin', x.origin);
    if (x.start) p.set('start', String(Math.floor(x.start)));
    if (x.mute) p.set('mute', '1');
    if (x.bare) {
      // a player's window: YouTube's own switches for no buttons and no keys (the DM says what plays)
      p.set('controls', '0');
      p.set('disablekb', '1');
    }
    if (t.k === 'ytl') {
      p.set('listType', 'playlist');
      p.set('list', t.list);
    }
    return `https://www.youtube.com/embed/${t.k === 'ytl' ? 'videoseries' : t.id}?${p}`;
  }
  // what YouTube's error numbers mean for the people at the table
  function ytProblem(code) {
    if (code === 101 || code === 150) return 'Its owner doesn’t let other sites play this video. Pick another one.';
    if (code === 100) return 'This video was removed or is private.';
    if (code === 2) return 'That isn’t a real YouTube video.';
    return 'YouTube couldn’t play this video here.';
  }

  /* --------------------------------------------- where a track is now */
  // play: { on, at, pos }: it was at `pos` seconds when the DM pressed play at `at`
  function at(play, now) {
    if (!play) return 0;
    return play.on ? (Number(play.pos) || 0) + Math.max(0, ((now == null ? Date.now() : now) - (Number(play.at) || 0)) / 1000) : Number(play.pos) || 0;
  }
  // the spot a player that knows the length d should be at; null when a track that doesn't repeat is over
  function spot(m, d, now) {
    const p = at(m.play, now);
    if (!d || !isFinite(d) || p < d) return p;
    return m.loop ? p % d : null;
  }
  /* Devices agree on the spot only if they agree on the time, and clocks differ: some are a minute off, some a whole hour
     (daylight saving that was dropped). A table with a server or a host goes by that one's clock (Store.now). claude.ai tells
     no time: there a player's page goes by the clock of the DM who pressed play. A start in the future shows that this clock
     is behind; a track that was over before we even heard of it, that it's ahead: the DM's page stops a track at its end. */
  function timer() {
    const seen = new Map(); // track → the start we know about
    const t = {
      skew: 0, // what to add to this device's clock, in ms
      hear(music, here) {
        music.forEach((m, id) => {
          const p = m.play || {};
          const start = (p.on && Number(p.at)) || 0;
          if (seen.get(id) === start) return;
          seen.set(id, start);
          const late = here + t.skew - start;
          const left = m.loop || !m.dur ? Infinity : (m.dur - (Number(p.pos) || 0) + 20) * 1000;
          if (start && (late < 0 || late > left)) t.skew = start - here;
        });
        seen.forEach((v, id) => music.has(id) || seen.delete(id));
      },
    };
    return t;
  }
  // which track comes next: { order | shuffle }, `seen` are the ones shuffled already
  function next(ids, cur, mode, seenIds, roll) {
    if (!ids.length) return null;
    if (mode !== 'shuffle') return ids[(ids.indexOf(cur) + 1) % ids.length];
    const others = ids.filter((x) => x !== cur);
    if (!others.length) return cur;
    const fresh = others.filter((x) => !(seenIds || []).includes(x));
    const from = fresh.length ? fresh : others;
    return from[(roll(from.length) - 1) % from.length];
  }

  /* -------------------------------------------- the Internet Archive */
  const iaFile = (id, name) => `https://archive.org/download/${enc(id)}/${String(name).split('/').map(enc).join('/')}`;
  // wide: look in the descriptions too (more to find, and more that has nothing to do with it)
  function iaSearch(text, page, wide) {
    const words = String(text || '').normalize('NFKC').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\b(AND|OR|NOT|TO)\b/g, (w) => w.toLowerCase()).replace(/ +/g, ' ').trim().slice(0, 80);
    if (!words) return '';
    const q = `(${wide ? words : `title:(${words}) OR subject:(${words})`}) AND mediatype:audio AND licenseurl:*creativecommons* AND NOT collection:(librivoxaudio OR podcasts OR radioprograms OR audio_religion OR audio_news)`;
    const p = new URLSearchParams({ q, rows: '25', page: String(page || 1), output: 'json' });
    ['identifier', 'title', 'creator', 'licenseurl'].forEach((f) => p.append('fl[]', f));
    p.append('sort[]', 'downloads desc');
    return 'https://archive.org/advancedsearch.php?' + p;
  }
  const one = (v) => (Array.isArray(v) ? v[0] : v);
  const iaFound = (j) => ((j && j.response && j.response.docs) || []).filter((d) => d && d.identifier).map((d) => ({ id: String(d.identifier), name: cut(one(d.title) || d.identifier, 90), who: cut(one(d.creator) || '', 60), lic: licence(one(d.licenseurl)) }));
  const iaMeta = (id) => 'https://archive.org/metadata/' + encodeURIComponent(id);
  // the tracks of an item: one address per recording, the format most devices can play
  const RANK = ['mp3', 'm4a', 'ogg', 'oga', 'opus', 'aac', 'flac', 'wav'];
  function iaTracks(j) {
    const md = (j && j.metadata) || {};
    const id = one(md.identifier);
    if (!id || !Array.isArray(j.files)) return null;
    const ext = (n) => (/\.([a-z0-9]+)$/i.exec(n) || ['', ''])[1].toLowerCase();
    const by = new Map();
    j.files.forEach((f) => {
      const name = String((f && f.name) || '');
      const r = RANK.indexOf(ext(name));
      if (r < 0 || f.private === 'true') return;
      const orig = f.source === 'derivative' && f.original ? String(f.original) : name;
      const key = orig.replace(/\.[a-z0-9]+$/i, '');
      const g = by.get(key) || { r: 99 };
      const len = String(f.length || '');
      const dur = Math.round(/:/.test(len) ? secs(len) : Number(len) || 0);
      by.set(key, {
        r: Math.min(g.r, r),
        file: r < g.r ? name : g.file,
        name: g.name || (f.title && cut(f.title, 60)) || '',
        dur: g.dur || dur,
        n: g.n || parseInt(f.track, 10) || 0,
      });
    });
    const who = cut(one(md.creator) || '', 60);
    const tracks = [...by.values()].map((g) => ({ name: cap(g.name || bare(g.file)), url: iaFile(id, g.file), dur: g.dur, n: g.n, file: g.file }));
    tracks.sort((a, b) => (a.n && b.n ? a.n - b.n : 0) || a.file.localeCompare(b.file, undefined, { numeric: true }));
    return { id, name: cut(one(md.title) || id, 60), who, lic: licence(one(md.licenseurl)), page: 'https://archive.org/details/' + encodeURIComponent(id), tracks };
  }
  // "http://creativecommons.org/licenses/by-nc/4.0/" → "CC BY-NC 4.0"
  function licence(u) {
    const m = /creativecommons\.org\/licenses\/([a-z-]+)\/([\d.]+)/i.exec(u || '');
    if (m && m[1].toLowerCase() !== 'publicdomain') return `CC ${m[1].toUpperCase()} ${m[2]}`;
    return /creativecommons\.org\/(publicdomain|licenses\/publicdomain)/i.test(u || '') ? 'Public domain' : '';
  }

  /* ------------------------------------------------- the ready shelf */
  // data/tunes.json, see tools/prep_tunes.py
  const MOODS = [['tavern', 'Tavern and town'], ['travel', 'Adventure'], ['battle', 'Battle'], ['boss', 'Boss fight'], ['dungeon', 'Dungeon'], ['sneak', 'Sneaking and mystery'], ['magic', 'Magic and wonder'], ['horror', 'Horror'], ['sad', 'Sad moments'], ['calm', 'Rest and calm'], ['far', 'Desert and far lands'], ['royal', 'Court and victory']];
  const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function hits(q, text) {
    const t = norm(text);
    return norm(q).split(' ').every((w) => t.includes(w));
  }
  const shelf = (km, mood, q) => (km ? km.t : []).filter((x) => (!mood || x[3].split(' ').includes(mood)) && (!q || hits(q, x[0] + ' ' + x[3].split(' ').map((k) => (MOODS.find((m) => m[0] === k) || [])[1]).join(' ')))).map((x) => ({ name: x[0], url: km.base + x[1].split('/').map(enc).join('/'), dur: x[2], who: km.who, lic: km.lic, page: km.page }));
  const ambiences = (tta, q) => (tta ? tta.t : []).filter((x) => !q || hits(q, x[1] + ' ' + x[3])).map((x) => ({ n: x[0], name: x[1], url: tta.base + enc(x[2]), file: x[2], tags: x[3], who: tta.who, lic: tta.lic, page: tta.page, loop: 1 }));
  const TTA = { who: 'Tabletop Audio', lic: 'CC BY-NC-ND 4.0', page: 'https://tabletopaudio.com/' };
  function ttaCredit(file) {
    const m = /^\d{1,4}_(.+?)( ?\(\d+\))?\.mp3$/i.exec(String(file || ''));
    return Object.assign({ name: m ? cut(m[1].replace(/_/g, ' '), 60) : bare(file), loop: 1 }, TTA);
  }
  // a file someone saved from Tabletop Audio gets its real name and credit back ("538_Wildwood_Clan (1).mp3" too)
  function ttaFile(tta, file) {
    const f = String(file || '').replace(/ ?\(\d+\)(?=\.mp3$)/i, '').toLowerCase();
    const x = tta && tta.t.find((y) => y[2].toLowerCase() === f);
    return x ? Object.assign({ name: cut(x[1], 60), loop: 1 }, TTA) : null;
  }

  return { read, addressIn, found, secs, clock, bare, tuneOf, framed, sourceOf, frameUrl, ytProblem, at, spot, timer, next, iaSearch, iaFound, iaMeta, iaTracks, iaFile, licence, MOODS, hits, shelf, ambiences, ttaFile, EXT };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Tunes;
if (typeof window !== 'undefined') window.Tunes = Tunes;
