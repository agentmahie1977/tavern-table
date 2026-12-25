/* Campaigns: everyone can start one and is the DM of it, and only there. Checked the same way against server.js and
   php/api.php (called from test_server.js and test_php.js; not run on its own).
   D is the owner of the table and a DM, P a player; snap(cookie, campaign) gives all a person is sent there. */
module.exports = async function campTests({ go, snap, check, D, P, dana, pip }) {
  const w = (c, cid, t, p, d) => go('POST', '/api/write?c=' + cid, { cookie: c, body: { t, p, d } });
  const read = async (c, cid, p) => (await go('GET', '/api/doc?c=' + cid + '&p=' + p, { cookie: c })).j.d;
  const camp = (c, body) => go('POST', '/api/campaigns', { cookie: c, body });
  const yes = async (name, pr) => check('campaigns, allowed: ' + name, (await pr).status === 200, (await pr).j);
  const no = async (name, pr) => check('campaigns, denied: ' + name, (await pr).status === 403, [(await pr).status, (await pr).j]);

  let r = await camp(P, { name: '  Pip’s own  ', desc: 'Pirates!', pic: 'pic:ship.2f6aa8', by: dana, dm: [dana] });
  const id = r.j.id;
  check('campaigns: a player starts one', r.status === 200 && /^c[0-9a-f]{10}$/.test(id), r.j);
  let c = await read(D, 'main', 'campaigns/' + id);
  check('campaigns: it says what it’s about and who runs it (never someone else’s name)', c && c.name === 'Pip’s own' && c.desc === 'Pirates!' && c.pic === 'pic:ship.2f6aa8' && c.by === pip && JSON.stringify(c.dm) === JSON.stringify([pip]), c);
  check('campaigns: everyone hears about it, whatever campaign they’re in', (await snap(D, 'main'))['campaigns/' + id] != null && (await snap(P, id))['campaigns/' + id] != null);

  // the DM there, a player everywhere else
  await yes('its DM draws a map', w(P, id, 'set', 'scenes/s1', { name: 'Harbor' }));
  await yes('its DM saves an encounter', w(P, id, 'set', 'encounters/e1', { name: 'Boarding party', mons: [] }));
  await yes('its DM writes a private note', w(P, id, 'set', 'dm/about', { notes: 'the captain is a ghost' }));
  await yes('its DM hides a monster', w(P, id, 'set', 'tokens/t1', { kind: 'monster', name: 'Ghost', hidden: 1, c: 1, r: 1 }));
  check('campaigns: its DM sees the encounters there', ((await snap(P, id))['encounters/e1'] || {}).name === 'Boarding party');
  await no('the player draws a map in the first campaign', w(P, 'main', 'set', 'scenes/zz', { name: 'x' }));
  check('campaigns: and sees no encounters there', !Object.keys(await snap(P, 'main')).some((p) => /^(encounters|dm)\//.test(p)));
  // the owner of the table is a player in it
  await no('the table owner draws a map there', w(D, id, 'set', 'scenes/s2', { name: 'x' }));
  let s = await snap(D, id);
  check('campaigns: the table owner is sent no secrets of it', s['scenes/s1'] && !s['encounters/e1'] && !s['dm/about'] && !s['tokens/t1'], Object.keys(s));
  check('campaigns: nor when asking for one', (await read(D, id, 'dm/about')) === null && (await read(D, id, 'tokens/t1')) === null);
  // a DM of one campaign isn't the DM of what belongs to all of them
  await w(D, 'main', 'set', 'homebrew/hcamp', { kind: 'feat', name: 'Dana’s feat', by: dana });
  await no('its DM changes other people’s homebrew', w(P, id, 'upd', 'homebrew/hcamp', { name: 'mine' }));
  await yes('its DM gives a kind of monster a picture', w(P, id, 'set', 'art/ghost', { img: 'pic:ghost' }));
  await w(D, 'main', 'del', 'homebrew/hcamp');
  await w(D, 'main', 'del', 'art/ghost');
  check('campaigns: its DM may look for sounds on a page', (await go('POST', '/api/sounds?c=' + id, { cookie: P, body: { url: 'not an address' } })).status === 400);
  check('campaigns: a player may not', (await go('POST', '/api/sounds?c=main', { cookie: P, body: { url: 'not an address' } })).status === 403);

  // what it's about
  const p = 'campaigns/' + id;
  await yes('its DM changes what it’s about', w(P, id, 'upd', p, { desc: 'Pirates and ghosts', pic: 'data:image/jpeg;base64,/9j/4AAQ', updated: 5 }));
  await yes('its DM puts it away, and back', w(P, 'main', 'upd', p, { arch: 5 }));
  await w(P, 'main', 'upd', p, { arch: 0 });
  for (const [name, d] of [['the name', { name: 'x' }], ['who made it', { by: dana }], ['something unknown', { boss: 1 }], ['a picture from another site', { pic: 'https://example.com/x.png' }],
    ['a picture that is a page', { pic: 'data:image/svg+xml;base64,PHN2Zz4=' }], ['a picture that breaks out', { pic: 'pic:a"onerror' }], ['a very long text', { desc: 'x'.repeat(2001) }],
    ['a DM who doesn’t exist', { dm: [pip, 'u-nobody'] }], ['no DM at all', { dm: [] }], ['a DM that isn’t a list', { dm: 'all' }], ['a strange date', { arch: 'yes' }]]) await no('writing ' + name, w(P, id, 'upd', p, d));
  await no('deleting it as a document', w(P, id, 'del', p));
  await no('a player changes the first campaign', w(P, 'main', 'set', 'campaigns/main', { desc: 'mine now' }));
  await no('writing about a campaign that isn’t there', w(D, 'main', 'set', 'campaigns/nope', { desc: 'x' }));
  await yes('the DM describes the first campaign', w(D, 'main', 'set', 'campaigns/main', { desc: 'Where it all began' }));
  check('campaigns: which still belongs to whoever is a DM here', (await w(D, 'main', 'upd', 'game/state', { pause: 0 })).status === 200);

  // names and the list
  await yes('its DM renames it', camp(P, { id, name: 'Ghost ship' }));
  await no('a player renames the first campaign', camp(P, { id: 'main', name: 'x' }));
  c = await read(D, 'main', p);
  r = await go('GET', '/api/campaigns', { cookie: D });
  check('campaigns: the new name is everywhere', c.name === 'Ghost ship' && c.desc === 'Pirates and ghosts' && r.j.campaigns.some((x) => x.id === id && x.name === 'Ghost ship') && !r.j.sums, [c, r.j]);
  await w(P, id, 'set', 'chars/h1', { name: 'Mog', race: 'human', cls: 'fighter', level: 3, owner: pip, portrait: 'pic:pirate', story: 'long' });
  await w(P, id, 'set', 'dates/d1', { at: 4102444800000, tz: 'Asia/Baghdad', rep: 'week', note: 'bring snacks', by: pip });
  await w(P, id, 'set', 'log/l1', { kind: 'chat', text: 'hi', by: pip, ts: 1234 });
  r = await go('GET', '/api/campaigns?sum=1', { cookie: D });
  s = (r.j.sums || {})[id] || {};
  check('campaigns: the overview tells who plays, when, and when they last did', s.heroes && s.heroes.length === 1 && s.heroes[0].id === 'h1' && s.heroes[0].name === 'Mog' && s.heroes[0].level === 3 && s.heroes[0].portrait === 'pic:pirate' && s.heroes[0].story === undefined
    && s.dates.length === 1 && s.dates[0].rep === 'week' && s.dates[0].note === undefined && s.last === 1234 && !!r.j.sums.main, r.j.sums);

  // another DM, and handing it over
  await yes('its DM takes someone along as DM', w(P, id, 'upd', p, { dm: [pip, dana] }));
  s = await snap(D, id);
  check('campaigns: who then sees everything', s['encounters/e1'] && s['dm/about'] && s['tokens/t1'], Object.keys(s));
  await yes('and draws maps', w(D, id, 'set', 'scenes/s2', { name: 'Cabin' }));
  await yes('one of them goes on alone', w(D, id, 'upd', p, { dm: [dana] }));
  await no('the other can’t draw any more', w(P, id, 'upd', 'scenes/s1', { name: 'x' }));
  await no('or take it back', w(P, id, 'upd', p, { dm: [pip] }));
  await no('or rename it', camp(P, { id, name: 'x' }));
  await no('or delete it', camp(P, { id, del: 1 }));
  s = await snap(P, id);
  check('campaigns: and is sent no secrets', !s['encounters/e1'] && !s['dm/about'] && !s['tokens/t1'] && s['chars/h1'], Object.keys(s));

  // deleting
  r = await camp(D, { id: 'main', del: 1 });
  check('campaigns: the first one stays', r.status === 400 && (await go('GET', '/api/doc?p=game/state', { cookie: D })).status === 200, r.j);
  await yes('its DM deletes it', camp(D, { id, del: 1 }));
  r = await go('GET', '/api/campaigns?sum=1', { cookie: P });
  check('campaigns: it’s gone from the list', !r.j.campaigns.some((x) => x.id === id) && !r.j.sums[id] && (await read(P, 'main', p)) === null, r.j);
  r = await go('GET', '/api/doc?c=' + id + '&p=scenes/s1', { cookie: D });
  check('campaigns: and its pages hear it is', r.status === 404 && r.j.code === 'not_found', r.j);
  check('campaigns: deleting it twice is no harm', (await camp(D, { id, del: 1 })).status === 404);

  // a table that was at home so far and comes in with a backup: its campaigns name a DM who has no account here
  r = await go('POST', '/api/restore', { cookie: D, body: { campaigns: [{ id: 'cfromhome', name: 'From home' }], tables: { main: { 'campaigns/cfromhome': { name: 'From home', dm: ['p-olddevice'], created: 5 } }, cfromhome: { 'scenes/s1': { name: 'Old map' }, 'encounters/e1': { name: 'Old fight', mons: [] } } } } });
  check('campaigns: one from another table comes in', r.status === 200, [r.status, r.j]);
  check('campaigns: whoever is a DM here runs it', ((await snap(D, 'cfromhome'))['encounters/e1'] || {}).name === 'Old fight');
  await yes('and draws a map in it', w(D, 'cfromhome', 'set', 'scenes/s2', { name: 'New map' }));
  await yes('and plays music in it', w(D, 'cfromhome', 'set', 'music/m1', { name: 'Rain', syn: 'rain', play: { on: 1, at: 5 } }));
  await no('a player stops that', w(P, 'cfromhome', 'upd', 'music/m1', { play: { on: 0 } }));
  check('campaigns: a player sees no secrets of it', !(await snap(P, 'cfromhome'))['encounters/e1']);
  await yes('it gets a DM who is here', w(D, 'cfromhome', 'upd', 'campaigns/cfromhome', { dm: [pip] }));
  await yes('who then runs the music', w(P, 'cfromhome', 'upd', 'music/m1', { play: { on: 0 } }));
  await no('and nobody else', w(D, 'cfromhome', 'upd', 'music/m1', { play: { on: 1 } }));
  await camp(D, { id: 'cfromhome', del: 1 });

  // a player can't fill the server with them; the owner tidies up
  const many = [];
  for (let i = 0; i < 10; i++) many.push((await camp(P, { name: 'No. ' + i })).j.id);
  r = await camp(P, { name: 'One too many' });
  check('campaigns: a player has ten at most', many.every(Boolean) && r.status === 400 && r.j.code === 'quota_exceeded', r.j);
  let gone = 0;
  for (const x of many) gone += (await camp(D, { id: x, del: 1 })).status === 200 ? 1 : 0;
  check('campaigns: the table owner may delete anyone’s', gone === 10, gone);
};
