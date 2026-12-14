"use client";
// The parts of a platform page (PlatformPage.tsx, a server component) that need the browser:
// its scenes, mounted after the page has painted, and the name and logo of the browser it's open in.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import { siBrave, siDuckduckgo, siFirefoxbrowser, siGooglechrome, siOpera, siSafari, siVivaldi } from "simple-icons";
import type { PlatformSceneOpts } from "./platformScenes.js";

/** Mounts the page's scenes under `.landing` once the browser is idle (sceneMount.ts). */
export function PlatformEffects({ opts }: { opts: PlatformSceneOpts }) {
  useEffect(() => {
    let gone = false, scenes: { dispose(): void } | null = null;
    const go = () => void import("./sceneMount").then(({ mountPlatformScenes }) => {
      const root = document.querySelector<HTMLElement>(".landing");
      if (!gone && root) scenes = mountPlatformScenes(root, opts);
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(go); else setTimeout(go, 200);
    return () => { gone = true; scenes?.dispose(); };
  }, [opts]);
  return null;
}

const WINDOW = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5" /><path d="M2.5 8.5h19" /><circle cx="5.5" cy="6.25" r=".6" fill="currentColor" stroke="none" /><circle cx="7.75" cy="6.25" r=".6" fill="currentColor" stroke="none" /></svg>
);

/** The browser this page is open in, by name with its logo; a window and "Your browser" until
 *  it's known (the page is prerendered) or when it isn't one we have a logo for. Edge has no
 *  logo in simple-icons, so it gets the window and its name; Arc reads as Chrome. */
function useBrowser(): { name: string; path?: string } | null {
  // Read once the page is in the browser (the prerender has no user agent).
  const ua = useSyncExternalStore(noSubscribe, () => navigator.userAgent, () => null);
  const [brave, setBrave] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { brave?: { isBrave(): Promise<boolean> } };
    // Brave says it's Chrome in its user agent; it answers this instead.
    void nav.brave?.isBrave().then((yes) => { if (yes) setBrave(true); }).catch(() => {});
  }, []);
  const picked = useMemo((): { name: string; path?: string } | null =>
    ua === null ? null
      : /Edg(A|iOS)?\//.test(ua) ? { name: "Edge" }
      : /OPR\/|Opera/.test(ua) ? { name: "Opera", path: siOpera.path }
      : /Vivaldi/.test(ua) ? { name: "Vivaldi", path: siVivaldi.path }
      : /Ddg\//.test(ua) ? { name: "DuckDuckGo", path: siDuckduckgo.path }
      : /Firefox\/|FxiOS/.test(ua) ? { name: "Firefox", path: siFirefoxbrowser.path }
      : /Chrome\/|CriOS/.test(ua) ? { name: "Chrome", path: siGooglechrome.path }
      : /Safari\//.test(ua) ? { name: "Safari", path: siSafari.path }
      : null, [ua]);
  return brave ? { name: "Brave", path: siBrave.path } : picked;
}
const noSubscribe = () => () => {};

export function BrowserMark() {
  const b = useBrowser();
  return <>{b?.path ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={b.path} /></svg> : WINDOW}{b?.name ?? "Your browser"}</>;
}
