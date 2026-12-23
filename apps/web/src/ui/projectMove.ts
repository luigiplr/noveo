// Moving a project from the tab that has it open to this one. A browser won't let a page bring
// another tab to the front (a Service Worker's client.focus() works only from a notification
// click), so a project open elsewhere is moved instead: this tab asks over a BroadcastChannel,
// the other saves it, stops saving it and lets go of its lock (linux.giveProjectAway), and this
// tab opens it once the lock is free. The tab it left shows that it moved (MoveProjectDialog.tsx).
import { useSyncExternalStore } from "react";
import * as linux from "@/linux";
import * as projects from "@/projects";
import { getState, onFactory, openProject, parkPreview } from "./factory";

type Moving = { id: string; name: string; kind?: string };
export type MoveStep = "asked" | "opening" | "done";
export type MoveState = {
  /** Asking to move a project here: the dialog is open; `phase` how far it got. */
  ask: (Moving & { phase: "confirm" | "moving" | "failed"; note?: string; /** While moving: "asked" the other tab, "opening" here, "done". The dialog's picture shows it. */ step?: MoveStep }) | null;
  /** The project this tab had open went to another tab. */
  away: Moving | null;
};

let state: MoveState = { ask: null, away: null };
const subs = new Set<() => void>();
const set = (patch: Partial<MoveState>) => { state = { ...state, ...patch }; for (const s of subs) s(); };
export const useMove = <T,>(pick: (s: MoveState) => T): T => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => pick(state));

const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("v0id-project-move") : null;
type Message = { type: "move-request" | "move-busy"; id: string };
const post = (m: Message) => channel?.postMessage(m);

/** How long the other tab has to save and let go before this one gives up. */
const WAIT_MS = 20_000;

/** Shows the dialog for a project that another tab has open. */
export function askToMove(p: Moving) {
  set({ ask: { id: p.id, name: p.name, kind: p.kind, phase: "confirm" } });
}
export const closeAsk = () => set({ ask: null });

/**
 * Opens project `id`, and resolves once its files and chat are here: the preview then says for
 * itself how far it is, and starting its dev server again can take most of a minute.
 */
function openedHere(id: string): Promise<void> {
  const rev = getState().projectRev;
  return new Promise((resolve, reject) => {
    const off = onFactory(() => { if (getState().projectRev !== rev) { off(); resolve(); } });
    openProject(id).then(resolve, reject).finally(off);
  });
}

/** Asks the tab that has project `id` to let it go, then opens it here. */
export async function moveHere(id: string) {
  const p = state.ask?.id === id ? state.ask : state.away?.id === id ? { ...state.away, phase: "confirm" as const } : null;
  if (!p) return;
  set({ ask: { ...p, phase: "moving", step: "asked", note: undefined } });
  // The dialog's picture is the progress (MoveProjectDialog.tsx): it stays long enough for the flight, even when the move is quicker.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const flight = new Promise((r) => setTimeout(r, still ? 300 : 1400));
  let busy = false;
  const onBusy = (e: MessageEvent<Message>) => { if (e.data?.type === "move-busy" && e.data.id === id) busy = true; };
  channel?.addEventListener("message", onBusy);
  post({ type: "move-request", id });
  // Free within WAIT_MS, or the other tab said it can't now (it then keeps the lock, so this waits it out unless told).
  const free = await Promise.race([
    projects.waitFree(id, WAIT_MS),
    new Promise<false>((r) => { const t = setInterval(() => { if (busy) { clearInterval(t); r(false); } }, 150); setTimeout(() => clearInterval(t), WAIT_MS); }),
  ]);
  channel?.removeEventListener("message", onBusy);
  if (!free) {
    set({ ask: { ...p, phase: "failed", note: busy ? "The agent is working on it in the other tab. Try again when it's done." : "The other tab didn't let go of it. Close that tab, then try again." } });
    return;
  }
  set({ ask: { ...p, phase: "moving", step: "opening", note: undefined } });
  try {
    await Promise.all([openedHere(id), flight]);
    // The logo lands in this tab, then the dialog goes.
    set({ ask: { ...p, phase: "moving", step: "done", note: undefined } });
    await new Promise((r) => setTimeout(r, still ? 0 : 650));
    set({ ask: null, away: null });
  } catch (e) {
    console.error("[move] open", e);
    set({ ask: { ...p, phase: "failed", note: "It couldn't open here. Try again." } });
  }
}

// The other side: this tab has the project another one asked for.
channel?.addEventListener("message", (e: MessageEvent<Message>) => {
  if (e.data?.type !== "move-request" || e.data.id !== linux.openProjectId()) return;
  const id = e.data.id;
  const s = getState();
  // A turn writing files right now would be cut off: say so, and keep the project.
  if (s.busy || s.fxTurn) { post({ type: "move-busy", id }); return; }
  void (async () => {
    const meta = (await projects.readList()).find((p) => p.id === id);
    if ((await linux.giveProjectAway()) !== id) return;
    parkPreview();
    set({ away: { id, name: meta?.name ?? "This project", kind: meta?.kind } });
  })().catch((err) => console.error("[move] give away", err));
});

/** Another project opened in this tab (from All projects): the "moved" state ends. */
export const clearAway = () => { if (state.away) set({ away: null }); };
