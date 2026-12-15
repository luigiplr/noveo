---
name: sqlite
description: SQLite in the visitor's browser for a client-only app (Vite + React or plain HTML), with the official @sqlite.org/sqlite-wasm and OPFS so the data survives a reload. Read before giving a client-only app a real database.
---

# SQLite in the browser

For a client-only app whose data outgrows `localStorage` (hundreds of rows, queries, joins), run SQLite in the visitor's browser with the official build, `@sqlite.org/sqlite-wasm`. Its data lives in that browser's Origin Private File System (OPFS): it survives reloads, but it is per browser and per site, never synced, and a visitor can clear it. Data shared between people or devices needs a server database instead (the `database` guide, in a project with a server).

`bun add @sqlite.org/sqlite-wasm`

## Vite config

Keep Vite from pre-bundling it, or it can't find its `.wasm`:

```js
// vite.config.js: add beside the existing base and server
optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
```

## A worker that owns the database

OPFS storage only works in a Worker. Use the `opfs-sahpool` VFS: it needs no special headers.

```js
// src/db.worker.js
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

const ready = (async () => {
  const sqlite3 = await sqlite3InitModule();
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "app" });
  const db = new pool.OpfsSAHPoolDb("/app.db");
  db.exec("create table if not exists todos (id integer primary key, title text not null, done integer not null default 0)");
  return db;
})();

self.onmessage = async ({ data: { id, sql, bind } }) => {
  try {
    const db = await ready;
    postMessage({ id, rows: db.exec({ sql, bind, rowMode: "object", returnValue: "resultRows" }) });
  } catch (e) {
    postMessage({ id, error: String(e?.message ?? e) });
  }
};
```

```js
// src/db.js: the rest of the app calls sql(...)
const worker = new Worker(new URL("./db.worker.js", import.meta.url), { type: "module" });
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data }) => {
  const p = waiting.get(data.id);
  waiting.delete(data.id);
  data.error ? p.reject(new Error(data.error)) : p.resolve(data.rows);
};
export const sql = (text, bind) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, { resolve, reject });
  worker.postMessage({ id, sql: text, bind });
});
```

`await sql("insert into todos (title) values (?)", [title])`, `await sql("select * from todos order by id")`. Always bind values with `?`; never build SQL from what a visitor typed.

## Notes

- `opfs-sahpool` lets one tab hold the database at a time. A second tab of the app gets an error opening it: say so in the UI.
- The other VFS, `opfs`, allows several tabs but needs `SharedArrayBuffer`, so the page must be cross-origin isolated: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on the dev server (`server.headers`) and on the host after deploy. That blocks cross-origin images, scripts and iframes that don't send CORP or CORS headers (embeds, many CDNs). Use it only when several tabs must write.
- To seed data, run the `create table` and `insert` statements on first open. The `query_sqlite` tool works on `.db` files in the project, not on a browser's OPFS.
- Schema changes: keep a `pragma user_version` and run each upgrade step once when it's lower.
