/* Unit tests for src/tunes.js (run: node tools/test_tunes.js) */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../src/tunes.js');
let n = 0;
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const ok = (c, m) => { n++; assert.ok(c, m); };
const pick = (o, ks) => Object.fromEntries(ks.split(' ').filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/* YouTube: every way its address is written */
const V = 'dQw4w9WgXcQ';
for (const a of [`https://www.youtube.com/watch?v=${V}`, `http://youtube.com/watch?v=${V}&feature=share`, `https://m.youtube.com/watch?app=desktop&v=${V}`, `https://music.youtube.com/watch?v=${V}&si=abc`, `https://youtu.be/${V}?si=x1y2`,
  `https://www.youtube.com/shorts/${V}?feature=share`, `https://www.youtube.com/live/${V}`, `https://www.youtube.com/embed/${V}?rel=0`, `https://www.youtube-nocookie.com/embed/${V}`, `youtu.be/${V}`, `www.youtube.com/watch?v=${V}`,
  `Listen to this: https://youtu.be/${V}.`, `<iframe width="560" height="315" src="https://www.youtube.com/embed/${V}?si=a&amp;controls=0" title="x"></iframe>`, `  https://www.youtube.com/watch?v=${V}  `]) {
  eq(pick(T.read(a), 'k id start list url'), { k: 'yt', id: V, start: 0, url: `https://www.youtube.com/watch?v=${V}` }, a);
}
for (const [t, s] of [['t=90', 90], ['t=90s', 90], ['t=1m30s', 90], ['t=1h2m3s', 3723], ['start=45', 45], ['t=junk', 0]]) eq(T.read(`https://youtu.be/${V}?${t}`).start, s, t);
eq(T.read(`https://www.youtube.com/watch?v=${V}#t=1m`).start, 60);
eq(T.read(T.read(`https://youtu.be/${V}?t=95`).url).start, 95, 'the kept address still knows the start');
eq(pick(T.read('https://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs'), 'k list'), { k: 'ytl', list: 'PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs' });
eq(pick(T.read('https://www.youtube.com/embed/videoseries?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs'), 'k'), { k: 'ytl' });
eq(T.read(`https://www.youtube.com/watch?v=${V}&list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs&index=2`).list, 'PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs');
eq(T.read(`https://www.youtube.com/watch?v=${V}&list=RD${V}&start_radio=1`).list, undefined, 'a mix belongs to one person');
eq(pick(T.read(`https://www.youtube.com/watch?v=${V}&list=RD${V}`), 'k'), { k: 'yt' });
for (const a of ['https://www.youtube.com/', 'https://www.youtube.com/@GoogleDevelopers', 'https://www.youtube.com/results?search_query=tavern', 'https://www.youtube.com/playlist?list=WL', 'https://www.youtube.com/watch?v=short']) eq(T.read(a).k, 'no', a);
ok(/private/.test(T.read('https://www.youtube.com/playlist?list=LL').why));

/* look-alikes are just pages */
for (const a of [`https://youtube.com.evil.example/watch?v=${V}`, `https://notyoutube.com/watch?v=${V}`, `https://evil.example/?u=https://youtu.be/${V}`]) eq(T.read(a).k, 'page', a);

/* SoundCloud */
eq(pick(T.read('https://soundcloud.com/forss/flickermood?utm_source=x'), 'k url name who'), { k: 'sc', url: 'https://soundcloud.com/forss/flickermood', name: 'Flickermood', who: 'Forss' });
eq(pick(T.read('https://m.soundcloud.com/some-one/sets/battle-music'), 'k url name'), { k: 'sc', url: 'https://soundcloud.com/some-one/sets/battle-music', name: 'Battle music' });
eq(T.read('https://soundcloud.com/a/b/s-AbC123').url, 'https://soundcloud.com/a/b/s-AbC123', 'private links keep their key');
eq(T.read('<iframe src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/293&amp;color=ff5500"></iframe>').url, 'https://api.soundcloud.com/tracks/293');
eq(T.read('https://w.soundcloud.com/player/?url=https%3A//evil.example/x').k, 'page');
eq(T.read('https://soundcloud.com/discover').k, 'no');
eq(T.read('https://on.soundcloud.com/abc').k, 'no');

/* files and the places that keep them */
eq(pick(T.read('https://example.com/snd/My_Tavern%20Song-loop.MP3?x=1'), 'k url name'), { k: 'file', url: 'https://example.com/snd/My_Tavern%20Song-loop.MP3?x=1', name: 'My Tavern Song loop' });
eq(T.read('http://example.com/a.ogg').url, 'https://example.com/a.ogg', 'http becomes https');
eq(pick(T.read('https://www.dropbox.com/scl/fi/abc/rain.mp3?rlkey=zz&dl=0'), 'k url name'), { k: 'file', url: 'https://www.dropbox.com/scl/fi/abc/rain.mp3?rlkey=zz&raw=1', name: 'rain' });
eq(T.read('https://www.dropbox.com/scl/fo/abc/xyz?dl=0').k, 'no');
eq(pick(T.read('https://sounds.tabletopaudio.com/538_Wildwood_Clan.mp3'), 'k name who lic loop'), { k: 'file', name: 'Wildwood Clan', who: 'Tabletop Audio', lic: 'CC BY-NC-ND 4.0', loop: 1 });
eq(T.read('https://tabletopaudio.com/').k, 'tta');
eq(T.read('tabletopaudio.com').k, 'tta');
ok(/a day/.test(T.read('https://cdn.discordapp.com/attachments/1/2/boss.mp3?ex=1&is=2&hm=3').warn));
eq(pick(T.read('https://archive.org/details/Incompetech'), 'k id file'), { k: 'ia', id: 'Incompetech' });
eq(pick(T.read('https://archive.org/details/Incompetech/mp3-royaltyfree/8bit+Dungeon+Boss.mp3'), 'k id'), { k: 'ia', id: 'Incompetech' });
eq(pick(T.read('https://archive.org/download/Incompetech/mp3-royaltyfree/8bit%20Dungeon%20Boss.mp3'), 'k url name'), { k: 'file', url: 'https://archive.org/download/Incompetech/mp3-royaltyfree/8bit%20Dungeon%20Boss.mp3', name: '8bit Dungeon Boss' });
for (const a of ['https://open.spotify.com/track/1', 'https://music.apple.com/us/album/1', 'https://drive.google.com/file/d/1/view', 'https://1drv.ms/u/s!abc', 'https://listen.tidal.com/track/1', 'https://music.amazon.co.uk/x']) { const r = T.read(a); eq(r.k, 'no', a); ok(r.why.length > 20 && r.site, a); }
eq(pick(T.read('https://www.example.org/sounds/rain'), 'k url name'), { k: 'page', url: 'https://www.example.org/sounds/rain', name: 'example.org' });
eq(T.read('https://radio.example.com:8443/live').k, 'page');

/* not links, and links that must not be kept */
for (const a of ['', null, 'tavern music', 'file:///etc/passwd', 'javascript:alert(1)', 'data:audio/wav;base64,AA', 'https://', 'https://user:pw@example.com/a.mp3', 'https://localhost/a.mp3', 'song.mp3']) eq(T.read(a).k, 'bad', String(a));

/* kept tracks */
eq(T.tuneOf({ syn: 'rain' }).k, 'syn');
eq(T.tuneOf({ ref: { mapId: 'm1' } }).k, 'file');
eq(T.tuneOf({ url: `https://youtu.be/${V}` }).k, 'yt');
eq(T.tuneOf({ url: 'https://radio.example.com/live' }).k, 'file');
eq(T.tuneOf({ url: 'javascript:alert(1)' }).k, '');
eq(T.tuneOf({ url: 'http://example.com/a.mp3' }).k, '');
ok(T.framed({ url: `https://youtu.be/${V}` }) && T.framed({ url: 'https://soundcloud.com/a/b' }) && !T.framed({ url: 'https://example.com/a.mp3' }));
const f = new URL(T.frameUrl({ k: 'yt', id: V }, { origin: 'https://a.example', start: 12.7 }));
eq([f.origin + f.pathname, f.searchParams.get('origin'), f.searchParams.get('start'), f.searchParams.get('enablejsapi'), f.searchParams.get('mute')], ['https://www.youtube.com/embed/' + V, 'https://a.example', '12', '1', null]);
const b = new URL(T.frameUrl({ k: 'yt', id: V }, { bare: true })).searchParams;
eq([b.get('controls'), b.get('disablekb'), f.searchParams.get('controls'), f.searchParams.get('disablekb')], ['0', '1', null, null], 'a player’s window has no buttons, the DM’s does');
ok(/embed\/videoseries\?.*listType=playlist&list=PLabc/.test(T.frameUrl({ k: 'ytl', list: 'PLabc' }, { cue: 1 })) && /autoplay=0/.test(T.frameUrl({ k: 'ytl', list: 'PLabc' }, { cue: 1 })));
ok(T.frameUrl({ k: 'sc', url: 'https://soundcloud.com/a/b' }).startsWith('https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fa%2Fb&auto_play=true'));

/* time */
eq([T.clock(0), T.clock(75), T.clock(3700), T.clock(-4), T.clock(NaN)], ['0:00', '1:15', '1:01:40', '0:00', '0:00']);
eq(T.at({ on: 1, at: 1000, pos: 30 }, 11000), 40);
eq(T.at({ on: 1, at: 99000, pos: 30 }, 11000), 30, 'a clock that runs behind doesn’t go back before the start');
eq(T.at({ on: 0, at: 0, pos: 12 }, 11000), 12);
eq(T.spot({ play: { on: 1, at: 0, pos: 0 } }, 60, 45000), 45);
eq(T.spot({ play: { on: 1, at: 0, pos: 0 } }, 60, 75000), null, 'over');
eq(T.spot({ loop: 1, play: { on: 1, at: 0, pos: 0 } }, 60, 75000), 15, 'round again');
eq(T.spot({ play: { on: 1, at: 0, pos: 0 } }, Infinity, 75000), 75, 'a radio station has no end');
/* claude.ai tells no time: a page guesses how wrong its own clock is (off) from what it hears. T0 is the DM's time. */
const T0 = 1.8e12;
const HOUR = 3600000;
const song = (start, pos, x) => new Map([['a', Object.assign({ dur: 200, play: { on: 1, at: T0 + start, pos: pos || 0 } }, x)]]);
const where = (t, l, here) => T.spot(l.get('a'), 200, here + t.skew);
for (const off of [0, 2000, 60000, HOUR, 30 * HOUR, -2000, -60000, -HOUR]) {
  const t = T.timer();
  t.hear(new Map([['a', { dur: 200, play: { on: 0, at: 0, pos: 0 } }]]), T0 - 9000 + off);
  let l = song(0);
  t.hear(l, T0 + 1000 + off); // a second on the way
  const slip = off > 0 && off < HOUR ? off / 1000 : 0; // ahead by less than the track: it plays, a bit further on
  const p = where(t, l, T0 + 31000 + off);
  ok(p > 28 && p < 34 + slip, `clock off by ${off / 1000} s: at ${p} after 31 s`);
  l = song(100000, 90); // the DM moves the bar
  t.hear(l, T0 + 100500 + off);
  const q = where(t, l, T0 + 110000 + off);
  ok(q > 98 && q < 104 + slip, `clock off by ${off / 1000} s: at ${q} instead of 100`);
}
{
  const late = (off) => { const t = T.timer(); const l = song(0); t.hear(l, T0 + 60000 + off); return where(t, l, T0 + 60000 + off); };
  eq([late(0), late(HOUR), late(-HOUR)], [60, 0, 0], 'who comes later hears it, at the right spot or from its start');
  const t = T.timer();
  t.hear(song(0), T0 + 1000);
  eq(where(t, song(0), T0 + 210000), null, 'over');
  // a phone that was locked for ten minutes: first it still has the old track, then it hears of the one that plays now
  t.hear(song(0), T0 + 600000);
  eq([where(t, song(0), T0 + 600000), t.skew], [null, 0], 'the old track is over, that says nothing about the clock');
  t.hear(song(450000), T0 + 600000);
  eq(where(t, song(450000), T0 + 600000), 150, 'and the new one goes on where the others are');
  const u = T.timer();
  u.hear(song(0), T0 + 210000);
  eq(u.skew, 0, 'over a moment ago: the DM’s page is about to stop it');
  u.hear(song(0, 0, { loop: 1 }), T0 + 9 * HOUR);
  eq(u.skew, 0, 'one that repeats is never over');
  u.hear(song(HOUR), T0 + 1000);
  u.hear(song(HOUR + 5000), T0 + 6000);
  eq(u.skew, HOUR - 1000, 'what was learned stays');
  u.hear(song(HOUR + 9000), T0 + HOUR + 9000);
  eq(u.skew, 0, 'until the clock is put right');
}

/* what comes next */
const roll = (k) => 1 + (n % k);
eq([T.next(['a', 'b', 'c'], 'a', 'order'), T.next(['a', 'b', 'c'], 'c', 'order'), T.next(['a', 'b'], 'gone', 'order'), T.next([], 'a', 'order'), T.next(['a'], 'a', 'shuffle', [], roll)], ['b', 'a', 'a', null, 'a']);
{ let cur = 'a'; let seen = ['a']; const ids = [...'abcdefgh']; const heard = ['a']; for (let i = 0; i < 7; i++) { cur = T.next(ids, cur, 'shuffle', seen, (k) => 1 + ((i * 7 + 3) % k)); seen.push(cur); heard.push(cur); } eq(new Set(heard).size, 8, 'shuffled: everything once before anything twice'); ok(T.next(ids, cur, 'shuffle', seen, roll) !== cur); }

/* the Internet Archive */
const s = T.iaSearch('Tavern AND (music): "x"', 2);
ok(s.startsWith('https://archive.org/advancedsearch.php?') && /page=2/.test(s));
ok(new URL(s).searchParams.get('q').startsWith('(title:(Tavern and music x) OR subject:(Tavern and music x)) AND mediatype:audio'), new URL(s).searchParams.get('q'));
ok(new URL(T.iaSearch('rain', 1, true)).searchParams.get('q').startsWith('(rain) AND mediatype:audio'));
eq(T.iaSearch('  ()  '), '');
eq(T.iaFound({ response: { docs: [{ identifier: 'x1', title: ['Rain'], creator: ['A', 'B'], licenseurl: 'http://creativecommons.org/licenses/by-nc/3.0/' }, null, {}] } }), [{ id: 'x1', name: 'Rain', who: 'A', lic: 'CC BY-NC 3.0' }]);
eq(T.iaFound(null), []);
const it = T.iaTracks({ metadata: { identifier: 'item 1', title: 'Songs', creator: 'Someone', licenseurl: 'https://creativecommons.org/publicdomain/zero/1.0/' }, files: [
  { name: 'b/02 Two.flac', title: 'Two', length: '61.4', source: 'original', track: '2/9' }, { name: 'b/02 Two.ogg', source: 'derivative', original: 'b/02 Two.flac', length: '1:01' }, { name: 'b/02 Two.mp3', source: 'derivative', original: 'b/02 Two.flac', length: '1:01' },
  { name: 'b/01 One.mp3', title: 'One & only', length: '3:05', source: 'original', track: '1' }, { name: 'cover.jpg', source: 'original' }, { name: 'secret.mp3', private: 'true' }, { name: 'b/03_no-title.wav', length: '10' }] });
eq([it.name, it.who, it.lic, it.page], ['Songs', 'Someone', 'Public domain', 'https://archive.org/details/item%201']);
eq(it.tracks.map((t) => [t.name, t.dur, t.url]), [['One & only', 185, 'https://archive.org/download/item%201/b/01%20One.mp3'], ['Two', 61, 'https://archive.org/download/item%201/b/02%20Two.mp3'], ['03 no title', 10, 'https://archive.org/download/item%201/b/03_no-title.wav']]);
eq(T.iaTracks({}), null);
eq([T.licence('http://creativecommons.org/licenses/by-nc-nd/4.0/'), T.licence('http://creativecommons.org/licenses/publicdomain/'), T.licence('https://example.com'), T.licence(undefined)], ['CC BY-NC-ND 4.0', 'Public domain', '', '']);

/* the shelf that comes with the app */
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'tunes.json'), 'utf8'));
const moods = new Set(T.MOODS.map((m) => m[0]));
data.km.t.forEach((x) => ok(x[0] && x[1].endsWith('.mp3') && x[2] > 20 && x[3].split(' ').every((k) => moods.has(k)), JSON.stringify(x)));
T.shelf(data.km).forEach((x) => { const r = T.read(x.url); eq([r.k, r.url], ['file', x.url], x.url); eq(T.tuneOf(x).url, x.url); });
eq(T.read('(it’s on https://example.com/a_b.mp3)').url, 'https://example.com/a_b.mp3');
eq(T.read("https://example.com/Miri's_Dance.mp3").url, "https://example.com/Miri's_Dance.mp3");
eq(T.read('https://example.com/Fall_(Harp)').url, 'https://example.com/Fall_(Harp)');
T.MOODS.forEach(([k]) => ok(T.shelf(data.km, k).length >= 12, k));
eq(new Set(data.km.t.map((x) => x[0])).size, data.km.t.length, 'no piece twice');
ok(T.shelf(data.km, '', 'goblin').some((x) => /Goblin King/.test(x.name)));
ok(T.shelf(data.km, '', 'boss fight').length >= 12, 'the mood’s name finds it too');
eq(T.shelf(data.km, 'battle')[0], { name: 'Action', url: 'https://archive.org/download/KevinMacLeod_2019-04_Discography/Kevin%20MacLeod/Action%20Cuts/Kevin%20MacLeod%20-%2002%20-%20Action.mp3', dur: 195, who: 'Kevin MacLeod', lic: 'CC BY 4.0', page: 'https://incompetech.com/' });
data.tta.t.forEach((x) => { const r = T.read(data.tta.base + encodeURIComponent(x[2])); ok(x[1] && r.k === 'file' && r.who === 'Tabletop Audio', JSON.stringify(x)); });
eq(T.ambiences(data.tta, 'forest camp')[0].name, 'Wildwood Clan');
eq(T.ambiences(data.tta, 'zzzz').length, 0);
eq(T.ttaFile(data.tta, '538_Wildwood_Clan (1).mp3'), { name: 'Wildwood Clan', loop: 1, who: 'Tabletop Audio', lic: 'CC BY-NC-ND 4.0', page: 'https://tabletopaudio.com/' });
eq(T.ttaFile(data.tta, '01_Intro.mp3'), null);
eq(T.ttaFile(null, 'x.mp3'), null);

