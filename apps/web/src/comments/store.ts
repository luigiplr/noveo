// The comments of the open project, and comment mode. Alone, a project's threads are kept in
// this browser's IndexedDB under its id. In a shared session they live in the session's Y.Doc
// (src/comments/ydoc.ts), so everyone sees them as they're written, with each author's name and
// colour: when the owner starts sharing, the project's threads join the doc, and the owner's tab
// keeps saving the doc's threads with the project, so they stay after the session. A guest's tab
// shows the doc's and saves none (a guest keeps nothing of a session unless they keep a copy, and
// the copy starts without comments).
import { useSyncExternalStore } from "react";
import type * as Y from "yjs";
import { kv } from "@/ui/kv";
import { getState as factoryState, onFactory } from "@/ui/factory";
import { getCollab, onCollab, sharedDoc } from "@/collab/session";
import {
  AGENT, addReply, createThread, deleteReply, deleteThread, markAgent, numbers, reopen, resolve, sane,
  type AgentMark, type Anchor, type Author, type Thread,
} from "./model";
import type { CommentsMap } from "./ydoc";

// ./ydoc (and yjs with it) loads with the first session, not with the app.
type YdocModule = typeof import("./ydoc");
let ydocModule: YdocModule | null = null;

const ME_KEY = "noveo.comments.me";
const ORIGIN = "comments";

/** This browser's author id (random, kept in localStorage), so "your own" holds across reloads and sessions. */
let myId: string | null = null;
export function meId(): string {
  if (myId) return myId;
  try { myId = localStorage.getItem(ME_KEY); } catch {}
  if (!myId) {
    myId = crypto.randomUUID();
    try { localStorage.setItem(ME_KEY, myId); } catch {}
  }
  return myId;
}
/** You as an author: in a session your name and colour, alone no name (shown as "You"). */
function me(): Author {
  const c = getCollab();
  return c.phase === "live" && c.me ? { id: meId(), name: c.me.name, color: c.me.color } : { id: meId(), name: "", color: null };
}

type Draft = { anchor: Anchor };

export type CommentsState = {
  threads: Thread[];
  /** Comment mode: clicks in the preview place pins. */
  mode: boolean;
  /** The thread open in its popover. */
  open: string | null;
  /** A new pin waiting for its first note. */
  draft: Draft | null;
  /** In a session: the doc holds them. */
  shared: boolean;
};

