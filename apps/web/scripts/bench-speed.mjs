// One deliberately tiny coding task in the factory and in this machine's Claude Code, both on
// Sonnet. The task needs one file write and no exploration, so the result exposes agent and
// transport overhead instead of rewarding a model for doing more work. Boot is reported apart.
//
//   pnpm dev:port                         # in another terminal, with APERTURE_URL set
//   pnpm bench:speed                      # factory, then Claude, once each
//   pnpm bench:speed -- --runner factory --runs 3
//   pnpm bench:speed -- --runner claude --model sonnet
//   BASE=http://localhost:5173 BENCH_MODEL=anthropic/claude-sonnet-5.5 pnpm bench:speed
//
// BENCH_API_KEY/BENCH_BASE_URL/BENCH_PRESET select another factory source without printing the
// key. Reports go to .speed-results/; the persistent .speed-profile keeps the browser disk warm.

import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const BASE = (process.env.BASE ?? "http://localhost:5173").replace(/\/$/, "");
const FILE = process.env.BENCH_FILE ?? "speed-benchmark.txt";
const EXPECTED = process.env.BENCH_EXPECT ?? "Noveo speed benchmark\n";
const PROMPT = process.env.BENCH_PROMPT ?? `Create ${FILE} containing exactly ${JSON.stringify(EXPECTED)} (the JSON string's escape sequences decoded). Do not read files, run commands, or inspect anything. Use your file-writing tool once, then reply exactly Done.`;

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] ?? fallback : fallback;
}
const RUNS = Math.max(1, Number(arg("runs", "1")) || 1);
const RUNNER = arg("runner", "both");
if (!["both", "factory", "claude"].includes(RUNNER)) throw new Error("--runner must be both, factory or claude");
const HEADED = process.argv.includes("--headed");
const TIMEOUT = Number(process.env.BENCH_TIMEOUT_MS ?? 180_000);
const results = [];
const round = (ms) => Math.round(ms);
const elapsed = (start) => round(performance.now() - start);
async function within(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Turn timed out after ${TIMEOUT} ms`)), TIMEOUT); })]);
  } finally {
    clearTimeout(timer);
  }
}

async function factoryRun(browser, run) {
  const startedAt = Date.now();
  const page = await browser.newPage();
  const requests = [];
  const pending = new Map();
  const responseReads = [];
  page.on("request", (request) => {
    if (!/\/(chat\/completions|messages)(?:\?|$)/.test(request.url())) return;
    const item = { url: request.url(), startedAt: performance.now(), requestBytes: request.postData()?.length ?? 0 };
    pending.set(request, item);
    requests.push(item);
  });
  page.on("response", (response) => {
    const item = pending.get(response.request());
    if (!item) return;
    item.headersAt = performance.now();
    item.status = response.status();
    responseReads.push(response.text().then((text) => {
      for (const line of text.split("\n")) {
        try {
          const body = JSON.parse(line.startsWith("data:") ? line.slice(5).trim() : line);
          const usage = body.message?.usage ?? body.usage;
          if (usage) item.usage = { ...item.usage, ...usage };
          if (body.model) item.responseModel = body.model;
          if (body.message?.model) item.responseModel = body.message.model;
        } catch {}
      }
    }).catch(() => {}));
  });
  page.on("requestfinished", (request) => {
    const item = pending.get(request);
    if (item) item.finishedAt = performance.now();
  });
  page.on("requestfailed", (request) => {
    const item = pending.get(request);
    if (item) { item.finishedAt = performance.now(); item.error = request.failure()?.errorText; }
  });
  try {
    await page.goto(`${BASE}/app?intro=0`);
    const bootAt = performance.now();
    await page.waitForFunction(() => window.factory?.state.phase === "ready" && window.factory.state.linuxReady, null, { timeout: 600_000 });
    const bootMs = elapsed(bootAt);
    // Let the preview settle, but do not include one-time Linux or Turbopack startup in the turn.
    const instant = process.env.BENCH_LANE === "instant";
    if (!instant) await page.waitForFunction(() => window.factory.turboReady, null, { timeout: 600_000 });
    // Adopt the chosen warm preview now, not on the benchmarked write. BENCH_LANE=instant isolates
    // the agent from Next.js entirely, useful when comparing model and fx overhead.
    await page.evaluate((instant) => {
      if (instant) window.factory.setLane("instant");
      return window.factory.show("/", true);
    }, instant);
    await page.waitForFunction((instant) => document.querySelector("#preview")?.contentWindow?.location.pathname.startsWith(instant ? "/instant" : "/preview"), instant, { timeout: 120_000 });
    await page.evaluate(async (file) => {
      await window.factory.newChat();
      await window.factory.exec(`rm -f ${JSON.stringify(file)}`);
    }, FILE);
    await page.evaluate(async (lean) => {
      const { TOOL_GROUPS, saveAgentConfig } = await import("/src/agentConfig.ts");
      // Locked file tools stay. BENCH_LEAN turns everything else off to match the local Claude
      // runner's single Write tool and measure the catalog; the dedicated profile resets after it.
      const off = lean ? TOOL_GROUPS.flatMap((group) => group.tools).filter((tool) => !tool.locked && tool.name !== "write_file").map((tool) => tool.name) : [];
      await saveAgentConfig({ off });
    }, !!process.env.BENCH_LEAN);
    const settings = await page.evaluate(async () => {
      // This is specifically the built-in fx comparison, even if the profile picked a CLI harness.
      const { setHarnessState } = await import("/src/harness/state.ts");
      setHarnessState({ all: "fx", byProject: {} });
      return { preset: window.factory.state.settings.preset, model: window.factory.state.settings.model, effort: window.factory.state.settings.effort };
    });
    const sendStartedAt = performance.now();
    const turn = await within(page.evaluate(async ({ prompt, file, expected }) => {
      const f = window.factory;
      const start = performance.now();
      let firstTextAt, firstToolAt, modelDoneAt, busyEndAt;
      const toolStarts = new Map();
      const tools = [];
      const seen = new Set();
      const sample = () => {
        const now = performance.now();
        for (const item of f.state.chat) {
          if (seen.has(item.id)) {
            if (item.kind === "tool" && item.state !== "run") {
              const tool = toolStarts.get(item.id);
              if (tool && tool.endedAt === undefined) { tool.endedAt = now; tool.error = item.state === "error"; }
            }
            continue;
          }
          seen.add(item.id);
          if (item.kind === "agent" || item.kind === "thought") firstTextAt ??= now;
          if (item.kind === "tool") {
            firstToolAt ??= now;
            toolStarts.set(item.id, { name: item.name, startedAt: now });
            tools.push(toolStarts.get(item.id));
          }
          if (item.kind === "meta" && /^(Done|Step limit|Stopped)/.test(item.text)) modelDoneAt ??= now;
        }
        if (!f.state.busy) busyEndAt ??= now;
      };
      const timer = setInterval(sample, 5);
      const rejection = await f.send(prompt);
      sample();
      clearInterval(timer);
      const content = await f.readFile(file);
      const at = (value) => value === undefined ? null : Math.round(value - start);
      return {
        rejection,
        correct: content === expected,
        actual: content,
        busyMs: at(busyEndAt),
        modelDoneMs: at(modelDoneAt),
        totalMs: Math.round(performance.now() - start),
        firstTextMs: at(firstTextAt),
        firstToolMs: at(firstToolAt),
        tools: tools.map((tool) => ({ name: tool.name, startMs: at(tool.startedAt), endMs: at(tool.endedAt), error: !!tool.error })),
        modelUsage: f.state.chat.filter((item) => item.kind === "meta" && item.usage).map((item) => item.usage),
        chat: f.state.chat.map((item) => item.kind === "tool" ? `tool ${item.name} [${item.state}]` : `${item.kind}: ${String(item.text ?? "").slice(0, 300)}`),
      };
    }, { prompt: PROMPT, file: FILE, expected: EXPECTED }));
    await Promise.all(responseReads);
    const network = requests.map((request) => ({
      url: new URL(request.url).pathname,
      startMs: round(request.startedAt - sendStartedAt),
      headersMs: request.headersAt === undefined ? null : round(request.headersAt - request.startedAt),
      durationMs: request.finishedAt === undefined ? null : round(request.finishedAt - request.startedAt),
      requestBytes: request.requestBytes,
      status: request.status,
      responseModel: request.responseModel,
      usage: request.usage,
      error: request.error,
    }));
    return { runner: "factory", harness: "fx", run, startedAt, bootMs, settings, ...turn, network };
  } finally {
    await page.evaluate((file) => window.factory?.exec(`rm -f ${JSON.stringify(file)}`), FILE).catch(() => {});
    await page.close();
  }
}

async function claudeRun(run, model) {
  const startedAt = Date.now();
  const cwd = await mkdtemp(join(tmpdir(), "noveo-speed-"));
  const args = [
    "-p", PROMPT,
    "--model", model,
    "--effort", process.env.BENCH_EFFORT ?? "low",
    "--permission-mode", "bypassPermissions",
    "--tools", "Write",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--setting-sources", "",
    "--output-format", "stream-json",
    "--include-partial-messages",
    "--verbose",
  ];
  const start = performance.now();
  let firstTextAt, firstToolAt, initAt, result;
  let stdout = "", stderr = "", buffer = "";
  const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT);
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const now = performance.now();
      if (event.type === "system" && event.subtype === "init") initAt ??= now;
      if (event.type === "stream_event" && event.event?.type === "content_block_delta" && event.event.delta?.type === "text_delta") firstTextAt ??= now;
      if (event.type === "assistant") {
        for (const block of event.message?.content ?? []) if (block.type === "tool_use") firstToolAt ??= now;
      }
      if (event.type === "result") result = event;
    }
  });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  clearTimeout(timer);
  const totalMs = elapsed(start);
  const content = await readFile(join(cwd, FILE), "utf8").catch(() => null);
  await rm(cwd, { recursive: true, force: true });
  const at = (value) => value === undefined ? null : round(value - start);
  return {
    runner: "claude", run, startedAt, model,
    initMs: at(initAt), firstTextMs: at(firstTextAt), firstToolMs: at(firstToolAt),
    totalMs, apiMs: result?.duration_api_ms ?? null, ttftMs: result?.ttft_ms ?? null,
    turns: result?.num_turns ?? null,
    models: Object.keys(result?.modelUsage ?? {}),
    costUsd: result?.total_cost_usd ?? null,
    usage: result?.usage ?? null,
    correct: content === EXPECTED,
    actual: content,
    result: result?.result ?? null,
    error: code === 0 && !result?.is_error ? null : `Claude exited ${code}: ${result?.result ?? stderr.slice(-1000) ?? stdout.slice(-1000)}`,
  };
}

async function main() {
  const output = new URL("../.speed-results", import.meta.url);
  await mkdir(output, { recursive: true });
  let browser;
  if (RUNNER !== "claude") {
    const profile = new URL("../.speed-profile", import.meta.url).pathname;
    await rm(join(profile, "Default", "Sessions"), { recursive: true, force: true });
    browser = await chromium.launchPersistentContext(profile, {
      channel: "chrome", headless: !HEADED, viewport: { width: 1440, height: 900 },
    });
    await browser.addInitScript(({ preset, baseUrl, apiKey, model, effort }) => {
      localStorage.setItem("factory.agentView", "chat");
      localStorage.setItem("factory.ui.tab", JSON.stringify("preview"));
      localStorage.setItem("factory.modelSettings.v1", JSON.stringify({ preset, baseUrl, apiKey, headers: [], model, effort }));
    }, {
      preset: process.env.BENCH_PRESET ?? "aperture",
      baseUrl: process.env.BENCH_BASE_URL ?? `${BASE}/aperture/v1`,
      apiKey: process.env.BENCH_API_KEY ?? "",
      model: process.env.BENCH_MODEL ?? "anthropic/claude-sonnet-5.5",
      effort: process.env.BENCH_EFFORT ?? "low",
    });
    for (const page of browser.pages()) await page.close();
  }
  try {
    for (let run = 1; run <= RUNS; run++) {
      for (const runner of RUNNER === "both" ? ["factory", "claude"] : [RUNNER]) {
        console.log(`\n${runner} ${run}/${RUNS}…`);
        const result = runner === "factory"
          ? await factoryRun(browser, run)
          : await claudeRun(run, arg("model", "sonnet"));
        results.push(result);
        console.log(JSON.stringify({ ...result, chat: undefined, actual: undefined, usage: undefined }, null, 2));
        if (!result.correct) console.error(`Incorrect file. Expected ${JSON.stringify(EXPECTED)}, got ${JSON.stringify(result.actual)}`);
      }
    }
  } finally {
    await browser?.close();
  }
  const report = { version: 1, createdAt: new Date().toISOString(), prompt: PROMPT, file: FILE, expected: EXPECTED, results };
  const path = join(output.pathname, `${report.createdAt.replaceAll(":", "-")}.json`);
  await writeFile(path, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nReport: ${path}`);
  const good = results.filter((r) => r.correct && !r.error && !r.rejection);
  for (const runner of ["factory", "claude"]) {
    const runs = good.filter((r) => r.runner === runner);
    if (!runs.length) continue;
    const average = (key) => round(runs.reduce((sum, r) => sum + (r[key] ?? r.totalMs), 0) / runs.length);
    console.log(`${runner}: ${runs.length}/${results.filter((r) => r.runner === runner).length} correct, average busy ${average("busyMs")} ms, total ${average("totalMs")} ms`);
  }
  if (good.length !== results.length) process.exitCode = 1;
}

await main();
