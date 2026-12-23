// The factory's store: its state and types, the listeners the views subscribe with
// (useFactory), small UI prefs, and the ids items in the Chat get. Every other module of the
// factory reads and changes its state through here.
import { useSyncExternalStore } from "react";
import type * as linux from "@/linux";
import type { Cost } from "../prices";
import type { PlanCardState } from "@/plan";
import type { ProjectKind } from "@/kinds";
import { loadSettings, type ModelSettings } from "../settings";

/** Small UI choices that survive a reload (localStorage). */
export const prefs = {
  get<T>(k: string, fallback: T): T {
    try { const v = localStorage.getItem(`factory.ui.${k}`); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem(`factory.ui.${k}`, JSON.stringify(v)); } catch {}
  },
};

export type Lane = "turbo" | "instant";
export type StepState = "pending" | "active" | "done" | "error";
export type BootStep = { id: "sw" | "kernel" | "build" | "turbo"; label: string; detail: string; state: StepState; ms?: number };
/** An image the user attached to a prompt: base64 bytes and a data URL to show. */
export type PromptImage = { data: string; mimeType: string; url: string; name?: string };
/** A text or code file the user attached (or a long paste): it goes to the model as text. */
export type PromptFile = { name: string; text: string };
export type ChatItem =
  | {
      kind: "user"; id: number; text: string; images?: PromptImage[]; files?: PromptFile[];
      /** In a shared session (src/collab): who asked, and whose AI ran it when it wasn't theirs. */
      by?: { name: string; color: string }; ai?: string;
    }
  | { kind: "agent"; id: number; text: string; /** A plan turn's reply that holds a plan: shown as the plan card. */ plan?: boolean; /** The card's edits and whether it was built. */ card?: PlanCardState }
  /** The model's reasoning before a reply or a step, timed from its first word to its last. */
  | { kind: "thought"; id: number; text: string; startedAt: number; endedAt?: number }
  | {
      kind: "tool"; id: number; callId: string; name: string; arg: string; state: "run" | "done" | "error"; detail?: string;
      /** The tool's input as the model sent it. */
      input?: Record<string, unknown>;
      /** A browser screenshot's thumbnail (a JPEG data URL). */
      image?: string;
      /** A sub-agent's steps (spawn_agent), as they happen. */
      steps?: { id: string; name: string; arg: string; state: "run" | "done" | "error" }[];
    }
  | { kind: "meta"; id: number; text: string; tone?: "error" | "muted"; cost?: Cost; /** Token counts for the completed run (the speed benchmark reads these). */ usage?: import("libfx/browser").FxUsage; /** The turn's commit, when it changed files (Restore to here). */ checkpoint?: string };

