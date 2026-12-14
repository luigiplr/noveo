// The credit balance in D1. Every write is one statement, so two requests at once can't spend
// the same credit: a request holds back its most possible cost first (reserve), then gives back
// what it didn't use (settle). Monthly credits go first, then top-ups.
import type { D1 } from "../sites/bindings";

export const PRO_MONTHLY = 20_000_000; // $20

export type Hold = { monthly: number; topup: number };
export type Balance = { monthly: number; topup: number; resetsAt: number | null };

export async function balanceOf(db: D1, userId: string): Promise<Balance> {
  const row = await db.prepare(`select "monthly", "topup", "resetsAt" from "credit_balance" where "userId" = ?`).bind(userId).first<Balance>();
  return row ?? { monthly: 0, topup: 0, resetsAt: null };
}

/** Holds `micros`, or returns null when the balance is short. */
export async function reserve(db: D1, userId: string, micros: number): Promise<Hold | null> {
  const before = await balanceOf(db, userId);
  if (before.monthly + before.topup < micros) return null;
  // SQLite reads every column's old value on the right-hand side, so the split is consistent;
  // the where clause makes it all-or-nothing if another request spent in between.
  const r = (await db.prepare(
    `update "credit_balance" set "monthly" = max("monthly" - ?1, 0), "topup" = "topup" - max(?1 - "monthly", 0), "updatedAt" = ?2
     where "userId" = ?3 and "monthly" + "topup" >= ?1 returning "monthly", "topup"`,
  ).bind(micros, Date.now(), userId).first<{ monthly: number; topup: number }>());
  if (!r) return null;
  const fromMonthly = Math.min(before.monthly, micros);
  return { monthly: fromMonthly, topup: micros - fromMonthly };
}

/** After the request: what it really cost is spent, the rest goes back where it came from. */
export async function settle(db: D1, userId: string, hold: Hold, spent: number, id: string, detail: string) {
  const held = hold.monthly + hold.topup;
  const back = Math.max(0, held - spent);
  // Top-ups are given back first (they don't expire), then monthly credits.
  const toTopup = Math.min(back, hold.topup);
  const toMonthly = back - toTopup;
  const extra = Math.max(0, spent - held); // a request that ran past its hold (rare: a low estimate)
  await db.prepare(
    `update "credit_balance" set "monthly" = max("monthly" + ? - ?, 0), "topup" = "topup" + ?, "updatedAt" = ? where "userId" = ?`,
  ).bind(toMonthly, extra, toTopup, Date.now(), userId).run();
  if (spent > 0) {
    await db.prepare(`insert or ignore into "credit_ledger" ("id", "userId", "kind", "micros", "detail", "createdAt") values (?, ?, 'usage', ?, ?, ?)`)
      .bind(id, userId, -spent, detail.slice(0, 200), Date.now()).run();
  }
}

/** Pro's monthly credits, set (not added) once per paid invoice. */
export async function grantMonthly(db: D1, userId: string, invoiceId: string, resetsAt: number | null) {
  const now = Date.now();
  const first = await db.prepare(`insert or ignore into "credit_ledger" ("id", "userId", "kind", "micros", "detail", "createdAt") values (?, ?, 'grant', ?, 'Pro monthly credits', ?) returning "id"`)
    .bind(invoiceId, userId, PRO_MONTHLY, now).first();
  if (!first) return; // this invoice was counted already
  await db.prepare(
    `insert into "credit_balance" ("userId", "monthly", "topup", "resetsAt", "updatedAt") values (?1, ?2, 0, ?3, ?4)
     on conflict ("userId") do update set "monthly" = ?2, "resetsAt" = ?3, "updatedAt" = ?4`,
  ).bind(userId, PRO_MONTHLY, resetsAt, now).run();
}

/** A paid top-up, added once per Checkout session. */
export async function addTopup(db: D1, userId: string, sessionId: string, micros: number) {
  const now = Date.now();
  const first = await db.prepare(`insert or ignore into "credit_ledger" ("id", "userId", "kind", "micros", "detail", "createdAt") values (?, ?, 'topup', ?, 'Credits', ?) returning "id"`)
    .bind(sessionId, userId, micros, now).first();
  if (!first) return;
  await db.prepare(
    `insert into "credit_balance" ("userId", "monthly", "topup", "updatedAt") values (?1, 0, ?2, ?3)
     on conflict ("userId") do update set "topup" = "topup" + ?2, "updatedAt" = ?3`,
  ).bind(userId, micros, now).run();
}

/** This month's spend by model, for Settings › Plan and credits. */
export async function usageSince(db: D1, userId: string, since: number) {
  const { results } = await db.prepare(
    `select "detail" as model, -sum("micros") as micros, count(*) as requests from "credit_ledger" where "userId" = ? and "kind" = 'usage' and "createdAt" >= ? group by "detail" order by micros desc`,
  ).bind(userId, since).all<{ model: string; micros: number; requests: number }>();
  return results;
}
