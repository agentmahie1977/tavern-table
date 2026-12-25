# Tavern Table

A live battle map for playing 5e with friends: upload maps, move tokens together,
build heroes, run encounters and initiative, place spell areas, and roll in a shared
dice log. Works on phones and computers.

## Play it

**Online, from a link (easiest):** open **https://agentmahie1977.github.io/tavern-table/**,
then People and settings (top right) → **Host this table online**, and send friends the
invite link. Your browser is the table: keep that tab open while you play. Friends need
nothing but the link. (Uses the free PeerJS lobby to connect browsers; doesn't work when
only Iran's national network is up. Use your own server below for that.)

**On your own computer or server (no accounts, works without the internet):**

1. Install [Node.js](https://nodejs.org) (LTS).
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Windows: double-click `start-table.bat`. Mac: double-click `start-table.command`.
   Or run `node server.js --password YOUR_PASSWORD`.
4. Open the address it prints. Friends open the "For friends" address and type the password.

**On ordinary web hosting (cPanel/PHP, no VPS, with accounts):** upload the `dist-php`
folder and open your address; see [SHARED-HOSTING.md](SHARED-HOSTING.md).

See [HOSTING.md](HOSTING.md) for playing across a home network, from home with a
public IP, or on a small VPS.

**On claude.ai:** publish `index.html` with the `data/` folder as a Claude artifact
with the db, room and user capabilities. Friends with a Claude account join as Editors.

**Solo:** open the page without a server and it runs on that device only.

**As an app on your phone:** open the table, then People and settings → **Put it on your phone**. It gets its own icon,
opens faster, and your heroes open without internet too, to read and to roll dice. (Needs an `https://` address.)

## Features

**Campaigns** (tap the campaign's name, top left)
- All your campaigns on one page, as cards: picture, who runs it, who plays, the next game, when you last played
- A page for each campaign: what it's about, heroes, players, the next game, notes for everyone and notes only the DM sees, and an invite link
- Everyone can start a campaign and is its DM; in a friend's campaign they're a player, until its DM makes them a DM too
  (on the campaign's page)
- Each campaign has its own maps, heroes, encounters, chat, journal and dates; homebrew is shared by all of them, and maps and heroes can be copied across

**The map**
- Upload maps or start from a blank grid, a random dungeon, or zones without squares. Universal VTT files bring their walls, doors and lights
- Square, hex and diamond grids, any scale and unit, five ways to count diagonals
- Walls, doors (locked, secret), windows, curtains, one-way walls; lights, darkvision, day to night, fog that remembers, a fog brush
- Drawing, writing, pictures, patterned areas, roofs that fade, a DM layer, map pins, traps, magic effects, undo
- Tokens with bars, markers, auras, carried light, several faces, defaults per monster; ruler with corners, pings, keyboard shortcuts
- Ready-made pictures: 225 creatures and people (tokens get one from their name) and 119 things to put on the map, such as trees, tables, chests and traps
- Many scenes with folders and search, a split party, and a window that only watches

**Heroes**
- Step-by-step builder: every choice explained where you make it, starting equipment, several classes, level-up in the same place, quick build
- Sheet with rolls, trackers, rests, companions, story, conditions, a printed version, and every rule readable where it's used
- Inventories with full explanations, containers, weight, attunement and charges, a party inventory, shops and treasure
- Random treasure and random shops: one tap fills a chest or a shop, and coins can be split among the party

**The table**
- Chat with whispers, slash commands, macros, inline rolls, secret rolls, 3D dice and the full dice language
- Journal with pages for some or everyone, DM notes, links and tags; cards and hands; roll tables
- Music for everyone at once: YouTube videos and playlists, links to sound files, a shelf of free music, Tabletop Audio's
  ambiences and your own files. Playlists, one-tap sound effects, music per scene. Only the DM controls it; each person
  sets how loud it is on their own device
- The next game: date and time at the top of the table, in everyone's own time zone, and who can come
- Encounter builder: it shows how hard the fight is while you add monsters, offers the ones that fit your party, or fills the fight for you.
  Saved fights wait in a list and start with one tap
- Turn order with timers, hidden turns and XP
- Rules search over the whole SRD

**Your own content**
- Homebrew feats, items, spells, monsters, classes, subclasses, races and backgrounds, usable everywhere, with a library to share them
- **Import from a book:** copy the app's instructions, make a file in that set format (by hand or with any AI chat), then upload
  or paste it. Entries come in whole, with their dice, options and full text, and the app says what's missing. Entries from an
  official book stay visible only to you.

## Development

```bash
python3 tools/build.py      # rebuild index.html after editing src/
node tools/test_core.js     # rules tests
node tools/check_table.js   # browser check (needs Playwright for Node; more of them in tools/)
```

Project layout and conventions: [CLAUDE.md](CLAUDE.md).

## License of the rules content and pictures

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1")
by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed
under the Creative Commons Attribution 4.0 International License
(https://creativecommons.org/licenses/by/4.0/legalcode).

The creature pictures and many of the signs on buttons and conditions are icons by Lorc, Delapouite and other artists from
https://game-icons.net, recolored, under the Creative Commons Attribution 3.0 license
(https://creativecommons.org/licenses/by/3.0/). The things for the map, the rest of the signs and the hanging sign of the
app itself were drawn for it (`tools/map_art.js`, `tools/prep_icons.js`, `src/body.html`).

The letters are Atkinson Hyperlegible Next by the Braille Institute (made to be easy to tell apart) and Grenze by Omnibus-Type,
both under the SIL Open Font License (`app/fonts-LICENSE.txt`).

The free music shelf points to music by Kevin MacLeod (https://incompetech.com), under the Creative Commons Attribution 4.0
license, played from the Internet Archive (https://archive.org). The ambiences are by Tabletop Audio
(https://tabletopaudio.com), under CC BY-NC-ND 4.0; they live on donations. The app holds only names and addresses of both
(`data/tunes.json`), no sounds. YouTube and SoundCloud play in their own players.
