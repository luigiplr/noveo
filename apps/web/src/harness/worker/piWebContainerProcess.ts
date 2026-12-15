// A long-lived Pi SDK session in WebContainer. The installed runtime is cached in IndexedDB,
// and turns are commands to one Node process rather than a fresh CLI per prompt.
import { WebContainer, type FileSystemTree, type WebContainerProcess } from "@webcontainer/api";
import { liveFiles } from "@/ui/factory/versions";
import { linuxReady } from "@/ui/factory/store";
import { writeFile } from "@/linux";
import { kv } from "@/ui/kv";
import { gunzipSync, gzipSync } from "fflate";

const ROOT = "/home/pi-sdk-check";
const SDK = `${ROOT}/.noveo`;
const AGENT_DIR = `${ROOT}/.pi/agent`;
const SNAPSHOT_KEY = "harness.pi.worker.v2";

const RUNNER = `import { createAgentSession, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
const send = (value) => console.log(JSON.stringify(value));
let session, modelRuntime, currentModel;
async function prompt(command) {
  Object.assign(process.env, command.env || {});
  const key = (command.provider || "") + "/" + (command.model || "");
  if (session && key !== currentModel) { session.dispose(); session = undefined; }
  if (!session) {
    currentModel = key;
    modelRuntime = await ModelRuntime.create();
    const available = await modelRuntime.getAvailable();
    const model = command.provider ? modelRuntime.getModel(command.provider, command.model) : available[0];
    const created = await createAgentSession({ sessionManager: SessionManager.inMemory(process.cwd()), model, modelRuntime });
    session = created.session;
    await session.bindExtensions({ mode: "json" });
    session.subscribe(send);
  }
  let code = 0;
  try { await session.prompt(command.prompt); }
  catch (error) { code = 1; send({ type: "worker_error", errorMessage: error?.message || String(error) }); }
  send({ type: "worker_turn_end", code });
}
let queue = Promise.resolve();
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const at = buffer.indexOf("\\n");
    if (at < 0) break;
    const line = buffer.slice(0, at).replace(/\\r$/, "");
    buffer = buffer.slice(at + 1);
    if (!line) continue;
    const command = JSON.parse(line);
    if (command.type === "abort") { void session?.abort(); continue; }
    if (command.type === "reset") { session?.dispose(); session = undefined; currentModel = undefined; send({ type: "worker_reset" }); continue; }
    if (command.type === "prompt") queue = queue.then(() => prompt(command)).catch((error) => send({ type: "worker_turn_end", code: 1, errorMessage: error?.message || String(error) }));
  }
});
process.stdin.on("end", () => session?.dispose());
`;

const MOCK = `import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
createServer((req, res) => {
  let body = ""; req.on("data", (c) => body += c); req.on("end", () => {
    writeFileSync(".noveo/last-request.json", JSON.stringify({ url: req.url, headers: req.headers, body }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (content) => JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 1, model: "mock", choices: [{ index: 0, delta: content, finish_reason: null }] });
    res.write("data: " + chunk({ role: "assistant" }) + "\\n\\n");
    res.write("data: " + chunk({ content: "WORKER_OK" }) + "\\n\\n");
    res.write("data: " + JSON.stringify({ id: "mock", object: "chat.completion.chunk", created: 1, model: "mock", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } }) + "\\n\\n");
    res.end("data: [DONE]\\n\\n");
  });
}).listen(51234, "0.0.0.0");
`;

let containerPromise: Promise<WebContainer> | undefined;
let installing: Promise<void> | undefined;
let runner: WebContainerProcess | undefined;
let mockStarted = false;
let active: Turn | undefined;
let resetWait: (() => void) | undefined;
let buffer = "";
const encoder = new TextEncoder();

type End = { type: "exit"; code: number } | { type: "closed" };
type Turn = { controller: ReadableStreamDefaultController<Uint8Array>; ended: Promise<End>; finish: (end: End) => void };

