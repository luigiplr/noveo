// Checkpoints in this browser's IndexedDB (src/ui/kv.ts), one list per project: the title,
// time, line counts and thumbnail of each turn's commit (src/ui/checkpointList.ts). The files
// are in git. Also the History panel's open state and the preview thumbnail.
import { useMemo, useSyncExternalStore } from "react";
import { previewQuietMs } from "@/bridge";
import { kv } from "./kv";
import { addCheckpoint, titleOf, type Checkpoint } from "./checkpointList";
import { getState, onFactory, prefs, previewFrame, useFactory } from "./factory";
import { historyRows, type HistoryRow } from "./historyRows";

const keyOf = (project: string) => `checkpoints.${project}`;

let project: string | null = null;
let list: Checkpoint[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });

/** One write at a time, so two quick updates never drop each other. */
let queue: Promise<unknown> = Promise.resolve();
function update(id: string, fn: (l: Checkpoint[]) => Checkpoint[]) {
  const next = queue.then(async () => {
    const out = fn((await kv.get<Checkpoint[]>(keyOf(id)).catch(() => undefined)) ?? []);
    if (project === id) { list = out; emit(); }
    await kv.set(keyOf(id), out).catch((e) => console.warn("[history] could not save checkpoints", e));
  });
  queue = next.catch(() => {});
  return next;
}

/** Reads the open project's checkpoints (on opening it). */
export async function loadCheckpoints(id: string) {
  project = id;
  list = [];
  emit();
  const saved = (await kv.get<Checkpoint[]>(keyOf(id)).catch(() => undefined)) ?? [];
  if (project === id) { list = saved; emit(); }
}

export const recordCheckpoint = (id: string, c: Checkpoint) => update(id, (l) => addCheckpoint(l, c));
export const setThumb = (id: string, sha: string, thumb: string) => {
  void kv.set(coverKey(id), thumb).catch(() => {});
  return update(id, (l) => { const c = l.find((x) => x.sha === sha); return c ? addCheckpoint(l, { ...c, thumb }) : l; });
};
export const dropCheckpoints = (id: string) => Promise.all([kv.del(keyOf(id)), kv.del(coverKey(id))]).catch(() => {});

// A project's cover: its latest thumbnail on its own (the All projects grid), so showing a dozen
// projects reads a dozen small pictures, not every checkpoint list. "" is "none yet".
const coverKey = (project: string) => `cover.${project}`;
/** The project's latest preview thumbnail, or null; taken from its checkpoints the first time. */
export async function coverOf(id: string): Promise<string | null> {
  const saved = await kv.get<string>(coverKey(id)).catch(() => undefined);
  if (saved !== undefined) return saved || null;
  const found = ((await kv.get<Checkpoint[]>(keyOf(id)).catch(() => undefined)) ?? []).find((c) => c.thumb)?.thumb ?? "";
  void kv.set(coverKey(id), found).catch(() => {});
  return found || null;
}

export const useCheckpoints = () => useSyncExternalStore(subscribe, () => list);
/** The open project's title for a commit, when it is a checkpoint. */
export const checkpointTitle = (sha: string) => list.find((c) => c.sha === sha)?.title;

/** The history, newest first: the one list every view of it shows (src/ui/historyRows.ts). */
export function useHistoryRows(): HistoryRow[] {
  const versions = useFactory((s) => s.versions);
  const cps = useCheckpoints();
  return useMemo(() => historyRows(versions, cps), [versions, cps]);
}
/** A version's title, by commit or by number (a version saved before git). */
export const versionTitleOf = (ref: string | number) =>
  historyRows(getState().versions, list).find((r) => r.ref === ref)?.title ?? (typeof ref === "string" ? ref.slice(0, 7) : "an older version");

// --- the panel ---------------------------------------------------------------------------
let open = false;
const panelListeners = new Set<() => void>();
export function setHistoryOpen(next: boolean) {
  open = next;
  for (const l of panelListeners) l();
}
export const useHistoryOpen = () => useSyncExternalStore((l) => (panelListeners.add(l), () => { panelListeners.delete(l); }), () => open);

