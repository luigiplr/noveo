// A shared session: the owner's project, live in several browsers at once. One Y.Doc holds what
// is shared (the project's text files, the chat, the room's turns and a few facts about the
// room); presence (who is here, where they look, where their pointer is) is y-protocols'
// awareness. Both travel peer to peer (src/collab/transport.ts), sealed with a key from the code.
//
// The owner's project is the source of truth. Each person's own tab runs Linux and the preview:
// every change to the doc's files is written to their disk (the normal write path, so the
// preview hot-reloads), and every change on their disk (the editor, an agent's write, a shell
// command) goes into the doc. A joiner's disk holds the session apart from their own projects
// (src/linux.ts openShared): nothing of it is saved or listed as theirs, unless they keep a copy
// when they leave. The owner's tab saves it as it saves any project.
//
// One agent turn runs at a time in the room (src/collab/turns.ts). It runs in the asker's tab on
// their own AI, or in the owner's tab on the owner's AI while the owner shares it. Its writes
// reach everyone through the doc and its steps through the shared chat. Keys and sign-ins never
// leave the tab they belong to: the room only learns the model's name and provider.
import { useSyncExternalStore } from "react";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import * as linux from "@/linux";
import {
  adoptChat, fileChanged, getState as factoryState, linuxReady, onFactory, openSharedProject, prefs, saveVersion, send,
  type ChatItem, type PromptFile, type PromptImage,
} from "@/ui/factory";
import { modelLabel, providerLabel } from "@/ui/settings";
import { chatMode, setChatMode } from "@/ui/planMode";
import { setupOf } from "@/components/factory/chat/setupCheck";
import { codeInHash, deriveKeys, linkOf, newCode, parseCode, shortCode, type RoomKeys } from "./code";
import { MAX_SHARED_CHARS, looksBinary, shared } from "./paths";
import { textEdit } from "./textEdit";
import type { PeerLink, Transport } from "./transport";
import { REMOTE } from "./remote";
import { EMPTY, enqueue, finish, nextFor, reap, start as startTurn, unqueue, type Ask, type Person, type Room, type TurnState } from "./turns";

// The wire (Trystero) loads when someone shares or joins, not with the app.
let connect: typeof import("./transport").connect;
const loadTransport = async () => { connect ??= (await import("./transport")).connect; };

// --- who you are ------------------------------------------------------------------------------
/** Soft pastels, one per person, around the hue circle so neighbours in the list look different.
 *  Dark text (text-black/80) reads on every one of them. */
export const COLORS = ["#fca5a5", "#fdba74", "#fcd34d", "#bef264", "#86efac", "#5eead4", "#7dd3fc", "#a5b4fc", "#c4b5fd", "#f9a8d4"];
const NAME_KEY = "noveo.collab.name";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
/** The name you gave, or null until you've given one (asked once, the first time you share or join). */
export const savedName = () => read(NAME_KEY);
/** A name's place in COLORS (FNV-1a over its lowercase form): the same name, the same colour. */
function colorIndex(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.trim().toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  return (h >>> 0) % COLORS.length;
}
export const colorFor = (name: string) => COLORS[colorIndex(name)];
const myColor = () => colorFor(savedName() || "Guest");

/** Colours for everyone here: each by name, and when two names land on the same colour, the
 *  one who came later takes the next free one. Every browser sees the same people in the same
 *  order (by client id), so everyone works out the same colours; nobody's own claim is trusted. */
function colorsFor(people: Array<{ id: number; name: string }>): Map<number, string> {
  const taken = new Set<number>(), out = new Map<number, string>();
  for (const p of [...people].sort((a, b) => a.id - b.id)) {
    let i = colorIndex(p.name);
    for (let k = 0; k < COLORS.length && taken.has(i); k++) i = (i + 1) % COLORS.length;
    taken.add(i);
    out.set(p.id, COLORS[i]);
  }
  return out;
}

// --- what the views read ----------------------------------------------------------------------
/** Someone here now, as their presence says. */
export type Peer = Person & {
  self: boolean;
  owner: boolean;
  tab: string | null;
  route: string | null;
  /** The file open in their editor. */
  file: string | null;
  /** Where their pointer is over the preview, as fractions of its viewport. */
  pointer: { x: number; y: number } | null;
  following: number | null;
  typing: boolean;
  /** What their tab's agent is doing, while it runs a turn ("editing app/page.jsx"). */
  doing: string | null;
  link: PeerLink | null;
  /** The model they would run asks on, by name: never a key. */
  ai: { model: string; provider: string } | null;
};

export type OwnerAi = { model: string; provider: string; sharing: boolean };

