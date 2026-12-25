#!/usr/bin/env python3
"""Writes data/tunes.json: the ready-made music shelf ("Free music") and the index of Tabletop Audio.

Only names, lengths and addresses are kept here; the sounds stay on the sites they come from.

- Kevin MacLeod's music (incompetech.com, CC BY 4.0), as kept by the Internet Archive:
    curl -o km.json https://archive.org/metadata/KevinMacLeod_2019-04_Discography
- Tabletop Audio (tabletopaudio.com, CC BY-NC-ND 4.0):
    curl -o tta.json https://tabletopaudio.com/tta_data

    python3 tools/prep_tunes.py km.json tta.json data
"""
import json
import re
import sys
from pathlib import Path

ITEM = 'KevinMacLeod_2019-04_Discography'
TTA_BASE = 'https://sounds.tabletopaudio.com/'

# which pieces suit which moment at the table (a piece may be in more than one)
MOODS = {
    'tavern': '''Achaidh Cheide; Angevin B; Captain Scurvy; Celtic Impulse; Cruising for Goblins; Dancing at the Inn; Danse of Questionable Tuning;
        Dragon and Toast; Drankin Song; Duet Musette; Errigal; Fiddles McGinty; Folk Round; Galway; Kings of Tara; Lord of the Land; Master of the Feast;
        Minstrel Guild; Miri's Magic Dance; Pippin the Hunchback; Salty Ditty; Skye Cuillin; Suonatore di Liuto; Teller of the Tales; Thatched Villagers;
        The Britons; Village Consort; Village Dawn; Cottages; Farm; Bushwick Tarantella''',
    'travel': '''Adventure Meme; Airship Serenity; Angevin; Ascending the Vale; Call to Adventure; Crossing the Chasm; Crossing the Divide; Enchanted Journey;
        Expeditionary; Living Voyage; Long Road Ahead; Lord of the Land; Lost Frontier; Majestic Hills; Moorland; Morgana Rides; Northern Glade; Old Road;
        Send for the Horses; Skye Cuillin; Sunset at Glengorm; The Forest and the Trees; The Path of the Goblin King; To the Ends; Virtutes Instrumenti; Windswept;
        Heroic Age; Celtic Impulse''',
    'battle': '''Action; All This; Attack of the Mole Men; Black Vortex; Clash Defiant; Crusade; Dama-May; Drums of the Deep; Exotic Battle; Failing Defense;
        Feral Chase; Firebrand; Firesong; Five Armies; Full On; Grim League; Heroic Age; Hitman; Impending Boom; Intended Force; Le Grand Chase; Mighty and Meek;
        Movement Proposition; Noble Race; Prelude and Action; Ready Aim Fire; Rite of Passage; Rites; Ryno’s Theme; Stoneworld Battle; Stormfront; The Descent;
        Undaunted; Volatile Reaction; We Got Trouble''',
    'boss': '''Aggressor; Clash Defiant; Corruption; Crusade - Heavy Industry; Curse of the Scarab; Death and Axes; Final Battle of the Dark Wizards; Giant Wyrm;
        Grim Idol; Killers; Malicious; Night of Chaos; Obliteration; Stormfront; Toccata and Fugue in D Minor; Unholy Knight; Video Dungeon Boss;
        Welcome to HorrorLand; Wretched Destroyer; Devastation and Revenge''',
    'dungeon': '''Arcane; Chee Zee Caves; Dark Fog; Dark Times; Deep Haze; Drums of the Deep; Gagool; Gathering Darkness; Gloom Horizon; Lightless Dawn;
        Long Note One; Long Note Two; Long Note Four; Myst on the Moor; Night Cave; Oppressive Gloom; Ossuary 1 - A Beginning; Ossuary 2 - Turn; Ossuary 3 - Words;
        Ossuary 4 - Animate; Ossuary 5 - Rest; Ossuary 6 - Air; Ossuary 7 - Resolve; Penumbra; Ritual; Shadowland, the Pit; Shadowlands, Antechamber;
        Shadowlands, Breath; Shadowlands, Bridge; Shadowlands, Codex; Shadowlands, Horizon; Shadowlands, Machine; Shamanistic; Spider Eyes; Temple of the Manes;
        The Chamber; Unanswered Questions; Video Dungeon Crawl''',
    'sneak': '''Hidden Agenda; Investigations; Lost Frontier; Myst on the Moor; Mysterioso March; Netherworld Shanty; Satiate; Scheming Weasel (slower version);
        Serpentine Trek; Sneaky; Sneaky Adventure; Sneaky Snitch; Spider Eyes; The House of Leaves; Thief in the Night; Unanswered Questions''',
    'magic': '''Alchemists Tower; Arcadia; Dewdrop Fantasy; Dragon and Toast; Dreamlike; Earth Prelude; Enchanted Valley; Fairytale Waltz; Fireflies and Stardust;
        Frost Waltz; Frozen Star; Hidden Wonders; Legend of One; Magic Forest; Midnight Tale; Mirage; Miri's Magic Dance; Moonlight Hall; Morgana Rides; Numinous Shine;
        Our Story Begins; Shores of Avalon; The Path of the Goblin King; The Snow Queen; Virtutes Vocis; Water Prelude; Wisps of Whorls; Witch Waltz; Wizardtorium''',
    'horror': '''Classic Horror 1; Classic Horror 2; Classic Horror 3; Danse Macabre; Dark Walk; Darkest Child; Darkness is Coming; Gathering Darkness; Ghost Processional; Ghost Story;
        Halls of the Undead; Land of Phantoms; Land of the Dead; Long Note Three; Night of Chaos; Penumbra; Phantasm; Some Amount of Evil; The Escalation; The Hive;
        The House of Leaves; The Voices; Thunder Dreams; Unlight; Unnatural Situation; Unseen Horrors; Welcome to HorrorLand; Zombie Hoodoo''',
    'sad': '''Anguish; Colorless Aura; Death of Kings; Decline; Despair and Triumph; Devastation and Revenge; End of the Era; Errigal; For the Fallen; Funeral March for Brass; Grave Matters;
        Heartbreaking; Lamentation; Lasting Hope; Longing and Concern; Loss; Mourning Song; Past the Edge; Peaceful Desolation; Plaint; Sad Trio;
        Willow and the Light''',
    'calm': '''Angel Share; Bathed in the Light; Clear Waters; Dewdrop Fantasy; Evening Fall (Harp); Fireflies and Stardust; Healing; Juniper; Leaving Home; Majestic Hills;
        Manor; Midsummer Sky; Moorland; Nightdreams; Northern Glade; On the Shore; River Fire; River Flute; Silver Blue Light; Silver Flame; Spirit of the Girl; Sunset at Glengorm;
        Tranquility; Village Dawn; White Lotus; Windswept; Wisps of Whorls; With the Sea''',
    'far': '''Arid Foothills; Asian Drums; Curse of the Scarab; Desert City; Desert of Lost Souls; East of Tunesia; Exotic Battle; Himalayan Atmosphere;
        Ibn Al-Noor; Ishikari Lore; Jalandhar; Mountain Emperor; Mystery Bazaar; Old Road; Ripples; Shenyang; Tabuk; Vadodara; Water Droplets on the River''',
    'royal': '''Consort for Brass; Court of the Queen; Fife and Drum; Gregorian Chant; Kings of Tara; Lord of the Land; Master of the Feast; Noble Race; Procession of the King;
        Reign Supreme; Suonatore di Liuto; Thaxted; Truth of the Legend; Virtutes Instrumenti; Virtutes Vocis''',
}


