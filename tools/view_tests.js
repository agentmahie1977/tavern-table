/* What each person may see and change, checked the same way against server.js and php/api.php
   (called from test_server.js and test_php.js; not run on its own). */
module.exports = async function viewTests({ w, ok, no, check, read, snap, D, P, dana, pip }) {
  const see = async (name, p, forP, forD) => {
    const a = await read(P, p);
    const b = await read(D, p);
    check('sees: ' + name + ' (player)', forP(a), a);
    check('sees: ' + name + ' (DM)', forD ? forD(b) : !!b, b);
    const s = await snap(P);
    const inSnap = s[p] || null;
    check('sees: ' + name + ' (player’s snapshot agrees)', JSON.stringify(inSnap) === JSON.stringify(a), [inSnap, a]);
  };
  const none = (x) => x === null;
  // DM notes and preparation
  await ok('DM writes a private note', w(D, 'set', 'dm/n1', { body: 'the butler did it' }));
  await see('DM note', 'dm/n1', none);
  await no('player writes a DM note', w(P, 'set', 'dm/n2', { body: 'x' }));
  await ok('DM saves an encounter', w(D, 'set', 'encounters/ev', { name: 'Ambush', mons: [] }));
  await see('saved encounter', 'encounters/ev', none);
  // what the campaign's page says, and what only its DM reads there
  await ok('DM writes notes for everyone', w(D, 'set', 'game/about', { notes: 'Bring snacks' }));
  await see('notes for everyone', 'game/about', (x) => x && x.notes === 'Bring snacks');
  await no('player changes them', w(P, 'upd', 'game/about', { notes: 'x' }));
  await ok('DM writes notes for the DM', w(D, 'set', 'dm/about', { notes: 'the mayor is a lich' }));
  await see('notes for the DM', 'dm/about', none);
  await no('player writes there', w(P, 'set', 'dm/about', { notes: 'x' }));
  // hidden tokens
  await ok('DM hides a monster', w(D, 'set', 'tokens/hid', { kind: 'monster', name: 'Assassin', c: 1, r: 1, hidden: 1 }));
  await see('hidden monster', 'tokens/hid', none);
  await ok('DM reveals it', w(D, 'upd', 'tokens/hid', { hidden: 0 }));
  await see('revealed monster', 'tokens/hid', (x) => x && x.name === 'Assassin');
  await ok('DM hides a player’s own hero', w(D, 'set', 'tokens/hpc', { kind: 'pc', char: 'cp', c: 1, r: 1, hidden: 1 }));
  await see('own hidden hero', 'tokens/hpc', (x) => x && x.char === 'cp');
  await ok('DM lets a player steer a monster', w(D, 'set', 'tokens/pet', { kind: 'npc', name: 'Wolf', c: 1, r: 1, hidden: 1, ctl: [pip] }));
  await see('hidden token they steer', 'tokens/pet', (x) => x && x.name === 'Wolf');
  await ok('player moves a token they steer', w(P, 'upd', 'tokens/pet', { c: 2 }));
  await ok('DM pauses movement', w(D, 'upd', 'game/state', { pause: 1 }));
  await no('player moves while movement is paused', w(P, 'upd', 'tokens/pet', { c: 3 }));
  await ok('player still changes other things while paused', w(P, 'upd', 'tokens/pet', { hp: 3 }));
  await no('player ends the pause', w(P, 'upd', 'game/state', { pause: 0 }));
  await ok('DM ends the pause', w(D, 'upd', 'game/state', { pause: 0 }));
  await ok('DM adds a hidden turn', w(D, 'set', 'init/hi', { name: 'Assassin', val: 21, dex: 4, tok: 'hid', hidden: 1, ts: 5 }));
  await see('hidden turn', 'init/hi', (x) => x && x.name === 'Someone' && x.val === 21 && !x.tok, (x) => x.name === 'Assassin');
  // rolls and whispers
  await ok('DM rolls in secret', w(D, 'set', 'log/s1', { kind: 'roll', by: dana, priv: 1, label: 'Secret', ts: 2 }));
  await see('secret roll', 'log/s1', none);
  await ok('player rolls to themselves and the DM', w(P, 'set', 'log/s2', { kind: 'roll', by: pip, to: ['dm'], label: 'Sneak', ts: 3 }));
  await see('roll sent to the DM', 'log/s2', (x) => x && x.label === 'Sneak', (x) => x && x.label === 'Sneak');
  await ok('player whispers to themselves', w(P, 'set', 'log/s3', { kind: 'chat', by: pip, to: [pip], text: 'note', ts: 4 }));
  await see('note to self', 'log/s3', (x) => x && x.text === 'note', (x) => x && x.kind === 'whisper' && !x.text);
  await ok('DM whispers to someone else', w(D, 'set', 'log/s4', { kind: 'chat', by: dana, to: ['u-someone'], text: 'psst', ts: 4 }));
  await see('someone else’s whisper', 'log/s4', none);
  await ok('player rolls for the DM’s eyes only', w(P, 'set', 'log/s5', { kind: 'roll', by: pip, to: ['dm'], sec: 1, label: 'Stealth', rolls: [{ t: 17 }], ts: 5 }));
  await see('own secret roll without its result', 'log/s5', (x) => x && x.sec && x.label === 'Stealth' && !x.rolls, (x) => x && x.rolls[0].t === 17);
  // journal
  await ok('DM keeps a handout hidden', w(D, 'set', 'journal/j1', { title: 'Map', body: 'secret', see: 'dm', by: dana }));
  await see('hidden handout', 'journal/j1', none);
  await ok('DM shows it to one player', w(D, 'upd', 'journal/j1', { see: [pip] }));
  await see('handout shown to them', 'journal/j1', (x) => x && x.body === 'secret');
  await no('player edits a handout they only read', w(P, 'upd', 'journal/j1', { body: 'mine' }));
  await ok('DM lets everyone edit', w(D, 'upd', 'journal/j1', { see: 'all', edit: 'all' }));
  await ok('player edits a shared page', w(P, 'upd', 'journal/j1', { body: 'ours', updated: 9 }));
  await no('player changes who sees it', w(P, 'upd', 'journal/j1', { see: 'dm' }));
  await no('player takes it over', w(P, 'upd', 'journal/j1', { by: pip }));
  await no('player deletes the DM’s page', w(P, 'del', 'journal/j1'));
  await ok('player keeps own notes', w(P, 'set', 'journal/j2', { title: 'Diary', body: 'x', see: [], by: pip }));
  await see('player’s own notes', 'journal/j2', (x) => x && x.title === 'Diary');
  await no('player writes a page as someone else', w(P, 'set', 'journal/j3', { title: 'X', by: dana }));
  // races and backgrounds can be shared like other homebrew
  for (const kind of ['race', 'background']) {
    await ok('player makes a ' + kind, w(P, 'set', 'homebrew/v' + kind, { kind, name: 'Made up ' + kind, by: pip }));
    await ok('player shares it', w(P, 'set', 'library/v' + kind, { kind, name: 'Made up ' + kind, set: '', by: pip, byName: 'X', at: 1, doc: { kind, name: 'Made up ' + kind, desc: 'Mine' } }));
    await ok('player takes it back', w(P, 'del', 'library/v' + kind));
    await ok('player deletes it', w(P, 'del', 'homebrew/v' + kind));
  }
  // things on the map
  await ok('player draws on the map', w(P, 'set', 'objs/o1', { k: 'draw', ly: 'map', scene: 's1', by: pip }));
  await no('player puts something on the DM’s layer', w(P, 'set', 'objs/o2', { k: 'draw', ly: 'gm', scene: 's1', by: pip }));
  await no('player places a light', w(P, 'set', 'objs/o3', { k: 'light', ly: 'map', scene: 's1', by: pip }));
  await ok('DM places a trap', w(D, 'set', 'objs/o4', { k: 'trap', ly: 'gm', scene: 's1', by: dana }));
  await see('trap on the DM’s layer', 'objs/o4', none);
  await no('player removes the trap', w(P, 'del', 'objs/o4'));
  await ok('DM turns players’ drawing off', w(D, 'upd', 'game/state', { opts: { draw: 0 } }));
  await no('player draws while that’s off', w(P, 'set', 'objs/o5', { k: 'draw', ly: 'map', scene: 's1', by: pip }));
  await ok('player removes own drawing anyway', w(P, 'del', 'objs/o1'));
  await ok('DM turns it on again', w(D, 'upd', 'game/state', { opts: { draw: 1 } }));
  // macros, tables, music, files
  await ok('player keeps a private macro', w(P, 'set', 'macros/a1', { name: 'Hit', text: '1d20', by: pip, vis: 'me' }));
  await see('private macro', 'macros/a1', (x) => !!x, none);
  await no('player edits the DM’s macro', w(D, 'set', 'macros/a2', { name: 'X', text: '1', by: dana, vis: 'all' }).then(() => w(P, 'upd', 'macros/a2', { text: '2' })));
  await see('shared macro', 'macros/a2', (x) => !!x);
  await ok('DM makes a roll table', w(D, 'set', 'rolltables/t1', { name: 'Loot', rows: [], vis: 'dm', by: dana }));
  await see('hidden roll table', 'rolltables/t1', none);
  await no('player writes a roll table', w(P, 'set', 'rolltables/t2', { name: 'X', by: pip }));
  await ok('DM adds a track', w(D, 'set', 'music/m1', { name: 'Boss theme', by: dana, url: 'https://example.com/a.mp3', who: 'Ann', lic: 'CC BY 4.0', list: 'Act 3: the betrayal', o: 2, play: { on: 0 } }));
  await see('track that isn’t playing', 'music/m1', none);
  await ok('DM plays it', w(D, 'upd', 'music/m1', { play: { on: 1, at: 5 } }));
  await see('track that is playing, without its playlist’s name', 'music/m1', (x) => x && x.play.on === 1 && x.url && x.who === 'Ann' && !('list' in x), (x) => x && x.list === 'Act 3: the betrayal');
  // the music is the DM's alone
  await no('player stops the music for everyone', w(P, 'upd', 'music/m1', { play: { on: 0 } }));
  await no('player moves it to another spot', w(P, 'upd', 'music/m1', { play: { on: 1, at: 99, pos: 30 } }));
  await no('player makes it louder for everyone', w(P, 'upd', 'music/m1', { vol: 1 }));
  await no('player puts on something else', w(P, 'set', 'music/m2', { name: 'Mine', by: pip, url: 'https://example.com/b.mp3', play: { on: 1, at: 5 } }));
  await no('player writes over it', w(P, 'set', 'music/m1', { name: 'Mine', by: pip, url: 'https://example.com/b.mp3', play: { on: 1, at: 5 } }));
  await no('player deletes it', w(P, 'del', 'music/m1'));
  await no('player changes how the playlist goes on', w(P, 'upd', 'game/state', { pl: { x1: { mode: 'shuffle', seen: [] } } }));
  await ok('DM stores a file', w(D, 'set', 'files/f1', { name: 'Dragon', by: dana }));
  await see('art library', 'files/f1', none);
  // cards
  await ok('DM makes a deck', w(D, 'set', 'decks/d1', { name: 'Tarot', cards: [{ id: 'a' }, { id: 'b' }], left: ['a', 'b'], disc: [], open: 0, by: dana }));
  await no('player draws from a closed deck', w(P, 'upd', 'decks/d1', { left: ['b'] }));
  await ok('DM opens the deck', w(D, 'upd', 'decks/d1', { open: 1 }));
  await ok('player draws', w(P, 'upd', 'decks/d1', { left: ['b'] }));
  const was = (r) => r.status + ' ' + ((r.j && r.j.code) || '');
  await ok('DM shuffles', w(D, 'upd', 'decks/d1', { left: ['a', 'b'] }));
  await ok('player draws, seeing the newest pile', w(P, 'upd', 'decks/d1', { left: ['b'] }, { was: { left: ['a', 'b'] } }));
  let late = await w(D, 'upd', 'decks/d1', { left: ['a'] }, { was: { left: ['a', 'b'] } });
  check('a draw from a pile that has changed is refused', was(late) === '409 changed', was(late));
  late = await w(P, 'upd', 'dm/n1', { body: 'x' }, { was: { body: 'guess' } });
  check('that check says nothing about hidden things', late.status === 403, was(late));
  await no('player changes the cards', w(P, 'upd', 'decks/d1', { cards: [] }));
  await ok('player keeps a hand', w(P, 'set', 'hands/' + pip, { owner: pip, cards: { k1: { k: 'd1', c: 'a' } } }));
  await ok('DM keeps a hand', w(D, 'set', 'hands/' + dana, { owner: dana, cards: { q1: { k: 'd1', c: 'b' }, q2: 0 } }));
  await see('someone else’s hand', 'hands/' + dana, (x) => x && x.n === 1 && !x.cards);
  await ok('player hands over a card', w(P, 'upd', 'hands/' + dana, { cards: { k9: { k: 'd1', c: 'a' } } }));
  await no('player takes a card from someone', w(P, 'upd', 'hands/' + dana, { cards: { q1: 0 } }));
  await no('player empties someone’s hand', w(P, 'set', 'hands/' + dana, { owner: dana, cards: {} }));
  await no('player deletes someone’s hand', w(P, 'del', 'hands/' + dana));
  // the next game: the DM sets it, everyone answers for themselves only
  const at = Date.now() + 864e5;
  await ok('DM sets the date of the next game', w(D, 'set', 'dates/g1', { at, tz: 'Asia/Baghdad', note: 'Bring snacks', by: dana, ans: {} }));
  await see('the next game', 'dates/g1', (d) => d && d.at === at && d.note === 'Bring snacks');
  await ok('player says they can come', w(P, 'upd', 'dates/g1', { ans: { [pip]: { v: 'y', n: 'Pip', at } } }));
  await see('their own answer', 'dates/g1', (d) => d && d.ans && d.ans[pip] && d.ans[pip].v === 'y');
  await ok('player changes their mind', w(P, 'upd', 'dates/g1', { ans: { [pip]: { v: 'n', n: 'Pip', at } } }));
  await no('player answers for someone else', w(P, 'upd', 'dates/g1', { ans: { [dana]: { v: 'n', n: 'Dana', at } } }));
  await no('player moves the date', w(P, 'upd', 'dates/g1', { at: at + 1 }));
  await no('player writes something odd as an answer', w(P, 'upd', 'dates/g1', { ans: { [pip]: { v: 'y', n: 'Pip', at, html: '<b>' } } }));
  await no('player answers with a made-up word', w(P, 'upd', 'dates/g1', { ans: { [pip]: { v: 'later', n: 'Pip', at } } }));
  await no('player sets a date', w(P, 'set', 'dates/g2', { at, by: pip, ans: {} }));
  await no('player deletes the date', w(P, 'del', 'dates/g1'));
  await ok('DM deletes the date', w(D, 'del', 'dates/g1'));

  // shops
  await ok('DM stocks a shop', w(D, 'set', 'shops/p1', { name: 'Smithy', vis: 'dm', open: 1, items: [{ n: 'Sword', q: 2 }], by: dana }));
  await see('shop that isn’t shown', 'shops/p1', none);
  await no('player buys from a shop that isn’t shown', w(P, 'upd', 'shops/p1', { items: [{ n: 'Sword', q: 1 }] }));
  await ok('DM shows the shop', w(D, 'upd', 'shops/p1', { vis: 'all' }));
  await ok('player buys', w(P, 'upd', 'shops/p1', { items: [{ n: 'Sword', q: 1 }] }));
  await no('player renames the shop', w(P, 'upd', 'shops/p1', { name: 'Mine' }));
  // doors
  const walls = [[0, 0, 70, 0], [70, 0, 70, 70, 'd'], [70, 70, 140.5, 70, 's'], [0, 70, 70, 70, 'l']];
  await ok('DM draws walls and doors', w(D, 'set', 'scenes/dr', { name: 'Hall', walls }));
  await see('secret door', 'scenes/dr', (x) => x && x.walls[2].length === 4 && x.walls[1][4] === 'd' && x.walls[3][4] === 'l', (x) => x.walls[2][4] === 's');
  await ok('player opens a door', w(P, 'upd', 'scenes/dr', { open: { '70_0_70_70': 1 } }));
  await ok('player closes it', w(P, 'upd', 'scenes/dr', { open: { '70_0_70_70': 0 } }));
  await no('player opens a locked door', w(P, 'upd', 'scenes/dr', { open: { '0_70_70_70': 1 } }));
  await no('player opens a wall that may be a secret door', w(P, 'upd', 'scenes/dr', { open: { '70_70_140.5_70': 1 } }));
  await no('player renames the scene', w(P, 'upd', 'scenes/dr', { name: 'Mine', open: { '70_0_70_70': 1 } }));
  await ok('DM opens the secret door', w(D, 'upd', 'scenes/dr', { open: { '70_70_140.5_70': 1 } }));
  await see('open secret door', 'scenes/dr', (x) => x && x.walls[2][4] === 'd');
  // heroes left for someone to take
  await ok('DM makes a hero for anyone', w(D, 'set', 'chars/free', { name: 'Spare', owner: '', claim: 1 }));
  await no('player edits it without taking it', w(P, 'upd', 'chars/free', { hp: 3 }));
  await ok('player takes it', w(P, 'upd', 'chars/free', { owner: pip, claim: 0 }));
  await ok('player edits it now', w(P, 'upd', 'chars/free', { hp: 3 }));
  for (const [p] of [['tokens/hid'], ['tokens/hpc'], ['tokens/pet'], ['init/hi'], ['scenes/dr'], ['chars/free'], ['encounters/ev']]) await ok('DM tidies up ' + p, w(D, 'del', p));
};
