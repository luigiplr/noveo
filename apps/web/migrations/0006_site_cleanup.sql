-- Noveo hosting's cleanup (worker/sites/sweep.ts).
-- When the owner of an inactive free site was warned that it comes down; the next publish clears it.
alter table "site" add column "warnedAt" integer;

-- The files kept manifests name, marked during one sweep of R2 (its start time is `gen`), so the
-- sweep can tell which files nothing names. Rows of older sweeps are pruned at the end of each.
create table "siteBlobMark" (
  "hash" text not null primary key,
  "gen" integer not null
);