export type CollabState = {
  phase: "idle" | "starting" | "joining" | "live";
  role: "owner" | "guest" | null;
  code: string | null;
  me: Person | null;
  peers: Peer[];
  owner: { name: string; id: number } | null;
  project: string | null;
  /** While joining: how far it got. */
  join: { found: boolean; link: PeerLink | null; copied: [number, number] | null } | null;
  /** We went through a TURN relay because a direct link didn't come up. */
  relayed: boolean;
  turns: TurnState;
  ownerAi: OwnerAi | null;
  /** A guest's choice: ask on the owner's AI (true) or their own. */
  onOwnerAi: boolean;
  /** Why the session ended for a guest (the owner stopped or left): they choose to keep a copy or not. */
  ended: "stopped" | "left" | null;
  error: string | null;
  following: number | null;
};

let state: CollabState = {
  phase: "idle", role: null, code: null, me: null, peers: [], owner: null, project: null, join: null, relayed: false,
  turns: EMPTY, ownerAi: null, onOwnerAi: true, ended: null, error: null, following: null,
};
const listeners = new Set<() => void>();
function set(patch: Partial<CollabState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const getCollab = () => state;
export const onCollab = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });
export function useCollab<T>(pick: (s: CollabState) => T): T {
  return useSyncExternalStore(onCollab, () => pick(state), () => pick(state));
}
/** Whether this tab is in a live session. */
export const live = () => state.phase === "live";
export const inviteLink = () => (state.code ? linkOf(state.code, location.origin) : "");
export { shortCode, parseCode as parseCodeInput };

// --- the session --------------------------------------------------------------------------------
type Session = {
  doc: Y.Doc;
  awareness: Awareness;
  keys: RoomKeys;
  transport: Transport;
  files: Y.Map<Y.Text>;
  chat: Y.Array<ChatItem>;
  turnMap: Y.Map<TurnState>;
  meta: Y.Map<unknown>;
  stop: (() => void)[];
  turnServers: RTCIceServer[] | null;
};
let s: Session | null = null;

/** The doc's Y.Text for a project file while live (the editor binds to it), or null. */
export const sharedText = (path: string) => (s && shared(path) ? s.files.get(path) ?? null : null);
export const sharedAwareness = () => s?.awareness ?? null;
/** The session's doc while one is open (comments keep their own map in it: src/comments/ydoc.ts). */
export const sharedDoc = () => s?.doc ?? null;

const LOCAL = "local", DISK = "disk";

/** announce: show yourself to the others now. Off for an invite that is still asking your name:
 *  the project arrives, but nobody sees you until announce() (InviteWelcome.tsx). */
function newSession(keys: RoomKeys, show = true): Session {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  // Our own presence is renewed every 15 s; someone silent for 30 s is gone. A dropped peer also
  // goes when its connection closes (transport.ts), which is sooner. It carries the name given
  // here, so the others see it from the first moment, not "Guest".
  awareness.setLocalState(show ? { user: { name: savedName() || "Guest", color: myColor() } } : null);
  const session: Session = {
    doc, awareness, keys,
    transport: null as unknown as Transport,
    files: doc.getMap<Y.Text>("files"),
    chat: doc.getArray<ChatItem>("chat"),
    turnMap: doc.getMap<TurnState>("turns"),
    meta: doc.getMap("meta"),
    stop: [],
    turnServers: null,
  };
  return session;
}

function person(): Person {
  return { id: s!.doc.clientID, name: savedName() || "Guest", color: myColor() };
}

/** Sets the name you're shown by (kept in this browser). */
export function setName(name: string) {
  const n = name.trim().slice(0, 40);
  if (!n) return;
  write(NAME_KEY, n);
  if (s) {
    const me = person();
    s.awareness.setLocalStateField("user", { name: me.name, color: me.color });
    set({ me });
  }
}

