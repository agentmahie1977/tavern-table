"""Compact the SRD 5.1 JSON (5e-bits/5e-database, 2014/en) into small files for the app.

Usage: python3 -I prep_srd.py <srd_en_dir> <out_dir>
"""
import json, os, re, sys

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def load(name):
    with open(os.path.join(SRC, f"5e-SRD-{name}.json"), encoding="utf-8") as f:
        return json.load(f)


def join(desc):
    if isinstance(desc, list):
        return "\n\n".join(d.strip() for d in desc if d and d.strip())
    return (desc or "").strip()


def dump(name, obj):
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    print(name, os.path.getsize(path))


# ---------------------------------------------------------------- spells
SHAPE = {"sphere": "circle", "cylinder": "circle", "cone": "cone", "cube": "cube", "line": "line"}
AOE_OVERRIDE = {
    "hypnotic-pattern": ("cube", 30),
    "spirit-guardians": ("sphere", 15),
    "cloud-of-daggers": ("cube", 5),
    "flame-strike": ("cylinder", 10),
}
AOE_DROP = {"forbiddance", "guards-and-wards", "mirage-arcane", "private-sanctum", "hallucinatory-terrain"}

spells = []
for s in load("Spells"):
    desc = join(s.get("desc"))
    area = None
    a = s.get("area_of_effect")
    if s["index"] in AOE_OVERRIDE:
        t, z = AOE_OVERRIDE[s["index"]]
        a = {"type": t, "size": z}
    if a and s["index"] not in AOE_DROP and a["size"] <= 400:
        t, z = a["type"], a["size"]
        if t in ("sphere", "cylinder") and s["index"] not in AOE_OVERRIDE:
            m = re.search(r"(\d+)-foot[- ]radius", desc) or re.search(r"radius of (\d+) feet", desc)
            if m:
                z = int(m.group(1))
        area = {"shape": SHAPE[t], "size": z, "kind": t}
        if t == "line":
            m = re.search(r"(\d+) feet (?:wide|thick)", desc)
            area["width"] = max(5, int(m.group(1))) if m else 5
        if s.get("range", "").lower().startswith("self"):
            area["self"] = True
    dmg = None
    if s.get("damage"):
        d0 = s["damage"][0]
        dmg = {"type": (d0.get("damage_type") or {}).get("name", "")}
        if "damage_at_slot_level" in d0:
            dmg["slot"] = d0["damage_at_slot_level"]
        if "damage_at_character_level" in d0:
            dmg["char"] = d0["damage_at_character_level"]
    dc = None
    if s.get("dc"):
        dc = {"ability": s["dc"]["dc_type"]["index"], "success": s["dc"].get("dc_success", "none")}
    o = {
        "i": s["index"], "n": s["name"], "lvl": s["level"], "school": s["school"]["name"],
        "time": s.get("casting_time", ""), "range": s.get("range", ""),
        "comp": ", ".join(s.get("components", [])), "dur": s.get("duration", ""),
        "desc": desc, "cls": [c["index"] for c in s.get("classes", [])],
    }
    if s.get("material"): o["mat"] = s["material"]
    if s.get("concentration"): o["conc"] = 1
    if s.get("ritual"): o["ritual"] = 1
    if s.get("higher_level"): o["higher"] = join(s["higher_level"])
    if area: o["area"] = area
    if dmg: o["dmg"] = dmg
    if dc: o["dc"] = dc
    if s.get("attack_type"): o["atk"] = s["attack_type"]
    if s.get("heal_at_slot_level"): o["heal"] = s["heal_at_slot_level"]
    spells.append(o)
dump("spells.json", spells)

# ---------------------------------------------------------------- monsters
ABIL = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]


def speed_str(sp):
    parts = []
    for k, v in sp.items():
        if k == "hover":
            parts.append("(hover)")
            continue
        parts.append(v if k == "walk" else f"{k} {v}")
    return ", ".join(parts)


def senses_str(se):
    parts = []
    for k, v in se.items():
        label = k.replace("_", " ")
        parts.append(f"{label} {v}")
    return ", ".join(parts)


