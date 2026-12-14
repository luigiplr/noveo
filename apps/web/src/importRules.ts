// What an imported folder or .zip keeps (src/importDir.ts, src/zipImport.ts). No imports, so
// node:test can load it as it is.

export type PickedFile = { path: string; size: number; file: () => Promise<File> };
export type Picked = { name: string; files: PickedFile[]; skipped: Map<string, number>; hasGit: boolean };

/** Folders never copied: dependencies and build output the guest makes itself. */
export const SKIP_DIRS = new Set(["node_modules", ".next", ".turbo", ".vercel", ".pnpm-store", ".yarn/cache"]);
export const SKIP_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
/** The most an import may hold: the guest keeps it on its disk, which lives in IndexedDB. */
export const MAX_BYTES = 400 * 2 ** 20;

/** Whether `path` is copied; counts what is skipped, and notes a .git folder. */
export function keep(path: string, picked: Picked): boolean {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i++) {
    const dir = parts[i]!;
    if (SKIP_DIRS.has(dir) || SKIP_DIRS.has(parts.slice(i, i + 2).join("/"))) {
      const key = parts.slice(0, i + 1).join("/");
      picked.skipped.set(key, (picked.skipped.get(key) ?? 0) + 1);
      return false;
    }
    if (dir === ".git") picked.hasGit = true;
  }
  return !SKIP_FILES.has(parts.at(-1)!);
}
