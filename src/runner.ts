// The tab's side of the turbo runner (runner/plugin.ts): it mirrors app files to real
// `next dev --turbopack` on this machine and asks it how a page rendered.

export type RunnerStatus = { state: "idle" | "installing" | "starting" | "ready" | "error"; detail: string; log: string[] };
export type RunnerCheck = { status: number; ms: number; errors: string[]; log: string[] };

export const hasRunner = () => __TURBO__;

export async function runnerStatus(): Promise<RunnerStatus | null> {
  if (!__TURBO__) return null;
  try {
    const r = await fetch("/__runner/status");
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

let queue: Record<string, string> = {};
let flushing: Promise<void> | undefined;
let timer: number | undefined;

/** Queues files for the runner; writes within 50 ms go together. Resolves once sent. */
export function mirror(files: Record<string, string>): Promise<void> {
  if (!__TURBO__) return Promise.resolve();
  Object.assign(queue, files);
  return new Promise((done) => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      await flushing;
      const batch = queue;
      queue = {};
      flushing = fetch("/__runner/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ files: batch }) })
        .then(() => {}, (e) => console.warn("[factory] runner mirror failed", e));
      await flushing;
      done();
    }, 50);
  });
}

export async function runnerCheck(path: string): Promise<RunnerCheck> {
  const r = await fetch("/__runner/check?path=" + encodeURIComponent(path));
  return r.json();
}

/** Waits until next dev is up, reporting progress. */
export async function waitForRunner(onStatus: (s: RunnerStatus) => void, timeoutMs = 300_000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await runnerStatus();
    if (!s) return false;
    onStatus(s);
    if (s.state === "ready") return true;
    if (s.state === "error") return false;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

/** Sends every app file and deletes, on the runner, the ones not listed. */
export async function syncAll(files: Record<string, string>): Promise<void> {
  if (!__TURBO__) return;
  await fetch("/__runner/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ files, prune: true }) })
    .then(() => {}, (e) => console.warn("[factory] runner sync failed", e));
}