def names(lst):
    out = []
    for x in lst or []:
        out.append(x["name"] if isinstance(x, dict) else str(x))
    return ", ".join(out)


def action(a):
    o = {"n": a["name"], "d": a.get("desc", "")}
    if a.get("attack_bonus") is not None:
        o["hit"] = a["attack_bonus"]
    dm = []
    for d in a.get("damage") or []:
        if "damage_dice" in d:
            dm.append([d["damage_dice"], (d.get("damage_type") or {}).get("name", "")])
        elif "from" in d:  # choice of damage options; take the first option
            opts = d["from"].get("options", [])
            if opts and "damage_dice" in opts[0]:
                dm.append([opts[0]["damage_dice"], (opts[0].get("damage_type") or {}).get("name", "")])
    if dm:
        o["dmg"] = dm
    if a.get("dc"):
        o["dc"] = [a["dc"]["dc_type"]["index"], a["dc"].get("dc_value"), a["dc"].get("success_type", "none")]
    desc = a.get("desc", "")
    m = re.search(r"(\d+)-foot line that is (\d+) feet wide", desc)
    if m:
        o["area"] = {"shape": "line", "size": int(m.group(1)), "width": int(m.group(2)), "self": True}
    else:
        m = re.search(r"(\d+)-foot cone", desc)
        if m:
            o["area"] = {"shape": "cone", "size": int(m.group(1)), "self": True}
        else:
            m = re.search(r"(\d+)-foot[- ]radius", desc)
            if m and int(m.group(1)) <= 120:
                o["area"] = {"shape": "circle", "size": int(m.group(1))}
            else:
                m = re.search(r"(\d+)-foot cube", desc)
                if m:
                    o["area"] = {"shape": "cube", "size": int(m.group(1))}
    u = a.get("usage")
    if u:
        if u.get("type") == "recharge on roll":
            o["use"] = f"Recharge {u.get('min_value')}–6" if u.get("min_value", 6) < 6 else "Recharge 6"
        elif u.get("type") == "per day":
            o["use"] = f"{u.get('times')}/Day"
        elif u.get("type") == "recharge after rest":
            o["use"] = "Recharges after a rest"
    return o


monsters = []
for m in load("Monsters"):
    ac = m["armor_class"][0]
    acn = ""
    if ac.get("armor"):
        acn = ", ".join(x["name"].lower() for x in ac["armor"])
    elif ac.get("type") not in (None, "dex"):
        acn = ac["type"].replace("_", " ")
    saves, skills = {}, {}
    for p in m.get("proficiencies", []):
        nm = p["proficiency"]["name"]
        if nm.startswith("Saving Throw: "):
            saves[nm.split(": ")[1].lower()] = p["value"]
        elif nm.startswith("Skill: "):
            skills[nm.split(": ")[1]] = p["value"]
    o = {
        "i": m["index"], "n": m["name"], "size": m["size"], "type": m["type"],
        "align": m.get("alignment", ""), "ac": ac["value"], "hp": m["hit_points"],
        "hd": m.get("hit_points_roll") or m.get("hit_dice"), "speed": speed_str(m.get("speed", {})),
        "abil": [m[a] for a in ABIL], "cr": m["challenge_rating"], "xp": m["xp"],
        "pb": m.get("proficiency_bonus", 2), "senses": senses_str(m.get("senses", {})),
        "lang": m.get("languages", ""),
    }
    if m.get("subtype"): o["sub"] = m["subtype"]
    if acn: o["acn"] = acn
    if saves: o["saves"] = saves
    if skills: o["skills"] = skills
    for key, src in (("vul", "damage_vulnerabilities"), ("res", "damage_resistances"), ("imm", "damage_immunities"), ("cimm", "condition_immunities")):
        v = names(m.get(src))
        if v: o[key] = v
    if m.get("special_abilities"):
        o["traits"] = [action(a) for a in m["special_abilities"]]
    o["actions"] = [action(a) for a in m.get("actions", [])]
    if m.get("legendary_actions"):
        o["legend"] = [action(a) for a in m["legendary_actions"]]
    if m.get("reactions"):
        o["react"] = [action(a) for a in m["reactions"]]
    monsters.append(o)
