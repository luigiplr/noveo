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
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
  });
}

// Each project has its own list (two tabs, two projects). The one list from before goes to the
// first project that reads its own, which on the first boot is the project that was open.
export async function loadVersions(project: string): Promise<SavedVersion[]> {
  try {
    const own = (await tx("readonly", (s) => s.get(`versions.${project}`))) as SavedVersion[] | undefined;
    if (own) return own;
    const old = (await tx("readonly", (s) => s.get("versions"))) as SavedVersion[] | undefined;
    if (!old) return [];
    await tx("readwrite", (s) => s.put(old, `versions.${project}`));
    await tx("readwrite", (s) => s.delete("versions"));
    return old;
  } catch {
    return [];
  }
}

export async function saveVersions(project: string, v: SavedVersion[]) {
  try {
    await tx("readwrite", (s) => s.put(v, `versions.${project}`));
  } catch (e) {
    console.warn("[factory] could not save versions", e);
  }
}
