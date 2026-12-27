import { loadIndex, match } from './matcher.js';
import { fetchCard, priceOf, variantsOf, VARIANTS, cardmarketUrl, searchUrl, isAsian, euro } from './prices.js';
import * as db from './db.js';
import { loadJapanese, japaneseOf } from './jp.js';
import { CONDITIONS, LANGUAGES, condOf, langOf, keyOf, sellFile, valueOf, editionOf } from './sell.js';

// Add more games here later: each needs its own index folder and price source.
const GAME = { id: 'pokemon', data: './data/pokemon/' };

const $ = (s) => document.querySelector(s);
const video = $('#video'), guideEl = $('#guide'), statusEl = $('#status');
const work = document.createElement('canvas');
let index, stream, busy = false, paused = false, last = null, rejected = null;
let away = 0, unsure = 0, batch = null, queue = Promise.resolve(), limit = 100;

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
};
const info = (i) => {
  const [id, name, de, num, set, img] = index.cards[i];
  const s = index.sets[set];
  return { id, name, de, num, setName: s.n, count: s.c, img: 'https://assets.tcgdex.net/' + img + '/low.webp' };
};
const toast = (text, undo) => {
  const t = $('#toast');
  t.replaceChildren(text, ...(undo ? [el('button', { textContent: 'Undo', onclick: () => { undo(); t.hidden = true; } })] : []));
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), String(text).startsWith('Not saved') ? 15000 : 4000);
};

// ---------- camera and recognition ----------
async function startCamera() {
  if (stream || !index) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    video.srcObject = stream;
    await video.play();
    statusEl.textContent = 'Fill the frame with one card';
  } catch (e) {
    stream = null;
    statusEl.textContent = 'No camera access. Use “Photo” instead.';
  }
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

// Cut the region around the card out of a video frame or photo, card about 240px wide.
function grab(source, sw, sh, rect) {
  const pad = 0.15, scale = 240 / rect.w;
  const x = rect.x - rect.w * pad, y = rect.y - rect.h * pad;
  const w = rect.w * (1 + 2 * pad), h = rect.h * (1 + 2 * pad);
  work.width = Math.round(w * scale);
  work.height = Math.round(h * scale);
  const ctx = work.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, work.width, work.height);
  ctx.drawImage(source, -x * scale, -y * scale, sw * scale, sh * scale);
  return {
    img: ctx.getImageData(0, 0, work.width, work.height),
    guide: { cx: work.width / 2, cy: work.height / 2, w: rect.w * scale, h: rect.h * scale },
  };
}

// Map the on-screen guide into video pixels (the video is shown with object-fit: cover).
function guideInVideo() {
  const v = video.getBoundingClientRect(), g = guideEl.getBoundingClientRect();
  const s = Math.max(v.width / video.videoWidth, v.height / video.videoHeight);
  const ox = (v.width - video.videoWidth * s) / 2, oy = (v.height - video.videoHeight * s) / 2;
  return { x: (g.left - v.left - ox) / s, y: (g.top - v.top - oy) / s, w: g.width / s, h: g.height / s };
}

const batchCondition = () => localStorage.batchCondition ?? 'GD';   // most cards are used
const CONFIDENT = { score: 0.6, margin: 0.03 };

async function scanFrame(manual = false) {
  if (busy || (paused && !manual) || !stream || !video.videoWidth) return;
  busy = true;
  try {
    const { img, guide } = grab(video, video.videoWidth, video.videoHeight, guideInVideo());
    const hits = match(index, img, guide);
    const [a, b] = hits;
    if (manual) return showResult(hits);
    const sure = a.score > CONFIDENT.score && a.score - b.score > CONFIDENT.margin;
    const likely = a.score > CONFIDENT.score;
    // A card just handled counts again only after it has been out of view for two frames.
    if (rejected !== null && (!likely || a.card !== rejected)) {
      if (++away >= 2) rejected = null;
    } else away = 0;
    const stable = likely && last === a.card && a.card !== rejected;
    last = likely ? a.card : null;
    if (!stable) {
      unsure = 0;
      statusEl.textContent = !likely ? 'Fill the frame with one card' : a.card === rejected ? 'Next card' : 'Hold still…';
    } else if (!$('#auto').checked) showResult(hits);
    else if (sure) await batchAdd(a.card);
    else if (++unsure >= 3) showResult(hits);   // batch mode asks only when it stays unsure
  } finally {
    busy = false;
  }
}

