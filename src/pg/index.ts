// NOT STARTED (2026-12-13): the app's database already exists as PGlite inside Linux on the same
// port (src/db/guestDb.ts, with the agent's db_* tools and Drizzle). Starting this beside it made
// the two fight over 127.0.0.1:5432. Kept to replace guestDb's in-guest server with this
// in-page one (faster: PGlite runs at full speed in the page, not on the emulated CPU), keeping
// guestDb's tools, scaffolding and data; until then nothing calls startPostgres().
//
// Postgres in the tab: PGlite (Postgres compiled to WebAssembly) runs in the page, one database per
// project, kept in this browser's IndexedDB. Apps on Linux reach it as ordinary Postgres at
// 127.0.0.1:5432 (DATABASE_URL): a small forwarder there (BRIDGE) runs the host command
// `noveo-pg` for each connection, which this page answers over the wire protocol (src/pg/wire.ts).
// `pg '<sql>'` in Linux runs SQL on it directly, for fx and the terminal.
//
// Nothing leaves the browser: the database never touches a network, and the forwarder listens on
// loopback only.
import type { PGlite } from "@electric-sql/pglite";
import { addHostCommand, exec, guestExec } from "@/linux";
import { getState, onFactory } from "@/ui/factory";
import { Turns, WireSession } from "./wire";

export const DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/postgres";

// --- the database ---------------------------------------------------------------------------
let open: { project: string; db: Promise<PGlite>; turns: Turns } | null = null;

/** The open project's database (made on first use, then kept in IndexedDB). */
function database(): { db: Promise<PGlite>; turns: Turns } {
  const project = getState().projectId ?? "default";
  if (open?.project === project) return open;
  const before = open;
  open = {
    project,
    turns: new Turns(),
    db: (async () => {
      if (before) await (await before.db).close().catch(() => {});
      const { PGlite } = await import("@electric-sql/pglite");
      const db = new PGlite(`idb://noveo-pg-${project}`, { relaxedDurability: true });
      await db.waitReady;
      return db;
    })(),
  };
  return open;
}

// --- host commands -----------------------------------------------------------------------------
type Ctx = { args: readonly string[]; stdin: ReadableStream<Uint8Array>; stdout: WritableStream<Uint8Array | string>; stderr: WritableStream<Uint8Array | string>; signal: AbortSignal };

/** One app connection: its bytes in, PGlite's answers out, until either side closes. */
async function bridge(ctx: Ctx): Promise<number> {
  const { db, turns } = database();
  const pg = await db;
  const out = ctx.stdout.getWriter();
  const session = new WireSession(pg, turns, (d) => out.write(d).catch(() => {}));
  const reader = ctx.stdin.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || ctx.signal.aborted) break;
      await session.feed(value);
    }
  } catch {
    // a client that speaks something else, or went away mid-message
  } finally {
    await session.close();
    out.releaseLock();
  }
  return 0;
}

const HELP = `usage: pg '<sql>'     run SQL on this project's Postgres (or pipe it in: pg < file.sql)
  The database is PGlite, kept in this browser. Apps reach it at ${DATABASE_URL}
`;

async function readAll(s: ReadableStream<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];
  const r = s.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); }
  return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

/** `pg`: SQL in, rows out as tab-separated text (one result per statement). */
async function shell(ctx: Ctx): Promise<number> {
  const write = async (s: WritableStream<Uint8Array | string>, t: string) => { const w = s.getWriter(); try { await w.write(t); } finally { w.releaseLock(); } };
  if (ctx.args[0] === "--help" || ctx.args[0] === "help") { await write(ctx.stdout, HELP); return 0; }
  const sql = ctx.args.length ? ctx.args.join(" ") : await readAll(ctx.stdin);
  if (!sql.trim()) { await write(ctx.stderr, HELP); return 1; }
  void ensureBridge(); // the app will want it too
  const { db, turns } = database();
  const pg = await db;
  try {
    let text = "";
    await turns.run(-1, pg, async () => {
      for (const r of await pg.exec(sql)) {
        if (r.fields.length) {
          text += r.fields.map((f) => f.name).join("\t") + "\n";
          for (const row of r.rows as Record<string, unknown>[]) text += r.fields.map((f) => fmt(row[f.name])).join("\t") + "\n";
          text += `(${r.rows.length} row${r.rows.length === 1 ? "" : "s"})\n`;
        } else if (r.affectedRows !== undefined) text += `OK, ${r.affectedRows} row${r.affectedRows === 1 ? "" : "s"}\n`;
      }
    });
    await write(ctx.stdout, text || "OK\n");
    return 0;
  } catch (e) {
    await write(ctx.stderr, `pg: ${(e as Error).message}\n`);
    return 1;
  }
}
const fmt = (v: unknown) => (v === null || v === undefined ? "NULL" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v));

