// Which harness runs the agent, per project or for all of them, with fx the default; the model
// picked for each CLI; and what the CLIs' downloads are doing. The choices are kept in
// IndexedDB like the rest of Settings. Whether a CLI is installed is asked of the guest
// (src/harness/install.ts), since that is where it lives.
import { useSyncExternalStore } from "react";
import { kv } from "@/ui/kv";
import { CLIS, HARNESSES, type CliId, type HarnessId } from "./catalog";
import type { Gateway } from "./gateways";

type Saved = { all: HarnessId; byProject: Record<string, HarnessId>; model: Partial<Record<CliId, string>> };
export type HarnessState = Saved & {
  loaded: boolean;
  /** Installed CLIs (the version found in the guest); unknown until Linux has been asked. */
  installed: Partial<Record<CliId, boolean>>;
  download: { id: CliId; bytes: number; total: number; preparing?: boolean } | null;
  error: { id: CliId; text: string } | null;
  /** Connected gateways and the Claude and GPT models each has (src/harness/gateways.ts). */
  gateways: Gateway[];
  /** The packed CLIs this site serves (/harness/index.json, scripts/pack-harness.mjs); empty under pnpm dev. */
  packs: Record<string, Pack>;
  /** Bumped to start the CLI again (the pane header's Restart). */
  run: number;
};

const KEY = "harness.choice";
let state: HarnessState = { all: "fx", byProject: {}, model: {}, loaded: false, installed: {}, download: null, error: null, gateways: [], packs: {}, run: 0 };
const listeners = new Set<() => void>();

export function setHarnessState(patch: Partial<HarnessState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const harnessState = () => state;
export const useHarnessState = () => useSyncExternalStore(subscribe, harnessState);

let loading: Promise<void> | undefined;
export function loadHarness() {
  return (loading ??= kv.get<Saved>(KEY).then((s) => {
    setHarnessState({ ...s, loaded: true });
  }, () => setHarnessState({ loaded: true })));
}

const save = () => kv.set(KEY, { all: state.all, byProject: state.byProject, model: state.model } satisfies Saved).catch(() => {});
const reloadChat = () => { void import("@/ui/factory/chatLoad").then((m) => m.loadChat()).catch(() => {}); };

/** The harness for a project: its own choice, else the one for all projects; fx if that one isn't offered (CLIS_LIVE). */
export const harnessFor = (s: HarnessState, projectId: string | null): HarnessId => {
  const id = (projectId && s.byProject[projectId]) || s.all;
  return HARNESSES.includes(id) ? id : "fx";
};

/**
 * A pick from the harness menu: this project's harness, and the one new projects start with, so a
 * person who prefers Claude Code doesn't pick it again each time. Other projects keep their own.
 */
export function preferHarness(projectId: string | null, id: HarnessId, all: HarnessId = id) {
  setHarnessState({ all, byProject: projectId ? { ...state.byProject, [projectId]: id } : state.byProject });
  void save();
  reloadChat();
}

/** Picks a harness for this project, or for every project (which clears each project's own pick). */
export function chooseHarness(projectId: string | null, id: HarnessId, scope: "project" | "all" = "project") {
  if (scope === "all" || !projectId) setHarnessState({ all: id, byProject: {} });
  else setHarnessState({ byProject: { ...state.byProject, [projectId]: id } });
  void save();
  reloadChat();
}

export function chooseModel(id: CliId, model: string) {
  setHarnessState({ model: { ...state.model, [id]: model } });
  void save();
}
export type Pack = { version: string; base: string; size: number; unpacked?: number; sha512: string; parts: number; windowLog: number };
/** Reads which CLIs this site serves packed. Same origin; absent under pnpm dev. */
export const loadPacks = () => fetch("/harness/index.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : {}), () => ({}))
  .then((packs: Record<string, Pack>) => setHarnessState({ packs }), () => {});
/** The packed copy of a CLI's catalog version, if this site serves one. */
export const packFor = (c: { id: string; version: string }) => {
  const p = state.packs[c.id];
  return p?.version === c.version ? p : null;
};
/** What a CLI's download weighs: its packed copy here, else its npm tarball. */
export const downloadSize = (id: CliId) => packFor(CLIS[id])?.size ?? CLIS[id].download;

export const restartCli = () => setHarnessState({ run: state.run + 1 });

/** Asks the app to show the harness's pane (App.tsx listens), after a switch from the composer. */
const SHOW = "noveo:show-harness";
export const showHarness = () => window.dispatchEvent(new Event(SHOW));
export const onShowHarness = (f: () => void) => {
  window.addEventListener(SHOW, f);
  return () => window.removeEventListener(SHOW, f);
};

/** The model picked for a CLI, else its catalog's first. */
export const modelFor = (s: HarnessState, id: CliId) => s.model[id] ?? CLIS[id].models[0]!.id;
