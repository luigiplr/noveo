// Noveo's side of the WordPress host (apps/wp-host): one iframe per tab, for the open
// WordPress project, and the calls of src/wp/protocol.ts over postMessage. Messages are taken
// only from that iframe's window and the host's origin.
import { useSyncExternalStore } from "react";
import { hostOrigin, type BackupData, type FileEntry, type FromHost, type PhpResult, type RestoreResult, type SiteSnapshot, type ToHost, type WpSettings } from "./protocol";

type HostPhase = "off" | "loading" | "booting" | "ready" | "error";
type PhpError = { message: string; path: string; at: number };
export type HostState = {
  project: string | null;
  phase: HostPhase;
  caption: string;
  fraction: number;
  /** The page the frame shows, within the site ("/", "/wp-admin/"). */
  path: string;
  title: string;
  error: string | null;
  errors: PhpError[];
  /** Bumped when the site changed under the frame (a restore, a pull). */
  rev: number;
};

let state: HostState = { project: null, phase: "off", caption: "", fraction: 0, path: "/", title: "", error: null, errors: [], rev: 0 };
const listeners = new Set<() => void>();
function set(patch: Partial<HostState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const hostState = () => state;
export const onHost = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export function useHost<T>(pick: (s: HostState) => T): T {
  return useSyncExternalStore(onHost, () => pick(state), () => pick(state));
}

// --- the frame -----------------------------------------------------------------------------
let frame: HTMLIFrameElement | null = null;
let container: HTMLElement | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let hello: { promise: Promise<void>; resolve: () => void } | null = null;
let opening: Promise<void> | null = null;
let want: { project: string; settings: WpSettings; activate?: { plugin?: string; theme?: string } } | null = null;

function newHello() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  hello = { promise, resolve };
}

window.addEventListener("message", (e: MessageEvent<FromHost>) => {
  if (!frame || e.source !== frame.contentWindow || e.origin !== hostOrigin()) return;
  const m = e.data;
  if (!m || typeof m !== "object") return;
  switch (m.type) {
    case "hello":
      // The frame loaded again by itself (moved in the page, or reloaded): boot it again.
      if (state.phase === "ready" && want) void reboot();
      else hello?.resolve();
      break;
    case "progress": set({ caption: m.caption, fraction: m.fraction ?? state.fraction }); break;
    case "location": set({ path: m.path, title: m.title ?? "" }); break;
    case "php-error": set({ errors: [...state.errors.slice(-19), { message: m.message, path: m.path, at: Date.now() }] }); break;
    case "reply": {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.value);
      else p.reject(new Error(m.error));
      break;
    }
  }
});

type Body = ToHost extends infer T ? (T extends { id: number } ? Omit<T, "id"> : never) : never;
function call<T = unknown>(body: Body, transfer: Transferable[] = []): Promise<T> {
  if (!frame?.contentWindow) return Promise.reject(new Error("WordPress isn't open"));
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    frame!.contentWindow!.postMessage({ ...body, id }, hostOrigin(), transfer);
  });
}

function makeFrame(project: string) {
  frame?.remove();
  for (const p of pending.values()) p.reject(new Error("WordPress closed"));
  pending.clear();
  newHello();
  const f = document.createElement("iframe");
  f.title = "WordPress";
  f.className = "absolute inset-0 size-full border-0 bg-background";
  // Same-origin pages inside it (the site) need scripts, forms and popups (the admin opens some).
  f.allow = "clipboard-write";
  f.src = `${hostOrigin()}/?project=${encodeURIComponent(project)}`;
  frame = f;
  container?.appendChild(f);
}

/** Where the frame lives: WordPressPane's box. A frame made before there is one is put in it then. */
export function attachHost(el: HTMLElement | null) {
  container = el;
  if (el && frame && frame.parentElement !== el) el.appendChild(frame);
}