def shelf(km):
    pieces = {}
    for f in km['files']:
        if f.get('source') != 'original' or not f['name'].endswith('.mp3'):
            continue
        title = (f.get('title') or '').strip()
        if title and title not in pieces:
            pieces[title] = (f['name'], round(float(f.get('length') or 0)))
    moods = {}
    missing = []
    for mood, text in MOODS.items():
        for t in (x.strip() for x in re.sub(r'\s+', ' ', text).split(';')):
            if t in pieces:
                moods.setdefault(t, []).append(mood)
            else:
                missing.append(t)
    if missing:
        sys.exit('No such piece: ' + '; '.join(missing))
    lead = 'Kevin MacLeod/'
    out = []
    for t in sorted(moods, key=str.lower):
        name, sec = pieces[t]
        assert name.startswith(lead), name
        out.append([t, name[len(lead):], sec, ' '.join(moods[t])])
    return {'who': 'Kevin MacLeod', 'lic': 'CC BY 4.0', 'page': 'https://incompetech.com/', 'base': f'https://archive.org/download/{ITEM}/Kevin%20MacLeod/', 't': out}


def ambiences(tta):
    out = []
    for t in tta['tracks']:
        assert t['link'].startswith(TTA_BASE), t['link']
        words = []
        for w in [g.strip() for x in t['track_genre'] for g in x.split(',')] + t['tags']:
            w = re.sub(r'\s+', ' ', w).strip().lower()
            if w and w not in words:
                words.append(w)
        out.append([int(t['key']), t['track_title'].strip(), t['link'][len(TTA_BASE):], ', '.join(words)])
    out.sort(key=lambda x: -x[0])
    return {'who': 'Tabletop Audio', 'lic': 'CC BY-NC-ND 4.0', 'page': 'https://tabletopaudio.com/', 'base': TTA_BASE, 't': out}


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    km, tta = (json.loads(Path(p).read_text(encoding='utf-8')) for p in sys.argv[1:3])
    data = {'km': shelf(km), 'tta': ambiences(tta)}
    out = Path(sys.argv[3]) / 'tunes.json'
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"{out}: {out.stat().st_size // 1024} KB, {len(data['km']['t'])} pieces of music, {len(data['tta']['t'])} ambiences")
