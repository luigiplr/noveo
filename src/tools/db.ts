// The agent's database tools (src/db/guestDb.ts): the schema, queries, and migrations. The first
// call installs and starts the local Postgres (PGlite) when the project has none yet.
import type { HostTool } from "./types";
import { writeFile } from "@/linux";

const db = () => import("@/db/guestDb");
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "change";

export function dbTools(changed: (path: string) => void): HostTool[] {
  return [
    {
      name: "db_schema",
      description: "Shows the app's local Postgres database: every table with its columns, types, keys and defaults. The first database call sets the database up (installs PGlite, Drizzle and postgres.js with pnpm, scaffolds lib/db.js and db/schema.js, starts it); read ~/.factory/skills/database/SKILL.md before building with it.",
      idempotent: true,
      inputSchema: { type: "object", properties: {} },
      execute: async (_: unknown, { signal }) => (await db()).runDb({ op: "schema" }, signal),
    },
    {
      name: "db_query",
      description: "Runs SQL on the app's local Postgres and returns the rows (up to 200). Read-only unless write is true: Postgres refuses inserts, updates, deletes and DDL in a read-only call. Use write only for data the user asked for (seed rows, a fix); change tables with migrate, not here.",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: {
          sql: { type: "string", description: "One or more statements; no parameters." },
          write: { type: "boolean", description: "Allow writes. Default false." },
        },
        required: ["sql"],
      },
      execute: async ({ sql, write }: { sql: string; write?: boolean }, { signal }) => (await db()).runDb({ op: "query", sql: String(sql ?? ""), write: write === true }, signal),
    },
    {
      name: "migrate",
      description: "Applies the SQL migrations in db/migrations that haven't run yet, in name order, each in a transaction. Pass name and sql to add a new migration file first (db/migrations/<timestamp>_<name>.sql) and apply it. Keep db/schema.js (Drizzle) in step with each migration. The same files set up a Supabase or Neon database on deploy.",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "A few words, e.g. \"add todos\"." },
          sql: { type: "string", description: "The migration's SQL." },
        },
      },
      async execute({ name, sql }: { name?: string; sql?: string }, { signal }) {
        if (sql?.trim()) {
          const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
          const path = `db/migrations/${stamp}_${slugOf(name ?? "change")}.sql`;
          await writeFile(path, sql.trim() + "\n");
          changed(path);
        }
        return (await db()).runDb({ op: "migrate" }, signal);
      },
    },
  ];
}
