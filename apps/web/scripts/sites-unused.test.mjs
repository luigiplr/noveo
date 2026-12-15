// worker/sites/unused.ts and sweep.ts: which stored files of static sites go, and one whole cleanup
// run against in-memory R2 and KV and a real SQLite through a D1-shaped shim (migrations/ as D1 runs them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { BLOB_GRACE_MS, KEEP_VERSIONS, parseManifestKey, splitVersions, unusedBlobs, versionTime } from "../worker/sites/unused.ts";
import { cleanUpSites } from "../worker/sites/sweep.ts";

const DAY = 86_400_000;
const T = Date.UTC(2027, 0, 1);
let n = 0;
const v = (at) => `${at.toString(36)}-${(n++).toString(16).padStart(8, "0")}`;
const hash = (s) => s.padEnd(64, "0");

test("manifest keys parse, other keys don't", () => {
  const ver = v(T);
  assert.deepEqual(parseManifestKey(`manifests/my-site/${ver}.json`), { name: "my-site", version: ver });
  assert.equal(parseManifestKey("manifests/my-site/notes.txt"), null);
  assert.equal(parseManifestKey(`blobs/${hash("a")}`), null);
  assert.equal(versionTime(ver), T);
});

test("a site keeps its newest versions and any version a site serves", () => {
  const versions = Array.from({ length: 14 }, (_, i) => v(T - (14 - i) * DAY));
  const served = new Set([versions[0]]);
  const { keep, drop } = splitVersions(versions, { exists: true, served });
  assert.equal(keep.length, KEEP_VERSIONS + 1);
  assert.ok(keep.includes(versions[0]));
  for (const x of versions.slice(-KEEP_VERSIONS)) assert.ok(keep.includes(x));
  assert.deepEqual(drop, versions.slice(1, 14 - KEEP_VERSIONS));
});

test("a site that's gone keeps only what another site serves", () => {
  const versions = [v(T - 2 * DAY), v(T - DAY)];
  assert.deepEqual(splitVersions(versions, { exists: false, served: new Set() }), { keep: [], drop: versions });
  assert.deepEqual(splitVersions(versions, { exists: false, served: new Set([versions[0]]) }).keep, [versions[0]]);
});

test("unnamed blobs go once they're past the grace period", () => {
  const cutoff = T - BLOB_GRACE_MS;
  const blobs = [
    { key: `blobs/${hash("a")}`, uploaded: T - 3 * DAY },
    { key: `blobs/${hash("b")}`, uploaded: T - 3 * DAY },
    { key: `blobs/${hash("c")}`, uploaded: T - 60_000 },
  ];
  assert.deepEqual(unusedBlobs(blobs, new Set([hash("a")]), cutoff), [`blobs/${hash("b")}`]);
});

// --- one cleanup run ------------------------------------------------------------------------------

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const stmt = (sql, values = []) => ({
    bind: (...v) => stmt(sql, v),
    first: async () => { const r = db.prepare(sql).get(...values); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...values).map((r) => ({ ...r })) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
  });
  return { db, prepare: (sql) => stmt(sql) };
}

function kv() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, value) => void m.set(k, value), delete: async (k) => void m.delete(k) };
}

/** R2's list the way the sweep uses it: key order, startAfter or cursor, and a delimiter's "folders". */
function r2() {
  const m = new Map();
  return {
    m,
    put: async (key, value, uploaded = T) => void m.set(key, { value, uploaded: new Date(uploaded) }),
    get: async (key) => (m.has(key) ? { json: async () => JSON.parse(m.get(key).value) } : null),
    head: async (key) => (m.has(key) ? { size: 1 } : null),
    delete: async (keys) => { for (const k of [keys].flat()) m.delete(k); },
    list: async ({ prefix = "", delimiter, startAfter, cursor, limit = 1000 }) => {
      const after = cursor ?? startAfter ?? "";
      const entries = [];
      for (const key of [...m.keys()].sort()) {
        if (!key.startsWith(prefix) || key <= after) continue;
        const rest = key.slice(prefix.length);
        const cut = delimiter ? rest.indexOf(delimiter) : -1;
        const entry = cut >= 0 ? { prefix: prefix + rest.slice(0, cut + 1), last: key } : { key, last: key };
        if (entry.prefix && entries.at(-1)?.prefix === entry.prefix) { entries.at(-1).last = key; continue; }
        entries.push(entry);
      }
      const page = entries.slice(0, limit);
      const truncated = entries.length > limit;
      return {
        objects: page.filter((e) => e.key).map((e) => ({ key: e.key, uploaded: m.get(e.key).uploaded })),
        delimitedPrefixes: page.filter((e) => e.prefix).map((e) => e.prefix),
        truncated,
        cursor: truncated ? page.at(-1).last : undefined,
      };
    },
  };
}

