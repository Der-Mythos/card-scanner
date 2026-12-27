"""Work out which Cardmarket expansions are Western and which Japanese. Run after new sets appear.
Usage: map_sets.py   (writes tools/jp_sets.json)

Sets with TCGdex prices name their expansion directly. Older Japanese sets have none,
so they are recognised by their line-up of Pokemon."""
import collections, csv, io, json, os, re, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "https://api.tcgdex.net/v2"
CATALOG = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json"
SPECIES = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv"

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "card-scanner-index/1.0"})
    return urllib.request.urlopen(req, timeout=60).read()

products = json.loads(get(CATALOG))["products"]
by_id = {p["idProduct"]: p for p in products}

def set_cards(lang, sid):
    return json.loads(get(f"{API}/{lang}/sets/{urllib.parse.quote(sid)}")).get("cards", [])

def priced_expansions(lang):
    def one(s):
        found, cards = set(), []
        try:
            cards = set_cards(lang, s["id"])
            for c in cards[::max(1, len(cards) // 5)][:5]:
                d = json.loads(get(f"{API}/{lang}/cards/{urllib.parse.quote(c['id'])}"))
                p = by_id.get(((d.get("pricing") or {}).get("cardmarket") or {}).get("idProduct"))
                if p:
                    found.add(p["idExpansion"])
        except OSError:
            pass
        return found, cards
    with ThreadPoolExecutor(8) as ex:
        return list(ex.map(one, json.loads(get(f"{API}/{lang}/sets"))))

western = set().union(*(f for f, _ in priced_expansions("en")))
ja = priced_expansions("ja")
japanese = set().union(*(f for f, _ in ja))

norm = lambda s: unicodedata.normalize("NFKC", s).strip().lower()
ids = {norm(r["name"]): int(r["pokemon_species_id"])
       for r in csv.DictReader(io.StringIO(get(SPECIES).decode()))
       if r["local_language_id"] in ("1", "9", "11")}
names = sorted(ids, key=len, reverse=True)
latin = re.compile("|".join(r"\b%s\b" % re.escape(x) for x in names if x.isascii()))

def species(name):
    s = norm(name.split("[")[0])
    m = latin.search(s)
    return ids[m.group()] if m else next((ids[x] for x in names if not x.isascii() and x in s), None)

lineups = collections.defaultdict(collections.Counter)
for p in products:
    if k := species(p["name"]):
        lineups[p["idExpansion"]][k] += 1

matched = set()
for found, cards in ja:
    if found:
        continue
    mine = collections.Counter(k for c in cards if (k := species(c["name"])))
    if sum(mine.values()) < 10:
        continue
    scores = sorted(((sum((mine & v).values()) / sum((mine | v).values()), x)
                     for x, v in lineups.items() if x not in western and x not in japanese), reverse=True)
    if scores[0][0] >= 0.25 and scores[0][0] >= 1.4 * scores[1][0]:   # only clear winners
        matched.add(scores[0][1])

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "jp_sets.json")
json.dump({"western": sorted(western), "japanese": sorted(japanese | matched)}, open(out, "w"))
print("western", len(western), "japanese", len(japanese), "+ by line-up", len(matched))
