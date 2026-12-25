# Tavern Table

A virtual tabletop for D&D 5e, for a private group of friends (not commercial). Battle map with
uploaded maps and grid calibration, live token movement, spell area templates (circle, cone,
square, line), a 5e character builder and sheet, an SRD encounter builder with difficulty
ratings, initiative tracking, and a shared dice log.

## Layout

- `src/` — the app, plain JS with no framework or bundler
  - `core.js` — pure game logic: dice parser/roller, 5e character derivation, encounter XP math,
    template geometry (which squares an area covers). No DOM; unit-tested in Node.
  - `store.js` — shared state. Uses the claude.ai artifact capabilities `db` (shared documents),
    `room` (presence: who is here, live drags, pings, rulers) and `user` (identity) when present.
    Without them it falls back to **solo mode**: localStorage plus BroadcastChannel, so tabs in
    one browser sync but other devices don't. All writes go through one queue per document.
    View-only viewers' writes are relayed through presence to an open writer's page.
  - `map.js` — the board: pan/zoom/pinch, grid, tokens, templates, ruler, pings, HUD. News from the store never draws by itself: it says what is due
    (`need('tokens', 'hud')`) and `settle()` draws it once, with the next picture on the screen. What `Board` hands out catches up first (`now(fn)`).
  - `dice.js` (`Dice5`) — the full dice language and the text side of macros. No DOM. Plain rolls still use `Core.roll`.
  - `geo.js` (`Geo`) — square/hex/iso grids, walls and doors, light and sight, measuring, Universal VTT files. No DOM.
  - `layers.js` — everything on the map that isn't a token: drawings, text, pictures, areas, lights, walls, fog brush,
    pins, traps; picking several things, undo, copy/paste, shortcuts. `map.js` calls it through `Board.hooks`; `Board.x` is shared.
  - `fx.js` (`Fx`) — magic effects as particles; they travel with presence. People's own effects live in `LS tt.fxOwn`.
  - `ui.js` — the shell and the shared kit (`UI.kit`): combat, homebrew, people/settings, stat blocks, putting monsters on the map (`deployMonsters`).
  - `hero.js` (`Hero`) — hero list, sheet, spells, inventory, printing. `builder.js` (`Builder`) — the step-by-step builder and level-up.
  - `sound.js` (`Sound`: blips, the app's own ambience, this device's volumes; `Dice3D`), `chat.js` (`Chat`), `table.js` (`Table`: journal,
    macros, cards, roll tables, shops, rules search, art, move), `scenes.js` (`Scenes`), `token.js` (`Tokens`: everything one token can be).
  - `tunes.js` (`Tunes`) — what a music link is and how it plays, where a track is now, what comes next, searches, licences. No DOM, no network.
  - `jukebox.js` (`Jukebox`) — plays on this device what `music/*` says is on: files, the small window `#tune` for YouTube and SoundCloud, the
    app's own sounds; volume, fades, the first tap, one window per browser. `music.js` (`Music`) — the Music tab, "Add music", playlists, uploads.
  - `loot.js` (`Loot`) — random treasure and shop stock. No DOM; own tables and prices, no book text. `Table` shows it.
  - `dates.js` (`Dates`) — the next game: the pill in the top bar, who can come, calendar files. The date math is in `core.js`.
  - `camps.js` (`Camps`) — the Campaigns section, its own pages over the table: the list ("My campaigns") and the open campaign's page (what it's
    about, heroes, players and who's DM, next game, notes, invite link), starting, joining, putting away, deleting.
  - `encounter.js` (`Encounters`) — the Encounter tab: saved fights as cards and the builder. The math is in `core.js`.
  - `pics.js` (`Pics`) — the ready-made pictures: ids, picture from a name, the shelves in the pickers; also the signs of conditions and classes
    (`mark(key)`, `forClass()`; `pic:k-<key>`, list `mk` in `data/pictures.json`). A sign's drawing stands on the page once, everything else names it.
  - `app.js` (`App`) — the table as an app: service worker, new versions, "Put it on your phone", the note while the table can't be reached.
  - `main.js` — boot.
  - `style.css`, `body.html` — styles (its first lines are the rules of the look) and markup shell. `#i-sign` in `body.html` is the app's logo.
  - `icons.html` — the signs on buttons and tabs, written by `tools/prep_icons.js`; a page uses one with `icon('name')`.
