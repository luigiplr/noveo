// Migrations on publish (src/deploy/migrationsPlan.ts).
//   node --test scripts/deploy-migrations.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowListWith, alreadyThere, asTransaction, dropsData, pending } from "../src/deploy/migrationsPlan.ts";

const f = (name, text = "select 1;") => ({ name, text });

test("pending: the files not applied yet, in name order, .sql only", () => {
  const files = [f("20261214_b.sql"), f("20261213_a.sql"), f("notes.md"), f("20261215_c.sql")];
  assert.deepEqual(pending(files, ["20261214_b.sql"]).map((m) => m.name), ["20261213_a.sql", "20261215_c.sql"]);
  assert.deepEqual(pending([], []), []);
});

test("dropsData: tables, columns, schemas and truncate; not defaults, constraints or comments", () => {
  assert.equal(dropsData("drop table todos;"), true);
  assert.equal(dropsData("ALTER TABLE todos DROP COLUMN done;"), true);
  assert.equal(dropsData("alter table todos drop done;"), true);
  assert.equal(dropsData("truncate todos;"), true);
  assert.equal(dropsData("alter table todos alter column done drop default;"), false);
  assert.equal(dropsData("alter table todos drop constraint todos_pkey;"), false);
  assert.equal(dropsData("-- drop table todos\ncreate table x (id int);"), false);
  assert.equal(dropsData("insert into notes (body) values ('drop table later');"), false);
  assert.equal(dropsData("create table todos (id serial primary key);"), false);
});

test("alreadyThere: Postgres codes for things that exist, or the words", () => {
  assert.equal(alreadyThere({ code: "42P07" }), true);
  assert.equal(alreadyThere({ code: "23505" }), false);
  assert.equal(alreadyThere(new Error('relation "todos" already exists')), true);
  assert.equal(alreadyThere(new Error("syntax error")), false);
});

test("asTransaction: the file and its record commit together, quotes escaped", () => {
  assert.equal(asTransaction(f("2026_it's.sql", "create table a (id int)\n")), "begin;\ncreate table a (id int);\ninsert into __migrations (name) values ('2026_it''s.sql');\ncommit;");
});

test("allowListWith: adds the site once", () => {
  assert.equal(allowListWith("", "https://a.vercel.app"), "https://a.vercel.app/**");
  assert.equal(allowListWith("http://localhost:3000/**", "https://a.vercel.app/"), "http://localhost:3000/**,https://a.vercel.app/**");
  assert.equal(allowListWith("https://a.vercel.app/**", "https://a.vercel.app"), null);
  assert.equal(allowListWith(null, "https://b.noveo.site"), "https://b.noveo.site/**");
});

test("buckets from config.toml, and their SQL", async () => {
  const { bucketsOf, bucketsSql } = await import("../src/deploy/migrationsPlan.ts");
  const toml = "[api]\nport = 1\n[storage.buckets.avatars]\npublic = true # shown\n[storage.buckets.private-docs]\nfile_size_limit = \"5MiB\"\n[auth]\npublic = true\n";
  assert.deepEqual(bucketsOf(toml), [{ name: "avatars", public: true }, { name: "private-docs", public: false }]);
  assert.match(bucketsSql(bucketsOf(toml)), /values \('avatars', 'avatars', true\) on conflict \(id\) do update/);
});

test("functions grouped by folder, with _shared, needing an index", async () => {
  const { functionsOf } = await import("../src/deploy/migrationsPlan.ts");
  const f = (path) => ({ path, text: "" });
  const out = functionsOf([f("supabase/functions/hello/index.ts"), f("supabase/functions/hello/lib.ts"), f("supabase/functions/_shared/cors.ts"), f("supabase/functions/broken/main.ts")]);
  assert.deepEqual(out.map((x) => [x.slug, x.entry, x.files.length]), [["hello", "supabase/functions/hello/index.ts", 3]]);
});
