// One app connection to the tab's Postgres (PGlite), over Postgres's wire protocol: the bytes a
// client sends, cut into messages and run through PGlite, its answers written back.
//
// Hand-written on purpose: @electric-sql/pglite-socket does this for Node (its handler needs
// Node's `net`, `Buffer` and `setImmediate`, and its queue class isn't exported), and there is no
// browser build of it. What it does is small, and so is this: the SSL and GSS requests are
// answered "N" (no encryption over a loopback bridge), cancel requests are dropped, and every
// other message runs alone. PGlite has one session, so connections take turns, and an open
// transaction keeps the turn with the connection that began it (as pglite-socket's queue does).
//
// Pure (no imports): scripts/pg-wire.test.mjs drives it with a fake database.

export type WireDb = {
  execProtocolRawStream(message: Uint8Array, opts: { onRawData: (data: Uint8Array) => void }): Promise<void>;
  isInTransaction(): boolean;
  exec(sql: string): Promise<unknown>;
};

const SSL_REQUEST = 80877103;
const GSS_REQUEST = 80877104;
const CANCEL_REQUEST = 80877102;
const NO = new Uint8Array([0x4e]); // "N"

const int32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

/** Whose turn it is on the one database session, shared by every connection. */
export class Turns {
  private tail: Promise<void> = Promise.resolve();
  private owner: number | null = null;
  private release: (() => void) | null = null;

  /** Runs `fn` on the session; while it leaves a transaction open the turn stays with `who`. */
  async run(who: number, db: WireDb, fn: () => Promise<void>) {
    if (this.owner !== who) {
      let release!: () => void;
      const mine = new Promise<void>((r) => (release = r));
      const before = this.tail;
      this.tail = before.then(() => mine);
      await before;
      this.owner = who;
      this.release = release;
    }
    try {
      await fn();
    } finally {
      if (!db.isInTransaction()) this.end(who);
    }
  }

  /** Gives the turn up (the connection closed or its transaction ended). */
  end(who: number) {
    if (this.owner !== who) return;
    this.owner = null;
    const r = this.release;
    this.release = null;
    r?.();
  }

  holds(who: number) { return this.owner === who; }
}

let ids = 0;

export class WireSession {
  readonly id = ++ids;
  private buf = new Uint8Array(0);
  private started = false;
  private closed = false;

  private db: WireDb;
  private turns: Turns;
  private send: (data: Uint8Array) => void | Promise<void>;

  constructor(db: WireDb, turns: Turns, send: (data: Uint8Array) => void | Promise<void>) {
    this.db = db;
    this.turns = turns;
    this.send = send;
  }

  /** Bytes from the client; resolves once every complete message in them has run. */
  async feed(chunk: Uint8Array) {
    if (this.closed) return;
    const next = new Uint8Array(this.buf.length + chunk.length);
    next.set(this.buf);
    next.set(chunk, this.buf.length);
    this.buf = next;
    for (;;) {
      const msg = this.take();
      if (!msg) return;
      if (msg === "skip") continue;
      await this.turns.run(this.id, this.db, () => this.db.execProtocolRawStream(msg, { onRawData: (d) => void this.send(d) }));
    }
  }

  /** The next complete message, "skip" for one handled here, or null when more bytes are needed. */
  private take(): Uint8Array | "skip" | null {
    const b = this.buf;
    if (!this.started) {
      // Before the startup message: length (with itself) and a code or protocol version.
      if (b.length < 8) return null;
      const len = int32(b, 0), code = int32(b, 4);
      if (len < 8 || len > 10_000) throw new Error("not a Postgres client");
      if (b.length < len) return null;
      this.buf = b.subarray(len);
      if (code === SSL_REQUEST || code === GSS_REQUEST) { void this.send(NO); return "skip"; }
      if (code === CANCEL_REQUEST) return "skip";
      this.started = true;
      return b.slice(0, len);
    }
    // After it: a type byte, then a length that counts itself.
    if (b.length < 5) return null;
    const len = int32(b, 1) + 1;
    if (b.length < len) return null;
    this.buf = b.subarray(len);
    return b.slice(0, len);
  }

  /** The client went away: a transaction it left open is rolled back, and the turn passes on. */
  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.turns.holds(this.id)) {
      if (this.db.isInTransaction()) await this.db.exec("ROLLBACK").catch(() => {});
      this.turns.end(this.id);
    }
  }
}