// --- the forwarder in Linux --------------------------------------------------------------------
const DIR = "$HOME/.local/share/noveo-pg";
// Plain Node, no packages: each TCP connection on 5432 runs `noveo-pg`, its stdio joined to the socket.
const BRIDGE = `// Noveo's Postgres forwarder (written by Noveo: src/pg/index.ts). Each connection to
// 127.0.0.1:5432 runs the host command noveo-pg, which the page answers with PGlite.
import net from "node:net";
import { spawn } from "node:child_process";
net.createServer((sock) => {
  sock.setNoDelay(true);
  const p = spawn("/run/kw/bin/noveo-pg", [], { stdio: ["pipe", "pipe", "ignore"] });
  sock.pipe(p.stdin);
  p.stdout.pipe(sock);
  const end = () => { sock.destroy(); p.kill(); };
  sock.on("error", end);
  sock.on("close", () => p.kill());
  p.on("exit", () => sock.destroy());
  p.stdin.on("error", end);
}).listen(5432, "127.0.0.1");
`;
const PROFILE = `# This project's Postgres, in the browser tab (written by Noveo: src/pg/index.ts).
[ -n "$DATABASE_URL" ] || export DATABASE_URL=${DATABASE_URL}
`;
const START = `set -e; d=${DIR}; mkdir -p "$d"; printf '%s' "$1" > "$d/bridge.mjs"
printf '%s' "$2" | sudo -n tee /etc/profile.d/noveo-pg.sh > /dev/null 2>&1 || true
pgrep -f 'noveo-pg/bridg[e]' >/dev/null || (setsid nohup node "$d/bridge.mjs" > /tmp/noveo-pg.log 2>&1 &)`;

let commands: Promise<void> | null = null;
let bridgeUp: Promise<void> | null = null;

/** The forwarder in Linux, started once per boot. */
export function ensureBridge(): Promise<void> {
  return (bridgeUp ??= guestExec("sh", ["-lc", START, "sh", BRIDGE, PROFILE]).then((r) => {
    if (r.exitCode !== 0) throw new Error(new TextDecoder().decode(r.stderr));
  }).catch((e) => { bridgeUp = null; console.warn("[pg] the forwarder didn't start", e); }));
}

/** Postgres clients a package.json can list: an app with one of these gets the forwarder at once. */
const CLIENTS = /"(pg|postgres|@prisma\/client|drizzle-orm|kysely|@neondatabase\/serverless|sequelize|typeorm|knex|@electric-sql\/pglite|@vercel\/postgres|slonik)"\s*:/;

async function wantsPostgres(): Promise<boolean> {
  const r = await exec("cat package.json 2>/dev/null", 10_000).catch(() => null);
  return !!r && CLIENTS.test(r.output);
}

let started = false;
let lastProject: string | null = null;
/** Gives Linux `pg` and `noveo-pg`, and starts the forwarder for a project that uses Postgres. */
export function startPostgres() {
  if (started) return;
  started = true;
  const tick = () => {
    const s = getState();
    if (!s.linuxReady) return;
    commands ??= Promise.all([addHostCommand("noveo-pg", bridge), addHostCommand("pg", shell)]).then(() => {}).catch((e) => { commands = null; console.warn("[pg] host commands", e); });
    if (s.projectId !== lastProject) {
      lastProject = s.projectId;
      void wantsPostgres().then((yes) => (yes ? ensureBridge() : undefined));
    }
  };
  onFactory(tick);
  tick();
}
