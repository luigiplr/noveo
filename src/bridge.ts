// The page's half of the local preview. The Service Worker hands us requests for
// /preview; we queue them until the relay in the pod asks for work (GET /next on
// the bridge origin), and resolve them when it replies (POST /reply/:id). The
// relay's requests arrive through the pod's fetch network, so they never touch
// the real network.

type Job = { id: string; method: string; path: string; headers: Record<string, string>; body: string | null };
export type Answer = { status: number; headers: Record<string, string>; body: ArrayBuffer | string };

const queue: Job[] = [];
const waiting: Array<(job: Job | null) => void> = [];
const pending = new Map<string, (a: Answer) => void>();
let seq = 0;
export let previewRequests = 0;

function b64(buf: ArrayBuffer): string {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function enqueue(job: Job) {
  const w = waiting.shift();
  if (w) w(job);
  else queue.push(job);
}

/** Starts listening to the Service Worker. `instant` answers /instant requests in the page. */
export function listenForPreview(instant: (path: string) => Answer) {
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
    if (e.data?.type === "instant-request") {
      e.ports[0].postMessage(instant(e.data.path));
      return;
    }
    if (e.data?.type !== "preview-request") return;
    const port = e.ports[0];
    const id = String(++seq);
    previewRequests++;
    pending.set(id, (a) => port.postMessage(a, typeof a.body === "string" ? [] : [a.body]));
    enqueue({ id, method: e.data.method, path: e.data.path, headers: e.data.headers, body: e.data.body ? b64(e.data.body) : null });
  });
}

function nextJob(timeoutMs: number): Promise<Job | null> {
  const ready = queue.shift();
  if (ready) return Promise.resolve(ready);
  return new Promise((resolve) => {
    const take = (job: Job | null) => {
      clearTimeout(timer);
      resolve(job);
    };
    const timer = setTimeout(() => {
      const i = waiting.indexOf(take);
      if (i >= 0) waiting.splice(i, 1);
      resolve(null);
    }, timeoutMs);
    waiting.push(take);
  });
}

/** Answers the relay's requests to the bridge origin. */
export async function handleBridge(url: URL, init: RequestInit): Promise<Response> {
  if (url.pathname === "/next") {
    const job = await nextJob(15_000);
    return job ? Response.json(job) : new Response(null, { status: 204 });
  }
  const m = url.pathname.match(/^\/reply\/(\d+)$/);
  if (m) {
    const reply = pending.get(m[1]);
    pending.delete(m[1]);
    const headers = new Headers(init.headers);
    const meta = JSON.parse(decodeURIComponent(headers.get("x-bridge-meta") ?? "%7B%7D")) as Omit<Answer, "body">;
    const body = init.body == null ? new ArrayBuffer(0) : await new Response(init.body as BodyInit).arrayBuffer();
    reply?.({ status: meta.status ?? 502, headers: meta.headers ?? {}, body });
    return new Response(null, { status: 204 });
  }
  return new Response("unknown bridge path", { status: 404 });
}

/** Asks next dev for `path` through the relay, without the Service Worker. */
export function probe(path = "/preview", timeoutMs = 20_000): Promise<number> {
  const id = String(++seq);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(0);
    }, timeoutMs);
    pending.set(id, (a) => {
      clearTimeout(timer);
      resolve(a.status);
    });
    enqueue({ id, method: "GET", path, headers: { accept: "text/html" }, body: null });
  });
}
