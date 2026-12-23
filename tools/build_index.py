"""Turn the downloaded thumbnails into a small visual search index.
Usage: build_index.py WORKDIR OUTDIR
Feature layout must stay identical to features() in matcher.js."""
import json, os, sys
import numpy as np
from PIL import Image

work, out = sys.argv[1], sys.argv[2]
W, H, SS, DIM, MARGIN = 24, 32, 4, 128, 0.03

def features(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    im = im.resize((W * SS, H * SS), Image.BILINEAR,
                   box=(w * MARGIN, h * MARGIN, w * (1 - MARGIN), h * (1 - MARGIN)))
    a = np.asarray(im.resize((W, H), Image.BOX), np.float32)
    a = a - a.mean((0, 1))           # ignore brightness and colour cast
    v = a.reshape(-1)
    return v / (np.linalg.norm(v) + 1e-6)

meta = json.load(open(os.path.join(work, "meta.json")))
cards, X = [], []
for c in meta["cards"]:
    p = os.path.join(work, "img", c["id"].replace("/", "_") + ".webp")
    try:
        X.append(features(p))
        cards.append(c)
    except (OSError, ValueError):
        pass
X = np.stack(X)
mean = X.mean(0)
Xc = X - mean
vals, vecs = np.linalg.eigh(Xc.T @ Xc)
basis = vecs[:, ::-1][:, :DIM].T.astype(np.float32)
Y = Xc @ basis.T
Y /= np.linalg.norm(Y, axis=1, keepdims=True) + 1e-9
os.makedirs(out, exist_ok=True)
np.round(Y * 127).astype(np.int8).tofile(os.path.join(out, "index.bin"))
np.concatenate([mean, basis.reshape(-1)]).astype(np.float32).tofile(os.path.join(out, "pca.bin"))
prefix = "https://assets.tcgdex.net/"
json.dump({"dim": DIM, "sets": meta["sets"],
           "cards": [[c["id"], c["n"], c["d"] if c["d"] != c["n"] else "", c["l"], c["s"],
                      c["img"].removeprefix(prefix)] for c in cards]},
          open(os.path.join(out, "cards.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print("indexed", len(cards))