async function reboot() {
  if (!want) return;
  const { project, settings } = want;
  set({ phase: "booting", caption: "Starting WordPress" });
  try {
    await call({ type: "boot", project, php: settings.php });
    if (want?.project === project) set({ phase: "ready", caption: "" });
  } catch (e) {
    if (want?.project === project) set({ phase: "error", error: (e as Error).message });
  }
}

/** Opens `project`'s site in the frame (booting WordPress), unless it is open already. */
export function openSite(project: string, settings: WpSettings, activate?: { plugin?: string; theme?: string }): Promise<void> {
  if (state.project === project && (state.phase === "ready" || state.phase === "booting" || state.phase === "loading") && want?.settings.php === settings.php) return opening ?? Promise.resolve();
  want = { project, settings, activate };
  set({ project, phase: "loading", caption: "Loading WordPress", fraction: 0.02, error: null, errors: [], path: "/" });
  makeFrame(project);
  const run = (async () => {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("The WordPress host didn't load. Check your connection and reload.")), 45_000));
    await Promise.race([hello!.promise, timeout]);
    if (want?.project !== project) return;
    set({ phase: "booting", caption: "Starting WordPress" });
    await call({ type: "boot", project, php: settings.php, activate });
    if (want?.project !== project) return;
    set({ phase: "ready", caption: "", fraction: 1 });
  })().catch((e: Error) => {
    if (want?.project === project) set({ phase: "error", error: e.message });
    throw e;
  });
  // The caller gets the error from `run`; those waiting on `opening` find out from the phase.
  const settled: Promise<void> = run.catch(() => {}).finally(() => { if (opening === settled) opening = null; });
  opening = settled;
  return run;
}

/** Closes the frame (another kind of project is open). */
export function closeSite() {
  want = null;
  frame?.remove();
  frame = null;
  for (const p of pending.values()) p.reject(new Error("WordPress closed"));
  pending.clear();
  set({ project: null, phase: "off", caption: "", error: null, errors: [] });
}

async function ready() {
  if (opening) await opening;
  if (state.phase !== "ready") throw new Error("WordPress isn't running");
}

export async function syncFiles(write: FileEntry[], remove: string[]) {
  await ready();
  await call({ type: "sync", write, remove }, write.map((f) => f.data.buffer as ArrayBuffer).filter(uniqueBuffers()));
}
export async function navigate(path: string) {
  await ready();
  await call({ type: "navigate", path });
}
export async function reloadSite() {
  await ready();
  await call({ type: "reload" });
}
export async function siteSnapshot(snapshotId: string, screenshot: boolean): Promise<SiteSnapshot> {
  await ready();
  return call<SiteSnapshot>({ type: "snapshot", snapshotId, screenshot });
}
export async function runPhp(code: string): Promise<PhpResult> {
  await ready();
  return call<PhpResult>({ type: "php", code });
}
export async function exportSite(): Promise<Uint8Array> {
  await ready();
  return call<Uint8Array>({ type: "export" });
}
export async function restoreBackup(name: string, data: BackupData, skipUploads: boolean): Promise<RestoreResult> {
  await ready();
  const transfer = data instanceof Uint8Array ? [data.buffer as ArrayBuffer] : [];
  const r = await call<RestoreResult>({ type: "restore", name, data, skipUploads }, transfer);
  set({ rev: state.rev + 1 });
  return r;
}
/** Resolves once the last restore's site is in the host's storage (a restore replies before that). */
export function siteSaved(): Promise<void> {
  return call({ type: "saved" }).then(() => {});
}
/**
 * Drops a deleted project's site from the host's storage (deleteProject, src/ui/factory/projects.ts).
 * Only when this tab has the host open; otherwise the site stays in that storage.
 */
export async function forgetSite(project: string) {
  if (!frame) return; // never opened in this tab: nothing to reach; its storage stays until opened
  await call({ type: "forget", project }).catch(() => {});
}

/** Transfer each buffer once (two entries can share one). */
function uniqueBuffers() {
  const seen = new Set<ArrayBuffer>();
  return (b: ArrayBuffer) => (seen.has(b) ? false : (seen.add(b), true));
}
