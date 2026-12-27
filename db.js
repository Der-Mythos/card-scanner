// The collection lives on the phone in IndexedDB.
// iOS Safari can lose the connection or never answer, so nothing waits forever:
// a failed or silent attempt drops the connection and is tried once more.
let handle;
const drop = () => { handle?.then((db) => db.close(), () => {}); handle = null; };

const within = (ms, what, start) => new Promise((ok, fail) => {
  const timer = setTimeout(() => fail(new Error(`${what} timed out`)), ms);
  start((v) => { clearTimeout(timer); ok(v); }, (e) => { clearTimeout(timer); fail(e ?? new Error(`${what} failed`)); });
});

const open = () => handle ??= within(3000, 'Opening storage', (ok, fail) => {
  const r = indexedDB.open('card-scanner', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('cards', { keyPath: 'key' });
  r.onsuccess = () => { r.result.onclose = r.result.onversionchange = drop; ok(r.result); };
  r.onerror = () => fail(r.error);
});

async function attempt(mode, fn) {
  const db = await open();
  return within(8000, 'Saving', (ok, fail) => {
    const tx = db.transaction('cards', mode);
    const req = fn(tx.objectStore('cards'));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
// Writes here are whole-entry put/delete, so repeating one is harmless.
const run = (mode, fn) => attempt(mode, fn).catch(() => { drop(); return attempt(mode, fn); });

export const all = () => run('readonly', (s) => s.getAll());
export const get = (key) => run('readonly', (s) => s.get(key));
export const put = (entry) => run('readwrite', (s) => s.put(entry));
export const remove = (key) => run('readwrite', (s) => s.delete(key));
