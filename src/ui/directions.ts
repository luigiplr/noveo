// Directions: other ways to take the project, kept side by side (git branches, src/gitHistory.ts).
// This is where the app decides when the files may change under the person: never during a
// turn, and never while the project is shared. In a shared session every tab writes the doc's
// files to its disk and every disk's changes go back into the doc (src/collab/session.ts), so a
// switch on the owner's disk would sync, but a guest's edit or turn landing mid-switch would
// mix two directions' files, and directions stay in the owner's repository. So switching waits
// until sharing stops, with that as the reason.
import { useSyncExternalStore } from "react";
import type { Direction } from "@/gitHistory";
import { filesSwitched, getState } from "./factory";

let list: Direction[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

/** Reads the directions again (after a turn, a switch, or opening the panel). */
export async function loadDirections(): Promise<Direction[]> {
  const h = await import("./history");
  const next = await h.directions().catch(() => list);
  // The same list keeps its array, so the views don't re-render on every look.
  if (!loaded || JSON.stringify(next) !== JSON.stringify(list)) { list = next; loaded = true; emit(); }
  return list;
}
export const useDirections = () => useSyncExternalStore((l) => (listeners.add(l), () => { listeners.delete(l); }), () => list);
export const currentDirection = () => list.find((d) => d.current) ?? null;

/** Why the files can't change under the person now, or null when they can. */
export async function whyNotSwitch(): Promise<string | null> {
  if (getState().busy) return "Wait for the agent to finish.";
  const { getCollab } = await import("@/collab/session");
  const c = getCollab();
  if (c.phase !== "idle") return c.role === "owner" ? "Stop sharing to switch. Everyone in the session sees the same files." : "Leave the shared session to switch.";
  return null;
}

/** The agent's own switch runs inside its turn: only sharing stops it. */
async function whyNotForAgent(): Promise<string | null> {
  const { getCollab } = await import("@/collab/session");
  return getCollab().phase !== "idle" ? "Not while the project is shared: switching would change everyone's files." : null;
}

type Moved = { direction: Direction; changed: string[] };

async function after(r: { changed: string[] }, note: string) {
  await filesSwitched(r.changed.length, note);
  await loadDirections();
}

const noteFor = (label: string) => `(The user switched the app to the direction "${label}". Read a file again before editing it.)`;

async function guarded<T>(by: "user" | "agent", fn: () => Promise<T>): Promise<T> {
  const why = by === "user" ? await whyNotSwitch() : await whyNotForAgent();
  if (why) throw new Error(why);
  return fn();
}

/** "Try another way from here": a new direction from a version (a commit), switched to. */
export function tryFrom(sha: string, label?: string, by: "user" | "agent" = "user"): Promise<Moved> {
  return guarded(by, async () => {
    const r = await (await import("./history")).startDirection(sha, label);
    await after(r, by === "user" ? noteFor(r.direction.label) : "");
    return r;
  });
}

export function switchTo(name: string, by: "user" | "agent" = "user"): Promise<Moved> {
  return guarded(by, async () => {
    const r = await (await import("./history")).switchDirection(name);
    await after(r, by === "user" && r.changed.length ? noteFor(r.direction.label) : "");
    return r;
  });
}

/** "Keep this one": the direction becomes the main line, and the main line is current. */
export function keep(name: string): Promise<{ changed: string[] }> {
  return guarded("user", async () => {
    const h = await import("./history");
    const label = list.find((d) => d.name === name)?.label ?? name;
    const r = await h.keepDirection(name);
    await after(r, r.changed.length ? `(The user kept the direction "${label}": it is the main line now. Read a file again before editing it.)` : "");
    if (r.commit) void (await import("./checkpoints")).checkpointTurn(getState().projectId ?? "default", r.commit.sha, `Kept ${label}`);
    return r;
  });
}

export async function rename(name: string, label: string) {
  await (await import("./history")).renameDirection(name, label);
  await loadDirections();
}

export async function remove(name: string) {
  await (await import("./history")).removeDirection(name);
  await loadDirections();
}
