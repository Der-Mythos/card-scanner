import { isAsian } from './prices.js';
import { japaneseOf } from './jp.js';

// Listing details and the import file for TCG PowerTools (Cardmarket partner).
export const CONDITIONS = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
export const LANGUAGES = ['German', 'English', 'French', 'Italian', 'Spanish', 'Portuguese', 'Japanese', 'Korean', 'S-Chinese', 'T-Chinese'];
export const condOf = (e) => e.condition ?? 'NM';
export const langOf = (e) => e.language ?? 'German';
// The Japanese edition of a saved card, if one is known.
export const editionOf = (e) => langOf(e) === 'Japanese' ? japaneseOf(e.price?.idProduct) : null;
// What one copy counts for. Asian cards never take the Western price.
export const valueOf = (e) => isAsian(langOf(e)) ? e.ask ?? editionOf(e)?.value ?? null : e.price?.value ?? null;

// Copies in another condition or language are separate entries.
export function keyOf(game, id, variant, condition, language) {
  const base = `${game}|${id}|${variant}`;
  return condition === 'NM' && language === 'German' ? base : `${base}|${condition}|${language}`;
}

const cell = (v) => /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);

export function sellFile(entries, duplicatesOnly, min = 0) {
  const rows = [['cardmarketId', 'quantity', 'name', 'set', 'condition', 'language', 'isReverseHolo', 'isFirstEd', 'price', 'comment']];
  let cards = 0, skipped = 0, below = 0, unchecked = 0, asian = 0;
  for (const e of entries) {
    const quantity = duplicatesOnly ? e.qty - 1 : e.qty;
    if (quantity < 1) continue;
    // Japanese cards are listed only when their edition is certain: a wrong product would be a wrong offer.
    const jp = editionOf(e);
    if (isAsian(langOf(e)) && !jp?.sure) { asian += quantity; continue; }
    if (!e.price?.idProduct) { skipped += quantity; continue; }
    const price = e.ask ?? (jp ?? e.price).value;
    if (price < min) { below += quantity; continue; }
    cards += quantity;
    if (!e.checked) unchecked += quantity;
    rows.push([(jp ?? e.price).idProduct, quantity, e.name, e.setName, condOf(e), langOf(e),
      e.variant === 'reverse', e.variant === 'firstEdition', price.toFixed(2), '']);
  }
  return { text: rows.map((r) => r.map(cell).join(',')).join('\r\n'), cards, skipped, below, unchecked, asian };
}