// ---------- batch mode: recognised cards are saved without asking ----------
async function batchAdd(i) {
  rejected = i; away = 0; unsure = 0;
  const c = info(i);
  let card = null;
  try { card = await fetchCard(c.id); } catch { /* offline: price follows later */ }
  const variants = card ? variantsOf(card) : null;
  batch = {
    c, card, variants, n: 1, undo: null,
    variant: !variants || variants.includes('normal') ? 'normal' : variants[0],
    language: localStorage.language ?? 'German',
    condition: batchCondition(),
  };
  navigator.vibrate?.(50);
  statusEl.textContent = 'Saved. Next card';
  await saveBatch();
}
// Re-saves the last scanned card, so variant, language and count can still be changed.
function saveBatch() {
  const b = batch;
  return (queue = queue.then(async () => {
    await b.undo?.();
    const price = b.card && priceOf(b.card, b.variant);
    b.undo = b.n ? await addToCollection(b.c, b.variant, price, b.condition, b.language,
      { qty: b.n, checked: false, variants: b.variants }) : null;
    if (batch !== b) return;
    const bar = $('#batch');
    bar.hidden = !b.n;
    bar.replaceChildren(
      el('b', { textContent: `${b.n}× ${b.c.name} · ${!isAsian(b.language) ? euro(price?.value) : jpPrice(b.language, price)}` }),
      el('div', { className: 'row' },
        picker('Variant', (b.variants ?? [b.variant]).map((v) => [v, VARIANTS[v]]), b.variant, (v) => { b.variant = v; saveBatch(); }),
        conditionPicker(b.condition, (v) => { b.condition = localStorage.batchCondition = v; saveBatch(); }),
        languagePicker(b.language, (v) => { b.language = localStorage.language = v; saveBatch(); })),
      el('div', { className: 'row' },
        el('button', { textContent: '+1', onclick: () => { b.n++; saveBatch(); } }),
        el('button', { textContent: 'Undo', onclick: () => { b.n = 0; saveBatch(); } })));
  }).catch((e) => toast(`Not saved: ${e.name}: ${e.message}`)));
}
function jpPrice(language, price) {
  const jp = language === 'Japanese' && japaneseOf(price?.idProduct);
  return jp ? `${jp.sure ? '' : '≈ '}${euro(jp.value)} (JP)` : 'enter own price';
}
function endBatch() {
  batch = null;
  $('#batch').hidden = true;
}

setInterval(() => {
  if ($('#scan').classList.contains('active') && !document.hidden) scanFrame();
}, 700);

async function scanPhoto(file) {
  const bmp = await createImageBitmap(file);
  // Assume the card fills most of the photo and is centred.
  const h = Math.min(bmp.height * 0.85, (bmp.width * 0.85 * 88) / 63), w = (h * 63) / 88;
  const { img, guide } = grab(bmp, bmp.width, bmp.height,
    { x: (bmp.width - w) / 2, y: (bmp.height - h) / 2, w, h });
  showResult(match(index, img, guide));
}

// ---------- result sheet ----------
const picker = (label, options, value, onchange) => {
  const n = el('select', { ariaLabel: label }, ...options.map(([v, t]) => el('option', { value: v, textContent: t })));
  n.value = value;
  n.onchange = () => onchange?.(n.value);
  return n;
};
const conditionPicker = (value, on) => picker('Condition', Object.entries(CONDITIONS), value, on);
const languagePicker = (value, on) => picker('Card language', LANGUAGES.map((l) => [l, l]), value, on);