/** Starts sharing the open project. */
export async function startSharing(): Promise<void> {
  if (state.phase !== "idle") return;
  const f = factoryState();
  if (!f.linuxReady) { set({ error: "Linux is still starting. Try again in a moment." }); return; }
  set({ phase: "starting", error: null, ended: null });
  try {
    const code = newCode();
    const [keys] = await Promise.all([deriveKeys(code), loadTransport()]);
    s = newSession(keys);
    const me = person();
    const name = f.projects.find((p) => p.id === f.projectId)?.name ?? "Project";
    // The owner's AI is on offer from the start when they have one set up.
    sharingAi = setupDone();
    // The project's files and chat go into the doc before anyone can join.
    const paths = (await linux.listFiles()).filter(shared);
    const texts = await Promise.all(paths.map(async (p) => [p, await linux.readFile(p)] as const));
    s.doc.transact(() => {
      for (const [p, text] of texts) {
        if (text === null || text.length > MAX_SHARED_CHARS || looksBinary(text)) continue;
        const t = new Y.Text();
        t.insert(0, text);
        s!.files.set(p, t);
        synced.set(p, text);
      }
      s!.chat.insert(0, f.chat.map(plain));
      s!.turnMap.set("state", EMPTY);
      s!.meta.set("owner", me.id);
      s!.meta.set("ownerName", me.name);
      s!.meta.set("project", name);
      s!.meta.set("files", s!.files.size);
      s!.meta.set("ai", ownerAiNow(sharingAi));
    }, LOCAL);
    chatBase = f.chat;
    set({ code, role: "owner", me, owner: { name: me.name, id: me.id }, project: name, ownerAi: ownerAiNow(sharingAi) });
    wire();
    set({ phase: "live" });
  } catch (e) {
    console.error("[collab] could not start", e);
    await teardown();
    set({ phase: "idle", error: "Couldn't start sharing. Try again." });
  }
}

/** Joins a session by its code (or a link with it). */
/** Joins by code. quiet: connect and bring the project in without showing you yet, while an
 *  invite asks your name (announce() shows you). Linux need not be up: the project waits for it. */
export async function join(input: string, opts: { quiet?: boolean } = {}): Promise<void> {
  const code = parseCode(input);
  if (!code) { set({ error: "That code doesn't look right. It's three words and three digits." }); return; }
  if (state.phase !== "idle") return;
  cancelled = false;
  set({ phase: "joining", code, role: "guest", error: null, ended: null, join: { found: false, link: null, copied: null } });
  try {
    const [keys] = await Promise.all([deriveKeys(code), loadTransport()]);
    s = newSession(keys, !opts.quiet);
    set({ me: person() });
    wire();
    // The owner's doc arrives in one piece (their answer to our sync step 1): its meta says how
    // many files to expect, and they come in the same update.
    await new Promise<void>((resolve, reject) => {
      const session = s!;
      const done = () => { clearTimeout(t); session.meta.unobserve(check); session.files.unobserve(check); };
      const check = () => {
        const owner = session.meta.get("owner") as number | undefined;
        if (owner === undefined) return;
        const total = (session.meta.get("files") as number) ?? 0;
        if (session.files.size < total) return;
        done();
        resolve();
      };
      const t = setTimeout(() => { done(); reject(new Error("not-found")); }, 45_000);
      session.meta.observe(check);
      session.files.observe(check);
      session.stop.push(() => { done(); reject(new Error("cancelled")); });
      check();
    });
    const owner = s.meta.get("owner") as number;
    const ownerName = (s.meta.get("ownerName") as string) || "Someone";
    const project = (s.meta.get("project") as string) || "Project";
    set({ owner: { id: owner, name: ownerName }, project, join: { ...state.join!, found: true } });
    // Their project goes on this disk, apart from ours.
    const files: [string, string][] = [];
    s.files.forEach((t, p) => { if (shared(p)) files.push([p, t.toString()]); });
    for (const [p, text] of files) synced.set(p, text);
    set({ join: { ...state.join!, copied: [0, files.length] } });
    await linuxReady;
    if (cancelled) throw new Error("cancelled");
    await linux.openShared(files, (n, total) => set({ join: { ...state.join!, copied: [n, total] } }));
    if (cancelled) throw new Error("cancelled"); // turned down while copying: put their project back
    await openSharedProject(`shared-${shortCode(code)}`);
    set({ phase: "live", join: null });
    adoptRemoteChat();
    startWatching();
    // What changed while the files were being copied.
    s.files.forEach((_, p) => pendingWrites.add(p));
    for (const p of synced.keys()) pendingWrites.add(p);
    scheduleFlush();
  } catch (e) {
    const notFound = (e as Error).message === "not-found";
    const stopped = cancelled || (e as Error).message === "cancelled";
    if (!notFound && !stopped) console.error("[collab] could not join", e);
    const reopen = state.join?.copied != null;
    await teardown();
    if (reopen) await linux.closeShared(null).then((id) => openSharedProject(id)).catch(() => {});
    set({ phase: "idle", role: null, code: null, join: null, error: stopped ? null : notFound ? "No one is sharing with that code right now." : "Couldn't join. Try again." });
  }
}

let cancelled = false;
/** Stops a join that hasn't finished (an invite turned down); a finished one leaves without a copy. */
export async function cancelJoin(): Promise<void> {
  if (state.phase === "live" && state.role === "guest") return leave(false);
  if (state.phase !== "joining") return;
  cancelled = true;
  await teardown();
}

