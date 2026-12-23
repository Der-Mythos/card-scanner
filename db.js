// The collection lives on the phone in IndexedDB.
let handle;
const open = () => handle ??= new Promise((ok, fail) => {
  const r = indexedDB.open('card-scanner', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('cards', { keyPath: 'key' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});

async function run(mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction('cards', mode);
    const req = fn(tx.objectStore('cards'));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export const all = () => run('readonly', (s) => s.getAll());
export const get = (key) => run('readonly', (s) => s.get(key));
export const put = (entry) => run('readwrite', (s) => s.put(entry));
export const remove = (key) => run('readwrite', (s) => s.delete(key));
