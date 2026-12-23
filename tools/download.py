"""Download card metadata and thumbnails from TCGdex.  Usage: download.py WORKDIR"""
import json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "https://api.tcgdex.net/v2"
work = sys.argv[1]
os.makedirs(os.path.join(work, "img"), exist_ok=True)

def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "card-scanner-index/1.0"})
            return urllib.request.urlopen(req, timeout=30).read()
        except Exception as e:
            if i == tries - 1 or getattr(e, "code", None) == 404:
                raise
            time.sleep(2 ** i)

en = {c["id"]: c for c in json.loads(get(f"{API}/en/cards"))}
de = {c["id"]: c for c in json.loads(get(f"{API}/de/cards"))}
sets = {}
for s in json.loads(get(f"{API}/en/sets")):
    d = json.loads(get(f"{API}/en/sets/{urllib.parse.quote(s['id'])}"))
    sets[s["id"]] = d

pocket = {i for i, s in sets.items() if s.get("serie", {}).get("id") == "tcgp"}
cards = []
for sid, s in sets.items():
    if sid in pocket:  # digital-only game, no physical cards
        continue
    for c in s.get("cards", []):
        i = c["id"]
        image = en.get(i, {}).get("image") or de.get(i, {}).get("image")
        if not image:
            continue
        cards.append({"id": i, "n": c["name"], "d": de.get(i, {}).get("name", ""),
                      "l": c["localId"], "s": sid, "img": image})
json.dump({"cards": cards, "sets": {k: {"n": v["name"], "c": v["cardCount"]["official"]}
           for k, v in sets.items() if k not in pocket}},
          open(os.path.join(work, "meta.json"), "w"), ensure_ascii=False)
print("cards with image:", len(cards), flush=True)

failed = []
def fetch(c):
    path = os.path.join(work, "img", c["id"].replace("/", "_") + ".webp")
    if os.path.exists(path):
        return
    try:
        data = get(c["img"] + "/low.webp")
        open(path, "wb").write(data)
    except Exception as e:
        failed.append((c["id"], str(e)))

with ThreadPoolExecutor(8) as ex:
    for n, _ in enumerate(ex.map(fetch, cards)):
        if n % 2000 == 0:
            print(n, "failed", len(failed), flush=True)
print("done, failed", len(failed), failed[:5])
