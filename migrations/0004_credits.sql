-- Noveo credits (worker/credits), in micro-dollars (1 = $0.000001). Pro's monthly credits reset
-- with each paid invoice; top-ups stay until spent. Spending takes from the monthly bucket first.
create table "credit_balance" (
  "userId" text not null primary key references "user" ("id") on delete cascade,
  "monthly" integer not null default 0,
  "topup" integer not null default 0,
  "resetsAt" integer,
  "updatedAt" integer not null
);

-- Every change, once: a Stripe invoice or Checkout session id, or a model request's id.
create table "credit_ledger" (
  "id" text not null primary key,
  "userId" text not null references "user" ("id") on delete cascade,
  "kind" text not null,       -- "grant" | "topup" | "usage"
  "micros" integer not null,  -- added (+) or spent (-)
  "detail" text,
  "createdAt" integer not null
);

create index "credit_ledger_userId_idx" on "credit_ledger" ("userId", "createdAt");