/** Shows you to the others: after a quiet join, once you've a name and have agreed to the terms. */
export function announce() {
  if (!s || s.awareness.getLocalState() !== null) return;
  s.awareness.setLocalState({ user: { name: savedName() || "Guest", color: myColor() } });
}

/** The owner ends the session for everyone; the others keep nothing unless they choose to. */
export async function stopSharing() {
  if (!s || state.role !== "owner") return;
  s.meta.set("ended", true);
  await new Promise((r) => setTimeout(r, 400)); // let it reach the others
  await teardown();
  reset();
}

/** A guest leaves: the session's project closes here, or stays as a copy of their own. */
export async function leave(keepCopy: boolean) {
  if (state.role !== "guest") return;
  const name = state.project ? `${state.project} copy` : "Shared copy";
  await teardown();
  try {
    const id = await linux.closeShared(keepCopy ? name : null);
    await openSharedProject(id);
  } catch (e) {
    console.error("[collab] leaving", e);
  }
  reset();
}

function reset() {
  synced.clear();
  chatBase = null;
  set({ phase: "idle", role: null, code: null, me: null, peers: [], owner: null, project: null, join: null, relayed: false, turns: EMPTY, ownerAi: null, ended: null, following: null });
}

async function teardown() {
  const session = s;
  s = null;
  if (!session) return;
  for (const f of session.stop.splice(0)) { try { f(); } catch {} }
  await session.transport?.leave().catch(() => {});
  session.awareness.destroy();
  session.doc.destroy();
}

// --- wiring: transport, presence, files, chat, turns ----------------------------------------------
function wire() {
  const session = s!;
  session.transport = connect(session.doc, session.awareness, session.keys);
  watchTransport(session);
  session.awareness.on("change", peersChanged);
  session.stop.push(() => session.awareness.off("change", peersChanged));
  session.files.observeDeep(filesChanged);
  session.stop.push(() => session.files.unobserveDeep(filesChanged));
  session.chat.observe(chatChanged);
  session.stop.push(() => session.chat.unobserve(chatChanged));
  session.turnMap.observe(turnsChanged);
  session.stop.push(() => session.turnMap.unobserve(turnsChanged));
  session.meta.observe(metaChanged);
  session.stop.push(() => session.meta.unobserve(metaChanged));
  session.stop.push(onFactory(factoryChanged));
  const tick = setInterval(presenceTick, 1000);
  session.stop.push(() => clearInterval(tick));
  if (state.role === "owner") startWatching();
  presenceTick();
}

// TURN: when a direct link doesn't come up, ask our Worker for short-lived Cloudflare TURN
// credentials and join again with them. ICE still prefers a direct route when one works.
function watchTransport(session: Session) {
  let tried = false;
  const useTurn = async () => {
    if (tried || s !== session) return;
    tried = true;
    const servers = await fetch("/turn", { method: "POST" }).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.iceServers as RTCIceServer[]) ?? null).catch(() => null);
    if (!servers?.length || s !== session) return;
    session.turnServers = servers;
    await session.transport.leave(true);
    if (s !== session) return;
    session.transport = connect(session.doc, session.awareness, session.keys, servers);
    set({ relayed: true });
    session.transport.onPeers(() => void refreshLinks());
  };
  session.transport.onPeers(() => void refreshLinks());
  session.transport.onStuck(() => void useTurn());
  // A guest who has found no one in 6 s, or anyone whose peer is stuck connecting, tries TURN.
  const t = setTimeout(() => {
    if (s !== session) return;
    void session.transport.links().then((links) => {
      const values = Object.values(links);
      if (state.role === "guest" ? !values.some((l) => l !== "connecting") : values.includes("connecting")) void useTurn();
    });
  }, 6000);
  const again = setInterval(() => {
    if (s !== session || tried) return;
    void session.transport.links().then((links) => { if (Object.values(links).includes("connecting")) void useTurn(); });
  }, 8000);
  session.stop.push(() => { clearTimeout(t); clearInterval(again); });
}

let links: Record<number, PeerLink> = {};
async function refreshLinks() {
  const session = s;
  if (!session) return;
  const byPeer = await session.transport.links();
  const next: Record<number, PeerLink> = {};
  for (const [peer, link] of Object.entries(byPeer)) for (const id of session.transport.clientsOf(peer)) next[id] = link;
  links = next;
  if (state.phase === "joining" && state.join) {
    const link = Object.values(next).find((l) => l !== "connecting") ?? null;
    if (link !== state.join.link) set({ join: { ...state.join, link } });
  }
  peersChanged();
}