async function addToCollection(c, variant, price, condition, language, { qty = 1, checked = true, variants = null } = {}) {
  const key = keyOf(GAME.id, c.id, variant, condition, language);
  const old = await db.get(key);
  const now = new Date().toISOString();
  await db.put({
    ...(old ?? { key, game: GAME.id, id: c.id, variant, condition, language, added: now, history: [] }),
    name: c.name, de: c.de, num: c.num, count: c.count, setName: c.setName, img: c.img,
    qty: (old?.qty ?? 0) + qty,
    checked: checked && (!old || old.checked === true),
    variants: variants ?? old?.variants ?? null,
    price: price ?? old?.price ?? null,
    history: price ? addPoint(old?.history ?? [], price.value) : old?.history ?? [],
    updated: price ? now : old?.updated ?? null,
  });
  navigator.storage?.persist?.();
  return async () => { old ? await db.put(old) : await db.remove(key); renderCollection(); };
}
const addPoint = (history, value) => {
  const d = new Date().toISOString().slice(0, 10);
  return [...history.filter((p) => p.d !== d), { d, v: value }].slice(-365);
};

let shown = 0;
async function showResult(hits) {
  paused = true;
  navigator.vibrate?.(50);
  statusEl.textContent = '';
  endBatch();
  const sheet = $('#sheet');
  sheet.hidden = false;
  await select(hits, 0);
}

async function select(hits, n) {
  const token = ++shown;
  const c = info(hits[n].card);
  const body = $('#sheet-body');
  const priceBox = el('div', { className: 'price' }, 'Loading price…');
  const variantSel = el('select', { disabled: true, ariaLabel: 'Variant' });
  const addBtn = el('button', { className: 'primary', textContent: 'Add to collection', disabled: true });
  const cond = conditionPicker($('#auto').checked ? batchCondition() : localStorage.condition ?? 'NM', (v) => (localStorage[$('#auto').checked ? 'batchCondition' : 'condition'] = v));
  const lang = languagePicker(localStorage.language ?? 'German', (v) => (localStorage.language = v));
  const others = el('div', { className: 'others' }, ...hits.map((h, i) => {
    const o = info(h.card);
    return el('img', {
      src: o.img, alt: o.name, className: i === n ? 'sel' : '', loading: 'lazy',
      onclick: () => select(hits, i),
    });
  }));
  body.replaceChildren(
    el('div', { className: 'head' },
      el('img', { src: c.img, alt: '' }),
      el('div', {},
        el('h2', { textContent: c.name }),
        c.de ? el('p', { textContent: c.de }) : null,
        el('p', { textContent: `${c.setName} · ${c.num}/${c.count}` }),
        priceBox)),
    el('p', { className: 'hint', textContent: 'Wrong card? Tap the right one:' }),
    others,
    el('div', { className: 'row' }, cond, lang),
    el('div', { className: 'row' }, variantSel, addBtn));

  let card = null;
  try { card = await fetchCard(c.id); } catch { /* offline: can still add without price */ }
  if (token !== shown) return;
  const variants = card ? variantsOf(card) : ['normal'];
  variantSel.replaceChildren(...variants.map((v) => el('option', { value: v, textContent: VARIANTS[v] })));
  const paint = () => {
    const p = card && priceOf(card, variantSel.value);
    const jp = lang.value === 'Japanese' && japaneseOf(p?.idProduct);
    if (jp) {
      priceBox.replaceChildren(
        el('strong', { textContent: (jp.sure ? '' : '≈ ') + euro(jp.value) }),
        el('small', { textContent: `Japanese trend · from ${euro(jp.low)} · 30-day ${euro(jp.avg30)}` }),
        jp.sure ? '' : el('small', { textContent: 'Several Japanese printings are possible, please check.' }),
        el('a', { href: cardmarketUrl(jp.idProduct, null, cond.value), target: '_blank', rel: 'noopener', textContent: 'Open on Cardmarket ↗' }));
      return p;
    }
    if (isAsian(lang.value)) {
      priceBox.replaceChildren(
        el('small', { textContent: `No ${lang.value} price available. Enter your own in the collection.` }),
        el('a', { href: searchUrl(c.name), target: '_blank', rel: 'noopener', textContent: 'Search on Cardmarket ↗' }));
      return p;
    }
    priceBox.replaceChildren(...(p ? [
      el('strong', { textContent: euro(p.value) }),
      el('small', { textContent: `trend · from ${euro(p.low)} · 30-day ${euro(p.avg30)}` }),
      p.idProduct ? el('a', { href: cardmarketUrl(p.idProduct, lang.value, cond.value), target: '_blank', rel: 'noopener', textContent: 'Open on Cardmarket ↗' }) : null,
    ].filter(Boolean) : [card ? 'No Cardmarket price for this card' : 'Offline – price will load later']));
    return p;
  };
  paint();
  variantSel.onchange = paint;
  cond.addEventListener('change', paint);
  lang.addEventListener('change', paint);
  variantSel.disabled = addBtn.disabled = false;
  const add = async () => {
    addBtn.disabled = true;
    addBtn.textContent = 'Saving…';
    try {
      const price = card && priceOf(card, variantSel.value);
      const undo = await addToCollection(c, variantSel.value, price, cond.value, lang.value, { variants: card && variants });
      toast(`Added ${c.name}`, undo);
      close(hits[n].card);
    } catch (e) {
      // Stay on the card and say what went wrong, so it can be tried again.
      addBtn.disabled = false;
      addBtn.textContent = 'Try again';
      toast(`Not saved: ${e.name}: ${e.message}`);
    }
  };
  addBtn.onclick = add;
}