/* what the table's server saw on a page */
const P = 'https://music.example/dir/page.html';
eq(T.found(['a_song.mp3', '/b/two%20words.ogg', '//cdn.example/c.wav', 'https://cdn.example/d.m4a?x=1', 'with spaces.mp3'], P), [
  { name: 'a song', url: 'https://music.example/dir/a_song.mp3' }, { name: 'two words', url: 'https://music.example/b/two%20words.ogg' }, { name: 'c', url: 'https://cdn.example/c.wav' },
  { name: 'd', url: 'https://cdn.example/d.m4a?x=1' }, { name: 'with spaces', url: 'https://music.example/dir/with%20spaces.mp3' }]);
eq(T.found(['x.ogg', 'x.mp3', 'x.wav'], P).map((x) => x.url), ['https://music.example/dir/x.mp3'], 'each sound once, as mp3 when there is one');
eq(T.found(['y.mp3', 'y.ogg', 'y.mp3?v=2'], P).map((x) => x.url), ['https://music.example/dir/y.mp3']);
eq(T.found(['javascript:alert(1)//x.mp3', 'data:audio/mpeg;base64,AA.mp3', 'file:///x.mp3', 'a.png', 'page.html?f=a.mp3', '', null, 5, {}], P), []);
eq(T.found(null, P), []);
eq(T.found(['a.mp3'], 'junk'), []);
eq(T.found(['https://cdn.example/a.mp3']).length, 1);
eq(T.found(Array.from({ length: 500 }, (_, i) => i + '.mp3'), P).length, 200);
console.log(n + ' checks passed');
