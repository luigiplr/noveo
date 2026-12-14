// The app's Postgres, in the tab: PGlite (Postgres compiled to WebAssembly) runs in this page at
// full speed, one database per project, kept in this browser's IndexedDB. Apps in Linux reach it
// as ordinary Postgres at 127.0.0.1:5432 (DATABASE_URL): a small forwarder there (BRIDGE) runs
// the host command `noveo-pg` for each connection, which this page answers over the wire
// protocol (src/pg/wire.ts). `pg '<sql>'` in Linux runs SQL on it directly, and the agent's tools
// (src/pg/tools.ts) query it here, without a process in Linux.
//
// It replaced pglite-server inside Linux, which ran the same PGlite on the emulated CPU. A
// project that had a database there gets its data copied over once (legacyData); the old
// folder stays on the Linux disk.
//
// Nothing leaves the browser: the database never touches a network, and the forwarder listens on
// loopback only.
import type { PGlite } from "@electric-sql/pglite";
import { addHostCommand, guestExec } from "@/linux";
import { getState, onFactory } from "@/ui/factory";
import { kv } from "@/ui/kv";
import { Turns, WireSession } from "./wire";
import type { ToolDb } from "./tools";

export const DB_PORT = 5432;
export const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`;

// --- the database ---------------------------------------------------------------------------
/** Projects whose database exists in this browser (so an old in-Linux one isn't copied twice). */
const MADE = "pg.made";
/** Where pglite-server kept a project's data on the Linux disk, before this. */
const LEGACY_DIR = `"$HOME/.factory/db/$(cat ~/.factory/current 2>/dev/null || echo default)"`;

let open: { project: string; db: Promise<PGlite>; turns: Turns } | null = null;

/**
 * The open project's data folder from the old in-Linux server, as a .tar.gz PGlite can load, or
 * undefined when there is none. The old server is stopped first so the files are whole.
 */
async function legacyData(): Promise<Blob | undefined> {
  const r = await guestExec("sh", ["-lc", `d=${LEGACY_DIR}; [ -f "$d/PG_VERSION" ] || exit 3; pkill -f '[p]glite-server'; sleep 1; tar czf - -C "$d" .`], { timeoutMs: 120_000 });
  if (r.exitCode === 3) return undefined;
  if (r.exitCode !== 0) throw new Error(`Couldn't read the project's older database: ${new TextDecoder().decode(r.stderr).slice(-300)}`);
  return new Blob([r.stdout as BlobPart], { type: "application/gzip" });
}

/** The open project's database (made on first use, then kept in IndexedDB). */
function database(): { db: Promise<PGlite>; turns: Turns } {
  const project = getState().projectId ?? "default";
  if (open?.project === project) return open;
  const before = open;
  const next = {
    project,
    turns: new Turns(),
    db: (async () => {
      if (before) await (await before.db.catch(() => null))?.close().catch(() => {});
      const made = (await kv.get<string[]>(MADE)) ?? [];
      const first = !made.includes(project);
      const loadDataDir = first ? await legacyData() : undefined;
      const { PGlite } = await import("@electric-sql/pglite");
      const db = await PGlite.create(`idb://noveo-pg-${project}`, { relaxedDurability: true, loadDataDir });
      if (first) await kv.set(MADE, [...made, project]);
      return db;
    })(),
  };
  // A failed open (Linux not up yet, say) is tried again on the next use.
  next.db.catch(() => { if (open === next) open = null; });
  open = next;
  return next;
}

let calls = 0;
/** Runs `fn` on the database in its own turn, as one more connection would. */
export async function withDb<T>(fn: (db: ToolDb) => Promise<T>): Promise<T> {
  const { db, turns } = database();
  const pg = await db;
  const who = -(++calls);
  let out!: T;
  try {
    await turns.run(who, pg, async () => { out = await fn(pg as unknown as ToolDb); });
  } finally {
    // A tool never leaves a transaction open, but if it threw inside one, the turn still passes on.
    if (turns.holds(who)) {
      if (pg.isInTransaction()) await pg.exec("ROLLBACK").catch(() => {});
      turns.end(who);
    }
  }
  return out;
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
  try {
    let text = "";
    await withDb(async (db) => {
      for (const r of await db.exec(sql)) {
        if (r.fields.length) {
          text += r.fields.map((f) => f.name).join("\t") + "\n";
          for (const row of r.rows) text += r.fields.map((f) => fmt(row[f.name])).join("\t") + "\n";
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
}).listen(${DB_PORT}, "127.0.0.1");
`;
const PROFILE = `# This project's Postgres, in the browser tab (written by Noveo: src/pg/index.ts).
[ -n "$DATABASE_URL" ] || export DATABASE_URL=${DATABASE_URL}
`;
// The old in-Linux server (pglite-server) holds the port on disks that ran it: it stops first.
const START = `set -e; d=${DIR}; mkdir -p "$d"; printf '%s' "$1" > "$d/bridge.mjs"
printf '%s' "$2" | sudo -n tee /etc/profile.d/noveo-pg.sh > /dev/null 2>&1 || true
pkill -f '[p]glite-server' || true
pgrep -f 'noveo-pg/bridg[e]' >/dev/null || (setsid nohup node "$d/bridge.mjs" > /tmp/noveo-pg.log 2>&1 &)`;

let commands: Promise<void> | null = null;
let bridgeUp: Promise<void> | null = null;

/** Linux's `noveo-pg` and `pg` host commands, once per boot. */
export function ensureCommands(): Promise<void> {
  return (commands ??= Promise.all([addHostCommand("noveo-pg", bridge), addHostCommand("pg", shell)]).then(() => {}).catch((e) => { commands = null; throw e; }));
}

/** The forwarder in Linux, started once per boot. */
export function ensureBridge(): Promise<void> {
  return (bridgeUp ??= ensureCommands()
    .then(() => guestExec("sh", ["-lc", START, "sh", BRIDGE, PROFILE]))
    .then((r) => { if (r.exitCode !== 0) throw new Error(new TextDecoder().decode(r.stderr)); })
    .catch((e) => { bridgeUp = null; throw e; }));
}

let started = false;
let linuxWas = false;
/** A new Linux boot forgets the commands and the forwarder: they're made again when next needed. */
export function startPostgres() {
  if (started) return;
  started = true;
  const tick = () => {
    const up = getState().linuxReady;
    if (up && !linuxWas) { commands = null; bridgeUp = null; }
    linuxWas = up;
  };
  onFactory(tick);
  tick();
}
