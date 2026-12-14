// Postgres's wire protocol into PGlite (src/pg/wire.ts), with a fake database: framing, the SSL
// refusal, and a transaction keeping its connection's turn. (A real client against real PGlite
// was checked by hand: postgres.js with a pool and a transaction, node-postgres with parameters.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { Turns, WireSession } from "../src/pg/wire.ts";

const enc = new TextEncoder();
function startup() {
  const body = enc.encode("user\0postgres\0database\0postgres\0\0");
  const m = new Uint8Array(8 + body.length);
  new DataView(m.buffer).setInt32(0, m.length);
  new DataView(m.buffer).setInt32(4, 196608); // protocol 3.0
  m.set(body, 8);
  return m;
}
function query(sql) {
  const body = enc.encode(sql + "\0");
  const m = new Uint8Array(5 + body.length);
  m[0] = 0x51; // Q
  new DataView(m.buffer).setInt32(1, 4 + body.length);
  m.set(body, 5);
  return m;
}
const SSL = (() => { const m = new Uint8Array(8); new DataView(m.buffer).setInt32(0, 8); new DataView(m.buffer).setInt32(4, 80877103); return m; })();

function fakeDb() {
  const log = [];
  let tx = false;
  return {
    log,
    async execProtocolRawStream(msg, { onRawData }) {
      const text = new TextDecoder().decode(msg.subarray(5, -1));
      log.push(msg[0] === 0x51 ? text : "startup");
      if (/^BEGIN/i.test(text)) tx = true;
      if (/^(COMMIT|ROLLBACK)/i.test(text)) tx = false;
      await new Promise((r) => setTimeout(r, 1));
      onRawData(enc.encode("ok"));
    },
    isInTransaction: () => tx,
    async exec(sql) { log.push(sql); tx = false; },
  };
}

test("SSL is refused with N, and messages split across chunks run whole", async () => {
  const db = fakeDb();
  const sent = [];
  const s = new WireSession(db, new Turns(), (d) => { sent.push(new TextDecoder().decode(d)); });
  await s.feed(SSL);
  assert.deepEqual(sent, ["N"]);
  const both = new Uint8Array([...startup(), ...query("select 1")]);
  await s.feed(both.subarray(0, 11));
  await s.feed(both.subarray(11, 40));
  await s.feed(both.subarray(40));
  assert.deepEqual(db.log, ["startup", "select 1"]);
});

test("an open transaction keeps the turn; the other connection waits for COMMIT", async () => {
  const db = fakeDb();
  const turns = new Turns();
  const a = new WireSession(db, turns, () => {});
  const b = new WireSession(db, turns, () => {});
  await a.feed(startup());
  await b.feed(startup());
  await a.feed(query("BEGIN"));
  const bDone = b.feed(query("select from b"));
  await a.feed(query("insert from a"));
  await a.feed(query("COMMIT"));
  await bDone;
  assert.deepEqual(db.log.slice(2), ["BEGIN", "insert from a", "COMMIT", "select from b"]);
});

test("a connection that closes mid-transaction is rolled back", async () => {
  const db = fakeDb();
  const turns = new Turns();
  const a = new WireSession(db, turns, () => {});
  await a.feed(startup());
  await a.feed(query("BEGIN"));
  await a.close();
  assert.equal(db.log.at(-1), "ROLLBACK");
  assert.equal(db.isInTransaction(), false);
});
