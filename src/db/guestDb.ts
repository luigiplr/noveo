// The app's local database: PGlite (Postgres compiled to WebAssembly, from npm) served by its
// own pglite-server on 127.0.0.1:5432 in the guest, so the app and the agent's tools talk to it
// over the Postgres protocol at the same time (the server multiplexes PGlite's one connection).
// Its files live on the Linux disk under ~/.factory/db/<project>, outside the app folder: they
// would make every save of the project's files (a tar, every few seconds) tens of MB.
// The app reaches it with Drizzle over postgres.js and DATABASE_URL, which is what a deploy
// points at the visitor's own Supabase or Neon instead (guest/skills/database/SKILL.md).
// Nothing is installed until the agent first uses a database tool: then `bun add` (or `pnpm add`
// on an older disk) fetches the packages from npm, the guest's one network route.
import { exec, guestExec, readFile, writeFile, writeGuestFile } from "@/linux";
import DB_SCRIPT from "./db-script.mjs?raw";

export const DB_PORT = 5432;
export const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`;
/** Exact versions, each at least two weeks old when pinned (2026-12). */
const PACKAGES = ["@electric-sql/pglite@0.6.1", "@electric-sql/pglite-socket@0.3.1", "drizzle-orm@0.45.4", "postgres@3.4.9"];
/** The open project's data folder (~/.factory/current names the project the disk holds). */
const DATA_DIR = `"$HOME/.factory/db/$(cat ~/.factory/current 2>/dev/null || echo default)"`;
/** The tools' client (postgres.js), next to the app's packages so its imports resolve; not part of the project. */
const SCRIPT = "/home/user/app/node_modules/.cache/noveo/db.mjs";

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

/** Whether the packages are there. */
const installed = async () => (await exec("test -x node_modules/.bin/pglite-server && test -d node_modules/postgres && test -d node_modules/drizzle-orm", 15_000)).code === 0;
/** Whether the server answers on its port. */
const listening = async () => (await exec(`node -e "require('net').connect(${DB_PORT},'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"`, 20_000)).code === 0;

let setup: Promise<string[]> | null = null;
/**
 * Makes sure the database is ready: packages installed, the app's db files scaffolded (only
 * when missing), the data folder ignored by git, and the server running. Returns what it did.
 */
export function ensureDb(signal?: AbortSignal): Promise<string[]> {
  return (setup ??= (async () => {
    const did: string[] = [];
    if (!(await installed())) {
      // The disk's package manager: bun on newer disks, pnpm before. pnpm leaves out the peers
      // pglite-socket lists (every PGlite extension), which the server doesn't need.
      const pkgs = PACKAGES.join(" ");
      const r = await exec(`if command -v bun >/dev/null 2>&1; then bun add --exact ${pkgs}; else pnpm add --config.auto-install-peers=false --reporter=append-only ${pkgs}; fi 2>&1 | tail -15`, 300_000, signal);
      if (r.code !== 0 || !(await installed())) throw new Error(`Couldn't install the database packages:\n${r.output.slice(-1500)}`);
      did.push(`installed ${PACKAGES.join(", ")}`);
    }
    for (const [path, text] of [["db/schema.js", SCHEMA_JS], ["lib/db.js", DB_JS]] as const) {
      if ((await readFile(path)) !== null) continue;
      await writeFile(path, text);
      did.push(`wrote ${path}`);
    }
    await startDb();
    await writeGuestFile(SCRIPT, DB_SCRIPT);
    return did;
  })().finally(() => { setup = null; }));
}

/** Starts pglite-server on the project's data folder if it isn't running; waits until it answers. */
export async function startDb(): Promise<void> {
  if (await listening()) return;
  await exec(`d=${DATA_DIR}; mkdir -p "$d" && echo "$d" > /tmp/pglite.dir && (setsid nohup node_modules/.bin/pglite-server --db="$d" --port=${DB_PORT} --max-connections=8 > /tmp/pglite.log 2>&1 &)`, 15_000);
  // A new database runs initdb first, in WebAssembly on the emulated CPU: give it a while.
  for (let i = 0; i < 120; i++) {
    if (await listening()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  const log = await exec("tail -20 /tmp/pglite.log", 10_000);
  throw new Error(`The database didn't start:\n${log.output}`);
}

/**
 * On opening a project: a server left from the project open before stops (it serves that
 * project's folder), and this project's starts if it has a database, so the app's queries work.
 */
export async function startIfUsed(): Promise<void> {
  const r = await exec(`d=${DATA_DIR}; [ "$(cat /tmp/pglite.dir 2>/dev/null)" = "$d" ] && exit 2; pkill -f '[p]glite-server' ; rm -f /tmp/pglite.dir; test -d "$d" && test -x node_modules/.bin/pglite-server && exit 2; exit 0`, 20_000);
  if (r.code === 2) await startDb();
}

export type DbOp = { op: "query"; sql: string; write: boolean } | { op: "schema" } | { op: "migrate" };

/** Runs one operation with the tools' client (DB_SCRIPT), the request on stdin as JSON. */
export async function runDb(req: DbOp, signal?: AbortSignal): Promise<string> {
  const did = await ensureDb(signal);
  const r = await guestExec("sh", ["-lc", `node ${SCRIPT}`], { input: JSON.stringify({ ...req, url: DATABASE_URL }), timeoutMs: 60_000 });
  const dec = new TextDecoder();
  const out = (dec.decode(r.stdout) + dec.decode(r.stderr)).trim();
  if (r.exitCode !== 0) throw new Error(out.slice(-4000) || "The database call failed.");
  return did.length ? `(Set up the database: ${did.join("; ")}.)\n${out}` : out;
}
