"""Assemble src/* into index.html (one file, for claude.ai, whose publisher adds the skeleton) and into the two websites,
docs/ and dist-php/, where the program is a file of its own (app/tavern.js): browsers keep it between visits, already read.
esbuild makes the code small: ESBUILD=<path>, or the one npx fetches. TT_PLAIN=1 leaves it readable, for finding a problem."""
import hashlib, os, re, shutil, subprocess, sys

root = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), ".."))
src = os.path.join(root, "src")
read = lambda n: open(os.path.join(src, n), encoding="utf-8").read()
# one shared script, in the order the parts need each other; data/<name>.json for each name in DATA
SCRIPTS = ["core.js", "geo.js", "dice.js", "tunes.js", "store.js", "pics.js", "map.js", "fx.js", "layers.js", "ui.js", "hero.js", "builder.js", "sound.js", "jukebox.js", "chat.js", "loot.js", "table.js", "music.js", "scenes.js", "token.js", "dates.js", "camps.js", "encounter.js", "app.js", "main.js"]
SCRIPTS = [n for n in SCRIPTS if os.path.exists(os.path.join(src, n))]
DATA = ["rules", "spells", "monsters", "features", "gear", "compendium", "pictures", "scenery", "tunes"]

head = """<title>Tavern Table</title>
<meta name="claude:search" content="A virtual tabletop for fifth edition roleplaying with friends, in the spirit of Roll20. A map with tokens, fog, walls, light, drawings and spell areas fills the screen, in dark felt green with brass. People roll dice in a chat, build heroes with full sheets, run turn order and encounters, and share a journal, card decks, shops, music and homebrew.">
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="A live battle map for 5e with friends: upload maps, move tokens together, build heroes and encounters, and place spell areas.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=IM+Fell+English+SC&display=swap">
"""


def small(code, kind):
    if os.environ.get("TT_PLAIN"):
        return code
    exe = os.environ.get("ESBUILD") or shutil.which("esbuild")
    args = ["--loader=" + kind, "--minify", "--charset=utf8", "--legal-comments=none", "--target=" + ("es2020" if kind == "js" else "chrome100,safari15.4,firefox100")]
    try:
        r = subprocess.run(([exe] if exe else ["npx", "--yes", "esbuild@0.25.12"]) + args, input=code, capture_output=True, encoding="utf-8", timeout=180)
    except (OSError, subprocess.TimeoutExpired) as e:
        r = None
        why = str(e)
    if r is not None and r.returncode == 0 and r.stdout.strip():
        return r.stdout.strip()
    if r is not None:
        why = r.stderr.strip()
        if "[ERROR]" in why:
            raise SystemExit(why)
    print("NOT MADE SMALL (" + kind + "): esbuild couldn't run, so the page works but is bigger.", why[:300])
    return code


js = ""
for name in SCRIPTS:
    js += f"\n/* ---- {name} ---- */\n" + read(name)
# data/*.json and vendor/ are asked for as <file>?v=<hash of their contents>, so a web server
# may let browsers keep them for good (php/.htaccess does): new contents, new address
hv = hashlib.sha1()
for n in ["data/" + d + ".json" for d in DATA] + ["vendor/peerjs.min.js"]:
    with open(os.path.join(root, n), "rb") as f:
        hv.update(f.read())
if js.count("'__TT_BUILD_V__'") != 1:
    raise SystemExit("store.js needs exactly one '__TT_BUILD_V__' placeholder")
data_v = hv.hexdigest()[:12]
js = small(js.replace("'__TT_BUILD_V__'", "'" + data_v + "'"), "js")
if "</script" in js:
    raise SystemExit("script source contains </script")
page = head + "<style>\n" + small(read("style.css"), "css") + "\n</style>\n" + read("body.html") + "\n"
# server.js cuts the script out of this file again, and reads the data's version from the line in front of it
with open(os.path.join(root, "index.html"), "w", encoding="utf-8") as f:
    f.write(page + "<script>\n/* data " + data_v + " */\n" + js + "\n</script>\n")