let state: CommentsState = { threads: [], mode: false, open: null, draft: null, shared: false };
const listeners = new Set<() => void>();
function set(patch: Partial<CommentsState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const getComments = () => state;
const onComments = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export function useComments<T>(pick: (s: CommentsState) => T): T {
  return useSyncExternalStore(onComments, () => pick(state), () => pick(state));
}

// --- where they're kept ------------------------------------------------------------------------
const keyOf = (project: string) => `comments:${project}`;
let project: string | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** The project the threads in view are saved under; null for a guest in a session (not saved). */
let saveTo: string | null = null;

function save() {
  const to = saveTo;
  if (!to) return;
  clearTimeout(saveTimer);
  const list = state.threads;
  saveTimer = setTimeout(() => void kv.set(keyOf(to), list).catch((e) => console.warn("[comments] could not save", e)), 250);
}

async function loadLocal(id: string | null) {
  project = id;
  saveTo = id;
  set({ threads: [], open: null, draft: null });
  if (!id) return;
  const list = sane(await kv.get(keyOf(id)).catch(() => undefined));
  if (project !== id || doc) return; // another project opened, or a session took over, meanwhile
  set({ threads: list });
}

// --- the session's doc -----------------------------------------------------------------------------
let doc: { map: CommentsMap; ydoc: Y.Doc; y: YdocModule; off: () => void } | null = null;

function attach(ydoc: Y.Doc, owner: boolean, y: YdocModule) {
  const map = y.commentsOf(ydoc);
  // The owner's project brings its threads; yours made before sharing take your name and colour now.
  if (owner) {
    const mine = me();
    const local = state.threads.map((t) => (t.author.id === mine.id && !t.author.name ? { ...t, author: mine } : t));
    ydoc.transact(() => y.mergeInto(map, local), ORIGIN);
  }
  saveTo = owner ? project : null;
  const read = () => {
    const threads = sane(y.threadsIn(map));
    const open = state.open && threads.some((t) => t.id === state.open) ? state.open : null;
    set({ threads, open, shared: true });
    save();
  };
  map.observeDeep(read);
  doc = { map, ydoc, y, off: () => map.unobserveDeep(read) };
  read();
}

function detach() {
  if (!doc) return;
  doc.off();
  doc = null;
  set({ shared: false });
  // The owner's threads are saved now (not after the pause); then whatever project is open shows its own.
  clearTimeout(saveTimer);
  const to = saveTo, list = state.threads;
  void (to ? kv.set(keyOf(to), list).catch(() => {}) : Promise.resolve()).then(() => loadLocal(factoryState().projectId));
}

/** Changes one thread, in the doc while shared, else here. */
function update(id: string, fn: (t: Thread) => Thread) {
  const th = state.threads.find((t) => t.id === id);
  if (!th) return;
  const next = fn(th);
  if (next === th) return;
  if (doc) { const d = doc; d.ydoc.transact(() => d.y.putThread(d.map, next), ORIGIN); return; }
  set({ threads: state.threads.map((t) => (t.id === id ? next : t)) });
  save();
}

// --- what the views call -----------------------------------------------------------------------------
export function setMode(on: boolean) {
  if (state.mode === on) return;
  set({ mode: on, ...(on ? {} : { draft: null }) });
}
export const toggleMode = () => setMode(!state.mode);
export const openThread = (id: string | null) => set({ open: id, draft: null });
export const startDraft = (anchor: Anchor) => set({ draft: { anchor }, open: null });
export const cancelDraft = () => set({ draft: null });
/** The draft's anchor learned its source location (it is read while the note is typed). */
export function refineDraft(patch: Partial<Anchor>) {
  if (state.draft) set({ draft: { anchor: { ...state.draft.anchor, ...patch } } });
}

/** Posts the draft's first note: a new thread. Returns its id. */
export function post(text: string): string | null {
  const d = state.draft;
  if (!d) return null;
  const th = createThread(d.anchor, me(), text);
  if (!th) return null;
  insert(th);
  set({ draft: null, open: th.id });
  return th.id;
}

function insert(th: Thread) {
  if (doc) { const x = doc; x.ydoc.transact(() => x.y.putThread(x.map, th), ORIGIN); }
  else { set({ threads: [...state.threads, th] }); save(); }
}

// --- the agent's own writes (src/tools/comments.ts) -----------------------------------------------

/** A thread by its id or its number ("3", "#3"), as the agent names it. */
export function threadByRef(ref: string): Thread | null {
  const r = ref.trim().replace(/^#/, "");
  const byId = state.threads.find((t) => t.id === r);
  if (byId) return byId;
  if (!/^\d+$/.test(r)) return null;
  const n = Number(r);
  for (const [id, k] of numbers(state.threads)) if (k === n) return state.threads.find((t) => t.id === id) ?? null;
  return null;
}

/** The agent answers on a thread, and may mark it addressed (a person still resolves it). */
export function agentReply(id: string, text: string, addressed: boolean) {
  update(id, (t) => {
    const next = text.trim() ? addReply(t, AGENT, text) : t;
    return addressed ? markAgent(next, "addressed", AGENT.id) : next;
  });
}

/** The agent pins a note of its own. */
export function agentPost(anchor: Anchor, text: string): Thread | null {
  const th = createThread(anchor, AGENT, text);
  if (th) insert(th);
  return th;
}

/** A posted thread's anchor learned its source location after it was posted. */
export const patchAnchor = (id: string, patch: Partial<Anchor>) => update(id, (t) => ({ ...t, anchor: { ...t.anchor, ...patch } }));
export const reply = (id: string, text: string) => update(id, (t) => addReply(t, me(), text));
export const resolveThread = (id: string) => update(id, (t) => resolve(t, meId()));
export const reopenThread = (id: string) => update(id, reopen);
export const removeReply = (id: string, replyId: string) => update(id, (t) => deleteReply(t, replyId, meId()));
export const markThreads = (ids: string[], mark: AgentMark["state"] | null) => { for (const id of ids) update(id, (t) => markAgent(t, mark, meId())); };

export function removeThreadById(id: string) {
  const next = deleteThread(state.threads, id, meId());
  if (next === state.threads) return;
  if (doc) { const d = doc; d.ydoc.transact(() => d.y.removeThread(d.map, id), ORIGIN); }
  else { set({ threads: next }); save(); }
  if (state.open === id) set({ open: null });
}

/** "You" for your own, else the name they gave. */
export const nameOf = (id: string, name: string) => (id === meId() ? "You" : id === AGENT.id ? "Agent" : name || "Someone");

// --- following the project and the session -------------------------------------------------------------
let started = false;
/** Starts following the open project and any session (the comments layer calls it once). */
export function startComments() {
  if (started) return;
  started = true;
  let lastProject: string | null | undefined;
  onFactory(() => {
    const id = factoryState().projectId;
    if (id === lastProject) return;
    lastProject = id;
    // In a session the doc's threads stay in view (a guest's tab opens the session as a project of its own).
    if (!doc) void loadLocal(id);
  });
  const follow = () => {
    const c = getCollab();
    const d = c.phase === "live" ? sharedDoc() : null;
    if (d && !ydocModule) { void import("./ydoc").then((m) => { ydocModule = m; follow(); }); return; }
    if (d && ydocModule && doc?.ydoc !== d) { if (doc) detach(); attach(d, c.role === "owner", ydocModule); }
    else if (!d && doc) detach();
  };
  onCollab(follow);
  lastProject = factoryState().projectId;
  void loadLocal(lastProject).then(follow);
}
