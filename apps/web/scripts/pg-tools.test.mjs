// The agent's database tools in the page (src/pg/tools.ts) on a real in-memory PGlite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { run } from "../src/pg/tools.ts";

const fresh = () => new PGlite();
const none = async () => [];

test("a query reads; a write needs write, and Postgres refuses it otherwise", async () => {
  const db = fresh();
  await db.exec("create table notes (id serial primary key, body text, meta jsonb)");
  await assert.rejects(run({ op: "query", sql: "insert into notes (body) values ('x')", write: false }, db, none), /read-only/);
  assert.match(await run({ op: "query", sql: "insert into notes (body, meta) values ('a', '{\"k\":1}'), ('b', null)", write: true }, db, none), /^OK, 2 rows$/);
  const out = await run({ op: "query", sql: "select id, body, meta from notes order by id; select count(*) as n from notes", write: false }, db, none);
  assert.match(out, /^id \| body \| meta\n1 \| a \| \{"k":1\}\n2 \| b \| null\n\(2 rows\)\n\nn\n2\n\(1 row\)$/);
  await db.close();
});

test("schema lists tables, columns and keys", async () => {
  const db = fresh();
  assert.match(await run({ op: "schema" }, db, none), /No tables yet/);
  await db.exec("create table users (id serial primary key, email text unique not null); create table posts (id serial primary key, user_id int references users(id))");
  const out = await run({ op: "schema" }, db, none);
  assert.match(out, /users\n {2}id integer not null default nextval\('users_id_seq'::regclass\) primary key\n {2}email text not null unique/);
  assert.match(out, /user_id integer references users\(id\)/);
  await db.close();
});

test("migrate applies pending files once, in order, and a failing one not at all", async () => {
  const db = fresh();
  const files = [
    { name: "2_more.sql", text: "alter table todos add column done boolean not null default false;" },
    { name: "1_todos.sql", text: "create table todos (id serial primary key, title text);" },
  ];
  assert.equal(await run({ op: "migrate" }, db, async () => files), "Applied 1_todos.sql, 2_more.sql.");
  assert.equal(await run({ op: "migrate" }, db, async () => files), "No pending migrations (2 applied).");
  const bad = [...files, { name: "3_bad.sql", text: "create table half (id int); select * from nowhere;" }];
  await assert.rejects(run({ op: "migrate" }, db, async () => bad), /3_bad\.sql failed, nothing of it was applied/);
  assert.equal((await db.query("select to_regclass('half') as t")).rows[0].t, null, "the failed migration left nothing behind");
  await db.close();
});
