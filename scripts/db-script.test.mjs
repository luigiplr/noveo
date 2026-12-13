// The database tools' guest client (src/db/db-script.mjs) with a fake postgres.js.
//   node --test scripts/db-script.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate, query, schema } from "../src/db/db-script.mjs";

/** A stand-in for postgres.js: tagged-template queries, unsafe().simple(), begin(mode, fn). */
function fakeSql(answers = {}) {
  const log = [];
  const result = (rows, command = "SELECT") => Object.assign([...rows], { command, count: rows.length });
  const sql = (strings, ...values) => {
    const text = strings.join("?");
    log.push({ text, values });
    for (const [k, v] of Object.entries(answers)) if (text.includes(k)) return Promise.resolve(result(v));
    return Promise.resolve(result([]));
  };
  sql.unsafe = (text) => ({ simple: () => { log.push({ text, unsafe: true }); return Promise.resolve(answers.unsafe ? answers.unsafe(text) : result([{ n: 1 }])); } });
  sql.begin = async (mode, fn) => { if (typeof mode === "function") { fn = mode; mode = ""; } log.push({ begin: mode }); return fn(sql); };
  return { sql, log };
}

test("queries are read-only unless asked", async () => {
  const { sql, log } = fakeSql();
  assert.match(await query(sql, "select 1 as n", false), /n\n1\n\(1 row\)/);
  assert.equal(log[0].begin, "read only");
  await query(sql, "insert into t values (1)", true);
  assert.equal(log.at(-2).begin, "read write");
});

test("a write's command and count read plainly", async () => {
  const { sql } = fakeSql({ unsafe: () => Object.assign([], { command: "INSERT", count: 3 }) });
  assert.equal(await query(sql, "insert …", true), "INSERT 3");
});

test("schema lists tables, columns and keys", async () => {
  const { sql } = fakeSql({
    "information_schema.columns": [
      { table_name: "todos", column_name: "id", data_type: "integer", is_nullable: "NO", column_default: "nextval('todos_id_seq')" },
      { table_name: "todos", column_name: "title", data_type: "text", is_nullable: "NO", column_default: null },
    ],
    "information_schema.table_constraints": [{ table_name: "todos", constraint_type: "PRIMARY KEY", column_name: "id" }],
  });
  const s = await schema(sql);
  assert.match(s, /^todos\n  id integer not null default nextval\('todos_id_seq'\) primary key\n  title text not null$/);
  assert.match(await schema(fakeSql().sql), /No tables yet/);
});

test("migrations apply once, in order", async () => {
  const { sql, log } = fakeSql({ "select name from __migrations": [{ name: "001_a.sql" }] });
  const out = await migrate(sql, [{ name: "002_b.sql", text: "create table b ()" }, { name: "001_a.sql", text: "create table a ()" }]);
  assert.equal(out, "Applied 002_b.sql.");
  assert.ok(log.some((l) => l.unsafe && l.text === "create table b ()"));
  assert.ok(!log.some((l) => l.unsafe && l.text === "create table a ()"));
});
