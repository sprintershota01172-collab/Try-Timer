// ひより: 端末の中(IndexedDB)への保存。使えないときはメモリだけで動き、そのことを画面に出す。
const DB = 'hiyori', VER = 1;
let dbp = null, memory = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB, VER); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbp;
}

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function available() { return !!(await open()); }

export async function loadAll() {
  const db = await open();
  if (!db) { memory = memory || { trips: new Map(), blobs: new Map(), meta: new Map() }; return { trips: [...memory.trips.values()], meta: Object.fromEntries(memory.meta) }; }
  const trips = await tx(db, 'trips', 'readonly', (s) => reqP(s.getAll()));
  const metaRows = await tx(db, 'meta', 'readonly', (s) => reqP(s.getAll()));
  const meta = {};
  for (const r of metaRows) meta[r.k] = r.v;
  return { trips, meta };
}

export async function putTrip(trip) {
  const db = await open();
  const copy = JSON.parse(JSON.stringify(trip));
  if (!db) { memory.trips.set(trip.id, copy); return; }
  await tx(db, 'trips', 'readwrite', (s) => s.put(copy));
}

export async function deleteTrip(id) {
  const db = await open();
  if (!db) { memory.trips.delete(id); return; }
  await tx(db, 'trips', 'readwrite', (s) => s.delete(id));
}

export async function setMeta(k, v) {
  const db = await open();
  if (!db) { memory.meta.set(k, v); return; }
  await tx(db, 'meta', 'readwrite', (s) => s.put({ k, v }));
}

export async function putBlob(id, blob) {
  const db = await open();
  if (!db) { memory.blobs.set(id, blob); return; }
  await tx(db, 'blobs', 'readwrite', (s) => s.put({ id, blob }));
}

export async function getBlob(id) {
  const db = await open();
  if (!db) return memory.blobs.get(id) || null;
  const r = await tx(db, 'blobs', 'readonly', (s) => reqP(s.get(id)));
  return r ? r.blob : null;
}

export async function deleteBlob(id) {
  const db = await open();
  if (!db) { memory.blobs.delete(id); return; }
  await tx(db, 'blobs', 'readwrite', (s) => s.delete(id));
}

// 端末が勝手に消さないように頼む(Safariは受け付けないこともある)
export async function askPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch {}
  return false;
}
