// Linux in this tab: unkernel (a real Linux kernel compiled to WebAssembly, with an
// emulated aarch64 user space) booted from two images served next to the page:
// Alpine (read-only) and a baked data disk with Node.js and the starter Next.js app,
// node_modules included (scripts/bake-disk.mjs). The tab's writes to the data disk are
// kept in IndexedDB, so the app survives a reload. Nothing here uses the network:
// the panel reaches `next dev --turbopack` in the guest over vsock (vm.fetch).
import { createKernel } from "unkernel/web";
import { guestWebSocket } from "./guestws";

export const APP_DIR = "/home/user/app";
/** The guest's next dev listens on the factory's own port, so Host matches the page's Origin (server actions check it). */
export const NEXT_PORT = Number(location.port || 80);
export type Status = (phase: string, detail?: string) => void;

type VM = Awaited<ReturnType<typeof createKernel>>;
let vm: VM;
const decoder = new TextDecoder();

// basePath is how the Service Worker's /preview scope reaches the app; the rest is
// what the guest's next dev needs to answer through it.
const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
export default {
  basePath: "/preview",
  devIndicators: false,
  experimental: { serverActions: { allowedOrigins: ["localhost:${NEXT_PORT}", "127.0.0.1:${NEXT_PORT}"] } },
};
`;

export async function bootLinux(status: Status) {
  if (!crossOriginIsolated) throw new Error("The page is not cross-origin isolated (COOP/COEP headers missing).");
  status("booting", "Linux (unkernel)");
  const cpus = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  try {
    vm = await createKernel({
      worker: true,
      cpus,
      memoryMiB: 3072,
      distro: { kind: "http", url: "/unk/alpine.erofs" },
      disks: [{ kind: "http", url: "/unk/data.img" }],
    } as Parameters<typeof createKernel>[0] & { worker: true });
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (/404|not found|fetch/i.test(msg)) throw new Error(`The Linux disk images are missing: run \`node scripts/bake-disk.mjs\` (${msg})`);
    throw e;
  }
  if ((await readFile("next.config.mjs")) !== NEXT_CONFIG) await writeFile("next.config.mjs", NEXT_CONFIG);
  // The panel's pages take their WebSocket from here (the bridge injects the shim that
  // asks for it): Next's dev client needs one to the guest, for HMR and to hydrate.
  Object.assign(window, { __factoryWS: guestWebSocket((port) => vm.connect(port) as any, NEXT_PORT, "/preview") });
  status("ready");
}

function abs(path: string) {
  const clean = path.replace(/^\/+/, "").replace(/^home\/user\/app\/?/, "");
  if (clean.split("/").includes("..")) throw new Error("Paths stay inside the app.");
  return `${APP_DIR}/${clean}`;
}

/** Runs a shell command line in the app directory and returns its output. */
export async function exec(command: string, timeoutMs = 120_000): Promise<{ code: number | null; output: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await vm.exec("sh", ["-lc", command], { cwd: APP_DIR, signal: ctl.signal });
    let output = (r.stdout + r.stderr).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    if (output.length > 20_000) output = output.slice(0, 4000) + "\n…\n" + output.slice(-16_000);
    return { code: r.exitCode, output };
  } catch (e) {
    if (ctl.signal.aborted) return { code: null, output: `[stopped after ${Math.round(timeoutMs / 1000)} s]` };
    return { code: 1, output: String((e as Error).message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function readFile(path: string): Promise<string | null> {
  const r = await vm.exec("cat", [abs(path)], { encoding: "buffer" });
  return r.exitCode === 0 ? decoder.decode(r.stdout) : null;
}

export async function writeFile(path: string, content: string) {
  const full = abs(path);
  const r = await vm.exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", full], { input: content });
  if (r.exitCode !== 0) throw new Error(`could not write ${path}: ${r.stderr}`);
}

/** App-relative paths of the app's own files (no node_modules or .next). */
export async function listFiles(): Promise<string[]> {
  const r = await vm.exec("find", [".", "-path", "./node_modules", "-prune", "-o", "-path", "./.next", "-prune", "-o", "-type", "f", "-print"], { cwd: APP_DIR });
  return r.stdout.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter((f) => f && f !== "package-lock.json" && f !== "next-env.d.ts").sort();
}

let nextUp: Promise<number> | undefined;
/** Starts next dev --turbopack in the guest; resolves with ms until its first page. */
export function startNext(onLog?: (line: string) => void): Promise<number> {
  return (nextUp ??= (async () => {
    await vm.exec("sh", ["-lc", `cd ${APP_DIR} && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 setsid nohup node_modules/.bin/next dev --turbopack -p ${NEXT_PORT} >> /tmp/next.log 2>&1 &)`]);
    const t0 = performance.now();
    let seen = 0;
    for (;;) {
      if (onLog) {
        const lines = (await nextLog()).split("\n");
        for (const l of lines.slice(seen)) if (l.trim()) onLog(l);
        seen = lines.length;
      }
      try {
        const r = await vm.fetch(`http://localhost:${NEXT_PORT}/preview`);
        await r.arrayBuffer();
        break; // any answer, even an error page, means next dev is up
      } catch {
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    return Math.round(performance.now() - t0);
  })());
}

/** next dev's log so far. */
export async function nextLog(): Promise<string> {
  const r = await vm.exec("cat", ["/tmp/next.log"]);
  return r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

/** An HTTP request to the guest's next dev (path includes /preview). */
export function fetchApp(path: string, init?: RequestInit): Promise<Response> {
  return vm.fetch(`http://localhost:${NEXT_PORT}${path}`, init);
}

/** A TCP stream to a port on the guest's loopback, over vsock (for WebSockets). */
export function connectApp(port = NEXT_PORT) {
  return vm.connect(port);
}

/** An interactive login shell in the app directory, on its own pty (for the Linux tab). */
export async function spawnShell({ cols = 100, rows = 30 }: { cols?: number; rows?: number } = {}) {
  const pty = await vm.spawn(undefined, undefined, { cols, rows, cwd: APP_DIR });
  return {
    output: pty.output,
    write: (data: string | Uint8Array) => void pty.write(data),
    resize: (c: number, r: number) => pty.resize(c, r),
    close: () => void pty.close(),
    ended: pty.ended,
  };
}

/** True once bootLinux() has finished. */
export const linuxBooted = () => vm !== undefined;
