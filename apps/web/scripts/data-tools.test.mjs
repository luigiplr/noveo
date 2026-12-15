// query_data and query_sqlite's pure parts (src/data/table.ts), and query_sqlite's work
// (src/data/sqlite.ts) on SQLite's own Node build, all in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import init from "@sqlite.org/sqlite-wasm";
import { appRelative, cell, dataFilesIn, formatTable, MAX_ROWS } from "../src/data/table.ts";
import { runSqlite } from "../src/data/sqlite.ts";

test("the data files a query names, quoted, each once; URLs and globs left alone", () => {
  assert.deepEqual(
    dataFilesIn(`select * from 'data/sales.csv' s join read_parquet("x.parquet") p using (id) where s.note <> 'it''s.json' and 'data/sales.csv' is not null`),
    ["data/sales.csv", "x.parquet", "it's.json"],
  );
  assert.deepEqual(dataFilesIn("select * from read_csv('https://example.com/a.csv'), 'logs/*.ndjson', 'notes.txt', 'b.TSV'"), ["b.TSV"]);
});

test("paths stay inside the app", () => {
  assert.equal(appRelative("./data/a.csv"), "data/a.csv");
  assert.equal(appRelative("/home/user/app/db.sqlite"), "db.sqlite");
  assert.throws(() => appRelative("../etc/passwd"), /inside the app/);
  assert.throws(() => appRelative("data/../../x"), /inside the app/);
});

test("rows are a compact table, capped", () => {
  assert.equal(cell(null), "null");
  assert.equal(cell(12n), "12");
  assert.equal(cell(new Uint8Array(3)), "<blob 3 bytes>");
  assert.equal(cell({ a: 1n, b: ["x", null] }), '{"a":"1","b":["x",null]}');
  assert.equal(cell("x".repeat(500)).length, 200);
  assert.equal(formatTable(["a", "b"], [[1, "x"]]), "a | b\n1 | x\n(1 row)");
  assert.equal(formatTable(["a"], []), "a\n(no rows)");
  const many = formatTable(["n"], Array.from({ length: MAX_ROWS + 5 }, (_, i) => [i]));
  assert.equal(many.split("\n").length, MAX_ROWS + 2);
  assert.match(many, /\(first 200 rows; add a LIMIT or aggregate for the rest\)$/);
});

test("query_sqlite: writes need write, the file's bytes come back only when changed, schema lists columns", async () => {
  const sqlite3 = await init();
  const made = runSqlite(sqlite3, null, { sql: "create table users (id integer primary key, email text not null default ''); create table posts (id integer primary key, user_id integer references users(id)); insert into users (email) values ('a@x'), ('b@x')", write: true });
  assert.match(made.text, /^OK, 2 rows changed$/);
  assert.ok(made.bytes && new TextDecoder().decode(made.bytes.subarray(0, 15)) === "SQLite format 3");
  const db = made.bytes;

  assert.equal(runSqlite(sqlite3, db, { sql: "select id, email from users order by id; select 1 as one where 0" }).text, "id | email\n1 | a@x\n2 | b@x\n(2 rows)");
  assert.throws(() => runSqlite(sqlite3, db, { sql: "delete from users" }), /readonly.*write: true/);
  assert.equal(runSqlite(sqlite3, db, { sql: "select count(*) from users", write: true }).bytes, undefined, "a read in write mode leaves the file alone");

  const changed = runSqlite(sqlite3, db, { sql: "delete from users where id = 2", write: true });
  assert.equal(changed.text, "OK, 1 row changed");
  assert.equal(runSqlite(sqlite3, changed.bytes, { sql: "select count(*) as n from users" }).text, "n\n1\n(1 row)");

  const schema = runSqlite(sqlite3, db, { schema: true }).text;
  assert.match(schema, /posts\n {2}id INTEGER primary key\n {2}user_id INTEGER references users\(id\)/);
  assert.match(schema, /users\n {2}id INTEGER primary key\n {2}email TEXT not null default ''/);
  assert.throws(() => runSqlite(sqlite3, new TextEncoder().encode("hello"), { schema: true }), /Not a SQLite database/);
});

test("query_sqlite: a write on a missing file that makes nothing writes nothing", async () => {
  const sqlite3 = await init();
  assert.deepEqual(runSqlite(sqlite3, null, { sql: "select 1 as one", write: true }), { text: "one\n1\n(1 row)" });
});