dump("monsters.json", monsters)

# ---------------------------------------------------------------- rules
profs = {p["index"]: p for p in load("Proficiencies")}
equipment = load("Equipment")
weapons, armor = {}, {}
for e in equipment:
    cat = e["equipment_category"]["index"]
    if cat == "weapon":
        w = {"n": e["name"], "cat": e["weapon_category"], "rng": e["weapon_range"],
             "dmg": (e.get("damage") or {}).get("damage_dice", ""),
             "ty": ((e.get("damage") or {}).get("damage_type") or {}).get("name", ""),
             "props": [p["index"] for p in e.get("properties", [])]}
        if e.get("two_handed_damage"):
            w["vers"] = e["two_handed_damage"]["damage_dice"]
        r = e.get("range") or {}
        if e["weapon_range"] == "Ranged":
            w["range"] = [r.get("normal"), r.get("long")]
        if e.get("throw_range"):
            w["thrown"] = [e["throw_range"].get("normal"), e["throw_range"].get("long")]
        weapons[e["index"]] = w
    elif cat == "armor":
        a = {"n": e["name"], "cat": e["armor_category"], "base": e["armor_class"]["base"],
             "dex": bool(e["armor_class"].get("dex_bonus")), "max": e["armor_class"].get("max_bonus")}
        if e.get("str_minimum"): a["str"] = e["str_minimum"]
        if e.get("stealth_disadvantage"): a["stealth"] = True
        armor[e["index"]] = a


def prof_to_weapons(pidx):
    p = profs.get(pidx)
    if not p or p["type"] != "Weapons":
        return None
    ref = (p.get("reference") or {}).get("index")
    if ref == "simple-weapons":
        return [k for k, w in weapons.items() if w["cat"] == "Simple"]
    if ref == "martial-weapons":
        return [k for k, w in weapons.items() if w["cat"] == "Martial"]
    if ref in weapons:
        return [ref]
    return []


def prof_to_armor(pidx):
    p = profs.get(pidx)
    if not p or p["type"] != "Armor":
        return None
    ref = (p.get("reference") or {}).get("index")
    if ref == "armor":
        return ["Light", "Medium", "Heavy"]
    if ref == "light-armor": return ["Light"]
    if ref == "medium-armor": return ["Medium"]
    if ref == "heavy-armor": return ["Heavy"]
    if ref == "shields" or pidx == "shields": return ["Shield"]
    return []


skills = {s["index"]: {"n": s["name"], "ab": s["ability_score"]["index"]} for s in load("Skills")}
levels = load("Levels")
features_raw = load("Features")
features = {}
for f in features_raw:
    features[f["index"]] = {"n": f["name"], "lvl": f.get("level"), "d": join(f.get("desc"))}
dump("features.json", features)

