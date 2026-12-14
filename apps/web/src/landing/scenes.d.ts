// Types for scenes.js (the landing page's scenes, as a kit for sceneRunner.js).
import type { SceneEnv, SceneKit } from "./sceneRunner.js";

/** One turn of the stack's runtime layer: its label, the framework's mark and its runtime's (24-unit paths; none for plain HTML). */
export type SceneStack = { name: string; mark: string; runtime?: string };
/** The marks the scenes draw: six provider icons (24-unit paths), and fx (its own viewBox), Next.js, Node.js and WebAssembly; the runtime layer's stacks. */
export type SceneLogos = { providers: string[]; targets: string[]; fx: string; next: string; node: string; wasm: string; stacks?: SceneStack[]; padlock?: boolean };
export function landingKit(env: SceneEnv, logos: SceneLogos): SceneKit;
