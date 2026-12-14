// Which harness runs the agent, per project or for all of them, with fx the default; the model
// picked for each CLI; and what the CLIs' downloads are doing. The choices are kept in
// IndexedDB like the rest of Settings. Whether a CLI is installed is asked of the guest
// (src/harness/install.ts), since that is where it lives.
import { useSyncExternalStore } from "react";
import { kv } from "@/ui/kv";
import { CLIS, type CliId, type HarnessId } from "./catalog";
import type { Gateway } from "./gateways";

type Saved = { all: HarnessId; byProject: Record<string, HarnessId>; model: Partial<Record<CliId, string>> };
export type HarnessState = Saved & {
  loaded: boolean;
  /** Installed CLIs (the version found in the guest); unknown until Linux has been asked. */
  installed: Partial<Record<CliId, boolean>>;
  download: { id: CliId; bytes: number; total: number } | null;
  error: { id: CliId; text: string } | null;
  /** A download that just finished, offered in the composer until switched to or dismissed. */
  ready: CliId | null;
  /** Connected gateways and the Claude and GPT models each has (src/harness/gateways.ts). */
  gateways: Gateway[];
  /** Bumped to start the CLI again (the pane header's Restart). */
  run: number;
};

const KEY = "harness.choice";
let state: HarnessState = { all: "fx", byProject: {}, model: {}, loaded: false, installed: {}, download: null, error: null, ready: null, gateways: [], run: 0 };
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

/** The harness for a project: its own choice, else the one for all projects. */
export const harnessFor = (s: HarnessState, projectId: string | null): HarnessId =>
  (projectId && s.byProject[projectId]) || s.all;

/** Picks a harness for this project, or for every project (which clears each project's own pick). */
export function chooseHarness(projectId: string | null, id: HarnessId, scope: "project" | "all" = "project") {
  if (scope === "all" || !projectId) setHarnessState({ all: id, byProject: {} });
  else setHarnessState({ byProject: { ...state.byProject, [projectId]: id } });
  void save();
}

export function chooseModel(id: CliId, model: string) {
  setHarnessState({ model: { ...state.model, [id]: model } });
  void save();
}
export const restartCli = () => setHarnessState({ run: state.run + 1 });

/** Asks the app to show the harness's pane (App.tsx listens), after a switch from the composer. */
const SHOW = "noveo:show-harness";
export const showHarness = () => window.dispatchEvent(new Event(SHOW));
export const onShowHarness = (f: () => void) => {
  window.addEventListener(SHOW, f);
  return () => window.removeEventListener(SHOW, f);
};

export const modelFor =(s: HarnessState, id: CliId) => s.model[id] ?? CLIS[id].models[0]!.id;
