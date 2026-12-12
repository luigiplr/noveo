// Saved versions survive a reload: they live in this browser's IndexedDB. Each is the
// app's own files (no node_modules), a few KB to a few hundred KB.

export type SavedVersion = { n: number; label: string; files: Record<string, string> };

const DB = "client-factory";
const STORE = "kv";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function loadVersions(): Promise<SavedVersion[]> {
  try {
    return ((await tx("readonly", (s) => s.get("versions"))) as SavedVersion[] | undefined) ?? [];
  } catch {
    return [];
  }
}

export async function saveVersions(v: SavedVersion[]) {
  try {
    await tx("readwrite", (s) => s.put(v, "versions"));
  } catch (e) {
    console.warn("[factory] could not save versions", e);
  }
}