function close(card) {
  shown++;
  $('#sheet').hidden = true;
  rejected = card ?? last;   // don't pop up again until another card is seen
  last = null;
  paused = false;
}

// ---------- collection ----------
async function renderCollection() {
  const entries = await db.all();
  const sort = $('#sort').value, q = $('#search').value.trim().toLowerCase();
  const value = (e) => (valueOf(e) ?? 0) * e.qty;
  const order = { value: (a, b) => value(b) - value(a), recent: (a, b) => b.added.localeCompare(a.added), name: (a, b) => a.name.localeCompare(b.name) };
  $('#total').textContent = euro(entries.reduce((s, e) => s + value(e), 0));
  $('#count').textContent = `${entries.reduce((s, e) => s + e.qty, 0)} cards`;
  const from = parseFloat($('#from').value) || 0;
  const needsCheck = (e) => !e.checked && (valueOf(e) ?? 0) >= from;
  const needsPrice = (e) => isAsian(langOf(e)) && valueOf(e) == null;
  const view = $('#view').value;
  const inView = { all: () => true, check: needsCheck, price: needsPrice }[view];
  $('#tocheck').textContent = `To check: ${entries.filter(needsCheck).length}`;
  const list = entries.filter((e) => inView(e) && `${e.name} ${e.de} ${e.setName}`.toLowerCase().includes(q)).sort(order[sort]);
  $('#more').hidden = list.length <= limit;
  // Only a page at a time: thousands of rows would stall the phone.
  $('#list').replaceChildren(...list.slice(0, limit).map((e) => {
    const asian = isAsian(langOf(e)), now = valueOf(e), jp = editionOf(e);
    const first = asian ? null : e.history[0]?.v;
    const diff = first && now ? ((now - first) / first) * 100 : 0;
    const change = async (d) => {
      e.qty += d;
      if (e.qty > 0) await db.put(e);
      else if (confirm(`Remove ${e.name}?`)) await db.remove(e.key);
      renderCollection();
    };
    // A change of condition, language or variant moves the entry, merging with one already there.
    const move = async (patch) => {
      const next = { ...e, condition: condOf(e), language: langOf(e), ...patch };
      const newVariant = next.variant !== e.variant;
      if (newVariant) Object.assign(next, { price: null, history: [], updated: null, ask: null });
      next.key = keyOf(e.game, e.id, next.variant, next.condition, next.language);
      const other = next.key !== e.key ? await db.get(next.key) : null;
      await db.put(other ? { ...other, qty: other.qty + e.qty, checked: !!(other.checked && next.checked) } : next);
      if (next.key !== e.key) await db.remove(e.key);
      if (newVariant) await updatePrice(next.key).catch(() => toast('Price will load later'));
      renderCollection();
    };
    const ask = el('input', {
      type: 'number', inputMode: 'decimal', min: '0.02', step: '0.01', ariaLabel: 'Selling price in EUR',
      value: e.ask ?? '', placeholder: now ? now.toFixed(2) : 'Price',
      onchange: async () => {
        const v = parseFloat(ask.value);
        e.ask = v > 0 ? v : null;
        await db.put(e);
        renderCollection();
      },
    });
    return el('li', {},
      el('img', { src: e.img, alt: '', loading: 'lazy' }),
      el('div', { className: 'grow' },
        el('b', { textContent: e.name }),
        el('small', { textContent: `${e.setName} · ${e.num}/${e.count} · ${VARIANTS[e.variant]}` }),
        el('span', {},
          asian && now == null ? el('em', { className: 'down', textContent: 'Enter your own price' })
            : (jp && !jp.sure && !e.ask ? '≈ ' : '') + euro(now) + (jp ? ' JP' : ''),
          jp && !jp.sure ? el('em', { textContent: ' check edition' }) : null,
          Math.abs(diff) >= 1 ? el('em', { className: diff > 0 ? 'up' : 'down', textContent: ` ${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(0)}%` }) : null,
          jp ? el('a', { href: cardmarketUrl(jp.idProduct, null, condOf(e)), target: '_blank', rel: 'noopener', textContent: ' ↗' })
            : asian ? el('a', { href: searchUrl(e.name), target: '_blank', rel: 'noopener', textContent: ' Search ↗' })
            : e.price?.idProduct ? el('a', { href: cardmarketUrl(e.price.idProduct, langOf(e), condOf(e)), target: '_blank', rel: 'noopener', textContent: ' ↗' }) : null),
        el('div', { className: 'listing' },
          e.variants?.length > 1 ? picker('Variant', e.variants.map((v) => [v, VARIANTS[v]]), e.variant, (v) => move({ variant: v })) : null,
          conditionPicker(condOf(e), (v) => move({ condition: v, checked: true })),
          languagePicker(langOf(e), (v) => move({ language: v })),
          el('label', {}, 'Sell €', ask),
          needsCheck(e) ? el('button', { textContent: '✓ Condition OK', onclick: () => move({ checked: true }) }) : null)),
      el('div', { className: 'qty' },
        el('button', { textContent: '−', onclick: () => change(-1) }),
        el('span', { textContent: e.qty }),
        el('button', { textContent: '+', onclick: () => change(1) })));
  }));
  $('#empty').hidden = entries.length > 0;
}

