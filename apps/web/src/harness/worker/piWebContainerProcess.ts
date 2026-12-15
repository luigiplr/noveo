// A Pi SDK process for the headless chat adapter. WebContainer supplies Node in a worker;
// this file only manages its virtual files and JSONL stream. No Pi CLI binary is involved.
import { WebContainer, type FileSystemTree, type WebContainerProcess } from "@webcontainer/api";
import { liveFiles } from "@/ui/factory/versions";
import { linuxReady } from "@/ui/factory/store";
import { writeFile } from "@/linux";

const ROOT = "/home/pi-sdk-check";
const SDK = `${ROOT}/.noveo`;
const AGENT_DIR = `${ROOT}/.pi/agent`;

const RUNNER = `import { createAgentSession, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
const cwd = process.cwd();
const modelRuntime = await ModelRuntime.create();
const available = await modelRuntime.getAvailable();
const model = process.env.NOVEO_PROVIDER ? modelRuntime.getModel(process.env.NOVEO_PROVIDER, process.env.NOVEO_MODEL) : available[0];
const sessionManager = process.env.NOVEO_RESUME === "1" ? SessionManager.continueRecent(cwd) : SessionManager.create(cwd);
const { session } = await createAgentSession({ sessionManager, model, modelRuntime });
session.subscribe((event) => console.log(JSON.stringify(event)));
try {
  await session.prompt(process.env.NOVEO_TEST_PROMPT || "");
} catch (error) {
  console.log(JSON.stringify({ type: "worker_error", errorMessage: error?.message || String(error) }));
  process.exitCode = 1;
} finally {
  session.dispose();
}
`;

let containerPromise: Promise<WebContainer> | undefined;
let installing: Promise<void> | undefined;

async function boot() {
  const container = await (containerPromise ??= WebContainer.boot({ coep: "require-corp", workdirName: "pi-sdk-check" }).catch((error) => { containerPromise = undefined; throw error; }));
  installing ??= (async () => {
    await container.mount({
      ".noveo": { directory: {
        "package.json": { file: { contents: JSON.stringify({ private: true, type: "module", dependencies: {
          "@earendil-works/pi-coding-agent": "1.7.0",
          "pi-claude-pro": "1.4.7",
          "jiti": "2.7.0",
        } }, null, 2) } },
        "runner.mjs": { file: { contents: RUNNER } },
      } },
    });
    const process = await container.spawn("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: ".noveo" });
    const code = await process.exit;
    if (code !== 0) throw new Error(`Could not install Pi in WebContainer (${code})`);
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
  return slash > 0 ? { provider: value.slice(0, slash), model: value.slice(slash + 1) } : { model: value };
}

export type PiWorkerOptions = {
  args: string[];
  env: Record<string, string>;
  providers?: Record<string, unknown>;
  prompt: string;
  resume: boolean;
};

export type PiWorkerProcess = {
  output: ReadableStream<Uint8Array>;
  close: () => void;
  ended: Promise<{ type: "exit"; code: number } | { type: "closed" }>;
};

/** Mount the current project and its provider config, run one SDK turn, then sync edits back. */
export async function spawnPiWebContainer(options: PiWorkerOptions): Promise<PiWorkerProcess> {
  const container = await boot();
  await linuxReady;
  const config = { providers: options.providers ?? {} };
  const agent: FileSystemTree = {
    "models.json": { file: { contents: JSON.stringify(config, null, 2) } },
  };
  if (options.env.ANTHROPIC_OAUTH_TOKEN) {
    agent["settings.json"] = { file: { contents: JSON.stringify({ extensions: [`${SDK}/node_modules/pi-claude-pro`] }, null, 2) } };
  }
  await container.mount({
    ...treeOf(await liveFiles()),
    ".pi": { directory: { agent: { directory: agent } } },
  });
  const selected = modelOf(options.args);
  const env = {
    ...options.env,
    PI_CODING_AGENT_DIR: AGENT_DIR,
    PI_OFFLINE: "1",
    PI_SKIP_VERSION_CHECK: "1",
    NOVEO_TEST_PROMPT: options.prompt,
    NOVEO_RESUME: options.resume ? "1" : "0",
    ...(selected.provider ? { NOVEO_PROVIDER: selected.provider } : {}),
    ...(selected.model ? { NOVEO_MODEL: selected.model } : {}),
  };
  const process = await container.spawn("node", [".noveo/runner.mjs"], { env, cwd: "." });
  return {
    output: encodeOutput(process),
    close: () => process.kill(),
    ended: finish(container, process),
  };
}

function encodeOutput(process: WebContainerProcess): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      void process.output.pipeTo(new WritableStream({
        write(chunk) { controller.enqueue(encoder.encode(chunk)); },
      })).finally(() => controller.close());
    },
  });
}

async function finish(container: WebContainer, process: WebContainerProcess): Promise<{ type: "exit"; code: number }> {
  const code = await process.exit;
  await syncBack(container);
  return { type: "exit", code };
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
