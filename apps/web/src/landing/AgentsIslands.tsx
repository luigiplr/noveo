"use client";
// The part of noveo.dev/agents (AgentsPage.tsx, a server component) that needs the browser: its
// scenes (agentsScenes.js), mounted once the browser is idle, as the platform pages' are.
import { useEffect } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import type { AgentsSceneOpts } from "./agentsScenes.js";

export function AgentsEffects({ opts }: { opts: AgentsSceneOpts }) {
  useEffect(() => {
    let gone = false, scenes: { dispose(): void } | null = null;
    const go = () => void import("./sceneMount").then(({ mountAgentsScenes }) => {
      const root = document.querySelector<HTMLElement>(".landing");
      if (!gone && root) scenes = mountAgentsScenes(root, opts);
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(go); else setTimeout(go, 200);
    return () => { gone = true; scenes?.dispose(); };
  }, [opts]);
  return null;
}
