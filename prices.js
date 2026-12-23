// Cardmarket prices, served by the free TCGdex API (updated daily, no key).
const API = 'https://api.tcgdex.net/v2/en/cards/';

export async function fetchCard(id) {
  const r = await fetch(API + encodeURIComponent(id), { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

export const VARIANTS = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse holo', firstEdition: '1st Edition' };

export function variantsOf(card) {
  const v = Object.keys(VARIANTS).filter((k) => card.variants?.[k]);
  return v.length ? v : ['normal'];
}

export function priceOf(card, variant) {
  // Prefer the plain (unstamped) product for this variant.
  const detail = card.variants_detailed?.find((d) => d.type?.toLowerCase() === variant && !d.stamp && !d.foil);
  const cm = detail?.pricing?.cardmarket ?? card.pricing?.cardmarket;
  if (!cm) return null;
  // Cardmarket keeps the foil price of a card that also exists non-foil in the "-holo" fields.
  const foil = variant === 'reverse' || (variant === 'holo' && card.variants?.normal);
  const pick = (k) => (foil && cm[k + '-holo']) || cm[k] || null;
  const price = {
    trend: pick('trend'), low: pick('low'), avg7: pick('avg7'), avg30: pick('avg30'),
    updated: cm.updated, idProduct: cm.idProduct,
  };
  price.value = price.trend ?? price.avg30 ?? price.low;
  return price.value == null ? null : price;
}

export const cardmarketUrl = (id) => `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${id}`;

export const euro = (n) => n == null ? '–' : new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n);
