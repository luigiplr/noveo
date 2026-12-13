// The Backend card's pure parts (src/backend/format.ts).   node --test scripts/backend.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { backendLine, dashboardUrl, envFor, ENV_NAMES, generatePassword, migrationPath, pickAnonKey, rowsText } from "../src/backend/format.ts";

test("a connection's variables match the names Disconnect removes", () => {
  const sb = envFor({ provider: "supabase", id: "abcd", name: "x" }, "eyJ.anon");
  assert.deepEqual(sb, { NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJ.anon" });
  assert.deepEqual(Object.keys(sb), ENV_NAMES.supabase);
  assert.deepEqual(Object.keys(envFor({ provider: "neon", id: "p", name: "x", databaseUrl: "postgres://u:p@h/db" })), ENV_NAMES.neon);
});

test("dashboards and the agent's line", () => {
  assert.equal(dashboardUrl({ provider: "supabase", id: "abcd" }), "https://supabase.com/dashboard/project/abcd");
  assert.equal(dashboardUrl({ provider: "neon", id: "cool-sun-123" }), "https://console.neon.tech/app/projects/cool-sun-123");
  assert.equal(backendLine(null), "");
  const line = backendLine({ provider: "supabase", id: "abcd", name: "Shop" });
  assert.match(line, /"Shop"/);
  assert.match(line, /run_sql/);
  assert.match(line, /\.env\.local \(gitignored\)/);
  // The line never carries a key or connection string.
  assert.doesNotMatch(backendLine({ provider: "neon", id: "p", name: "n", databaseUrl: "postgres://u:secret@h/db" }), /secret/);
});

test("passwords are 24 letters and digits", () => {
  const p = generatePassword();
  assert.match(p, /^[A-Za-z0-9]{24}$/);
  assert.notEqual(p, generatePassword());
  // Bytes past the last whole run of the alphabet are skipped, not folded in.
  let calls = 0;
  const fixed = generatePassword((n) => (calls++ ? new Uint8Array(n).fill(0) : new Uint8Array(n).fill(255)));
  assert.equal(fixed, "A".repeat(24));
});

test("the browser key is the anon key, else the publishable one", () => {
  assert.equal(pickAnonKey([{ name: "service_role", api_key: "s" }, { name: "anon", type: "legacy", api_key: "a" }]), "a");
  assert.equal(pickAnonKey([{ name: "default", type: "publishable", api_key: "sb_publishable_x" }, { name: "default", type: "secret", api_key: "sb_secret_x" }]), "sb_publishable_x");
  assert.equal(pickAnonKey([{ name: "service_role", api_key: "s" }]), undefined);
});

test("migration files and rows", () => {
  assert.equal(migrationPath("supabase/migrations", "Add todos!", new Date("2026-12-13T19:05:09Z")), "supabase/migrations/20261213190509_add_todos.sql");
  assert.equal(rowsText([]), "Done. No rows.");
  assert.match(rowsText(Array.from({ length: 250 }, (_, i) => ({ i }))), /\(50 more rows\)$/);
});
