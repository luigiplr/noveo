// Shared sessions' pure parts: the code and link, the keys, the update seal, which files are
// shared, the edit that turns one text into another, and the room's turn lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeInHash, deriveKeys, linkOf, newCode, newPairCode, parseCode, parsePairCode, seal, shortCode, showPairCode, unseal } from "../src/collab/code.ts";
import { shared } from "../src/collab/paths.ts";
import { textEdit } from "../src/collab/textEdit.ts";
import { EMPTY, enqueue, finish, nextFor, reap, start, unqueue, waiting, whoRuns } from "../src/collab/turns.ts";

test("a new code is three words and three digits, and parses back to itself", () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const code = newCode();
    assert.match(code, /^[a-z]+-\d{3}-[a-z]+-[a-z]+$/);
    assert.equal(parseCode(code), code);
    seen.add(code);
  }
  assert.equal(seen.size, 50);
});

test("a code is read from what people type or paste", () => {
  assert.equal(parseCode("  Kite 482 Lamp River "), "kite-482-lamp-river");
  assert.equal(parseCode("kite-482-lamp-river"), "kite-482-lamp-river");
  assert.equal(parseCode(linkOf("kite-482-lamp-river")), "kite-482-lamp-river");
  assert.equal(parseCode("noveo.dev/app#join=kite-482-lamp-river&x=1"), "kite-482-lamp-river");
  assert.equal(parseCode("https://noveo.dev/join#kite-482-lamp-river"), "kite-482-lamp-river");
  assert.equal(parseCode("kite-482"), null);
  assert.equal(parseCode("kite-48-lamp-river"), null);
  assert.equal(parseCode("kite-482-lamp-notaword"), null);
  assert.equal(codeInHash("#join=kite-482-lamp-river"), "kite-482-lamp-river");
  assert.equal(codeInHash("#other"), null);
  assert.equal(codeInHash("#kite-482-lamp-river", "/join"), "kite-482-lamp-river");
  assert.equal(codeInHash("#kite-482-lamp-river", "/app"), null);
  assert.equal(shortCode("kite-482-lamp-river"), "kite-482");
  assert.equal(linkOf("kite-482-lamp-river", "http://localhost:5173"), "http://localhost:5173/join#kite-482-lamp-river");
});

test("one code gives the same keys everywhere; another code gives others", async () => {
  const a = await deriveKeys("kite-482-lamp-river", 1000);
  const b = await deriveKeys("kite-482-lamp-river", 1000);
  const c = await deriveKeys("kite-483-lamp-river", 1000);
  assert.equal(a.roomId, b.roomId);
  assert.equal(a.password, b.password);
  assert.notEqual(a.roomId, c.roomId);
  assert.notEqual(a.roomId, a.password.slice(0, 32));
  assert.doesNotMatch(a.roomId, /kite/);
  const box = await seal(a.key, new TextEncoder().encode("hello"));
  assert.equal(new TextDecoder().decode(await unseal(b.key, box)), "hello");
  assert.equal(await unseal(c.key, box), null);
});

test("a sealed update opens only unchanged", async () => {
  const { key } = await deriveKeys("kite-482-lamp-river", 1000);
  const data = crypto.getRandomValues(new Uint8Array(5000));
  const box = await seal(key, data);
  assert.deepEqual(await unseal(key, box), data);
  const other = await seal(key, data);
  assert.notDeepEqual(other.subarray(0, 12), box.subarray(0, 12)); // a fresh IV each time
  box[40] ^= 1;
  assert.equal(await unseal(key, box), null);
  assert.equal(await unseal(key, new Uint8Array(10)), null);
});

test("only the project's own text files are shared", () => {
  for (const p of ["app/page.jsx", "components/TipSlider.jsx", "package.json", "AGENTS.md", ".env.example", "public/robots.txt", "app/globals.css"]) assert.ok(shared(p), p);
  for (const p of ["node_modules/react/index.js", ".next/cache/x", ".git/HEAD", "package-lock.json", "pnpm-lock.yaml", "next-env.d.ts", ".env.local", ".env", ".env.production.local", "public/logo.png", "app/favicon.ico", "../etc/passwd", "/etc/passwd", "app/.fx-write.abc123", ""]) assert.ok(!shared(p), p);
});

test("a text edit is the smallest middle change", () => {
  assert.deepEqual(textEdit("hello world", "hello brave world"), { at: 6, remove: 0, insert: "brave " });
  assert.deepEqual(textEdit("abc", "abc"), null);
  assert.deepEqual(textEdit("abc", ""), { at: 0, remove: 3, insert: "" });
  assert.deepEqual(textEdit("aaa", "aaaa"), { at: 3, remove: 0, insert: "a" });
  const apply = (s, e) => s.slice(0, e.at) + e.insert + s.slice(e.at + e.remove);
  for (const [a, b] of [["one two three", "one 2 three"], ["x", "yx"], ["const a = 1;\n", "const a = 2;\nconst b = 3;\n"], ["😀a", "😀b"]]) assert.equal(apply(a, textEdit(a, b)), b);
});

const luigi = { id: 1, name: "Luigi", color: "#6f95ff" };
const maya = { id: 2, name: "Maya", color: "#f59e0b" };
const sam = { id: 3, name: "Sam", color: "#2dd4bf" };
const ask = (id, by, ai = "own") => ({ id, by, text: id, ai, at: 0 });
const room = (present = [1, 2, 3], sharing = true) => ({ owner: 1, sharing, present: new Set(present) });

