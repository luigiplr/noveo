// Model errors in a turn, without a model: a stub OpenAI-compatible server (page.route) that
// fails the way providers do, then answers. Checks a transient failure (503, 429, a dropped
// connection) is retried by itself and the turn finishes, and that a rejected key ends the
// turn with a sign-in prompt instead of retrying.
//   pnpm dev   then   node scripts/recovery-model.mjs [case ...]
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = process.env.FACTORY_URL ?? "http://localhost:5173/app";
const BASE = "https://model.v0id.test/v1";
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...a);

/** One streamed Chat Completions answer that says `text` and ends the turn. */
function sse(text) {
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "stub", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return chunk({ role: "assistant", content: text }) + chunk({}, "stop") + `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "stub", choices: [], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })}\n\n` + "data: [DONE]\n\n";
}

// Each case: what the first `fails` requests get, and what the turn must end with.
const cases = {
  "503": { fail: (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":{"message":"overloaded"}}' }), fails: 2, expect: "done" },
  "429": { fail: (route) => route.fulfill({ status: 429, headers: { "retry-after": "1" }, contentType: "application/json", body: '{"error":{"message":"rate limited"}}' }), fails: 2, expect: "done" },
  "network": { fail: (route) => route.abort("connectionreset"), fails: 2, expect: "done" },
  "401": { fail: (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":{"message":"invalid api key"}}' }), fails: 99, expect: "error", text: /key|sign in/i, maxRequests: 2 },
  "503-forever": { fail: (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":{"message":"overloaded"}}' }), fails: 99, expect: "error", maxRequests: 12 },
};

const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
let failed = 0;
for (const name of only.length ? only : Object.keys(cases)) {
  const c = cases[name];
  log(`=== ${name}`);
  const profile = mkdtempSync(join(tmpdir(), "v0id-model-"));
  const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true, viewport: { width: 1400, height: 900 } });
  try {
    await ctx.addInitScript((base) => {
      localStorage.setItem("factory.modelSettings.v1", JSON.stringify({ preset: "custom", baseUrl: base, apiKey: "sk-test", headers: [], model: "stub-model" }));
    }, BASE);
    const page = ctx.pages()[0];
    page.on("console", (m) => { const t = m.text(); if (t.startsWith("[recover]") || t.startsWith("[factory]")) console.log("  console:", t.slice(0, 200)); });
    let requests = 0;
    const seen = [];
    await page.route(`${BASE}/**`, async (route) => {
      const url = route.request().url();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
      if (!url.endsWith("/chat/completions")) return route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
      requests++;
      seen.push(Date.now());
      if (requests <= c.fails) return c.fail(route);
      return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" }, body: sse("All set.") });
    });
    await page.goto(URL_ + "?intro=0");
    for (;;) { if (await page.evaluate(() => window.factory?.state.linuxReady).catch(() => false)) break; await page.waitForTimeout(500); }
    log("Linux up; sending a turn");
    const why = await page.evaluate(() => window.factory.send("say hi"));
    if (why) throw new Error(`send refused: ${why}`);
    const chat = await page.evaluate(() => window.factory.state.chat.map((i) => `${i.kind}${i.tone ? `/${i.tone}` : ""}: ${i.text ?? i.name ?? ""}`));
    for (const l of chat) console.log("   ", l.slice(0, 200));
    const gaps = seen.slice(1).map((t, i) => ((t - seen[i]) / 1000).toFixed(1));
    log(`${requests} model requests (gaps: ${gaps.join(", ") || "-"} s)`);
    const last = await page.evaluate(() => window.factory.state.chat.filter((i) => i.kind === "meta").map((i) => ({ tone: i.tone, text: i.text })));
    const err = last.find((m) => m.tone === "error");
    const agent = await page.evaluate(() => window.factory.state.chat.some((i) => i.kind === "agent" && i.text.includes("All set.")));
    if (c.expect === "done" && (!agent || err)) throw new Error(`the turn did not finish (${err?.text ?? "no answer"})`);
    if (c.expect === "error" && !err) throw new Error("expected an error");
    if (c.text && !c.text.test(err.text)) throw new Error(`error text "${err.text}" doesn't match ${c.text}`);
    if (c.maxRequests && requests > c.maxRequests) throw new Error(`${requests} requests: more than ${c.maxRequests}`);
    log(`=== ${name}: ok${err ? ` (${err.text})` : ""}`);
  } catch (e) {
    failed++;
    log(`=== ${name}: FAILED: ${e.message}`);
  } finally {
    await ctx.close();
    rmSync(profile, { recursive: true, force: true });
  }
}
process.exit(failed ? 1 : 0);