- `data/` — SRD 5.1 content compacted to JSON (`rules`, `spells`, `monsters`, `features`, `gear`: equipment with text, tools,
  starting kits; `compendium`: magic items and rules text for the search), fetched at runtime from `data/*.json`.
  Also `pictures` (creature icons from game-icons.net, CC BY 3.0), `scenery` (our own drawings of things for the map) and `tunes` (names and
  addresses of free music, no sounds).
  A new data file goes into `DATA` in build.py, `DATA_FILES` in server.js and `FILES` in app.js (not `tunes`: links are no use offline).
- `app/` — `sw.js` (the service worker), `manifest.webmanifest`, `head.html` (head tags of the hosted pages), the icons, `icon-share.png` (the picture
  under a link in a chat) and the letters (`font-*.woff2`; `%FONTS%` in `head.html` becomes their version). build.py copies them into `docs/` and
  `dist-php/`; server.js serves them. Not on claude.ai: there the letters come from Google Fonts. Lines with `fonts.googleapis.com` or
  `name="claude:` are for claude.ai only; build.py and server.js both leave them out.
- `server.js` — self-hosted mode, plain Node.js with no dependencies: serves the page and `data/`,
  keeps the shared documents in `table-data/` (map pieces as files), pushes changes and presence over
  server-sent events. `store.js` detects it (`api/hello`) when not inside claude.ai, so one build runs
  in three modes: claude.ai capabilities, self-hosted server, or solo. See `HOSTING.md`.
  `--accounts` (public VPS behind HTTPS, with `--trust-proxy`): server-side accounts (scrypt, `users.json`,
  `tt_session` cookie), the first account is owner/admin + DM, and `applyWrite(t, op, user)` enforces
  per-collection permissions (`allowed()`); the client shows `signInScreen()` before boot (`S.accountsMode`).
- `php/` — shared web hosting mode (PHP 7.4+, pdo_sqlite, no Node): `api.php` mirrors server.js's API
  (same routes, JSON shapes, `allowed()` rules, campaigns, global paths, accounts with bcrypt + `tt_session`)
  over one SQLite file (WAL) in `tt-data/`; live updates are polling (`api/poll?since=&ps=&peer=&pv=2` → changed
  docs since a sequence number + peers, which `pv=2` leaves out while `pseq` is unchanged; `api/leave`).
  Presence goes up at most every ~200 ms in poll mode (`conn.presenceMs`); polls slow down after 2 minutes of
  quiet and wake on local input. Map pieces (`api/doc?p=mapchunks/…`) are sent cacheable (immutable). `api/hello` says `transport:"poll"` and the page uses
  `pollConn` (same shape as `serverConn`). `.htaccess` rewrites `api/x` → `api.php?r=x`; without mod_rewrite
  the page falls back to `api.php?r=` (`apiUrl()`). A server.js `table-data/` put in `tt-data/` is imported
  once (accounts too). `config.sample.php` (accounts, invite_code, data_dir, poll timing); `router.php` stands
  in for `.htaccess` under `php -S`. See `SHARED-HOSTING.md`.
- `dist-php/` — the ready-to-upload shared-hosting folder, written by `tools/build.py`. Commit it.
- `vendor/peerjs.min.js` — PeerJS (MIT) for online play: the host's browser runs a hub over its solo
  storage (`makeHub`), guests join with `#join=<room>` links; both reuse `serverBackend`/`serverRoom`.
  `?broker=host:port/path&broker_secure=0` picks a different PeerJS broker (tests use a local one).
