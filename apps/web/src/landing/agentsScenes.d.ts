// Types for agentsScenes.js (noveo.dev/agents' scenes, as a kit for sceneRunner.js).
import type { SceneEnv, SceneKit } from "./sceneRunner.js";

export type AgentsSceneOpts = { marks: [string, string, string] };
export function agentsKit(env: SceneEnv, opts: AgentsSceneOpts): SceneKit;