// --- presence --------------------------------------------------------------------------------------
type Presence = {
  user?: { name: string; color: string };
  tab?: string; route?: string; file?: string | null;
  pointer?: { x: number; y: number } | null;
  following?: number | null; typing?: boolean; doing?: string | null;
  ai?: { model: string; provider: string } | null;
};

/** Where you are, every second (and at once when something changes); how each peer is reached, every few. */
let ticks = 0;
function presenceTick() {
  if (!s) return;
  if (++ticks % 4 === 0) void refreshLinks();
  const f = factoryState();
  const local = (s.awareness.getLocalState() ?? {}) as Presence;
  const next: Presence = {
    tab: prefs.get("tab", "preview"),
    route: f.route,
    doing: f.busy && state.turns.running?.runner.id === s.doc.clientID ? f.activity || "thinking" : null,
    ai: setupDone() ? { model: modelLabel(f.settings.model), provider: providerLabel(f.settings) } : null,
    following: state.following,
  };
  for (const [k, v] of Object.entries(next)) {
    if (JSON.stringify(local[k as keyof Presence] ?? null) !== JSON.stringify(v ?? null)) s.awareness.setLocalStateField(k, v);
  }
  if (state.following !== null) follow();
  if (state.role === "owner") {
    const ai = ownerAiNow(sharingAi);
    if (JSON.stringify(ai) !== JSON.stringify(s.meta.get("ai"))) s.meta.set("ai", ai);
  }
}

/** Sets one field of your presence (the pointer, the open file, typing). */
export function present(field: "pointer" | "file" | "typing", value: unknown) {
  if (!s) return;
  const cur = (s.awareness.getLocalState() as Presence | null)?.[field] ?? null;
  if (JSON.stringify(cur) !== JSON.stringify(value ?? null)) s.awareness.setLocalStateField(field, value ?? null);
}

let lastPresent = new Set<number>();
let goneSince = 0;
function peersChanged() {
  const session = s;
  if (!session) return;
  const owner = (session.meta.get("owner") as number | undefined) ?? null;
  const peers: Peer[] = [];
  const states = [...session.awareness.getStates()].filter(([, st]) => (st as Presence).user) as Array<[number, Presence]>;
  // Names come from other browsers, kept to plain text; colours are worked out here (colorsFor).
  const nameOf = (st: Presence) => String(st.user!.name ?? "Guest").slice(0, 40) || "Guest";
  const colors = colorsFor(states.map(([id, st]) => ({ id, name: nameOf(st) })));
  states.forEach(([id, st]) => {
    peers.push({
      id, name: nameOf(st), color: colors.get(id)!, self: id === session.doc.clientID, owner: id === owner,
      tab: st.tab ?? null, route: st.route ?? null, file: st.file ?? null, pointer: st.pointer ?? null, following: st.following ?? null,
      typing: !!st.typing, doing: st.doing ?? null, link: id === session.doc.clientID ? null : links[id] ?? "connecting", ai: st.ai ?? null,
    });
  });
  // You first, then the owner, then the order people came in.
  peers.sort((a, b) => Number(b.self) - Number(a.self) || Number(b.owner) - Number(a.owner) || a.id - b.id);
  set({ peers });
  const present = new Set(peers.map((p) => p.id));
  const left = [...lastPresent].some((id) => !present.has(id));
  const came = [...present].some((id) => !lastPresent.has(id));
  lastPresent = present;
  // Someone who dropped off has about 10 s to come back (a rejoin through TURN) before their turn is let go.
  if (left) setTimeout(settleTurns, 8000);
  if (left || came) pump();
  // A guest whose owner is gone for 10 s: the session is over (the owner's tab is its source).
  if (state.role === "guest" && state.phase === "live" && owner !== null) {
    if (present.has(owner)) goneSince = 0;
    else if (!goneSince) {
      goneSince = Date.now();
      setTimeout(() => { if (s === session && goneSince && Date.now() - goneSince >= 9500 && !state.ended) set({ ended: "left" }); }, 10_000);
    }
  }
}

// --- files -----------------------------------------------------------------------------------------
/** What the disk and the doc last agreed each file holds: a difference is someone's change. */
const synced = new Map<string, string>();
let pendingWrites = new Set<string>();
let writeTimer: number | undefined;
let writing: Promise<void> = Promise.resolve();

function filesChanged(events: Y.YEvent<Y.AbstractType<unknown>>[], tx: Y.Transaction) {
  if (tx.origin === DISK) return;
  for (const ev of events) {
    if (ev.target === s?.files) for (const key of (ev as Y.YEvent<Y.AbstractType<unknown>> & { keysChanged: Set<string> }).keysChanged) pendingWrites.add(key);
    else { const path = (ev.path[0] as string) ?? null; if (path) pendingWrites.add(path); }
  }
  // Someone else's change lands at once; your own typing is saved once you pause.
  scheduleFlush(tx.origin === REMOTE ? 60 : 400);
}
function scheduleFlush(ms = 60) {
  clearTimeout(writeTimer);
  writeTimer = window.setTimeout(() => { writing = writing.then(flushWrites, flushWrites); }, ms);
}