/** Sites of every kind the cleanup meets, and a check of what it leaves. */
async function world() {
  const { db, ...DB } = d1();
  const SITES_KV = kv();
  const SITES_BUCKET = r2();
  const sent = [];
  const EMAIL = { send: async (msg) => { sent.push(msg); return { messageId: "m" }; } };
  const user = (id) => db.prepare(`insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") values (?, ?, ?, 1, 0, 0)`).run(id, id, `${id}@example.com`);
  const site = (name, userId, version, updatedAt, warnedAt = null) => {
    db.prepare(`insert into "site" ("name", "userId", "kind", "version", "createdAt", "updatedAt", "warnedAt") values (?, ?, 'static', ?, 0, ?, ?)`).run(name, userId, version, updatedAt, warnedAt);
    return SITES_KV.put(`site:${name}`, JSON.stringify({ kind: "static", version, manifest: `manifests/${name}/${version}.json` }));
  };
  const manifest = (name, ver, hashes) => SITES_BUCKET.put(`manifests/${name}/${ver}.json`, JSON.stringify({ files: Object.fromEntries(hashes.map((h, i) => [`/${i}.html`, { hash: h, size: 1, type: "text/html" }])) }));
  const blob = (h, uploaded = T - 30 * DAY) => SITES_BUCKET.put(`blobs/${h}`, "x", uploaded);
  user("u");

  // "app": twelve versions, each with a file of its own and one they share. The oldest two go.
  const shared = hash("5");
  const appVersions = Array.from({ length: 12 }, (_, i) => v(T - (40 - i) * DAY));
  for (const [i, ver] of appVersions.entries()) { await manifest("app", ver, [hash(`a${i.toString(16)}`), shared]); await blob(hash(`a${i.toString(16)}`)); }
  await blob(shared);
  await site("app", "u", appVersions.at(-1), T - DAY);
  // "gone" was deleted; "prod" serves one of its versions (a promote), so only that one stays.
  const goneVersions = [v(T - 9 * DAY), v(T - 8 * DAY)];
  await manifest("gone", goneVersions[0], [hash("b0")]);
  await manifest("gone", goneVersions[1], [hash("b1")]);
  await blob(hash("b0"));
  await blob(hash("b1"));
  await site("prod", "u", goneVersions[1], T - DAY);
  // Files nothing names: an old one goes, one uploaded an hour ago (its manifest is on the way) stays.
  await blob(hash("c0"));
  await blob(hash("c1"), T - 3_600_000);
  // Inactive free sites: one gets its warning, one warned two weeks ago comes down.
  const oldVersion = v(T - 200 * DAY);
  await manifest("old", oldVersion, [hash("d0")]);
  await blob(hash("d0"));
  await site("old", "u", oldVersion, T - 200 * DAY);
  const olderVersion = v(T - 210 * DAY);
  await manifest("older", olderVersion, [hash("e0")]);
  await blob(hash("e0"));
  await site("older", "u", olderVersion, T - 210 * DAY, T - 15 * DAY);

  const env = { DB, SITES_KV, SITES_BUCKET, EMAIL };
  const check = () => {
    // The warning went once, to the owner, and was recorded.
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "u@example.com");
    assert.match(sent[0].subject, /^old\.noveo\.site comes down on January 15, 2027$/);
    assert.equal(db.prepare(`select "warnedAt" from "site" where "name" = 'old'`).get().warnedAt, T);
    // "older" is down: no row, no pointer, and the same run's sweep took its files.
    assert.equal(db.prepare(`select count(*) as n from "site" where "name" = 'older'`).get().n, 0);
    assert.equal(SITES_KV.m.has("site:older"), false);
    assert.equal(SITES_BUCKET.m.has(`manifests/older/${olderVersion}.json`), false);
    assert.equal(SITES_BUCKET.m.has(`blobs/${hash("e0")}`), false);
  
    const has = (k) => SITES_BUCKET.m.has(k);
    for (const [i, ver] of appVersions.entries()) {
      assert.equal(has(`manifests/app/${ver}.json`), i >= 2, `app version ${i}`);
      assert.equal(has(`blobs/${hash(`a${i.toString(16)}`)}`), i >= 2, `app file ${i}`);
    }
    assert.ok(has(`blobs/${shared}`));
    assert.equal(has(`manifests/gone/${goneVersions[0]}.json`), false);
    assert.ok(has(`manifests/gone/${goneVersions[1]}.json`));
    assert.equal(has(`blobs/${hash("b0")}`), false);
    assert.ok(has(`blobs/${hash("b1")}`));
    assert.equal(has(`blobs/${hash("c0")}`), false);
    assert.ok(has(`blobs/${hash("c1")}`));
    assert.ok(has(`manifests/old/${oldVersion}.json`));
    assert.ok(has(`blobs/${hash("d0")}`));
  
    // The sweep finished: it rests a day, and its marks were pruned to this generation.
    assert.deepEqual(JSON.parse(SITES_KV.m.get("cleanup:sites")), { phase: "idle", last: T });
    assert.equal(db.prepare(`select count(*) as n from "siteBlobMark" where "gen" <> ?`).get(T).n, 0);
  };
  return { env, sent, SITES_BUCKET, SITES_KV, check };
}

/** The cleanup's own log lines stay out of the test output. */
async function quiet(fn) {
  const log = console.info;
  console.info = () => {};
  try { return await fn(); } finally { console.info = log; }
}

test("a cleanup run takes down inactive free sites and deletes files no site needs", async () => {
  const w = await world();
  await quiet(() => cleanUpSites(w.env, T));
  w.check();
  // An hour later nothing more goes, and nobody is emailed twice.
  const size = w.SITES_BUCKET.m.size;
  await quiet(() => cleanUpSites(w.env, T + 3_600_000));
  assert.equal(w.SITES_BUCKET.m.size, size);
  assert.equal(w.sent.length, 1);
});

test("runs with a small budget pick up where the last stopped and end the same", async () => {
  const w = await world();
  let runs = 0;
  await quiet(async () => {
    do await cleanUpSites(w.env, T + runs * 60_000, 45);
    while (++runs < 200 && JSON.parse(w.SITES_KV.m.get("cleanup:sites") ?? "{}").phase !== "idle");
  });
  assert.ok(runs > 3, `took ${runs} runs`);
  w.check();
});
