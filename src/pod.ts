// The Linux side: a BrowserPod in this tab, with the Next.js app on its disk. Its disk
// persists in the browser (OPFS), so packages are downloaded once per browser, not
// once per visit. Only React is installed up front (the instant lane needs it);
// Next.js itself is installed only if the experimental in-pod next dev is started.
import { BrowserPod } from "@leaningtech/browserpod";
import { handleBridge, probe } from "./bridge";
import { APP_DIR, BRIDGE_ORIGIN, TEMPLATE_VERSION, relaySource, templateFiles } from "./template";

type Pod = Awaited<ReturnType<typeof BrowserPod.boot>>;
export type Status = (phase: string, detail?: string) => void;

const decoder = new TextDecoder();
let pod: Pod;

const bridgeHost = new URL(BRIDGE_ORIGIN).host;

export async function bootPod(consoleEl: HTMLElement, status: Status) {
  if (!BrowserPod) throw new Error("BrowserPod's runtime did not load from its CDN.");
  if (!crossOriginIsolated) throw new Error("The page is not cross-origin isolated (COOP/COEP headers missing).");

  status("booting", "Linux pod");
  const network = await BrowserPod.createFetchNetwork({
    fetch(url, init) {
      const u = new URL(url);
      if (u.host === bridgeHost) return handleBridge(u, init);
      return BrowserPod.opinionatedFetch(url, init);
    },
  });
  try {
    pod = await BrowserPod.boot({ network, storageKey: `client-factory-${TEMPLATE_VERSION}` });
  } catch (e) {
    if (/already opened in another tab/i.test(String(e)))
      throw new Error("The factory is already open in another tab. A pod's disk can be used by one tab at a time: close the other tab, then reload this one.");
    throw e;
  }
  const term = await pod.createDefaultTerminal(consoleEl);

  const fresh = (await readFile("package.json")) === null;
  if (fresh) {
    status("writing", "starter app");
    for (const [path, content] of Object.entries(templateFiles)) await writeFile(path, content);
  }
  await writeFile(".factory/relay.mjs", relaySource);

  const installed = (await exec("test -d node_modules/react && test -d node_modules/react-dom")).code === 0;
  if (!installed) {
    status("installing", "React into the pod (first visit only)");
    const t0 = performance.now();
    const code = await pod.run("npm", ["install", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", "--loglevel=error", ...REACT], {
      terminal: term,
      cwd: APP_DIR,
      echo: true,
    });
    if (code !== 0) throw new Error(`npm install exited ${code}`);
    console.info(`[factory] npm install took ${Math.round(performance.now() - t0)} ms`);
  }

  terminal = term;
  status("ready");
}

const REACT = ["react@19.2.9", "react-dom@19.2.9"];
let terminal: Awaited<ReturnType<Pod["createDefaultTerminal"]>>;
let nextDev: Promise<number> | undefined;

/**
 * Starts the real `next dev` in the pod (webpack on a Wasm Node: its first compile
 * takes minutes) and the relay that carries /preview requests to it. Resolves with
 * the milliseconds until it served its first page.
 */
export function startNextDev(): Promise<number> {
  return (nextDev ??= (async () => {
    if ((await exec("test -d node_modules/next && test -d node_modules/@next/swc-wasm-nodejs")).code !== 0) {
      const code = await pod.run("npm", ["install", "--omit=optional", "--no-audit", "--no-fund", "--loglevel=error"], { terminal, cwd: APP_DIR, echo: true });
      if (code !== 0) throw new Error(`npm install exited ${code}`);
    }
    const env = ["NEXT_TEST_WASM=1", "NEXT_TELEMETRY_DISABLED=1", "WATCHPACK_POLLING=true", "NODE_ENV=development"];
    void pod.run("node", [".factory/relay.mjs"], { terminal, cwd: APP_DIR });
    void pod.run("node", ["node_modules/next/dist/bin/next", "dev", "--webpack", "-p", "3000"], { terminal, cwd: APP_DIR, env, echo: true });
    const t0 = performance.now();
    for (;;) {
      const code = await probe("/preview", 600_000);
      if (code >= 200 && code < 500) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    const ms = Math.round(performance.now() - t0);
    console.info(`[factory] next dev first page in ${ms} ms`);
    return ms;
  })());
}

/** App-relative paths of the app's own files (no node_modules, .next or .factory). */
export async function listFiles(): Promise<string[]> {
  const r = await exec("find . -path ./node_modules -prune -o -path ./.next -prune -o -path ./.factory -prune -o -type f -print | sort");
  return r.output.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter(Boolean);
}

function abs(path: string) {
  const clean = path.replace(/^\/+/, "").replace(/^home\/user\/app\/?/, "");
  if (clean.split("/").includes("..")) throw new Error("Paths stay inside the app.");
  return `${APP_DIR}/${clean}`;
}

export async function writeFile(path: string, content: string) {
  const full = abs(path);
  await pod.createDirectory(full.slice(0, full.lastIndexOf("/")), { recursive: true });
  const f = await pod.createFile(full, "utf-8");
  await f.write(content);
  await f.close();
}

export async function readFile(path: string): Promise<string | null> {
  let f;
  try {
    f = await pod.openFile(abs(path), "utf-8");
  } catch {
    return null;
  }
  try {
    return await f.read(await f.getSize());
  } finally {
    await f.close();
  }
}

/** Runs a bash command line in the app directory and returns its output. */
export async function exec(command: string, timeoutMs = 120_000): Promise<{ code: number | null; output: string }> {
  let output = "";
  const terminal = await pod.createCustomTerminal({
    cols: 160,
    rows: 50,
    onOutput: (buf) => {
      // The view is on the pod's SharedArrayBuffer, which TextDecoder refuses: copy it.
      output += decoder.decode(new Uint8Array(buf), { stream: true });
    },
  });
  const done = new Promise<number>((resolve, reject) => pod.run("bash", ["-c", command], { terminal, cwd: APP_DIR }).then(resolve, reject));
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), timeoutMs));
  const code = await Promise.race([done, timeout]).catch((e) => {
    output += `\n${e}`;
    return 1;
  });
  // eslint-disable-next-line no-control-regex
  output = output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n/g, "\n");
  return { code, output: output.length > 20_000 ? output.slice(0, 4000) + "\n…\n" + output.slice(-16_000) : output };
}