subclasses = load("Subclasses")
classes = {}
for c in load("Classes"):
    ci = c["index"]
    wp, ar = set(), set()
    for p in c["proficiencies"]:
        w = prof_to_weapons(p["index"])
        if w is not None: wp.update(w)
        a = prof_to_armor(p["index"])
        if a is not None: ar.update(a)
    choice = None
    for pc in c["proficiency_choices"]:
        opts = pc["from"].get("options", [])
        idxs = [o["item"]["index"] for o in opts if o.get("item")]
        sk = [i[len("skill-"):] for i in idxs if i.startswith("skill-")]
        if sk:
            choice = {"choose": pc["choose"], "from": sk}
            break
    lv = []
    for L in sorted([x for x in levels if x.get("class", {}).get("index") == ci and "subclass" not in x], key=lambda x: x["level"]):
        # the count never goes down (the source data has the rogue's wrong at levels 11, 13-15, 17-18 and 20)
        e = {"lvl": L["level"], "pb": L.get("prof_bonus"), "asi": max([L.get("ability_score_bonuses", 0)] + [x["asi"] for x in lv]),
             "feats": [f["index"] for f in L.get("features", [])]}
        sc = L.get("spellcasting")
        if sc:
            e["slots"] = [sc.get(f"spell_slots_level_{i}", 0) for i in range(1, 10)]
            if "cantrips_known" in sc: e["cantrips"] = sc["cantrips_known"]
            if "spells_known" in sc: e["known"] = sc["spells_known"]
        cs = L.get("class_specific")
        if cs: e["cs"] = cs
        lv.append(e)
    subs = []
    for s in subclasses:
        if s["class"]["index"] != ci:
            continue
        sl = {}
        for L in levels:
            if L.get("subclass", {}).get("index") == s["index"]:
                sl[str(L["level"])] = [f["index"] for f in L.get("features", [])]
        start = min(int(k) for k in sl) if sl else 3
        subs.append({"i": s["index"], "n": s["name"], "flavor": s.get("subclass_flavor", ""), "start": start, "levels": sl, "d": join(s.get("desc"))})
    sca = (c.get("spellcasting") or {}).get("spellcasting_ability", {}).get("index")
    classes[ci] = {"n": c["name"], "hd": c["hit_die"], "saves": [s["index"] for s in c["saving_throws"]],
                   "skills": choice, "weapons": sorted(wp), "armor": sorted(ar),
                   "cast": sca, "levels": lv, "subs": subs}

traits = {}
for t in load("Traits"):
    traits[t["index"]] = {"n": t["name"], "d": join(t.get("desc"))}
    ts = t.get("trait_specific") or {}
    if "breath_weapon" in ts:
        bw = ts["breath_weapon"]
        aoe = bw.get("area_of_effect", {})
        traits[t["index"]]["breath"] = {"type": ts["damage_type"]["name"], "shape": aoe.get("type"), "size": aoe.get("size"),
                                         "save": (bw.get("dc") or {}).get("dc_type", {}).get("index")}
    if t.get("proficiencies"):
        traits[t["index"]]["profs"] = [p["index"] for p in t["proficiencies"]]

races = {}
for r in load("Races"):
    o = {"n": r["name"], "speed": r["speed"], "size": r["size"],
         "bonus": {b["ability_score"]["index"]: b["bonus"] for b in r["ability_bonuses"]},
         "traits": [t["index"] for t in r.get("traits", [])], "subs": [s["index"] for s in r.get("subraces", [])],
         "langs": [l["name"] for l in r.get("languages", [])]}
    if r.get("ability_bonus_options"):
        o["choose"] = r["ability_bonus_options"]["choose"]
    races[r["index"]] = o
subraces = {}
for s in load("Subraces"):
    subraces[s["index"]] = {"n": s["name"], "race": s["race"]["index"],
                            "bonus": {b["ability_score"]["index"]: b["bonus"] for b in s["ability_bonuses"]},
                            "traits": [t["index"] for t in s.get("racial_traits", [])]}

backgrounds = {}
for b in load("Backgrounds"):
    feat = b.get("feature") or {}
    backgrounds[b["index"]] = {"n": b["name"],
                               "skills": [p["index"][len("skill-"):] for p in b.get("starting_proficiencies", []) if p["index"].startswith("skill-")],
                               "feature": {"n": feat.get("name", ""), "d": join(feat.get("desc"))}}

conditions = {c["index"]: {"n": c["name"], "d": join(c.get("desc"))} for c in load("Conditions")}

rules = {"classes": classes, "races": races, "subraces": subraces, "traits": traits, "backgrounds": backgrounds,
         "skills": skills, "conditions": conditions, "weapons": weapons, "armor": armor}
dump("rules.json", rules)