/** Bumps with every write from the doc, so a disk scan that overlapped one doesn't read it as a delete. */
let writesGen = 0;
/** Puts the doc's newest text on this disk, through the normal write path (the preview hot-reloads). */
async function flushWrites() {
  // A joiner's disk takes the files once they've been copied (join() then flushes what came meanwhile).
  if (!s || state.phase !== "live") return;
  const paths = [...pendingWrites];
  pendingWrites = new Set();
  writesGen++;
  let wrote = false;
  for (const p of paths) {
    if (!shared(p)) continue;
    const t = s?.files.get(p);
    try {
      if (!t) {
        if (!synced.has(p)) continue;
        synced.delete(p);
        await linux.guestExec("rm", ["-f", "--", p], { timeoutMs: 10_000 });
      } else {
        const text = t.toString();
        if (synced.get(p) === text) continue;
        synced.set(p, text);
        await linux.writeFile(p, text);
      }
      wrote = true;
    } catch (e) {
      console.warn("[collab] could not write", p, e);
    }
  }
  writesGen++;
  if (wrote) fileChanged();
}

// Changes on this disk (the editor's save, an agent's write_file, a shell command), every 1.5 s:
// one `find` lists the shared files and those newer than the last look.
const MARK = "/tmp/.collab-mark";
/** Files too big or binary to share: not read again on every look. */
const ignored = new Set<string>();
const PRUNE = `\\( -path ./node_modules -o -path ./.next -o -path ./.git \\) -prune -o -type f`;
let watching: ReturnType<typeof setInterval> | undefined;
let scanning = false;
function startWatching() {
  clearInterval(watching);
  void linux.guestExec("touch", [MARK], { timeoutMs: 10_000 }).catch(() => {});
  watching = setInterval(() => void scan(), 1500);
  s?.stop.push(() => clearInterval(watching));
}

async function scan() {
  if (!s || scanning || state.phase !== "live") return;
  scanning = true;
  try {
    await writing;
    const gen = writesGen;
    const r = await linux.guestExec("sh", ["-c", `touch ${MARK}.next && echo @all && find . ${PRUNE} -print && echo @new && find . ${PRUNE} -newer ${MARK} -print; mv -f ${MARK}.next ${MARK}`], { timeoutMs: 20_000 });
    if (r.exitCode !== 0) return;
    const [, all = "", fresh = ""] = new TextDecoder().decode(r.stdout).split(/^@(?:all|new)$/m);
    const list = (t: string) => t.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter((p) => p && shared(p));
    const onDisk = new Set(list(all));
    const changed = list(fresh);
    const session = s;
    if (!session) return;
    const reads = await Promise.all(changed.map(async (p) => [p, await linux.readFile(p)] as const));
    for (const p of onDisk) if (!session.files.has(p) && !changed.includes(p) && !synced.has(p) && !ignored.has(p)) reads.push([p, await linux.readFile(p)]);
    session.doc.transact(() => {
      for (const [p, text] of reads) {
        if (text === null || synced.get(p) === text) continue;
        if (text.length > MAX_SHARED_CHARS || looksBinary(text)) { ignored.add(p); continue; }
        ignored.delete(p);
        synced.set(p, text);
        const t = session.files.get(p);
        if (!t) { const n = new Y.Text(); n.insert(0, text); session.files.set(p, n); continue; }
        const e = textEdit(t.toString(), text);
        if (!e) continue;
        if (e.remove) t.delete(e.at, e.remove);
        if (e.insert) t.insert(e.at, e.insert);
      }
      // Deleted here: deleted for everyone (unless a write from the doc overlapped the look).
      if (gen === writesGen) for (const p of [...synced.keys()]) if (!onDisk.has(p) && session.files.has(p)) { synced.delete(p); session.files.delete(p); }
      if (state.role === "owner" && session.meta.get("files") !== session.files.size) session.meta.set("files", session.files.size);
    }, DISK);
  } catch (e) {
    console.warn("[collab] scan", e);
  } finally {
    scanning = false;
  }
}

// --- chat --------------------------------------------------------------------------------------------
/** The transcript as it was when it last matched the doc's: what a local change is measured against. */
let chatBase: ChatItem[] | null = null;
let chatTimer: number | undefined;
/** A chat item as plain JSON (no undefined fields, which Yjs can't hold). */
const plain = (c: ChatItem): ChatItem => JSON.parse(JSON.stringify(c));

