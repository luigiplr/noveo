// worker/credits: prices, and the ledger's SQL against a real SQLite through a D1-shaped shim
// (the schema is migrations/, as D1 runs it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { costOf, ceilingOf } from "../worker/credits/prices.ts";
import { addTopup, balanceOf, grantMonthly, reserve, settle, PRO_MONTHLY } from "../worker/credits/ledger.ts";

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  db.prepare(`insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") values ('u', 'U', 'u@example.com', 1, 0, 0)`).run();
  const stmt = (sql, values = []) => ({
    bind: (...v) => stmt(sql, v),
    // node:sqlite rows have no prototype; D1's are plain objects.
    first: async () => { const r = db.prepare(sql).get(...values); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...values).map((r) => ({ ...r })) }),
    run: async () => db.prepare(sql).run(...values),
  });
  return { prepare: (sql) => stmt(sql) };
}

test("costs follow the price table", () => {
  // Sonnet 5.5: $2 in, $10 out per million.
  assert.equal(costOf("claude-sonnet-5-5", { prompt: 1_000_000, completion: 100_000, cacheRead: 0, cacheWrite: 0 }), 3_000_000);
  // Cached prompt tokens cost the cache-read price instead.
  assert.equal(costOf("claude-sonnet-5-5", { prompt: 1_000_000, completion: 0, cacheRead: 1_000_000, cacheWrite: 0 }), 100_000);
  // Haiku 5.5's long-prompt tier.
  assert.equal(costOf("claude-haiku-5-5", { prompt: 200_000, completion: 0, cacheRead: 0, cacheWrite: 0 }), 100_000);
  assert.equal(costOf("not-a-model", { prompt: 1, completion: 1, cacheRead: 0, cacheWrite: 0 }), 0);
  assert.ok(ceilingOf("claude-opus-5-5", 3500, 1000) >= 20_000 + 4_000);
});

test("monthly credits go first, top-ups after, and come back in reverse", async () => {
  const db = d1();
  await grantMonthly(db, "u", "in_1", null);
  await grantMonthly(db, "u", "in_1", null); // the same invoice twice counts once
  await addTopup(db, "u", "cs_1", 5_000_000);
  assert.deepEqual(await balanceOf(db, "u"), { monthly: PRO_MONTHLY, topup: 5_000_000, resetsAt: null });

  const hold = await reserve(db, "u", 22_000_000);
  assert.deepEqual(hold, { monthly: 20_000_000, topup: 2_000_000 });
  assert.deepEqual(await balanceOf(db, "u"), { monthly: 0, topup: 3_000_000, resetsAt: null });

  // Used 19, so 3 come back: the 2 from top-ups first, then 1 to monthly.
  await settle(db, "u", hold, 19_000_000, "req_1", "claude-sonnet-5-5");
  assert.deepEqual(await balanceOf(db, "u"), { monthly: 1_000_000, topup: 5_000_000, resetsAt: null });
});

test("a hold larger than the balance is refused and spends nothing", async () => {
  const db = d1();
  await addTopup(db, "u", "cs_2", 1_000_000);
  assert.equal(await reserve(db, "u", 2_000_000), null);
  assert.deepEqual(await balanceOf(db, "u"), { monthly: 0, topup: 1_000_000, resetsAt: null });
});

test("a new invoice resets monthly credits instead of adding to them", async () => {
  const db = d1();
  await grantMonthly(db, "u", "in_a", null);
  const hold = await reserve(db, "u", 5_000_000);
  await settle(db, "u", hold, 5_000_000, "req_a", "claude-opus-5-5");
  await grantMonthly(db, "u", "in_b", 123);
  assert.deepEqual(await balanceOf(db, "u"), { monthly: PRO_MONTHLY, topup: 0, resetsAt: 123 });
});
