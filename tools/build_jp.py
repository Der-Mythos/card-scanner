"""Japanese prices for Western cards, from Cardmarket's public daily price list.
Usage: build_jp.py OUTFILE

Output: {"cards": {western product id: [Japanese product id, trend, low, avg30, sure]}}"""
import collections, json, os, sys, urllib.request

BASE = "https://downloads.s3.cardmarket.com/productCatalog/"

def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "card-scanner-index/1.0"})
    return json.load(urllib.request.urlopen(req, timeout=300))

sets = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "jp_sets.json")))
western, japanese = set(sets["western"]), set(sets["japanese"])
products = get("productList/products_singles_6.json")["products"]
guide = get("priceGuide/price_guide_6.json")
prices = {p["idProduct"]: p for p in guide["priceGuides"]}

in_set = collections.defaultdict(set)                                # expansion -> cards
editions = collections.defaultdict(lambda: collections.defaultdict(list))   # card -> expansion -> products
for p in sorted(products, key=lambda p: p["idProduct"]):
    if p["idMetacard"]:
        in_set[p["idExpansion"]].add(p["idMetacard"])
        editions[p["idMetacard"]][p["idExpansion"]].append(p["idProduct"])

def overlap(a, b):
    return len(in_set[a] & in_set[b]) / len(in_set[a] | in_set[b])

cards, cache = {}, {}
for meta, by_set in editions.items():
    ja = [x for x in by_set if x in japanese]
    if not ja:
        continue
    for west in (x for x in by_set if x in western):
        for x in ja:
            cache.setdefault((west, x), overlap(west, x))
        ranked = sorted(ja, key=lambda x: (-cache[west, x], x))
        best = ranked[0]
        clear = cache[west, best] >= 0.25 and (len(ranked) == 1 or cache[west, best] >= 1.5 * cache[west, ranked[1]])
        for n, pid in enumerate(by_set[west]):
            # Several printings of one card in a set (e.g. full art): pair them in order, but not as certain.
            jp = by_set[best][min(n, len(by_set[best]) - 1)]
            g = prices.get(jp, {})
            value = g.get("trend") or g.get("avg30") or g.get("low")
            if value:
                sure = clear and len(by_set[west]) == 1 and len(by_set[best]) == 1
                cards[pid] = [jp, value, g.get("low"), g.get("avg30"), int(sure)]

if len(cards) < 3000:
    sys.exit(f"only {len(cards)} matches, keeping the old file")
os.makedirs(os.path.dirname(os.path.abspath(sys.argv[1])), exist_ok=True)
json.dump({"updated": guide["createdAt"], "cards": cards}, open(sys.argv[1], "w"), separators=(",", ":"))
print("Japanese prices:", len(cards), "certain:", sum(c[4] for c in cards.values()))
