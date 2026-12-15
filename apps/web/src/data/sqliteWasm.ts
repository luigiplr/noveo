// The official SQLite Wasm build, loaded once for query_sqlite (src/tools/data.ts), its .wasm
// self-hosted as a Vite asset. It runs on the page's thread: the databases are small and in memory.
import init, { type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import wasmUrl from "@sqlite.org/sqlite-wasm/sqlite3.wasm?url";

let loaded: Promise<Sqlite3Static> | null = null;

export function loadSqlite(): Promise<Sqlite3Static> {
  // init's types take no options; it passes Emscripten's (locateFile, print) through.
  const withOptions = init as unknown as (opts: { locateFile(): string; print(): void; printErr(): void }) => Promise<Sqlite3Static>;
  loaded ??= withOptions({ locateFile: () => wasmUrl, print() {}, printErr() {} }).catch((e: unknown) => {
    loaded = null;
    throw e;
  });
  return loaded;
}
