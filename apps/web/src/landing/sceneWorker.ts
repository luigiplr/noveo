/// <reference lib="webworker" />
// The landing's and platform pages' scenes, drawn off the page's main thread: the page hands its
// scene canvases over (transferControlToOffscreen) and sends what the scenes need from it
// (sceneMount.ts); sceneRunner.js draws them here, with the same kit the page would use.
// The first message asks whether this worker can draw at all: WebGL on an OffscreenCanvas,
// requestAnimationFrame, Path2D, and fonts of its own when the scenes write text. If not, the
// page draws them itself.
import { createRunner, type Runner, type ViewPatch } from "./sceneRunner.js";
import { landingKit, type SceneLogos } from "./scenes.js";
import { platformKit, type PlatformSceneOpts } from "./platformScenes.js";
import { agentsKit, type AgentsSceneOpts } from "./agentsScenes.js";
import { privacyKit } from "./privacyScenes.js";

/** An @font-face rule of the page's, for the worker to load its own copy (its URL made absolute). */
export type FaceSource = { family: string; src: string; descriptors: FontFaceDescriptors };
export type SceneFonts = { faces: FaceSource[]; load: string[] };
export type ToSceneWorker =
  | ({ type: "init"; dpr: number; reduced: boolean; fonts?: SceneFonts } & ({ kind: "landing"; opts: SceneLogos } | { kind: "platform"; opts: PlatformSceneOpts } | { kind: "agents"; opts: AgentsSceneOpts } | { kind: "privacy"; opts: null }))
  | { type: "add"; id: number; name: string; canvas: OffscreenCanvas; init: ViewPatch }
  | { type: "set"; id: number; patch: ViewPatch }
  | { type: "page"; hidden: boolean }
  | { type: "dispose" };
export type FromSceneWorker = { type: "ready" } | { type: "fail" } | { type: "emit"; key: string; value: unknown };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromSceneWorker) => scope.postMessage(m);
let runner: Runner | null = null;

function init(m: Extract<ToSceneWorker, { type: "init" }>) {
  const can = typeof scope.requestAnimationFrame === "function" && typeof Path2D === "function" && typeof OffscreenCanvas === "function"
    && (!m.fonts || (typeof FontFace === "function" && "fonts" in scope));
  if (can) {
    try {
      runner = createRunner({
        canvas: new OffscreenCanvas(1, 1), dpr: m.dpr, reduced: m.reduced,
        emit: (key, value) => post({ type: "emit", key, value }),
        kit: (env) => (m.kind === "landing" ? landingKit(env, m.opts) : m.kind === "agents" ? agentsKit(env, m.opts) : m.kind === "privacy" ? privacyKit(env) : platformKit(env, m.opts)),
      });
    } catch { runner = null; }
  }
  if (!runner) { post({ type: "fail" }); scope.close(); return; }
  post({ type: "ready" });
  if (m.fonts) {
    // The text drawn in points needs the page's faces here too; draw now, and again once they load.
    const { faces, load } = m.fonts;
    for (const f of faces) {
      try { scope.fonts.add(new FontFace(f.family, f.src, f.descriptors)); } catch { /* a face this browser can't take: its text falls back */ }
    }
    void Promise.all(load.map((spec) => scope.fonts.load(spec))).catch(() => {}).finally(() => runner?.rebuild());
  }
}

scope.addEventListener("message", (e: MessageEvent<ToSceneWorker>) => {
  const m = e.data;
  if (m.type === "init") init(m);
  else if (!runner) return;
  else if (m.type === "add") runner.add(m.id, m.name, m.canvas, m.init);
  else if (m.type === "set") runner.set(m.id, m.patch);
  else if (m.type === "page") runner.page(m.hidden);
  else if (m.type === "dispose") { runner.dispose(); runner = null; scope.close(); }
});