- `docs/` — the GitHub Pages website, written by `tools/build.py` (full page + data + vendor). Commit it.
- `index.html` — built output (page content only, program included; claude.ai adds the doctype/head skeleton).
- `docs/app/tavern.js`, `dist-php/app/tavern.js` — the program of the hosted pages, a file of its own, so browsers keep it already read. The first
  line names its version (`TT_V`); `app/head.html` starts it after the first picture and asks again when an older one came. server.js cuts the same
  file out of `index.html`.
- `tools/`
  - `build.py` — concatenates `src/*`, makes it small with esbuild (`ESBUILD=<path>`, else `npx esbuild`; without either it warns and leaves the code
    readable; `TT_PLAIN=1` leaves it readable on purpose, for profiles) and writes `index.html`, and puts a hash of `data/` + `vendor/` into
    store.js's `BUILD_V` (the page asks for `data/x.json?v=<hash>`, which `.htaccess` caches as immutable).
  - `bench.js` — how fast it is: opening, playing on a full campaign, the panels, both servers (`--only first,again,play,panels,node,php`,
    `--json out.json`, `--compare before.json after.json`, `--profile`, `--split`, `--root <another copy>`). Run it alone: anything else running
    spoils the numbers. Compare only numbers taken on the same day.
  - `test_core.js` — Node unit tests for `core.js` (run: `node tools/test_core.js`). `test_dice.js`, `test_geo.js`: the same for those files.
  - `test_rules.js` — book entries that come in whole (dice, options, full text, missing parts named) and what they do on a hero; made-up book only.
  - `view_tests.js` — what each person may see and change; called by test_server.js and test_php.js so both servers are held to the same list.
  - `check_table.js [--php]` — two accounts, DM on a computer and a player on a phone: chat, whispers, secret rolls, journal, book import, cards,
    shops, taking a hero, split party, doors, turn order, music, the watching window.
  - `check_map.js [--phone]` — every map tool with real drags and taps, and a Universal VTT import.
  - `check_modes.js` — play without a server: solo on a phone, and three simulated people on claude.ai, one view-only (`mock_claude.js`).
  - `check_online.js` — "Play online" with a host and two friends through a local lobby (`npm i peer`, or `PEER_PATH`): two people reaching for
    one card or the last potion, lost first words, a lobby that drops out, a changed network, the host reloading mid-move, the host gone for good.
  - `check_inventory.js` — the inventory on a phone. The Playwright checks take `CHROMIUM_PATH` / `CHROMIUM_ARGS` when Playwright has no browser of its own.
  - `check_app.js [--php]` — the app: opening without the server, coming back, new versions, signing out, a table that doesn't answer.
  - `check_extras.js` — random treasure and shops, the next game, ready-made pictures, the printed sheet, and panels that keep what didn't change
    (on `docs/`).
  - `check_music.js [--phone | --server | --php]` — the music: website on a computer, on a phone, a DM and a player at each server. YouTube,
    SoundCloud, archive.org and sound files are stand-ins in the script, so it needs no internet.
  - `check_campaigns.js [--server | --php | --online]` — the Campaigns section: on this device (computer and phone), a DM and players at each
    server, and through "Play online". `check_encounters.js` — the encounter builder on a computer and a phone.
  - `camp_tests.js` — who may start, change and delete a campaign; called by test_server.js and test_php.js.
  - `sound_tests.js` — looking for sounds on a page (`api/sounds`): one list of cases for test_server.js and test_php.js, with a made-up internet.
  - `test_loot.js`, `test_tunes.js` — unit tests for `loot.js` and `tunes.js`. `make_icons.js` draws the app icons from `#i-sign`.
  - `prep_icons.js` — writes `src/icons.html`: `SVGO_PATH=… node tools/prep_icons.js <@iconify-json/game-icons>/icons.json`.
  - `prep_tunes.py` — writes `data/tunes.json` from two lists it names at the top.
  - `prep_pictures.js` — writes `data/pictures.json` and `data/scenery.json` from the @iconify-json/game-icons package and `map_art.js`
    (our drawings, 100 units to a square): `SVGO_PATH=… node tools/prep_pictures.js <icons.json>`.
  - `test_server.js` — server.js accounts mode and permissions (run: `node tools/test_server.js`).
  - `check_accounts.js` — Playwright (Node) check of two people at an `--accounts` server. `--php` [`--no-rewrite`]:
    the same at `php/api.php` (serves `dist-php/`).
  - `test_php.js` — php/api.php: the test_server.js cases plus polling, presence, restore, server.js import.
  - `check_library.js` — jsdom check of the homebrew library with two accounts at the PHP backend (`npm i jsdom`).
  - `check.py` — the older Python version of `check_modes.js`; it still clicks through the hero form from before `builder.js`.
  - `prep_srd.py` — regenerates `data/` from the 5e-bits/5e-database repo
    (`python3 tools/prep_srd.py <5e-database>/src/2014/en data`).

