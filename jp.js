// Japanese editions and their prices, looked up by the Western Cardmarket product.
// The daily job writes the fresh table to the "prices" branch; the copy in the app is the fallback.
const SOURCES = ['https://raw.githubusercontent.com/Der-Mythos/card-scanner/prices/jp.json', './data/pokemon/jp.json'];
let table = {};

export async function loadJapanese() {
  for (const url of SOURCES) {
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      if (r.ok) { table = (await r.json()).cards; return; }
    } catch { /* try the next one */ }
  }
}

// sure = the edition is unambiguous; otherwise several Japanese printings are possible.
export function japaneseOf(westernProduct) {
  const c = table[westernProduct];
  return c ? { idProduct: c[0], value: c[1], low: c[2], avg30: c[3], sure: !!c[4] } : null;
}
