// The host page: https://wp.noveo.dev/?project=<id>, embedded by Noveo.
//
// It answers only its parent, and only when the parent is one of Noveo's origins. It runs
// WordPress in a worker (src/php-worker.ts), shows the site in a frame (/site/<id>/…, answered
// through the Service Worker, public/sw.js), and passes Noveo's calls (src/wp/protocol.ts) on.
import { describeElements, geometry, interactiveElements, pageText, screenshot, settled } from "@noveo/page-snapshot";
import { NOVEO_ORIGINS, type FileEntry, type FromHost, type SiteSnapshot, type ToHost } from "@noveo/wp-protocol";
import type { SiteRequest, SiteResponse, WorkerCall, WorkerOut } from "./messages";

const VERSION = "1";
const params = new URLSearchParams(location.search);
const project = params.get("project") ?? "";
const frame = document.getElementById("site") as HTMLIFrameElement;
const cover = document.getElementById("cover") as HTMLElement;
const caption = document.getElementById("caption") as HTMLElement;
const bar = document.getElementById("bar") as HTMLElement;

function parentOrigin(): string | null {
  if (window.parent === window) return null;
  const a = location.ancestorOrigins?.[0];
  if (a) return a;
  try { return new URL(document.referrer).origin; } catch { return null; }
}
const parent = parentOrigin();

function stop(text: string) {
  cover.hidden = false;
  caption.textContent = text;
  bar.hidden = true;
}

const toParent = (m: FromHost) => { if (parent) window.parent.postMessage(m, parent); };

// --- the worker ----------------------------------------------------------------------------
let worker: Worker;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let bootArgs: Extract<WorkerCall, { type: "boot" }> | null = null;
let ready: Promise<void> = new Promise(() => {});

function startWorker() {
  worker = new Worker(new URL("./php-worker.ts", import.meta.url), { type: "module", name: "php" });
  worker.addEventListener("message", (e: MessageEvent<WorkerOut>) => {
    const m = e.data;
    if (m.type === "progress") {
      caption.textContent = m.caption;
      if (m.fraction !== undefined) bar.style.setProperty("--p", String(m.fraction));
      toParent({ type: "progress", caption: m.caption, fraction: m.fraction });
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.value);
    else p.reject(new Error(m.error));
  });
  worker.addEventListener("error", (e) => toParent({ type: "progress", caption: `WordPress stopped: ${e.message}` }));
}

type CallBody = WorkerCall extends infer C ? (C extends { id: number } ? Omit<C, "id"> : never) : never;
function call<T = unknown>(body: CallBody, transfer: Transferable[] = []): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker.postMessage({ ...body, id }, transfer);
  });
}

async function bootSite(args: Omit<Extract<WorkerCall, { type: "boot" }>, "id">, path = "/") {
  cover.hidden = false;
  bar.hidden = false;
  caption.textContent = "Starting WordPress";
  ready = call(args).then(() => {});
  await ready;
  bootArgs = { ...args, id: 0 };
  // The first page of a new site can take a while to render (PHP in the tab, the theme's styles
  // built on the first visit): the cover stays until it has loaded, never a blank white frame.
  caption.textContent = "Loading your site";
  bar.hidden = true;
  frame.addEventListener("load", () => { cover.hidden = true; }, { once: true });
  show(path);
}

/** A clean worker (the old one's PHP and cookies gone), booted the same way again. */
async function reboot(path?: string) {
  if (!bootArgs) return;
  worker.terminate();
  for (const p of pending.values()) p.reject(new Error("WordPress restarted"));
  pending.clear();
  startWorker();
  const { id: _id, ...args } = bootArgs;
  await bootSite({ ...args, activate: undefined }, path ?? sitePath());
}

// --- the frame -----------------------------------------------------------------------------
const prefix = `/site/${project}`;
function show(path: string) {
  const p = path.startsWith("/") ? path : `/${path}`;
  frame.src = prefix + p;
}
function sitePath(): string {
  try {
    const l = frame.contentWindow!.location;
    return l.pathname.startsWith(prefix) ? l.pathname.slice(prefix.length) + l.search : "/";
  } catch { return "/"; }
}
let lastPath = "";
function reportLocation() {
  const path = sitePath();
  if (path === lastPath) return;
  lastPath = path;
  let title: string | undefined;
  try { title = frame.contentDocument?.title; } catch {}
  toParent({ type: "location", path, title });
}
frame.addEventListener("load", reportLocation);
// The block editor and other admin screens change the address without a load.
setInterval(reportLocation, 1000);

