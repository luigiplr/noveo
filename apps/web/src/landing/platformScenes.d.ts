// Types for platformScenes.js (the platform pages' scenes, as a kit for sceneRunner.js).
import type { SceneEnv, SceneKit } from "./sceneRunner.js";

export type PlatformSceneOpts = { mark: string; hex: string; runtimeMark: string; runtimeHex: string; shape: "site" | "app" };
export function platformKit(env: SceneEnv, opts: PlatformSceneOpts): SceneKit;