## Commands

```bash
python3 tools/build.py          # rebuild index.html after editing src/
node tools/test_core.js         # logic tests (also test_dice.js, test_geo.js, test_rules.js, test_loot.js, test_tunes.js)
node tools/test_php.js          # shared-hosting backend (needs php with pdo_sqlite)
php -S 127.0.0.1:8000 -t dist-php php/router.php   # try the PHP version locally
node tools/check_table.js       # browser checks (need Playwright for Node; also check_map.js, check_modes.js, check_accounts.js, check_online.js, check_app.js, check_extras.js, check_music.js, check_campaigns.js, check_encounters.js)
python3 -m http.server -d docs  # then open http://localhost:8000/ (solo mode)
```

## Speed

- One picture, one drawing: never draw from a `Store.on` handler in the map, call `need(…)`. Panels go through `schedule(id)`.
- Don't read sizes (`getBoundingClientRect`, `scrollHeight`, `offsetWidth`) after changing the page: the browser lays everything out again on the
  spot. In the board, things that must measure go into `later`.
- A token that didn't change is skipped (`el._doc`), its place and its look are apart (`el._at`, `el._sig`). Who moves a token's element by hand calls
  `byHand(el)`.
- On the map no blur, no `overflow: hidden` on tokens, no endless animation: each makes every step of a move or zoom dearer.
- The hero, encounter and combat panels keep what stays the same (`renew()` in ui.js): a lost hit point writes one card, not the sheet. So never put a
  listener on a single element in there (it would be added again each time); `act`, `input` and `change` of the panel hear everything.
- No `:has()` in style.css: it is worked out again whenever a panel is written. A class on `body` says it (`has-sheet`, `wide-side`, `no-side`, `has-macros`).
- Lists that grow (the chat) are kept line by line (`fill` + `data-kept` in a panel). A hidden panel stays laid out (`content-visibility`).
- `Intl` formatters are made once and only when first needed. `Geo.eye()` answers for single squares; what a token or light sees is kept until the
  walls near it change (`Geo.sameWalls`).

## Look

- A dark grey frame (top bar, tool rail, tabs, turn order) that is the same by day and by night, and paper panels, light or dark. The default is what the
  device is set to; People and settings changes it (`tt.theme`: `dark` / `light` / `auto`). `TT_LOOK()` in build.py puts it on the page before anything
  is drawn. Try every change in both, on a computer and on a phone.
- One accent, red (`--red`): the main button of a place (one each), what's open, whose turn it is, headings of stat blocks. Chosen = ink and paper turned
  around. Danger = a normal button with red letters (`--red-ink`).
- Sections: a heading with a line under it, and space. Lists: thin lines. A box only for what one taps as a whole or fills in like a field.
- Letters: `--font-ui` for everything, nothing under 13 px (tab labels on a phone 12); `--font-title` only for names and titles from 21 px up.
- Never: gradients to look at, glow, blur, glass, pills, stripes at a box's edge, emoji as icons, a sparkle, all capitals, everything in the middle,
  buttons that float, movement that never ends, big empty words. They make a page look machine-made.
