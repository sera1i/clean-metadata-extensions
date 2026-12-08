// Tiny IndexedDB helper: remembers the folder you picked (a FileSystemDirectoryHandle)
const CWS_DB = "cws-fs", CWS_STORE = "h";
function cwsDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(CWS_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(CWS_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key) {
  const db = await cwsDb();
  return new Promise((res, rej) => { const q = db.transaction(CWS_STORE).objectStore(CWS_STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(key, val) {
  const db = await cwsDb();
  return new Promise((res, rej) => { const t = db.transaction(CWS_STORE, "readwrite"); t.objectStore(CWS_STORE).put(val, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
async function idbDel(key) {
  const db = await cwsDb();
  return new Promise((res, rej) => { const t = db.transaction(CWS_STORE, "readwrite"); t.objectStore(CWS_STORE).delete(key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