async function updatePrice(key) {
  const e = await db.get(key);
  if (!e) return;
  const card = await fetchCard(e.id);
  const price = priceOf(card, e.variant);
  const cur = await db.get(key);   // may have changed or been removed meanwhile
  if (cur) await db.put({
    ...cur, variants: variantsOf(card), updated: new Date().toISOString(),
    ...(price && { price, history: addPoint(cur.history, price.value) }),
  });
}

let refreshing = false;
async function refreshPrices(force = false) {
  if (refreshing || !navigator.onLine) return;
  refreshing = true;
  const stale = (await db.all()).filter((e) => force || !e.updated || Date.now() - Date.parse(e.updated) > 20 * 3600e3);
  let done = 0, failed = 0;
  const next = async () => {
    for (let e; (e = stale.pop());) {
      try { await updatePrice(e.key); done++; } catch { failed++; }
      if ((done + failed) % 50 === 0) toast(`Updating prices, ${stale.length} left`);
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  refreshing = false;
  if (done || failed) toast(`Prices updated: ${done}${failed ? `, ${failed} failed` : ''}`);
  renderCollection();
}

// ---------- export / backup ----------
function download(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = el('a', { href: URL.createObjectURL(file), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}
$('#csv').onclick = async () => {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Name', 'German name', 'Set', 'Number', 'Variant', 'Condition', 'Language', 'Quantity', 'Price EUR', 'Updated'],
    ...(await db.all()).map((e) => [e.name, e.de, e.setName, `${e.num}/${e.count}`, VARIANTS[e.variant], condOf(e), langOf(e), e.qty,
      valueOf(e)?.toFixed(2).replace('.', ','), e.updated?.slice(0, 10)])];
  download('collection.csv', 'text/csv', '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n'));
};
$('#sell').onclick = async () => {
  const min = parseFloat($('#min').value) || 0;
  const { text, cards, skipped, below, unchecked, asian } = sellFile(await db.all(), $('#which').value === 'duplicates', min);
  if (!cards) return toast(asian ? 'These Asian cards have no certain edition. List them by hand.' : skipped ? 'No Cardmarket ID yet. Tap “Update prices” first.' : 'Nothing to sell in this selection');
  toast([`Cards exported: ${cards}`, below && `${below} below ${euro(min)}`, skipped && `${skipped} without Cardmarket ID`,
    unchecked && `${unchecked} with unchecked condition`, asian && `${asian} Asian without certain edition left out`].filter(Boolean).join(', '));
  download('powertools-import.csv', 'text/csv', text);
};
$('#backup').onclick = async () => download('collection-backup.json', 'application/json', JSON.stringify(await db.all()));
$('#restore').onchange = async (ev) => {
  try {
    const entries = JSON.parse(await ev.target.files[0].text());
    if (!Array.isArray(entries) || !entries.every((e) => e.key && e.id && Array.isArray(e.history) && e.qty > 0)) throw new Error();
    for (const e of entries) await db.put(e);
    toast(`Restored ${entries.length} entries`);
    renderCollection();
  } catch { toast('That is not a backup file'); }
  ev.target.value = '';
};

// ---------- navigation ----------
function tab(name) {
  document.querySelectorAll('section, nav button').forEach((n) =>
    n.classList.toggle('active', (n.id || n.dataset.tab) === name));
  if (name === 'scan') startCamera();
  else { stopCamera(); close(); endBatch(); renderCollection(); refreshPrices(); }
}
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
$('#shutter').onclick = () => { rejected = null; scanFrame(true); };
$('#photo').onchange = (e) => { if (e.target.files[0]) scanPhoto(e.target.files[0]); e.target.value = ''; };
$('#close').onclick = () => close();
$('#sort').onchange = $('#view').onchange = $('#search').oninput = $('#from').onchange = () => { limit = 100; renderCollection(); };
$('#more').onclick = () => { limit += 100; renderCollection(); };
$('#refresh').onclick = () => refreshPrices(true);
$('#auto').checked = localStorage.auto === '1';
$('#auto').onchange = (e) => {
  localStorage.auto = e.target.checked ? '1' : '0';
  if (!e.target.checked) endBatch();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
  else if ($('#scan').classList.contains('active')) startCamera();
});

navigator.serviceWorker?.register('./sw.js');
statusEl.textContent = 'Loading card database…';
Promise.all([loadIndex(GAME.data), loadJapanese()]).then(([i]) => {
  index = i;
  document.body.dataset.ready = '1';
  $('#shutter').disabled = false;
  statusEl.textContent = '';
  startCamera();
  refreshPrices();
}).catch((e) => (statusEl.textContent = 'Could not load the card database: ' + e.message));