- Signs are solid shapes in the color of the text (`icon()`, `condSign()`, `emblem()`), pictures come from `Pics`. No emoji in the interface.
- Words on the screen: short, plain, what happens when one taps. Some players have dyslexia.

## Conventions

- Escape all user text: build HTML with the `html` tagged template in `ui.js` (auto-escapes);
  wrap trusted markup in `raw()`.
- Nested objects merge on `update`, so to reset a map like spell slots write zeros
  (`zeroKeys()`), not `{}`.
- Campaigns: `S.camp` ("main" keeps the original storage). Solo/host storage keys get `:<id>`;
  the server keeps `table-data/campaigns/<id>/`; claude.ai prefixes paths with `camp/<id>/`.
  Presence carries `cp` so people in other campaigns are filtered out.
- What a campaign is about: `campaigns/<id>` (game-wide, live as `S.camps`) = `{name, desc, pic, by, dm: [account ids], created, arch}`.
  `Store.campOf(c)` lays the newest version over a list entry. Notes: `game/about` `{notes}` (everyone reads, the DM writes) and `dm/about` (DM only).
  `api/campaigns?sum=1` (`Store.campaignSums()`) = who plays, dates, last played, and the invite code for a DM.
- Each campaign has its own DM: whoever is in `dm`, and where that names nobody (older campaigns), whoever has the table's DM role. `S.dm` is about
  the open campaign. In accounts mode `runs()` (server.js) / `runs_it()` (php/api.php) decide; what belongs to every campaign (global paths) still needs
  the table's DM role. Everyone with an account may start one (10 each, 50 in all) and is its DM. The owner may change and delete any.
- Who has the table's DM role: in accounts mode the account's `dm`; in solo and at a server with only a password whoever says so in People and
  settings (at a password server it asks first when there is a DM already). At a friend's online table and on claude.ai nobody chooses it
  (`Store.visiting()`): it's the host / the page's owner, on every device they're signed in on (`S.p2p.host`, from the host's `hello`), and whoever
  the campaign names. A visitor's page never writes `tt.role`: that is what they are at their own table.
