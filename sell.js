import { isAsian } from './prices.js';

// Listing details and the import file for TCG PowerTools (Cardmarket partner).
export const CONDITIONS = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
export const LANGUAGES = ['German', 'English', 'French', 'Italian', 'Spanish', 'Portuguese', 'Japanese', 'Korean', 'S-Chinese', 'T-Chinese'];
export const condOf = (e) => e.condition ?? 'NM';
export const langOf = (e) => e.language ?? 'German';
// What one copy counts for: an Asian card only has the price you entered.
export const valueOf = (e) => isAsian(langOf(e)) ? e.ask ?? null : e.price?.value ?? null;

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
    if (isAsian(langOf(e))) { asian += quantity; continue; }
    if (!e.price?.idProduct) { skipped += quantity; continue; }
    const price = e.ask ?? e.price.value;
    if (price < min) { below += quantity; continue; }
    cards += quantity;
    if (!e.checked) unchecked += quantity;
    rows.push([e.price.idProduct, quantity, e.name, e.setName, condOf(e), langOf(e),
      e.variant === 'reverse', e.variant === 'firstEdition', price.toFixed(2), '']);
  }
  return { text: rows.map((r) => r.map(cell).join(',')).join('\r\n'), cards, skipped, below, unchecked, asian };
}