# ---------------------------------------------------------------- gear.json: everything the hero builder and
# inventories need beyond rules.json (kept in its own file, so an older rules.json keeps working)
CAT = {"weapon": "weapon", "armor": "armor", "adventuring-gear": "gear", "tools": "tool", "mounts-and-vehicles": "mount"}
IN_CP = {"cp": 1, "sp": 10, "ep": 50, "gp": 100, "pp": 1000}
eqcats = {c["index"]: [e["index"] for e in c["equipment"]] for c in load("Equipment-Categories")}
wprops = {p["index"]: {"n": p["name"], "d": join(p.get("desc"))} for p in load("Weapon-Properties")}
gear = []
for e in equipment:
    o = {"i": e["index"], "n": e["name"], "k": CAT[e["equipment_category"]["index"]]}
    c = e.get("cost")
    if c: o["cp"] = c["quantity"] * IN_CP[c["unit"]]
    if e.get("weight"): o["wt"] = e["weight"]
    sub = e.get("tool_category") or e.get("vehicle_category") or (e.get("gear_category") or {}).get("name")
    if sub: o["sub"] = sub
    if e.get("desc"): o["d"] = join(e["desc"])
    if e.get("speed"): o["sp"] = f"{e['speed']['quantity']} {e['speed']['unit']}"
    if e.get("capacity"): o["cap"] = e["capacity"]
    if e.get("quantity"): o["per"] = e["quantity"]
    if e.get("contents"): o["has"] = [[x["item"]["index"], x["quantity"]] for x in e["contents"]]
    gear.append(o)
known_gear = {g["i"] for g in gear}


def parts(o):
    """one side of an (a)/(b) starting-equipment choice, as a list of [item, how many] or {cat, n}"""
    t = o["option_type"]
    if t == "counted_reference": return [[o["of"]["index"], o["count"]]]
    if t == "multiple": return [p for x in o["items"] for p in parts(x)]
    if t == "choice": return [{"cat": o["choice"]["from"]["equipment_category"]["index"], "n": o["choice"]["choose"]}]
    raise SystemExit("starting equipment: " + t)


def prof_kind(i):
    t = profs[i]["type"]
    return None if t in ("Skills", "Saving Throws", "Weapons", "Armor") else profs[i]["name"]


def prof_choices(lst):
    out = []
    for pc in lst or []:
        opts = pc["from"].get("options", [])
        flat = []
        for x in opts:
            if x.get("item"): flat.append(x["item"]["index"])
            elif x.get("choice"): flat += [y["item"]["index"] for y in x["choice"]["from"].get("options", []) if y.get("item")]
        tools = [profs[i]["name"] for i in flat if prof_kind(i)]
        skl = [i[len("skill-"):] for i in flat if i.startswith("skill-")]
        if tools: out.append({"n": pc["choose"], "tools": tools})
        elif skl: out.append({"n": pc["choose"], "skills": skl})
    return out


cls_more = {}
for c in load("Classes"):
    mc = c.get("multi_classing") or {}
    pre = [[p["ability_score"]["index"], p["minimum_score"]] for p in mc.get("prerequisites", [])]
    po = mc.get("prerequisite_options")
    either = [[p["ability_score"]["index"], p["minimum_score"]] for p in po["from"]["options"]] if po else []
    mw, ma = set(), set()
    for p in mc.get("proficiencies", []):
        mw.update(prof_to_weapons(p["index"]) or [])
        ma.update(prof_to_armor(p["index"]) or [])
    start = []
    for o in c.get("starting_equipment_options", []):
        f = o["from"]
        if f["option_set_type"] == "options_array": start.append({"d": o["desc"], "o": [parts(x) for x in f["options"]]})
        else: start.append({"d": o["desc"], "o": [[{"cat": f["equipment_category"]["index"], "n": o["choose"]}]]})
    cls_more[c["index"]] = {
        "tools": [profs[p["index"]]["name"] for p in c["proficiencies"] if prof_kind(p["index"])],
        "pick": [x for x in prof_choices(c["proficiency_choices"]) if x.get("tools")],
        "multi": {"all": pre, "any": either, "weapons": sorted(mw), "armor": sorted(ma),
                  "tools": [profs[p["index"]]["name"] for p in mc.get("proficiencies", []) if prof_kind(p["index"])],
                  "pick": prof_choices(mc.get("proficiency_choices"))},
        "gear": [[x["equipment"]["index"], x["quantity"]] for x in c.get("starting_equipment", [])], "start": start,
        "spells": [[x["name"], join(x["desc"])] for x in (c.get("spellcasting") or {}).get("info", [])],
    }

