"use client";
// The landing's behaviour, as one small island under the server-rendered page (Landing.tsx): the
// nav marks the section in view, and the scenes load after the page has painted, drawn in a Worker
// where the browser can (sceneMount.ts). It renders nothing; the markup it works on is the page's.
import { useEffect } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import type { SceneLogos } from "./scenes.js";

/** `sections`: each section's id and the nav link (its href's id) it lights, in page order. */
export function LandingEffects({ logos, sections }: { logos: SceneLogos; sections: Array<[string, string]> }) {
  useEffect(() => {
    // The section crossing the upper third of the window. Set on the links directly: the nav is
    // server markup, so a state change here would have nothing to re-render.
    const links = new Map(sections.map(([, link]) => [link, document.querySelector<HTMLAnchorElement>(`.d-links a[href="#${link}"]`)]));
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting);
      const at = sections.find(([id]) => seen.get(id))?.[1];
      for (const [id, a] of links) {
        if (id === at) a?.setAttribute("aria-current", "true"); else a?.removeAttribute("aria-current");
      }
    }, { rootMargin: "-35% 0px -55% 0px" });
    sections.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [sections]);
  useEffect(() => {
    let gone = false, scenes: { dispose(): void } | null = null;
    const start = () => void import("./sceneMount").then(({ mountScenes }) => {
      const root = document.querySelector<HTMLElement>(".landing");
      if (!gone && root) scenes = mountScenes(root, logos);
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(start); else setTimeout(start, 200);
    return () => { gone = true; scenes?.dispose(); };
  }, [logos]);
  return null;
}