print("index.html", os.path.getsize(os.path.join(root, "index.html")), "bytes")

# ---- website for GitHub Pages (served from docs/ on main): a full document plus data and vendor files
site = os.path.join(root, "docs")
os.makedirs(os.path.join(site, "data"), exist_ok=True)
os.makedirs(os.path.join(site, "vendor"), exist_ok=True)
page = page.replace(
    '<link rel="stylesheet" href="https://fonts.googleapis.com',
    # never block the first paint on Google Fonts (it can be slow or blocked)
    '<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="https://fonts.googleapis.com',
)
# the program says which one it is, so the page (app/head.html) and app/sw.js notice when a host still hands out an older one
script_v = hashlib.sha1(js.encode("utf-8")).hexdigest()[:12]
program = 'var TT_V="' + script_v + '";\n' + js + "\n"
# app/: what makes the page an app on a phone. The two stamps (this page, its data/ and vendor/ files) are what app/sw.js
# goes by; tt-host says the page belongs to a table server, so it never opens an empty table of its own by itself
with open(os.path.join(root, "app", "head.html"), encoding="utf-8") as f:
    app_head = f.read().strip().replace("%SCRIPT%", script_v).replace("%DATA%", data_v)
page_v = hashlib.sha1((app_head + page).encode("utf-8")).hexdigest()[:12]
def document(host):
    return ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
            f'<meta name="tt-build" content="{page_v} {data_v}">' + (f'<meta name="tt-host" content="{host}">' if host else '') + '\n' + app_head +
            '\n<style>:root{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>'
            '</head><body>' + page + '</body></html>')
def app_files(to):
    os.makedirs(os.path.join(to, "app"), exist_ok=True)
    for n in ["manifest.webmanifest", "sw.js"]:
        shutil.copyfile(os.path.join(root, "app", n), os.path.join(to, n))
    for n in sorted(os.listdir(os.path.join(root, "app"))):
        if n.startswith("icon"):
            shutil.copyfile(os.path.join(root, "app", n), os.path.join(to, "app", n))
    with open(os.path.join(to, "app", "tavern.js"), "w", encoding="utf-8") as f:
        f.write(program)
app_files(site)
with open(os.path.join(site, "index.html"), "w", encoding="utf-8") as f:
    f.write(document(""))
for n in DATA:
    shutil.copyfile(os.path.join(root, "data", n + ".json"), os.path.join(site, "data", n + ".json"))
for n in ["peerjs.min.js", "peerjs.LICENSE"]:
    shutil.copyfile(os.path.join(root, "vendor", n), os.path.join(site, "vendor", n))
open(os.path.join(site, ".nojekyll"), "w").close()
print("docs/ website written: page", os.path.getsize(os.path.join(site, "index.html")), "bytes, program", len(program.encode("utf-8")), "bytes")

# ---- ready-to-upload folder for shared web hosting (PHP): the same website plus php/api.php
dist = os.path.join(root, "dist-php")
for sub in ["data", "vendor"]:
    os.makedirs(os.path.join(dist, sub), exist_ok=True)
with open(os.path.join(dist, "index.html"), "w", encoding="utf-8") as f:
    f.write(document("php"))
app_files(dist)
for n in DATA:
    shutil.copyfile(os.path.join(root, "data", n + ".json"), os.path.join(dist, "data", n + ".json"))
for n in ["peerjs.min.js", "peerjs.LICENSE"]:
    shutil.copyfile(os.path.join(root, "vendor", n), os.path.join(dist, "vendor", n))
for n in ["api.php", ".htaccess", "config.sample.php"]:
    shutil.copyfile(os.path.join(root, "php", n), os.path.join(dist, n))
print("dist-php/ (shared hosting upload) written")