bg_more = {}
for b in load("Backgrounds"):
    strs = lambda k: [o.get("string") or o.get("desc") for o in b[k]["from"]["options"]]
    bg_more[b["index"]] = {
        "langs": (b.get("language_options") or {}).get("choose", 0),
        "gear": [[x["equipment"]["index"], x["quantity"]] for x in b.get("starting_equipment", [])],
        "start": [{"d": "", "o": [[{"cat": o["from"]["equipment_category"]["index"], "n": o["choose"]}]]} for o in b.get("starting_equipment_options", [])],
        "gp": (b.get("starting_gold") or {}).get("quantity", 0),
        "traits": strs("personality_traits"), "ideals": strs("ideals"), "bonds": strs("bonds"), "flaws": strs("flaws"),
    }

race_more = {}
for r in load("Races"):
    race_more[r["index"]] = {"age": r["age"], "align": r["alignment"], "size": r["size_description"], "lang": r["language_desc"],
                             "langs": (r.get("language_options") or {}).get("choose", 0)}
trait_more = {}
for t in load("Traits"):
    o = {}
    if (t.get("trait_specific") or {}).get("spell_options"):
        so = t["trait_specific"]["spell_options"]
        o["spells"] = {"n": so["choose"], "from": [x["item"]["index"] for x in so["from"]["options"]]}
    if t.get("language_options"): o["langs"] = t["language_options"]["choose"]
    pc = t.get("proficiency_choices")
    if pc and prof_choices([pc]) and prof_choices([pc])[0].get("tools"): o["pick"] = prof_choices([pc])[0]
    tl = [profs[p["index"]]["name"] for p in t.get("proficiencies", []) if prof_kind(p["index"])]
    if tl: o["tools"] = tl
    if o: trait_more[t["index"]] = o

for lst in [x for c in cls_more.values() for x in c["gear"]] + [x for b in bg_more.values() for x in b["gear"]]:
    assert lst[0] in known_gear, lst
langs = [{"n": l["name"], "k": l["type"], "who": ", ".join(l.get("typical_speakers", [])), "sc": l.get("script") or ""} for l in load("Languages")]
used = {p["cat"] for c in list(cls_more.values()) + list(bg_more.values()) for s in c["start"] for side in s["o"] for p in side if isinstance(p, dict)}
dump("gear.json", {
    "gear": gear, "props": wprops, "cats": {k: eqcats[k] for k in sorted(used)}, "classes": cls_more, "backgrounds": bg_more, "races": race_more,
    "traits": trait_more, "langs": langs,
    "tools": [p["name"] for p in profs.values() if prof_kind(p["index"])],
    "feats": [{"i": f["index"], "n": f["name"], "d": join(f["desc"]), "req": [[p["ability_score"]["index"], p["minimum_score"]] for p in f.get("prerequisites", [])]} for f in load("Feats")],
    "aligns": [{"n": a["name"], "d": a["desc"]} for a in load("Alignments")],
})

# ---------------------------------------------------------------- compendium.json: magic items and the rules chapters
magic = []
for m in load("Magic-Items"):
    if m.get("variants"):  # the entry that only lists its versions; each version is an entry of its own
        continue
    d = [x for x in m["desc"]]
    head = d[0] if d else ""
    o = {"i": m["index"], "n": m["name"], "k": m["equipment_category"]["name"], "r": m["rarity"]["name"], "t": head, "d": join(d[1:])}
    if "requires attunement" in head.lower(): o["at"] = 1
    magic.append(o)
sections = {s["index"]: s for s in load("Rule-Sections")}
chapters = []
for r in load("Rules"):
    chapters.append({"n": r["name"], "s": [{"i": s["index"], "n": sections[s["index"]]["name"], "d": sections[s["index"]]["desc"]} for s in r["subsections"]]})
dump("compendium.json", {"magic": magic, "rules": chapters, "schools": {s["name"]: s["desc"] for s in load("Magic-Schools")},
                         "damage": {s["name"]: join(s["desc"]) for s in load("Damage-Types")}, "skills": {s["name"]: join(s["desc"]) for s in load("Skills")}})