// --- the Editor's Versions view: the picked version's files, as its own changes or against now
type Side = "files" | "versions";
let side: Side = prefs.get<Side>("editor.side", "files");
let compare = false;
const viewListeners = new Set<() => void>();
const viewSub = (l: () => void) => (viewListeners.add(l), () => { viewListeners.delete(l); });
const viewEmit = () => { for (const l of viewListeners) l(); };
export function setEditorSide(next: Side) { side = next; prefs.set("editor.side", next); viewEmit(); }
export const useEditorSide = () => useSyncExternalStore(viewSub, () => side);
export function setCompare(next: boolean) { compare = next; viewEmit(); }
export const useCompare = () => useSyncExternalStore(viewSub, () => compare);
/** Opens the version being viewed in the Editor: what it changed, or (`since`) what differs now. */
export function openVersions(since: boolean) {
  setCompare(since);
  setEditorSide("versions");
  window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: "files" } }));
}

// --- the thumbnail -----------------------------------------------------------------------
const WIDTH = 320;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves once the preview has loaded and its requests have settled (at most `ms`). */
async function settled(ms: number) {
  const until = performance.now() + ms;
  await new Promise<void>((resolve) => {
    const ok = () => { const s = getState(); return s.frame.loaded && !s.frame.blank && previewQuietMs() > 400; };
    if (ok()) return resolve();
    const stop = onFactory(() => { if (ok()) { stop(); resolve(); } });
    const tick = () => { if (ok() || performance.now() > until) { stop(); resolve(); } else setTimeout(tick, 250); };
    setTimeout(tick, 250);
  });
}

/** The page's own background (a JPEG has no transparency): the body's, else the root's, else white. */
function backdrop(win: Window, doc: Document): string {
  for (const el of [doc.body, doc.documentElement]) {
    const c = el ? win.getComputedStyle(el).backgroundColor : "";
    if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return "#fff";
}

/** A JPEG of the preview's visible page, about 320 px wide, or null when there is nothing to take. */
export async function captureThumb(): Promise<string | null> {
  try {
    await settled(8000);
    const f = previewFrame();
    const s = getState();
    if (!f || s.viewing !== null || !s.frame.loaded || s.frame.blank || s.buildError) return null;
    const win = f.iframe.contentWindow;
    const doc = f.iframe.contentDocument;
    if (!win || !doc?.documentElement) return null;
    // Two frames after the last change: the page has painted.
    await Promise.race([new Promise((r) => win.requestAnimationFrame(() => win.requestAnimationFrame(r))), sleep(500)]);
    const vw = win.innerWidth, vh = win.innerHeight;
    if (vw < 10 || vh < 10) return null; // the pane is hidden (a phone's other tab)
    const { domToJpeg } = await import("modern-screenshot");
    const sx = win.scrollX, sy = win.scrollY;
    return await domToJpeg(doc.documentElement, {
      width: vw,
      height: Math.min(vh, Math.round(vw * 0.75)),
      scale: WIDTH / vw,
      quality: 0.72,
      backgroundColor: backdrop(win, doc),
      ...(sx || sy ? { style: { transform: `translate(${-sx}px, ${-sy}px)` } } : {}),
    });
  } catch (e) {
    console.warn("[history] no thumbnail", e);
    return null;
  }
}

/** After a turn (or a restore) made a commit: its checkpoint, then the preview's thumbnail once it has painted. */
export async function checkpointTurn(id: string, sha: string, prompt: string) {
  try {
    const { statOf } = await import("./history");
    const s = await statOf(sha).catch(() => ({ files: 0, added: 0, removed: 0 }));
    await recordCheckpoint(id, { sha, title: titleOf(prompt), at: Date.now(), ...s });
    const thumb = await captureThumb();
    // Only while the same project is open and nothing newer has been made meanwhile.
    if (thumb && project === id && getState().projectId === id && !getState().busy) await setThumb(id, sha, thumb);
  } catch (e) {
    console.warn("[history] could not save the checkpoint", e);
  }
}
