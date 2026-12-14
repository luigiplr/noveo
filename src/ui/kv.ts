// A tiny IndexedDB key-value store for the fx terminal's sessions and sign-in.
const DB = "client-factory-ui";
const STORE = "kv";

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  }));
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const r = fn(tx.objectStore(STORE));
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
    // A write is done when its transaction commits: a full disk (QuotaExceededError) shows up
    // only there, as an abort.
    if (mode === "readonly") r.onsuccess = () => resolve(r.result);
    else {
      tx.oncomplete = () => resolve(r.result);
      tx.onabort = () => reject(tx.error ?? r.error ?? new Error("IndexedDB transaction aborted"));
    }
  });
}

/** A write that ran out of room makes some (src/storage.ts) and is tried once more. */
async function write<T>(fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  try {
    return await run("readwrite", fn);
  } catch (e) {
    const { freeSpace, isQuotaError } = await import("@/storage");
    if (!isQuotaError(e)) throw e;
    await freeSpace((l) => console.warn("[factory]", l));
    return run("readwrite", fn);
  }
}

export const kv = {
  get: <T>(key: string) => run<T | undefined>("readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  set: (key: string, value: unknown) => write((s) => s.put(value, key)).then(() => {}),
  del: (key: string) => write((s) => s.delete(key)).then(() => {}),
};