async function boot() {
  const container = await (containerPromise ??= WebContainer.boot({ coep: "require-corp", workdirName: "pi-sdk-check" }).catch((error) => { containerPromise = undefined; throw error; }));
  installing ??= (async () => {
    const cached = await kv.get<Uint8Array>(SNAPSHOT_KEY).catch(() => undefined);
    if (cached) {
      await container.mount(gunzipSync(cached), { mountPoint: ".noveo" });
      return;
    }
    await container.mount({
      ".noveo": { directory: {
        "package.json": { file: { contents: JSON.stringify({ private: true, type: "module", dependencies: {
          "@earendil-works/pi-coding-agent": "1.7.0",
          "pi-claude-pro": "1.4.7",
          "jiti": "2.7.0",
        } }, null, 2) } },
        "runner.mjs": { file: { contents: RUNNER } },
        "mock.mjs": { file: { contents: MOCK } },
      } },
    });
    const process = await container.spawn("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: ".noveo" });
    const code = await process.exit;
    if (code !== 0) throw new Error(`Could not install Pi in WebContainer (${code})`);
    await kv.set(SNAPSHOT_KEY, gzipSync(await container.export(".noveo", { format: "binary" }), { level: 6 }));
  })().catch((error) => { installing = undefined; throw error; });
  await installing;
  return container;
}

function treeOf(files: Map<string, string>): FileSystemTree {
  const tree: FileSystemTree = {};
  for (const [path, contents] of files) {
    const parts = path.split("/");
    let at = tree;
    for (const part of parts.slice(0, -1)) {
      const node = at[part] ??= { directory: {} };
      if (!("directory" in node)) throw new Error(`${path} conflicts with a file`);
      at = node.directory;
    }
    at[parts.at(-1)!] = { file: { contents } };
  }
  return tree;
}

function modelOf(args: string[]) {
  const at = args.indexOf("--model");
  const value = at >= 0 ? args[at + 1] : undefined;
  if (!value) return {};
  const slash = value.indexOf("/");
  return slash > 0 ? { provider: value.slice(0, slash), model: value.slice(0, slash) } : { model: value };
}

export type PiWorkerOptions = {
  args: string[];
  env: Record<string, string>;
  providers?: Record<string, unknown>;
  prompt: string;
  resume: boolean;
  mock?: boolean;
};

export type PiWorkerProcess = { output: ReadableStream<Uint8Array>; close: () => void; ended: Promise<End>; request?: Promise<string> };

function write(command: Record<string, unknown>) {
  if (!runner) throw new Error("Pi worker is not running");
  const writer = runner.input.getWriter();
  void writer.write(JSON.stringify(command) + "\n").finally(() => writer.releaseLock());
}

function onLine(line: string, container: WebContainer) {
  if (!line) return;
  active?.controller.enqueue(encoder.encode(line + "\n"));
  let record: { type?: string; code?: number; aborted?: boolean };
  try { record = JSON.parse(line); } catch { return; }
  if (record.type === "worker_reset") { resetWait?.(); resetWait = undefined; }
  if (record.type !== "worker_turn_end" || !active) return;
  const turn = active;
  active = undefined;
  turn.controller.close();
  void syncBack(container).finally(() => turn.finish(record.aborted ? { type: "closed" } : { type: "exit", code: record.code ?? 0 }));
}

async function ensureRunner(container: WebContainer, mock: boolean) {
  if (!runner) {
    runner = await container.spawn("node", [".noveo/runner.mjs"], { cwd: "." });
    void runner.output.pipeTo(new WritableStream({
      write(chunk) {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) onLine(line.replace(/\r$/, ""), container);
      },
    }));
    void runner.exit.then((code) => {
      runner = undefined;
      active?.controller.close();
      active?.finish({ type: "exit", code });
      active = undefined;
    });
  }
  if (mock && !mockStarted) {
    mockStarted = true;
    await container.spawn("node", [".noveo/mock.mjs"]);
  }
}

/** Send a prompt to the persistent SDK session and stream only this turn's events. */
export async function spawnPiWebContainer(options: PiWorkerOptions): Promise<PiWorkerProcess> {
  const container = await boot();
  await linuxReady;
  const agent: FileSystemTree = {
    "models.json": { file: { contents: JSON.stringify({ providers: options.providers ?? {} }, null, 2) } },
  };
  if (options.env.ANTHROPIC_OAUTH_TOKEN) {
    agent["settings.json"] = { file: { contents: JSON.stringify({ extensions: [`${SDK}/node_modules/pi-claude-pro`], warnings: { anthropicExtraUsage: false } }, null, 2) } };
  }
  await container.mount({
    ...treeOf(await liveFiles()),
    ".pi": { directory: { agent: { directory: agent } } },
  });
  await ensureRunner(container, !!options.mock);
  if (active) throw new Error("Pi is already working on a turn");
  const selected = modelOf(options.args);
  const output = new ReadableStream<Uint8Array>({ start(controller) { active = { controller, ended: Promise.resolve({ type: "exit", code: 0 }), finish: () => {} }; } });
  const turn = active!;
  turn.ended = new Promise<End>((resolve) => { turn.finish = resolve; });
  write({
    type: "prompt",
    prompt: options.prompt,
    env: { ...options.env, PI_CODING_AGENT_DIR: AGENT_DIR, PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" },
    ...selected,
  });
  return {
    output,
    close: () => write({ type: "abort" }),
    ended: turn.ended,
    ...(options.mock ? { request: turn.ended.then(() => container.fs.readFile(".noveo/last-request.json", "utf8")) } : {}),
  };
}

/** A new conversation in the same long-lived worker, without a restart or reinstall. */
export async function resetPiWebContainer() {
  if (!runner) return;
  const done = new Promise<void>((resolve) => { resetWait = resolve; });
  write({ type: "reset" });
  await done;
}

async function walk(container: WebContainer, dir = "."): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await container.fs.readdir(dir, { withFileTypes: true })) {
    if (["node_modules", ".noveo", ".git", ".pi", ".next", ".turbo", ".cache", ".yarn", ".pnpm-store", "dist", "build", "coverage"].includes(entry.name)) continue;
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...await walk(container, path));
    else if (entry.isFile()) out.push(path.replace(/^\.\//, ""));
  }
  return out;
}

/** Bring files the SDK wrote back to Noveo's real project, never its installed dependencies. */
async function syncBack(container: WebContainer) {
  const current = await liveFiles();
  const paths = await walk(container);
  for (const path of paths) {
    const next = await container.fs.readFile(path, "utf8");
    if (current.get(path) !== next) await writeFile(path, next);
  }
}
