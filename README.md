# Card Scanner

Web app for iPhone: point the camera at a Pokémon card, get its Cardmarket price, keep a collection.

## Put it online
The camera only works over HTTPS. Serve this folder with any static host (GitHub Pages, Netlify).
On the iPhone open the address in Safari, then Share → Add to Home Screen.
Use the home screen icon from then on: Safari can delete the data of ordinary websites after a while.

## Data
- Prices and card data: [TCGdex](https://tcgdex.dev) (free, no account). Cardmarket prices in EUR, updated daily.
- The collection is stored only on the phone. Use "Backup" now and then.

## Selling on Cardmarket
For large stacks tick "Batch" on the scan screen: sure matches are saved at once as Good (changeable, the choice is remembered); unsure ones still ask.
Then check only the valuable cards ("Check condition", from a price you choose).

In the collection set condition, language and selling price (empty = Cardmarket trend), then "Export for selling".
Upload the file at TCG PowerTools (file import) and check the column assignment before publishing.
The column names follow third-party guides, so try a few cards first.

Japanese cards get the price of the Japanese edition, taken from Cardmarket's public price list. It is
refreshed daily by `.github/workflows/prices.yml` (result on the `prices` branch). Where several Japanese
printings are possible the app shows "≈" and leaves the card out of the export. Korean and Chinese cards
need your own price. After new sets appear run `python3 tools/map_sets.py`.

## New sets
Run these two commands, then publish `data/pokemon` again (needs Python with numpy and Pillow):

    python3 tools/download.py work
    python3 tools/build_index.py work data/pokemon

## Other card games later
Add a folder under `data/` in the same format, plus a price source like `prices.js`.
