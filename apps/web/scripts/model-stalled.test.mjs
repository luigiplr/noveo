// A model that goes silent ends the turn instead of hanging it (src/stalled.ts, src/modelRetry.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({ resolve: (s, c, next) => next(/^\.\/(refused|providerError|stalled)$/.test(s) ? `${s}.ts` : s, c) });
const { newTurn, retryingFetch, takeModelTrouble } = await import("../src/modelRetry.ts");
Object.defineProperty(navigator, "onLine", { value: true });
const URL_ = "https://api.example.com/v1/messages";
const enc = new TextEncoder();

test("a stream that goes silent fails, says why, and lets its connection go", async () => {
  newTurn();
  let cancelled = false;
  const net = async () => new Response(new ReadableStream({ start: (c) => c.enqueue(enc.encode("data: hi\n\n")), cancel: () => { cancelled = true; } }));
  const res = await retryingFetch(net, 30)(URL_, { method: "POST", body: "{}" });
  await assert.rejects(res.text(), { name: "StalledError" });
  assert.equal(takeModelTrouble()?.kind, "stalled");
  assert.equal(cancelled, true);
});

test("a slow stream that keeps sending is left alone, however long it takes", async () => {
  newTurn();
  let n = 0;
  const net = async () => new Response(new ReadableStream({ pull: async (c) => { await new Promise((r) => setTimeout(r, 20)); if (n++ < 6) c.enqueue(enc.encode("x")); else c.close(); } }));
  assert.equal(await (await retryingFetch(net, 80)(URL_)).text(), "xxxxxx");
  assert.equal(takeModelTrouble(), null);
});

test("a request nobody answers is dropped and tried again", async () => {
  newTurn();
  let tries = 0;
  const net = (req) => ++tries > 1 ? Promise.resolve(new Response("ok")) : new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(req.signal.reason)));
  assert.equal(await (await retryingFetch(net, 30)(URL_, { method: "POST", body: "{}" })).text(), "ok");
  assert.equal(tries, 2);
});

test("stopping a turn is still a stop, not a stall", async () => {
  newTurn();
  const stop = new AbortController();
  const net = (req) => new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(req.signal.reason)));
  const going = retryingFetch(net, 1000)(URL_, { signal: stop.signal });
  stop.abort();
  await assert.rejects(going, { name: "AbortError" });
  assert.equal(takeModelTrouble(), null);
});
