-- Noveo hosting (worker/sites): who owns which name.noveo.site, and what it serves now.
-- KV (SITES_KV, site:<name>) holds the same pointer for the dispatch Worker (apps/sites/worker.ts).
create table "site" (
  "name" text not null primary key,
  "userId" text not null references "user" ("id") on delete cascade,
  "kind" text,                -- "static" (R2) or "worker" (Workers for Platforms), null while only claimed
  "version" text,
  "projectName" text,
  "createdAt" integer not null,
  "updatedAt" integer not null
);

create index "site_userId_idx" on "site" ("userId");