- In `dm`, names without an account at this server don't count (a campaign that came with a backup from another table), else nobody could run it.
- A deleted campaign: server.js moves its folder to `table-data/deleted/`, php/api.php and the other modes remove it for good.
- Invite links: `?c=<campaign>#invite`, with `=<code>` where new accounts need one; `#join=<room>` for "Play online". `Core.inviteFrom()` reads a pasted one.
- Encounters: `encounters/<id>` = `{name, sum, note, mons: [{i, n, hp?}], updated, played?}`. What's in the builder and not saved yet stays on the
  device: `LS tt.enc` (main campaign), `tt.enc:<campaign>`, `tt.enc@<room>` (DM at a friend's online table). `Core.fitsParty()` = is it worth
  offering to this party; `Core.fillEncounter()` = a random fight of a wanted difficulty (null when there is none). Words on screen: "Very easy" is
  `Core`'s `Trivial`.
- Homebrew (`homebrew/*`, field `kind`): feat, item, spell, monster, subclass, class, race, background. `Core.*FromHomebrew`
  / `homebrewClass` convert them to SRD shapes; `mergeHomebrew()` in store.js builds `Data.rules`, `spells`,
  `monsters`, `features` from `Data.srd` + homebrew. `featsFor(ch)` = feats + equipped (and attuned) items +
  homebrew class/subclass features up to the hero's level; their effects go through `Core.derive`.
- Homebrew is game-wide: `isGlobalPath()` keeps `homebrew/*` out of campaign prefixes (claude.ai), in
  the main storage (`splitBackend` for solo/host) and in the main server table (`isGlobal` in server.js).
- SRD class mechanics live in `Core.builtinSources` / `classActions` as the same effect sources homebrew
  uses (Rage, Reckless Attack, Champion, Magical Secrets, Lore, Life domain, fighting styles via `c.styles`).
  Choices a feature or feat asks for are `d.choices`; the player's picks are `c.picks[effectKey]`.
- Action economy: `d.abilities` (act: action/bonus/reaction/other, cost tracker `res` + `n`, roll, note) from
  `SRD_USE` (SRD features), SRD option lists (`srdOptionSources`: Metamagic, invocations, pact boon, Hunter,
  dragon ancestor, Land), class actions, and homebrew feats/items/features/options with `act`/`costRes`/`costN`.
  "Choose from options" is the `options` effect (`expandOptions`); costs resolve to trackers by name.
- Accounts (`accounts/*`, global): name + salted, stretched SHA-256 PIN hash (pure JS, works on plain-http
  LAN servers). `LS tt.acct` = account id = `S.me.pk`; the first account on a device reuses the device's pk so
  its heroes move in. Account keeps name, color, dm, playing[campaign]. Automated browsers (navigator.webdriver)
  skip the sign-in prompt unless the address has `?acct`.
- Backup/restore: `Store.backup()`/`restore()` cover every campaign (server `api/backup`/`api/restore`,
  claude.ai db reads, or this device's localStorage + IndexedDB). Homebrew export/import never overwrites.
- Book import (Homebrew > Import from a book): the app reads one set JSON file
  (`{"type":"tavern-table-book","v":1,"book","origin","items":[{kind,name,...}]}`); `Core.bookPrompt()` is the
  copyable instructions for making that file (by hand or with any AI chat, outside the app; the site calls no AI),
  `Core.parseBookAnswer()` reads it (code fences, trailing commas, cut-off answers), `Core.bookEntry()` turns one
  item into a homebrew doc. Official-book entries get `vis: 'me'`: the client hides others' private docs, and in
  accounts mode server.js and php/api.php don't send them to anyone else (`hiddenFrom` / `hidden_text`).
  Admin backups still include them.
- Heroes using someone's private entries: the device that can see them saves the finished numbers in the hero as
  `ch.snap` (a JSON string, so updates don't merge into it; `writeSnaps()` in store.js, `Core.snapDerived()` drops the
  entries' text). `Store.derived()` lays it over its own result where an entry is missing (`d.snapBy`); such a hero's
  class can't be edited in the builder by others (`Store.hiddenClass()`). A new field in `derive()` that sheets
  show must be added to `SNAP_KEYS` (and bump `SNAP_V`).
- Books come in whole: `Core.bookGaps()` names what an entry talks about but didn't bring (options, dice, trackers, text, levels) and the review
  shows it; of two answers for one entry the more complete one counts; "Replace" keeps the entry's id, so heroes keep using it.
  `d.picked` carries the names of chosen options to people who can't see the entry.
- Homebrew campaigns: a homebrew doc may carry `camps` (campaign ids); then only those campaigns use it
  (`Store.hbIn(f, cid)`, used by `mergeHomebrew()` and the Homebrew list). No `camps` = every campaign (older entries,
  hand-made ones). Book imports default to the campaign that's open ("Use these entries in"); the editor's "Used in"
  chips change it.
- Homebrew library (Homebrew > Homebrew library): `library/<id of the homebrew entry>` (global) =
  `{kind, name, set (book title), by, byName, at, doc}`; sets group by sharer + `set`. Only the maker shares, only
  homebrew: never `origin: 'official'`, never a doc with `vis`, never a library copy (`from`). server.js and
  php/api.php check this before the DM shortcut (`libraryAllowed` / `library_allowed`: the homebrew entry must exist,
  be the sharer's, not official, not a copy); the sharer or the table owner (admin) deletes. "Add" (`Act.libAdd`)
  makes the person's own copy `{…doc, by, from: <library id>, camps: [cid]}` and re-points `hb-<id>` links (a
  subclass's class, a spell's classes) at the copies in that campaign. Taking an entry off never touches copies.
- Monster pictures: `art/<monsterId>` (global) or a homebrew monster's `img`; `Store.monImg()`.
- Trackers: `reset` short/long/dawn/never/none + `regain` (number or dice); `Core.restRecovery()`.
- Inventories: hero `ch.inv` [{id, n, q, note, hb, eq, at}] and `ch.coins`; party items `party/*`,
  party coins `game/state.coins`.
- Shared document paths: `game/state`, `scenes/*`, `tokens/*`, `templates/*`, `chars/*`,
  `init/*`, `encounters/*`, `homebrew/*`, `library/*`, `log/*`, `mapchunks/*` (map images in ~190 KB base64 pieces),
  `objs/*` (things on the map, `k` = draw/text/img/shape/light/pin/trap, `ly` = map/tok/fore/gm), `journal/*` (`see`/`edit` = 'dm' | 'all' | [account ids]),
  `dm/*` (DM only: notes `j-<page>`, `t-<token>`), `macros/*`, `rolltables/*`, `decks/*`, `hands/<account>`, `shops/*`, `music/*`, `files/*` (art and music files), `dates/*` (when we play next).
- Hidden things never leave the server in accounts mode: `viewFor()` in server.js and `view_text()` in php/api.php cut every document down to what
  a person may see (hidden tokens, DM layer, secret doors, whispers, `sec` rolls, hands, private pages, tracks that aren't playing). A new field that
  could give something away goes into both, with a line in `view_tests.js`. Other modes hide only in the page.
- Two people changing one list at once (a deck, a shop's stock): `Store.Act.swap(col, id, make)`. It sends `was` with the update; the server answers
  409 `changed` when those parts are different by now, and `make` runs again on the newest version. The online host (`makeHub`) checks `was` the
  same way. `swap` gives true (saved), false (`make` left it: "gone already") or null (not saved, the person has been told).
- A lost connection: a change that ends in `unavailable` waits in its queue and goes out when the connection is back (`execWithRecovery`,
  `W.holdMs`, `connBack()`); only then does "didn’t save" show and `denied` put a token back. `noLine()` marks "no connection at all"; a server
  that answers with an error gets about 15 seconds.
- Joining online (`peerGuestConn`): nobody tells when an attempt gets stuck or when the host's first two messages (`hello`, `snap`) get lost while the
  line opens, so `lookAfter()` drops an attempt that gets nowhere and asks for them again (`op: 'hello'`). The lobby (PeerJS broker) only brings
  people together: its trouble doesn't count while the direct line is open; when it's back, `stillThere()` asks if the host still answers.
- Printed pages (`printHero`) are plain strings: every value goes through `esc()`, numbers too (`ch.snap` comes from another person's browser).
- Shops and chests are both `shops/*` (`chest: 1`). A coin entry is `{n: 'Coins', coins: {gp…}}`; gems and art carry `worth` (cp) and sell for all
  of it; chests made at random carry `rnd: 1`.
- `dates/*`: `{at, tz, rep: '' | 'week' | '2week', note, by, ans: {<pk>: {v: 'y' | 'm' | 'n', n, at}}}`. In accounts mode a player writes only
  their own `ans` entry (`allowed()` in both servers, cases in `view_tests.js`).
- Ready-made pictures are ids, never files: `pic:goblin`, `pic:goblin.a8322a` (another color), `pic:m-tree` (a thing for the map). They go where a
  map id or a picture address goes (`t.pic`, `ref`, `portrait`, homebrew `img`, `objs` `src`). `Pics.auto(name)` goes by the **visible** name only, so a
  renamed monster gives nothing away. Letters instead: `t.letters` for one token, `game/state.opts.pics = 0` for the table.
- The service worker never touches `api/…` and has no version of its own: it goes by the two stamps in `<meta name="tt-build">` (page, data files).
  A new page is kept only after its data files are. Automated browsers get no service worker unless the address has `?app`.
- Without a connection (`S.cold`, with `S.readOnly`): `Kept` in store.js keeps the documents this person was sent (IndexedDB `tt.kept`, per account and
  campaign, or per online room), `firstWord()` opens them when the table doesn't answer, `warm()` goes live again. Signing out, a session the server
  ended, or leaving an online table wipes it. Nothing may write by itself while `S.readOnly`.
- `<meta name="tt-host">` (`php` / `node`) says the page belongs to a server: then `findServer()` waits (`waitScreen()`) instead of opening an empty solo table.
- Music: a track is `music/<id>` = `{name, url | ref | syn, vol, loop, mix, list, o, dur, who, lic, page, play: {on, at, pos}}` (`syn`: made by the
  app, `ref`: an uploaded file, `o`: place in the playlist). It is at `pos` + the time since `at`, and `at` is `Store.now()`, never `Date.now()`:
  the table's clock (`S.skew`, from `now` in the hello of a server or online host; claude.ai tells no time, there `Tunes.timer()` guesses).
- One song at a time: starting one stops the others, except tracks with `mix` ("plays along") and the app's own sounds. A sound effect is
  a track with `mix`, no `loop`, up to 30 s; uploads up to 20 s become one. The DM's page notices the end of a track (`trackend`, told a moment
  later, never in the middle of `Jukebox.sync()`) and goes on with the playlist: `game/state.pl[<hash of its name>] = {mode, seen}`.
- Only the DM controls the music: `music/*` and `game/state.pl` are refused to everyone else by both servers and by the online host (`makeHub`, which
  also refuses `campaigns/*`), and never passed on for view-only visitors on claude.ai. Players have their own volume, "sound off" and closing the window.
- A player's YouTube window has no buttons (`Tunes.frameUrl(t, {bare: true})`, YouTube's own `controls=0` and `disablekb=1`; nothing may be laid over it).
  A tap on the video still pauses it, so `goOn()` in jukebox.js plays on after a second and says why; the 4th time in 30 s it stays (the phone wants it
  off). A DM's window keeps its buttons and a pause in it is only for them. Changing role makes the window again.
- Everyone is sent `game/state`, so no playlist names in it; both servers send players only what plays, without `list`. A scene's `track` is
  an id or `l:<playlist>`.
- Only `https://` addresses are played. YouTube's rules for its player: at least 200×200, nothing over it, one at a time. A site that refuses
  to be played from another page (Tabletop Audio may) is respected: the app explains how to save the file and add it.
- Uploads: 40 MB per file (12 in claude.ai), 200 MB of sound per campaign, in the same pieces as maps (`storeBlob`). Solo keeps the pieces of files
  only in IndexedDB. `Store.backupFile()` gives a Blob, since a backup with music can be far bigger than a string.
- `api/sounds {url}` (DM only, both servers) reads a web page and lists the sound files in it. The address, and every redirect, must be http(s) on
  the usual ports and lead to a public address, never into the server's own network; sizes, time and number are limited. The tests give made-up
  names an address (`dns` in Node, `host_ips()` in PHP) and send the requests to their own small server (`TT_TEST_WEB` in PHP).
- Toasts let taps through to what's under them; only their buttons and links catch one.
- `UI`'s `onBack()` is the phone's back button (CloseWatcher): sheet, then hero, then panel, then out.
- Walls are `[x1, y1, x2, y2, kind]` in the scene (`Geo.KINDS`); open doors are `scene.open['x1_y1_x2_y2']`.
- `?watch=1` is a window that only watches, as a player; `?panel=<tab>` is one panel in its own window.
- Content is SRD 5.1 (CC-BY-4.0); keep the attribution in the People and settings sheet.
  Don't paste text from purchased books into the app or `data/`; homebrew entered as mechanics
  plus your own wording is fine.

## Open ideas

- Optional SRD 5.2 (2024 rules) dataset.
- Self-hosted password mode has one shared password and no per-person roles; anyone with it can edit
  (use `--accounts` for per-person permissions and for hiding things on the server).
