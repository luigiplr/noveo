// Exact small, two-file and five-file tasks in the factory's fx agent and this machine's Claude
// Code, on Sonnet. Exact output and the large task's executable tests keep correctness comparable;
// timing includes every model and tool round. Boot is reported apart. With BENCH_PRESET=anthropic
// and BENCH_API_KEY, Claude Code uses the same direct provider and key as fx (`--bare`).
//
//   pnpm dev:port                         # in another terminal, with APERTURE_URL set
//   pnpm bench:speed                      # factory, then Claude, once each
//   pnpm bench:speed -- --task medium --runs 3
//   pnpm bench:speed -- --task large --runs 3
//   pnpm bench:speed -- --runner factory --runs 3
//   pnpm bench:speed -- --runner claude --model sonnet
//   BASE=http://localhost:5173 BENCH_MODEL=anthropic/claude-sonnet-5.5 pnpm bench:speed
//
// BENCH_API_KEY/BENCH_BASE_URL/BENCH_PRESET select another factory source without printing the
// key. Reports go to .speed-results/; the persistent .speed-profile keeps the browser disk warm.

import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] ?? fallback : fallback;
}

const SMALL = {
  file: "speed-benchmark.txt",
  expected: "Noveo speed benchmark\n",
  prompt: `Create speed-benchmark.txt containing exactly "Noveo speed benchmark\\n" (one newline at the end). Do not read files, run commands, or inspect anything. Use your file-writing tool once, then reply exactly Done.`,
  checks: [{ path: "speed-benchmark.txt", exact: "Noveo speed benchmark\n" }],
};
const MEDIUM_FILES = {
  "app/speed-medium/page.jsx": `"use client";\nimport { useState } from "react";\nimport styles from "./page.module.css";\n\nexport default function Page() {\n  const [count, setCount] = useState(0);\n  return <main className={styles.page}><section className={styles.card}>\n    <h1>Medium speed benchmark</h1>\n    <output aria-label="Count" className={styles.count}>{count}</output>\n    <div className={styles.actions}>\n      <button className={styles.button} onClick={() => setCount(count - 1)}>Decrement</button>\n      <button className={styles.button} onClick={() => setCount(count + 1)}>Increment</button>\n      <button className={styles.button} onClick={() => setCount(0)}>Reset</button>\n    </div>\n  </section></main>;\n}\n`,
  "app/speed-medium/page.module.css": `.page { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f4f4f5; }\n.card { width: 320px; padding: 32px; text-align: center; background: white; border-radius: 16px; }\n.count { display: block; margin: 16px; font-size: 48px; font-variant-numeric: tabular-nums; }\n.actions { display: flex; justify-content: center; gap: 8px; }\n.button { padding: 8px 12px; cursor: pointer; }\n`,
};
const LARGE_FILES = {
  "app/speed-large/todoLogic.js": `export function createTodo(title, id) {\n  const text = title.trim();\n  return text ? { id, title: text, done: false } : null;\n}\nexport function toggleTodo(items, id) {\n  return items.map((item) => item.id === id ? { ...item, done: !item.done } : item);\n}\nexport function removeTodo(items, id) {\n  return items.filter((item) => item.id !== id);\n}\nexport function remaining(items) {\n  return items.filter((item) => !item.done).length;\n}\n`,
  "app/speed-large/todoLogic.test.js": `import { test } from "bun:test";\nimport assert from "node:assert/strict";\nimport { createTodo, toggleTodo, removeTodo, remaining } from "./todoLogic.js";\n\ntest("create trims and rejects blank titles", () => {\n  assert.deepEqual(createTodo("  Ship  ", "1"), { id: "1", title: "Ship", done: false });\n  assert.equal(createTodo("   ", "2"), null);\n});\ntest("toggle and remove are immutable", () => {\n  const items = [createTodo("Ship", "1")];\n  assert.equal(toggleTodo(items, "1")[0].done, true);\n  assert.equal(items[0].done, false);\n  assert.deepEqual(removeTodo(items, "1"), []);\n  assert.equal(items.length, 1);\n});\ntest("remaining counts incomplete todos", () => {\n  const items = [createTodo("One", "1"), createTodo("Two", "2")];\n  assert.equal(remaining(items), 2);\n  assert.equal(remaining(toggleTodo(items, "1")), 1);\n});\n`,
  "app/speed-large/TodoList.jsx": `import styles from "./page.module.css";\n\nexport default function TodoList({ items, onToggle, onDelete }) {\n  return <ul className={styles.list}>{items.map((item) => <li key={item.id} className={item.done ? styles.done : ""}>\n    <button aria-label={\`Toggle \${item.title}\`} onClick={() => onToggle(item.id)}>{item.done ? "✓" : "○"}</button>\n    <span>{item.title}</span>\n    <button aria-label={\`Delete \${item.title}\`} onClick={() => onDelete(item.id)}>Delete</button>\n  </li>)}</ul>;\n}\n`,
  "app/speed-large/page.jsx": `"use client";\nimport { useState } from "react";\nimport TodoList from "./TodoList";\nimport { createTodo, toggleTodo, removeTodo, remaining } from "./todoLogic";\nimport styles from "./page.module.css";\n\nexport default function Page() {\n  const [items, setItems] = useState([]);\n  const [title, setTitle] = useState("");\n  function add(event) {\n    event.preventDefault();\n    const todo = createTodo(title, crypto.randomUUID());\n    if (todo) setItems([...items, todo]);\n    setTitle("");\n  }\n  return <main className={styles.page}><section className={styles.card}>\n    <h1>Large speed benchmark</h1>\n    <form onSubmit={add} className={styles.form}>\n      <label htmlFor="todo">New todo</label>\n      <input id="todo" value={title} onChange={(event) => setTitle(event.target.value)} />\n      <button>Add</button>\n    </form>\n    <p>{remaining(items)} remaining</p>\n    <TodoList items={items} onToggle={(id) => setItems(toggleTodo(items, id))} onDelete={(id) => setItems(removeTodo(items, id))} />\n  </section></main>;\n}\n`,
  "app/speed-large/page.module.css": `.page { max-width: 640px; margin: 40px auto; padding: 16px; font-family: system-ui; }\n.card { display: grid; gap: 16px; padding: 24px; border: 1px solid #ddd; border-radius: 12px; }\n.form { display: flex; gap: 8px; align-items: center; }\n.form input { flex: 1; padding: 8px; }\n.list { display: grid; gap: 8px; padding: 0; list-style: none; }\n.list li { display: flex; gap: 12px; align-items: center; }\n.list li span { flex: 1; }\n.done span { text-decoration: line-through; color: #777; }\n`,
};
const TASKS = {
  small: SMALL,
  medium: {
    file: "app/speed-medium/page.jsx",
    clean: "app/speed-medium",
    prompt: `Create these two files with exactly these contents, preserving every character and trailing newline. Do not explore, run commands or inspect the preview. Use one batch write if available, then reply exactly Done.\n\n${Object.entries(MEDIUM_FILES).map(([path, content]) => `${path}:\n\`\`\`\n${content}\`\`\``).join("\n\n")}`,
    checks: Object.entries(MEDIUM_FILES).map(([path, exact]) => ({ path, exact })),
  },
  large: {
    file: "app/speed-large/page.jsx",
    clean: "app/speed-large",
    testFile: "app/speed-large/todoLogic.test.js",
    prompt: `Create these five files with exactly these contents, preserving every character and trailing newline. Do not explore or inspect the preview. Use write_and_run to write and run bun test app/speed-large/todoLogic.test.js in one call when available, fix any failure, and reply exactly Done.\n\n${Object.entries(LARGE_FILES).map(([path, content]) => `${path}:\n\`\`\`\n${content}\`\`\``).join("\n\n")}`,
    checks: Object.entries(LARGE_FILES).map(([path, exact]) => ({ path, exact })),
  },
};
const TASK_ID = arg("task", "small");
if (!(TASK_ID in TASKS)) throw new Error("--task must be small, medium or large");
const TASK = TASKS[TASK_ID];
const FILE = process.env.BENCH_FILE ?? TASK.file;
const EXPECTED = process.env.BENCH_EXPECT ?? TASK.expected;
const PROMPT = process.env.BENCH_PROMPT ?? TASK.prompt;
const CHECKS = process.env.BENCH_FILE || process.env.BENCH_EXPECT || process.env.BENCH_PROMPT ? [{ path: FILE, exact: EXPECTED }] : TASK.checks;
const CLEAN = TASK.clean;
const TEST_FILE = TASK.testFile;
const BASE = (process.env.BASE ?? "http://localhost:5173").replace(/\/$/, "");

function validate(contents, test) {
  const errors = [];
  for (const check of CHECKS) {
    const content = contents[check.path];
    if (typeof content !== "string") { errors.push(`${check.path} is missing`); continue; }
    if (check.exact !== undefined && content !== check.exact) errors.push(`${check.path} differs from the exact expected content`);
    if (check.maxLines && content.split("\n").length > check.maxLines) errors.push(`${check.path} has more than ${check.maxLines} lines`);
    for (const pattern of check.patterns ?? []) {
      const found = pattern instanceof RegExp ? pattern.test(content) : content.includes(pattern);
      if (!found) errors.push(`${check.path} lacks ${String(pattern)}`);
    }
  }
  if (test && test.code !== 0) errors.push(`tests exited ${test.code}: ${test.output.slice(-1200)}`);
  return errors;
}
const RUNS = Math.max(1, Number(arg("runs", "1")) || 1);
const RUNNER = arg("runner", "both");
if (!["both", "factory", "claude"].includes(RUNNER)) throw new Error("--runner must be both, factory or claude");
const HEADED = process.argv.includes("--headed");
const TIMEOUT = Number(process.env.BENCH_TIMEOUT_MS ?? 180_000);
const results = [];
const debug = (text) => { if (process.env.BENCH_DEBUG) console.log(`  ${text}`); };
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
  page.setDefaultTimeout(30_000);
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
    debug(`opening ${BASE}`);
    await page.goto(`${BASE}/app?intro=0`, { timeout: 60_000 });
    const bootAt = performance.now();
    await page.waitForFunction(() => window.factory?.state.phase === "ready" && window.factory.state.linuxReady, null, { timeout: 600_000 });
    const bootMs = elapsed(bootAt);
    debug(`Linux ready in ${bootMs} ms`);
    // Let the preview settle, but do not include one-time Linux or Turbopack startup in the turn.
    const instant = process.env.BENCH_LANE === "instant";
    if (!instant) await page.waitForFunction(() => window.factory?.turboReady, null, { timeout: 600_000 });
    // Adopt the chosen warm preview now, not on the benchmarked write. BENCH_LANE=instant isolates
    // the agent from Next.js entirely, useful when comparing model and fx overhead.
    await page.evaluate((instant) => {
      if (instant) window.factory.setLane("instant");
      return window.factory.show("/", true);
    }, instant);
    await page.waitForFunction((instant) => document.querySelector("#preview")?.contentWindow?.location.pathname.startsWith(instant ? "/instant" : "/preview"), instant, { timeout: 120_000 });
    await page.evaluate(async ({ file, clean }) => {
      await window.factory.newChat();
      await window.factory.exec(clean ? `rm -rf ${JSON.stringify(clean)}` : `rm -f ${JSON.stringify(file)}`);
    }, { file: FILE, clean: CLEAN });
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
    debug(`preview ready; sending the ${TASK_ID} task`);
    const sendStartedAt = performance.now();
    const turn = await within(page.evaluate(async ({ prompt }) => {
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
              if (tool && tool.endedAt === undefined) { tool.endedAt = now; tool.error = item.state === "error"; tool.detail = item.detail; }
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
      const at = (value) => value === undefined ? null : Math.round(value - start);
      return {
        rejection,
        busyMs: at(busyEndAt),
        modelDoneMs: at(modelDoneAt),
        totalMs: Math.round(performance.now() - start),
        firstTextMs: at(firstTextAt),
        firstToolMs: at(firstToolAt),
        tools: tools.map((tool) => ({ name: tool.name, startMs: at(tool.startedAt), endMs: at(tool.endedAt), error: !!tool.error, detail: tool.detail })),
        modelUsage: f.state.chat.filter((item) => item.kind === "meta" && item.usage).map((item) => item.usage),
        chat: f.state.chat.map((item) => item.kind === "tool" ? `tool ${item.name} [${item.state}]` : `${item.kind}: ${String(item.text ?? "").slice(0, 300)}`),
      };
    }, { prompt: PROMPT }));
    const contents = await page.evaluate(async (paths) => Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await window.factory.readFile(path)]))), CHECKS.map((check) => check.path));
    const test = TEST_FILE ? await page.evaluate(async (file) => window.factory.exec(`bun test ${JSON.stringify(file)}`, 120_000), TEST_FILE) : null;
    const errors = validate(contents, test);
    debug(`turn settled in ${turn.totalMs} ms`);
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
    return { runner: "factory", harness: "fx", run, startedAt, bootMs, settings, ...turn, correct: errors.length === 0, actual: contents[FILE], validation: errors, test, network };
  } finally {
    await page.evaluate(({ file, clean }) => window.factory?.exec(clean ? `rm -rf ${JSON.stringify(clean)}` : `rm -f ${JSON.stringify(file)}`), { file: FILE, clean: CLEAN }).catch(() => {});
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
    "--tools", "default",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--setting-sources", "",
    "--output-format", "stream-json",
    "--include-partial-messages",
    "--verbose",
  ];
  const start = performance.now();
  let firstTextAt, firstToolAt, initAt, result;
  const tools = [];
  let stdout = "", stderr = "", buffer = "";
  // Let the agent's own `bun test` reach the same binary as the validator, even if a local
  // version-manager shim is broken. No other environment changes.
  const env = {
    ...process.env,
    ...(process.env.BENCH_PRESET === "anthropic" && process.env.BENCH_API_KEY ? { ANTHROPIC_API_KEY: process.env.BENCH_API_KEY } : {}),
    ...(process.env.BUN_BIN ? { PATH: `${dirname(process.env.BUN_BIN)}:${process.env.PATH ?? ""}` } : {}),
  };
  if (process.env.BENCH_PRESET === "anthropic" && process.env.BENCH_API_KEY) args.push("--bare"); // same direct provider as fx
  const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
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
        for (const block of event.message?.content ?? []) if (block.type === "tool_use") {
          firstToolAt ??= now;
          tools.push({ name: block.name, atMs: round(now - start) });
        }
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
  const contents = Object.fromEntries(await Promise.all(CHECKS.map(async (check) => [check.path, await readFile(join(cwd, check.path), "utf8").catch(() => null)])));
  let test = null;
  if (TEST_FILE) test = await new Promise((resolve) => {
    const child = spawn(process.env.BUN_BIN ?? "bun", ["test", TEST_FILE], { cwd });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", (error) => resolve({ code: 1, output: String(error) }));
    child.on("close", (code) => resolve({ code, output }));
  });
  const errors = validate(contents, test);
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
    modelUsage: result?.modelUsage ?? null,
    tools,
    correct: errors.length === 0,
    actual: contents[FILE],
    validation: errors,
    test,
    result: result?.result ?? null,
    error: code === 0 && result && !result.is_error ? null : `Claude exited ${code}: ${result?.result || stderr.slice(-1000) || stdout.slice(-1000)}`,
  };
}

async function main() {
  if (process.env.BENCH_PRESET === "anthropic" && !process.env.BENCH_API_KEY) throw new Error("BENCH_PRESET=anthropic needs BENCH_API_KEY");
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
        if (!result.correct) console.error(`Validation failed:\n${result.validation.join("\n")}`);
      }
    }
  } finally {
    await browser?.close();
  }
  const report = { version: 1, task: TASK_ID, createdAt: new Date().toISOString(), prompt: PROMPT, file: FILE, expected: EXPECTED, results };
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