function chatChanged(_e: Y.YArrayEvent<ChatItem>, tx: Y.Transaction) {
  // Mid-turn this tab's transcript is the newest; what it pushes next includes it.
  if (tx.origin === LOCAL || state.phase !== "live" || factoryState().busy) return;
  adoptRemoteChat();
}
/** The doc's transcript becomes this tab's. The owner's tab keeps it with the project; a joiner's doesn't. */
function adoptRemoteChat() {
  if (!s) return;
  const items = s.chat.toArray();
  chatBase = items;
  adoptChat(items, state.role === "owner");
}

/** This tab's chat changed (its turn's steps): the doc follows, from the first item that differs. */
function pushChat() {
  const session = s;
  if (!session || !chatBase) return;
  const cur = factoryState().chat;
  if (cur === chatBase) return;
  let i = 0;
  while (i < cur.length && i < chatBase.length && cur[i] === chatBase[i]) i++;
  if (i === cur.length && i === chatBase.length) return;
  session.doc.transact(() => {
    const n = session.chat.length;
    if (n > i) session.chat.delete(i, n - i);
    if (cur.length > i) session.chat.insert(i, cur.slice(i).map(plain));
  }, LOCAL);
  chatBase = cur;
}

let lastChat: ChatItem[] | null = null;
let lastBusy = false;
function factoryChanged() {
  const f = factoryState();
  if (f.chat !== lastChat) {
    lastChat = f.chat;
    if (chatBase && f.chat !== chatBase && state.phase === "live") {
      clearTimeout(chatTimer);
      chatTimer = window.setTimeout(pushChat, 120);
    }
  }
  if (f.busy !== lastBusy) { lastBusy = f.busy; presenceTick(); if (!f.busy) pump(); }
}

// --- turns -----------------------------------------------------------------------------------------
let sharingAi = false;
/** Whether this tab's model is set up (a key or a sign-in). */
const setupDone = () => !setupOf(factoryState().settings);

function ownerAiNow(sharing: boolean): OwnerAi | null {
  const st = factoryState().settings;
  if (!setupDone()) return null;
  return { model: modelLabel(st.model), provider: providerLabel(st), sharing };
}

/** The owner offers their AI to everyone in the room (on by default when they have one). */
export function shareAi(on: boolean) {
  sharingAi = on;
  if (s && state.role === "owner") s.meta.set("ai", ownerAiNow(on));
}
export const sharesAi = () => sharingAi;

/** A guest asks on the owner's AI, or their own. */
export function chooseOwnerAi(on: boolean) { set({ onOwnerAi: on }); }

/** Whether this tab's asks run on the owner's AI now (the model can't be changed here then). */
export const onOwnersAi = (st: CollabState = state) => st.phase === "live" && st.role === "guest" && !!st.ownerAi?.sharing && (st.onOwnerAi || !setupDone());

function roomNow(): Room {
  const owner = (s?.meta.get("owner") as number | undefined) ?? -1;
  const ai = s?.meta.get("ai") as OwnerAi | null | undefined;
  return { owner, sharing: !!ai?.sharing, present: new Set(state.peers.map((p) => p.id)) };
}
const turnsNow = (): TurnState => (s?.turnMap.get("state")) ?? EMPTY;
function updateTurns(fn: (t: TurnState) => TurnState | null): TurnState | null {
  if (!s) return null;
  let out: TurnState | null = null;
  s.doc.transact(() => {
    const next = fn(turnsNow());
    if (next) { s!.turnMap.set("state", next); out = next; }
  }, LOCAL);
  return out;
}

function metaChanged() {
  if (!s) return;
  const ai = (s.meta.get("ai") as OwnerAi | null | undefined) ?? null;
  if (JSON.stringify(ai) !== JSON.stringify(state.ownerAi)) set({ ownerAi: ai });
  const project = s.meta.get("project") as string | undefined;
  if (project && project !== state.project) set({ project });
  if (state.role === "guest" && s.meta.get("ended") && !state.ended) set({ ended: "stopped" });
  pump();
}

let lastRunning: string | null = null;
function turnsChanged() {
  const t = turnsNow();
  set({ turns: t });
  // A turn someone else ran ended: the owner's project keeps it as a checkpoint.
  const was = lastRunning;
  lastRunning = t.running?.ask.id ?? null;
  if (was && !t.running && state.role === "owner" && ranHere !== was) void checkpointAfter(was);
  pump();
}