/** The site's page as Noveo's agent sees it: the frame is same-origin here, so it can be read. */
async function snapshot(id: string, withImage: boolean): Promise<SiteSnapshot> {
  const ok = await settled(() => frame.contentDocument);
  const d = frame.contentDocument;
  if (!d?.body) throw new Error("The site has no page loaded yet");
  const elements = describeElements(interactiveElements(d), id);
  return {
    path: sitePath(),
    title: d.title,
    geo: geometry(d),
    elements,
    text: pageText(d),
    ...(withImage ? { image: await screenshot(d) } : {}),
    settled: ok,
  };
}

// --- requests from the Service Worker -------------------------------------------------------
navigator.serviceWorker?.addEventListener("message", async (e: MessageEvent) => {
  const m = e.data as { type: string } & SiteRequest;
  if (m?.type !== "request") return;
  const port = e.ports[0];
  try {
    await ready;
    const r = await call<SiteResponse>({ type: "request", req: { url: m.url, method: m.method, headers: m.headers, body: m.body } });
    if (r.errors.trim() || r.status >= 500) {
      const path = new URL(m.url).pathname.slice(prefix.length) || "/";
      toParent({ type: "php-error", message: (r.errors.trim() || `HTTP ${r.status}`).slice(0, 4000), path });
    }
    port.postMessage({ status: r.status, headers: r.headers, body: r.body }, [r.body.buffer]);
  } catch (err) {
    port.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- Noveo's calls -------------------------------------------------------------------------
async function handle(m: ToHost): Promise<unknown> {
  switch (m.type) {
    case "boot":
      if (m.project !== project) throw new Error("This frame is for another project");
      await bootSite({ type: "boot", project, php: m.php, origin: location.origin, activate: m.activate });
      return;
    case "sync":
      await ready;
      await call({ type: "sync", write: m.write, remove: m.remove });
      return;
    case "navigate":
      await ready;
      show(m.path);
      return;
    case "reload":
      await ready;
      try { frame.contentWindow!.location.reload(); } catch { show(sitePath()); }
      return;
    case "php":
      await ready;
      return call({ type: "php", code: m.code });
    case "export": {
      await ready;
      return call({ type: "export" });
    }
    case "restore": {
      await ready;
      const transfer = m.data instanceof Uint8Array ? [m.data.buffer] : [];
      const result = await call({ type: "restore", project, name: m.name, data: m.data, skipUploads: m.skipUploads }, transfer);
      // The restored site signs in as another user: start again with its settings.
      await reboot("/wp-admin/");
      return result;
    }
    case "snapshot":
      await ready;
      return snapshot(m.snapshotId, m.screenshot);
    case "forget":
      await call({ type: "forget", project: m.project });
      return;
  }
}

function transferablesOf(v: unknown): Transferable[] {
  if (v instanceof Uint8Array) return [v.buffer as ArrayBuffer];
  const files = (v as { files?: unknown } | null)?.files;
  if (!Array.isArray(files)) return [];
  const out: Transferable[] = [];
  const seen = new Set<ArrayBufferLike>();
  for (const f of files as FileEntry[]) {
    if (!(f.data instanceof Uint8Array) || seen.has(f.data.buffer)) continue;
    seen.add(f.data.buffer);
    out.push(f.data.buffer as ArrayBuffer);
  }
  return out;
}

async function main() {
  if (!parent || !NOVEO_ORIGINS.includes(parent)) return stop("This page runs inside Noveo.");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(project)) return stop("No project to open.");
  if (!("serviceWorker" in navigator)) return stop("This browser can't run WordPress here.");
  // The newest Service Worker before anything is shown: `ready` alone can be an older one
  // that a deploy (or a dev edit) is still replacing.
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await reg.update().catch(() => {});
  const next = reg.installing ?? reg.waiting;
  if (next) await new Promise<void>((done) => {
    const check = () => { if (next.state === "activated" || next.state === "redundant") done(); };
    next.addEventListener("statechange", check);
    check();
  });
  await navigator.serviceWorker.ready;
  navigator.serviceWorker.startMessages();
  startWorker();
  window.addEventListener("message", (e: MessageEvent<ToHost>) => {
    if (e.source !== window.parent || e.origin !== parent) return;
    const m = e.data;
    if (!m || typeof m !== "object" || typeof (m as { id?: unknown }).id !== "number") return;
    handle(m).then(
      (value) => window.parent.postMessage({ type: "reply", id: m.id, ok: true, value } satisfies FromHost, parent, transferablesOf(value)),
      (err) => window.parent.postMessage({ type: "reply", id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies FromHost, parent),
    );
  });
  toParent({ type: "hello", version: VERSION });
}

void main().catch((e) => stop(e instanceof Error ? e.message : String(e)));
