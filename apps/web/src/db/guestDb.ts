// The app's local database: Postgres in this browser tab (PGlite, src/pg/index.ts), reached by
// the app in Linux at 127.0.0.1:5432 through a small forwarder, and by the agent's tools in the
// page. Its data lives in this browser's IndexedDB, outside the project: it isn't in commits or
// downloads.
// The app reaches it with Drizzle over postgres.js and DATABASE_URL, which is what a deploy
// points at the visitor's own Supabase or Neon instead (packages/guest/skills/database/SKILL.md).
// The app's two client packages are added the first time the agent uses a database tool (`bun
// add`, or `pnpm add` on an older disk); the database itself needs nothing installed.
import { exec, readFile, writeFile } from "@/linux";
import { DATABASE_URL, DB_PORT, ensureBridge, startPostgres, withDb } from "@/pg";
import { run, type DbRequest, type Migration } from "@/pg/tools";

export { DATABASE_URL, DB_PORT };
/** Exact versions, each at least two weeks old when pinned (2026-12). */
const PACKAGES = ["drizzle-orm@0.45.4", "postgres@3.4.9"];

const SCHEMA_JS = `// The database's tables, for Drizzle's typed queries (https://orm.drizzle.team/docs/sql-schema-declaration).
// Each change here also needs a SQL migration in db/migrations (the migrate tool applies them).
// import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
//
// export const notes = pgTable("notes", {
//   id: serial("id").primaryKey(),
//   body: text("body").notNull(),
//   createdAt: timestamp("created_at").defaultNow().notNull(),
// });
export {};
`;
const DB_JS = `// The app's database: Drizzle over postgres.js. Locally DATABASE_URL is unset and it uses the
// in-browser Postgres (PGlite); a deploy sets DATABASE_URL to Supabase or Neon.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "@/db/schema";

const url = process.env.DATABASE_URL ?? "${DATABASE_URL}";
// One client across next dev's reloads.
const client = globalThis.__dbClient ?? postgres(url, { max: 5, prepare: false });
if (process.env.NODE_ENV !== "production") globalThis.__dbClient = client;

export const db = drizzle(client, { schema });
`;

/** Whether the app's client packages are there. */
const installed = async () => (await exec("test -d node_modules/postgres && test -d node_modules/drizzle-orm", 15_000)).code === 0;

let setup: Promise<string[]> | null = null;
/**
 * Makes sure the database is ready: the app's client packages installed, its db files scaffolded
 * (only when missing), and the forwarder running. Returns what it did.
 */
export function ensureDb(signal?: AbortSignal): Promise<string[]> {
  return (setup ??= (async () => {
    const did: string[] = [];
    startPostgres();
    await ensureBridge();
    if (!(await installed())) {
      const pkgs = PACKAGES.join(" ");
      const r = await exec(`if command -v bun >/dev/null 2>&1; then bun add --exact ${pkgs}; else pnpm add --reporter=append-only ${pkgs}; fi 2>&1 | tail -15`, 300_000, signal);
      if (r.code !== 0 || !(await installed())) throw new Error(`Couldn't install the database packages:\n${r.output.slice(-1500)}`);
      did.push(`installed ${PACKAGES.join(", ")}`);
    }
    for (const [path, text] of [["db/schema.js", SCHEMA_JS], ["lib/db.js", DB_JS]] as const) {
      if ((await readFile(path)) !== null) continue;
      await writeFile(path, text);
      did.push(`wrote ${path}`);
    }
    return did;
  })().finally(() => { setup = null; }));
}

/** On opening a project: the forwarder starts if the app has a database, so its queries work. */
export async function startIfUsed(): Promise<void> {
  startPostgres();
  if ((await readFile("lib/db.js")) === null) return;
  await ensureBridge();
}

export type DbOp = DbRequest;

/** db/migrations/*.sql in the project. */
async function readMigrations(): Promise<Migration[]> {
  const r = await exec("ls db/migrations 2>/dev/null | grep '\\.sql$' || true", 15_000);
  const names = r.output.split("\n").map((n) => n.trim()).filter(Boolean);
  return Promise.all(names.map(async (name) => ({ name, text: (await readFile(`db/migrations/${name}`)) ?? "" })));
}

/** Runs one of the agent's database operations on the tab's Postgres. */
export async function runDb(req: DbOp, signal?: AbortSignal): Promise<string> {
  const did = await ensureDb(signal);
  const out = await withDb((db) => run(req, db, readMigrations));
  return did.length ? `(Set up the database: ${did.join("; ")}.)\n${out}` : out;
}