test("who runs a turn: the asker on their AI, the owner on the shared one", () => {
  assert.equal(whoRuns(ask("a", maya, "own"), room()), 2);
  assert.equal(whoRuns(ask("a", maya, "shared"), room()), 1);
  assert.equal(whoRuns(ask("a", maya, "shared"), room([1, 2, 3], false)), "wait");
  assert.equal(whoRuns(ask("a", maya, "shared"), room([2, 3])), "wait");
  assert.equal(whoRuns(ask("a", maya, "own"), room([1, 3])), "drop");
  assert.equal(whoRuns(ask("a", luigi, "shared"), room()), 1);
});

test("one turn at a time, in order, each in the tab whose AI it uses", () => {
  let s = enqueue(enqueue(EMPTY, ask("a", maya, "shared")), ask("b", sam, "own"));
  const r = room();
  assert.equal(nextFor(s, 2, r), null); // Maya's ask runs on Luigi's AI
  assert.equal(nextFor(s, 3, r), null); // Sam is second
  assert.equal(nextFor(s, 1, r)?.id, "a");
  assert.equal(start(s, "a", sam, r, 5), null); // not Sam's to run
  assert.equal(start(s, "b", sam, r, 5), null); // not next
  s = start(s, "a", luigi, r, 5);
  assert.equal(s.running.ask.id, "a");
  assert.equal(s.running.runner.id, 1);
  assert.equal(start(s, "b", sam, r, 6), null); // one at a time
  assert.equal(nextFor(s, 3, r), null);
  s = finish(s, "zzz");
  assert.ok(s.running); // only the running ask's end counts
  s = finish(s, "a");
  assert.equal(nextFor(s, 3, r)?.id, "b");
  s = start(s, "b", sam, r, 7);
  assert.equal(s.queue.length, 0);
});

test("an ask waiting on the owner's AI lets the others go first", () => {
  let s = enqueue(enqueue(EMPTY, ask("a", maya, "shared")), ask("b", sam, "own"));
  const off = room([1, 2, 3], false);
  assert.deepEqual(waiting(s, off).map((a) => a.id), ["a"]);
  assert.equal(nextFor(s, 1, off), null);
  assert.equal(nextFor(s, 3, off)?.id, "b");
  s = finish(start(s, "b", sam, off, 1), "b");
  assert.equal(nextFor(s, 1, room())?.id, "a"); // sharing again
  assert.deepEqual(unqueue(s, "a").queue, []);
});

test("a runner who leaves mid-turn lets go of it, and their own queued asks go", () => {
  let s = enqueue(EMPTY, ask("a", maya, "own"));
  s = start(s, "a", maya, room(), 1);
  s = enqueue(enqueue(s, ask("b", maya, "own")), ask("c", maya, "shared"));
  const gone = room([1, 3]);
  const r = reap(s, gone);
  assert.equal(r.stopped.ask.id, "a");
  assert.deepEqual(r.dropped.map((a) => a.id), ["b"]);
  assert.equal(r.state.running, null);
  assert.deepEqual(r.state.queue.map((a) => a.id), ["c"]); // still runs on Luigi's AI
  assert.equal(nextFor(r.state, 1, gone)?.id, "c");
  const same = reap(r.state, gone);
  assert.equal(same.state, r.state);
  assert.equal(same.stopped, null);
});

test("POST /turn hands out Cloudflare's ICE servers, only to our page, without port 53", async () => {
  const { serveTurn } = await import("../worker/turn.ts");
  const env = { TURN_KEY_ID: "k", TURN_KEY_API_TOKEN: "t", TURN_LIMIT: { limit: async () => ({ success: true }) } };
  const req = (init = {}, path = "/turn") => new Request(`https://noveo.dev${path}`, { method: "POST", headers: { origin: "https://noveo.dev" }, ...init });
  const real = globalThis.fetch;
  let asked;
  globalThis.fetch = async (url, init) => {
    asked = { url, auth: init.headers.authorization, body: init.body };
    return Response.json({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"] }, { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:53?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u", credential: "c" }] });
  };
  try {
    assert.equal(await serveTurn(req({}, "/other"), env), null);
    assert.equal((await serveTurn(req({ method: "GET", headers: {} }), env)).status, 405);
    assert.equal((await serveTurn(req({ headers: { origin: "https://evil.example" } }), env)).status, 403);
    assert.equal((await serveTurn(req(), {})).status, 503);
    assert.equal((await serveTurn(req(), { ...env, TURN_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
    const r = await serveTurn(req(), env);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(asked.url, "https://rtc.live.cloudflare.com/v1/turn/keys/k/credentials/generate-ice-servers");
    assert.equal(asked.auth, "Bearer t");
    assert.deepEqual(JSON.parse(asked.body), { ttl: 3600 });
    const { iceServers } = await r.json();
    assert.deepEqual(iceServers.flatMap((s) => s.urls), ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"]);
    assert.equal(iceServers[1].credential, "c");
  } finally {
    globalThis.fetch = real;
  }
});

test("a pairing code is 8 Crockford characters, typed forgivingly, and found in a link", () => {
  for (let i = 0; i < 50; i++) {
    const c = newPairCode();
    assert.match(c, /^[0-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(parsePairCode(showPairCode(c).toLowerCase()), c);
  }
  assert.equal(parsePairCode("7k2m-9qxd"), "7K2M9QXD");
  assert.equal(parsePairCode("OIL0 0000"), "01100000");
  assert.equal(parsePairCode("7K2M9QX"), null);
  assert.equal(parsePairCode("kite-482-lamp-river"), null);
  assert.equal(parseCode("7K2M9QXD"), null, "not a session code");
  assert.equal(codeInHash("#join=7K2M9QXD"), "7K2M9QXD");
  assert.equal(parsePairCode(linkOf("7K2M9QXD")), "7K2M9QXD");
});
