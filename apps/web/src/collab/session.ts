// A shared session: the owner's project, live in several browsers at once. This is the light
// half, what the views read at startup: the session's state, and the actions that load the live
// half (src/collab/room.ts, with yjs and the wire) the first time someone shares or joins. Once a
// session is live, room.ts is loaded, so what needs it can answer synchronously.
import { useSyncExternalStore } from "react";
import type * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import { getState as factoryState, type PromptFile, type PromptImage } from "@/ui/factory";
import { setupOf } from "@/components/factory/chat/setupCheck";
import { saveName, savedName } from "./identity";
import { codeInHash, linkOf, parseCode, parsePairCode, shortCode } from "./code";
import type { PeerLink } from "./transport";
import { EMPTY, type Person, type TurnState } from "./turns";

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
  /** The element they picked in the preview to edit, while they have one. */
  pick: PeerPick | null;
  /** What their tab's agent is doing, while it runs a turn ("editing app/page.jsx"). */
  doing: string | null;
  link: PeerLink | null;
  /** The model they would run asks on, by name: never a key. */
  ai: { model: string; provider: string } | null;
};

/** An element someone picked in the preview: its page, a selector for it (src/comments/anchor.ts), and when. */
export type PeerPick = { route: string; selector: string; label: string; at: number };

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
  /** The name you gave (savedName), so views follow a change to it. */
  name: string | null;
};

let state: CollabState = {
  phase: "idle", role: null, code: null, me: null, peers: [], owner: null, project: null, join: null, relayed: false,
  turns: EMPTY, ownerAi: null, onOwnerAi: true, ended: null, error: null, following: null, name: savedName(),
};
const listeners = new Set<() => void>();
/** Changes what the views read (room.ts, the live half, writes most of it). */
export function setCollab(patch: Partial<CollabState>) {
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
export { shortCode };
/** A session code or a phone pairing code from what someone typed, or null. */
export const parseCodeInput = (input: string) => parseCode(input) ?? parsePairCode(input);

// --- the live half, loaded on first use -------------------------------------------------------------
let room: typeof import("./room") | null = null;
let loading: Promise<typeof import("./room")> | null = null;
const loadRoom = () => (loading ??= import("./room").then((m) => (room = m), (e: unknown) => { loading = null; throw e; }));
/** The live half, or null (with the error shown) when it couldn't load. */
async function roomOr(error: string) {
  try { return await loadRoom(); } catch (e) {
    console.error("[collab] could not load", e);
    setCollab({ error });
    return null;
  }
}

/** The doc's Y.Text for a project file while live (the editor binds to it), or null. */
export const sharedText = (path: string): Y.Text | null => room?.sharedText(path) ?? null;
export const sharedAwareness = (): Awareness | null => room?.sharedAwareness() ?? null;
/** The session's doc while one is open (comments keep their own map in it: src/comments/ydoc.ts). */
export const sharedDoc = (): Y.Doc | null => room?.sharedDoc() ?? null;

/** Sets the name you're shown by (kept in this browser). */
export function setName(name: string) {
  const n = name.trim().slice(0, 40);
  if (!n) return;
  saveName(n);
  setCollab({ name: n });
  room?.renamed();
}

/** Starts sharing the open project. */
export async function startSharing(): Promise<void> {
  if (state.phase !== "idle") return;
  await (await roomOr("Couldn't start sharing. Try again."))?.startSharing();
}

/** Bumps when a join is turned down, so one still loading room.ts doesn't go ahead. */
let joinTicket = 0;
/** Joins by code. quiet: connect and bring the project in without showing you yet, while an
 *  invite asks your name (announce() shows you). Linux need not be up: the project waits for it. */
export async function join(input: string, opts: { quiet?: boolean } = {}): Promise<void> {
  const ticket = ++joinTicket;
  const r = await roomOr("Couldn't join. Try again.");
  if (ticket === joinTicket) await r?.join(input, opts); // else turned down while it loaded
}

/** Stops a join that hasn't finished (an invite turned down); a finished one leaves without a copy. */
export async function cancelJoin(): Promise<void> {
  joinTicket++;
  await room?.cancelJoin();
}

/** Shows you to the others: after a quiet join, once you've a name and have agreed to the terms. */
export function announce() { room?.announce(); }

/** The owner ends the session for everyone; the others keep nothing unless they choose to. */
export async function stopSharing() { await room?.stopSharing(); }

/** A guest leaves: the session's project closes here, or stays as a copy of their own. */
export async function leave(keepCopy: boolean) { await room?.leave(keepCopy); }

/** Sets one field of your presence (the pointer, the open file, typing, your pick). */
export function present(field: "pointer" | "file" | "typing" | "pick", value: unknown) { room?.present(field, value); }

/** The owner offers their AI to everyone in the room (on by default when they have one). */
export function shareAi(on: boolean) { room?.shareAi(on); }
export const sharesAi = () => room?.sharesAi() ?? false;

/** Whether this tab's model is set up (a key or a sign-in). */
export const setupDone = () => !setupOf(factoryState().settings);

/** A guest asks on the owner's AI, or their own. */
export function chooseOwnerAi(on: boolean) { setCollab({ onOwnerAi: on }); }

/** Whether this tab's asks run on the owner's AI now (the model can't be changed here then). */
export const onOwnersAi = (st: CollabState = state) => st.phase === "live" && st.role === "guest" && !!st.ownerAi?.sharing && (st.onOwnerAi || !setupDone());

/**
 * Asks the agent, through the room's queue. Returns why it can't, or null. It runs now if
 * nothing else does, and in the tab whose AI it uses.
 */
export function ask(text: string, images: PromptImage[] = [], files: PromptFile[] = []): string | null {
  return room ? room.ask(text, images, files) : "Not in a session.";
}

/** Takes your queued ask back. */
export function unask(id: string) { room?.unask(id); }

/** Mirrors someone's tab and route (null stops). */
export function followPeer(id: number | null) {
  setCollab({ following: id });
  room?.presenceTick();
}

// --- a link opens the join ----------------------------------------------------------------------------
let linkCode: string | null = null;
/**
 * The code this page was opened with (its /join fragment), or null. The address bar goes to /app,
 * so a reload doesn't join again. The code is kept: that change of address can mount the page
 * afresh, and the invite asks again. It's made after the render that asks, as the router hears of
 * it; with the router's own state, as for a page it knows.
 */
export function takeJoinLink(): string | null {
  const code = codeInHash(location.hash, location.pathname);
  if (!code || code === linkCode) return linkCode;
  linkCode = code;
  queueMicrotask(() => history.replaceState(history.state, "", (location.pathname.startsWith("/join") ? "/app" : location.pathname) + location.search));
  loadRoom().catch(() => {}); // the join that follows needs it: start loading now (join() reports a failure)
  return code;
}