export type State = {
  phase: "booting" | "ready" | "error";
  error: string | null;
  steps: BootStep[];
  bootMs: number | null;
  linuxReady: boolean;
  turboReady: boolean;
  /** next dev's health once started (linux.ts watches it): "restarting" while it is brought back, "down" when it gave up. */
  previewHealth: linux.PreviewHealth;
  /** While next dev is being brought back (or waits to try again): what is being done, in a few words. */
  previewNote: string | null;
  /** The open project's files differ from the baked starter's (refreshed after boot and after writes). */
  projectTouched: boolean;
  /** projectTouched has been read from the guest at least once (until then it is a guess). */
  touchedKnown: boolean;
  /** Why Linux could not start, when it is one the user can act on: "disk-broken" (repairDisk/saveProjects/resetLinux) or "disk-in-use" (another tab has it). */
  bootProblem: "disk-broken" | "disk-in-use" | "disk-moved" | "sw-timeout" | null;
  /** What the boot is waiting on right now, while it waits (before any bootProblem): "service-worker" or "disk-lock" (another tab has Linux; at most 5 s, then bootProblem "disk-in-use"). */
  bootWaiting: "service-worker" | "disk-lock" | null;
  turboStartedAt: number | null;
  turboMs: number | null;
  lane: Lane;
  /** Oldest first. `sha` and `time` are set for versions kept in git (not the older saved ones). */
  versions: { n: number; label: string; sha?: string; time?: number }[];
  viewing: number | null;
  /** What the preview shows: "instant · 140 ms", "next dev --turbopack · 80 ms"... */
  location: string;
  route: string;
  /** The page the preview frame is on now, without the lane's prefix: follows its own links and history too. */
  framePath: string;
  buildError: string | null;
  frame: { loaded: boolean; blank: boolean };
  /** The preview showed the project from its saved files before Linux was up (src/early.ts). */
  early: boolean;
  busy: boolean;
  /** What the agent's cursor says it is doing. */
  activity: string;
  turnStartedAt: number | null;
  /** While a model request waits to be tried again: "The model is busy, trying again in 4 s". */
  turnNote: string | null;
  chat: ChatItem[];
  notice: string | null;
  /** /clear is waiting for the person to confirm the reset (ClearProjectDialog). */
  confirmClear: boolean;
  /** The agent's questions waiting for the person's answers (ask_user), or null. */
  question: { id: number; questions: import("@/agent").AskQuestion[] } | null;
  filesRev: number;
  settings: ModelSettings;
  /** The app projects on the guest's disk, newest first, and the open one. */
  projects: linux.Project[];
  projectId: string | null;
  /** The kind of the shared session's project open here, which isn't in `projects`. */
  sharedKind?: ProjectKind;
  /** Bumps when another project opens: the terminal and the editor start over. */
  projectRev: number;
  /** Whether the open project's conversation has been read back (the Chat shows a placeholder until then). */
  chatReady: boolean;
  /** Bumps when the Chat changed the shared conversation: the fx terminal reopens on it (fxSync.ts). */
  fxRev: number;
  /** A turn is running in the fx terminal: the Chat shows its steps as they come and waits to send. */
  fxTurn: boolean;
};

const STEPS: BootStep[] = [
  { id: "sw", label: "Preview", detail: "", state: "pending" },
  { id: "kernel", label: "Linux", detail: "", state: "pending" },
  { id: "build", label: "Your app", detail: "", state: "pending" },
  { id: "turbo", label: "Next.js", detail: "", state: "pending" },
];

let state: State = {
  phase: "booting",
  error: null,
  steps: STEPS,
  bootMs: null,
  linuxReady: false,
  turboReady: false,
  previewHealth: "starting",
  previewNote: null,
  projectTouched: false,
  touchedKnown: false,
  bootProblem: null,
  bootWaiting: null,
  turboStartedAt: null,
  turboMs: null,
  lane: "instant", // until Turbopack's first compile is done
  versions: [],
  viewing: null,
  location: "",
  route: "/",
  framePath: "/",
  buildError: null,
  frame: { loaded: false, blank: true },
  early: false,
  busy: false,
  activity: "",
  turnStartedAt: null,
  turnNote: null,
  chat: [],
  notice: null,
  confirmClear: false,
  question: null,
  filesRev: 0,
  settings: loadSettings(),
  projects: [],
  projectId: null,
  projectRev: 0,
  fxRev: 0,
  fxTurn: false,
  chatReady: false,
};

const listeners = new Set<() => void>();
export function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}
export const getState = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
/** Calls back on every change, outside React (the chat queue follows turns with it). */
export const onFactory = subscribe;
export function useFactory<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

/** The open project's kind, one shared with this tab included. None: Next.js, or not known yet. */
export const projectKind = (s: State): ProjectKind | undefined => s.projects.find((p) => p.id === s.projectId)?.kind ?? s.sharedKind;

export const step = (id: BootStep["id"], patch: Partial<BootStep>) =>
  set((s) => ({ steps: s.steps.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
export const nextId = () => ++seq;
/** Items that came with ids of their own (a saved transcript, a shared session's): new ids follow them. */
export const seenIds = (ids: number[]) => { seq = Math.max(seq, ...ids); };

/** Resolves once Linux is up (the terminals wait on it). */
let linuxUp!: () => void;
export const linuxReady = new Promise<void>((r) => (linuxUp = r));
export const markLinuxUp = () => linuxUp();

export const clearNotice = () => set({ notice: null });
