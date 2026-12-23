# Card Scanner

Web app for iPhone: point the camera at a Pokémon card, get its Cardmarket price, keep a collection.

## Put it online
The camera only works over HTTPS. Serve this folder with any static host (GitHub Pages, Netlify).
On the iPhone open the address in Safari, then Share → Add to Home Screen.
Use the home screen icon from then on: Safari can delete the data of ordinary websites after a while.

## Data
- Prices and card data: [TCGdex](https://tcgdex.dev) (free, no account). Cardmarket prices in EUR, updated daily.
- The collection is stored only on the phone. Use "Backup" now and then.

## New sets
Run these two commands, then publish `data/pokemon` again (needs Python with numpy and Pillow):

    python3 tools/download.py work
    python3 tools/build_index.py work data/pokemon

## Other card games later
Add a folder under `data/` in the same format, plus a price source like `prices.js`.
