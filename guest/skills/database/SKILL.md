---
name: database
description: A real Postgres for the app, running locally (PGlite) with Drizzle, and how a deploy points the same code at the user's own Supabase or Neon. Read it before storing data on the server.
---

# A database for the app

When the app needs data that outlives a reload of next dev (accounts, posts, orders), use Postgres. In this environment it is **PGlite**: Postgres compiled to WebAssembly, served on `127.0.0.1:5432` in this Linux by `pglite-server`. Its files stay on this browser's Linux disk, outside the project, so they aren't in commits or downloads, and resetting Linux clears them. The app talks to it like any Postgres, so a deploy only swaps the connection string.

Small, throwaway state (a theme, a draft) still belongs in React state or localStorage.

## Tools

- `db_schema`: the tables, columns and keys. **The first database call sets everything up**: it installs `@electric-sql/pglite`, `@electric-sql/pglite-socket`, `drizzle-orm` and `postgres` (a minute or two), writes `lib/db.js` and `db/schema.js` if they are missing, and starts the server. Call it first.
- `migrate` with `name` and `sql`: writes `db/migrations/<timestamp>_<name>.sql` and applies it. Without arguments it applies whatever is pending. Each file runs once, in a transaction.
- `db_query`: runs SQL and shows rows. Read-only unless `write: true`; use writes for seed data or a fix the user asked for, and change tables only with `migrate`.

## Building with it

1. Design the tables, then `migrate` with plain Postgres SQL (`create table todos (id serial primary key, title text not null, done boolean not null default false, created_at timestamptz not null default now());`).
2. Mirror them in `db/schema.js` with Drizzle (`pgTable`, `serial`, `text`, `boolean`, `timestamp` from `drizzle-orm/pg-core`). Keep the two in step: the SQL is what runs, the schema is for typed queries.
3. Query only on the server: server components, server actions (`"use server"`), route handlers. Never import `lib/db.js` from a client component.

```jsx
// app/page.jsx (a server component)
import { db } from "@/lib/db";
import { todos } from "@/db/schema";
import { desc } from "drizzle-orm";

export default async function Page() {
  const rows = await db.select().from(todos).orderBy(desc(todos.createdAt));
  return <ul>{rows.map((t) => <li key={t.id}>{t.title}</li>)}</ul>;
}
```

```js
// app/actions.js
"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { todos } from "@/db/schema";

export async function addTodo(formData) {
  await db.insert(todos).values({ title: String(formData.get("title") ?? "").slice(0, 200) });
  revalidatePath("/");
}
```

4. Seed a few rows with `db_query` and `write: true` so the page has something to show, then `check_preview`.

The quick preview that shows while Next.js starts renders in the browser and has no server: database pages work once next dev is up.

Drizzle's docs: `search_docs` (Drizzle is bundled), or https://orm.drizzle.team/docs/select.

## Deploying with the user's own database

The local database stays in this browser. For a deployed app the user brings their own Postgres; the code doesn't change, only `DATABASE_URL`:

- **Supabase**: Project → Connect → the *Transaction pooler* string (port 6543). `lib/db.js` already sets `prepare: false`, which the pooler needs.
- **Neon**: Dashboard → Connect → the pooled connection string (it ends in `?sslmode=require`).

Rules:

- The connection string is a password. Never write it into a project file, a commit or the chat. Ask for it with `ask_user` as a secret field when the user wants to try it here, A deploy from Noveo sends it to the host (the database URL in Publish, or the project's `DATABASE_URL` secret); for a deploy made elsewhere, tell them to set `DATABASE_URL` in the host's environment settings.
- A Postgres connection is raw TCP, which this Linux has only when Noveo Relay is paired. With the Relay, `migrate` can run against their database once `DATABASE_URL` is set as a secret. Without it, the tables are created on their side: the user pastes each file of `db/migrations/`, in order, into the provider's SQL editor. Say which applies when they deploy.