async function checkpointAfter(askId: string) {
  const label = lastAsks.get(askId) ?? "Shared turn";
  await new Promise((r) => setTimeout(r, 1800)); // its last writes land and are scanned
  await writing;
  await scan();
  await saveVersion(label).catch(() => {});
}
const lastAsks = new Map<string, string>();

/**
 * Asks the agent, through the room's queue. Returns why it can't, or null. It runs now if
 * nothing else does, and in the tab whose AI it uses.
 */
export function ask(text: string, images: PromptImage[] = [], files: PromptFile[] = []): string | null {
  if (!s || state.phase !== "live") return "Not in a session.";
  const me = state.me!;
  // A joiner asks on the owner's AI when they chose it or have none of their own; it waits while
  // the owner's AI isn't on offer.
  const onOwner = state.role === "guest" && (state.onOwnerAi || !setupDone());
  if (!onOwner && !setupDone()) return "Add a model in Settings first.";
  const a: Ask = {
    id: `${me.id}-${Date.now().toString(36)}`,
    by: me,
    text: text.trim(),
    ...(images.length ? { images } : {}),
    ...(files.length ? { files } : {}),
    ...(chatMode() === "build" ? {} : { [chatMode()]: true }),
    ai: onOwner ? "shared" : "own",
    at: Date.now(),
  };
  if (!a.text && !images.length && !files.length) return null;
  updateTurns((t) => enqueue(t, a));
  return null;
}

/** Takes your queued ask back. */
export function unask(id: string) { updateTurns((t) => unqueue(t, id)); }

let ranHere: string | null = null;
/** Starts the next ask if it's this tab's to run. */
function pump() {
  if (!s || state.phase !== "live" || factoryState().busy) return;
  const room = roomNow();
  const me = state.me!;
  const next = nextFor(turnsNow(), me.id, room);
  if (!next) return;
  const started = updateTurns((t) => startTurn(t, next.id, me, room, Date.now()));
  if (!started) return;
  void run(next);
}

async function run(a: Ask) {
  ranHere = a.id;
  lastAsks.set(a.id, a.text);
  const ownerName = state.owner?.name ?? "";
  const from = {
    by: { name: a.by.name, color: a.by.color },
    ...(a.ai === "shared" && a.by.id !== state.me?.id ? { ai: ownerName } : {}),
  };
  // Someone else's ask runs in the mode they asked it in.
  const modeBefore = chatMode();
  if (a.by.id !== state.me?.id) setChatMode(a.plan ? "plan" : a.ask ? "ask" : "build");
  try {
    const why = await send(a.text, a.images ?? [], a.files ?? [], from);
    if (why) pushNote(`${a.by.id === state.me?.id ? "Your" : `${a.by.name}'s`} ask didn't run: ${why}`);
  } catch (e) {
    console.warn("[collab] turn", e);
  } finally {
    setChatMode(modeBefore);
    pushChat();
    updateTurns((t) => finish(t, a.id));
    ranHere = null;
  }
}

/** A line in the shared chat, from this tab. */
function pushNote(text: string) {
  if (!s) return;
  s.chat.push([{ kind: "meta", id: Date.now(), text, tone: "muted" }]);
}

/** After someone left: their turn is released and marked stopped, their own asks go. One tab does it. */
function settleTurns() {
  if (!s) return;
  const room = roomNow();
  const present = [...room.present].sort((a, b) => a - b);
  // The owner tidies up; without the owner, the lowest id here does.
  const tidier = room.present.has(room.owner) ? room.owner : present[0];
  if (tidier !== s.doc.clientID) return;
  const r = reap(turnsNow(), room);
  if (r.state === turnsNow()) return;
  updateTurns(() => r.state);
  if (r.stopped) pushNote(`Stopped: ${r.stopped.runner.name} left.`);
}

// --- follow ------------------------------------------------------------------------------------------
/** Mirrors someone's tab and route (null stops). */
export function followPeer(id: number | null) {
  set({ following: id });
  presenceTick();
}
let followedAt = "";
function follow() {
  const p = state.peers.find((x) => x.id === state.following);
  if (!p) { set({ following: null }); return; }
  const at = `${p.tab}|${p.route}`;
  if (at === followedAt) return;
  followedAt = at;
  if (p.tab && p.tab !== prefs.get("tab", "preview")) window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: p.tab } }));
  if (p.route && p.route !== factoryState().route) void import("@/ui/factory").then((m) => m.show(p.route!, true));
}

// --- a link opens the join ----------------------------------------------------------------------------
/** The code in this page's #join= fragment, once (it is cleared from the address bar). */
export function takeJoinLink(): string | null {
  const code = codeInHash(location.hash);
  if (code) history.replaceState(null, "", location.pathname + location.search);
  return code;
}
