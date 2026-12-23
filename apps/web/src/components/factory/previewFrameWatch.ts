// What the preview pane learns by watching its frame: whether it shows the untouched starter, an
// error page, Next's dev overlay or the bridge's page for a dev server that refused, and whether
// the preview has gone quiet. Each is a hook the pane polls with while it is on.
import { useEffect, useState } from "react";
import { previewQuietMs } from "@/bridge";

/** The starter's text before the disk marks it (lower case, spaces collapsed). */
const STARTER_TEXT = "ready describe an app to build it here. it runs on linux in this tab, with next.js, turbopack and tailwind.";

/**
 * Whether the preview shows the project's untouched starter. The baked starter's root layout
 * carries `data-v0id-starter` on <html> and its page is empty; a page with anything on it is
 * not the starter, whatever its layout says. Older disks: the starter's exact text. Another
 * stack's starter (src/frameworks.ts HERO): the project's name over its one line, nothing else.
 */
function isStarter(f: HTMLIFrameElement | null, name?: string): boolean {
  try {
    const doc = f?.contentDocument;
    if (!doc?.body) return false;
    const text = doc.body.innerText.replace(/\s+/g, " ").trim().toLowerCase();
    if (doc.documentElement.hasAttribute("data-v0id-starter")) return text === "" && !doc.body.querySelector("img, svg, canvas, video, input, button, textarea, select, iframe");
    if (text === STARTER_TEXT) return true;
    const hero = `${(name?.trim() || "My app").replace(/\s+/g, " ")} edit the files and this page updates.`.toLowerCase();
    return text === hero && !doc.body.querySelector("img, video, input, textarea, select, iframe");
  } catch {
    return false;
  }
}

export function useStarter(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean, name?: string) {
  const [starter, setStarter] = useState(false);
  if (!on && starter) setStarter(false);
  useEffect(() => {
    if (!on) return;
    const look = () => setStarter(isStarter(frame.current, name));
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 150);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on, name]);
  return starter;
}

/** `value` once it has held for `ms`; false straight away when it turns false. */
export function useSettled(value: boolean, ms: number) {
  const [settled, setSettled] = useState(false);
  if (!value && settled) setSettled(false);
  useEffect(() => {
    if (!value) return;
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/**
 * The dev server's error overlay in the frame (Next's <nextjs-portal>, with its issues pill, or
 * <vite-error-overlay>): always hidden, since the page under it still shows what last worked and
 * the pane has its own states for errors. Returns the error it would show, or null.
 */
export function useErrorOverlay(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [error, setError] = useState<string | null>(null);
  if (!on && error !== null) setError(null);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v: string | null = null;
      try {
        const doc = frame.current?.contentDocument;
        if (doc?.head && !doc.getElementById("v0id-no-overlay")) {
          const st = doc.createElement("style");
          st.id = "v0id-no-overlay";
          st.textContent = "nextjs-portal, vite-error-overlay { display: none !important; }";
          doc.head.appendChild(st);
        }
        const root = doc?.querySelector("nextjs-portal")?.shadowRoot;
        const dialog = root?.querySelector<HTMLElement>("[data-nextjs-dialog], [data-nextjs-dialog-overlay], [data-nextjs-dialog-content], [role=dialog]");
        if (dialog) v = (dialog.textContent ?? "").trim().slice(0, 2000) || "Build error";
        const vite = doc?.querySelector("vite-error-overlay")?.shadowRoot;
        if (vite) v = [".message-body", ".file", ".frame"].map((c) => vite.querySelector(c)?.textContent?.trim()).filter(Boolean).join("\n").slice(0, 2000) || "Build error";
      } catch {}
      setError((e) => (e === v ? e : v));
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return error;
}

/** The page's HTTP status (its navigation entry), or 0 when the browser doesn't say. */
function statusOf(w: Window | null | undefined): number {
  const nav = w?.performance.getEntriesByType("navigation")[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
  return nav?.responseStatus ?? 0;
}

/**
 * Whether the preview shows an error instead of the app: a 4xx or 5xx answer (a build error, a
 * page not written yet) or Next's built-in 404 (its `.next-error-h1` heading). A 2xx page is
 * the app. Looked at every 300 ms.
 */
export function useErrorPage(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [hit, setHit] = useState(false);
  if (!on && hit) setHit(false);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v = false;
      try {
        const doc = frame.current?.contentDocument;
        v = statusOf(frame.current?.contentWindow) >= 400
          || doc?.querySelector(".next-error-h1")?.textContent?.trim() === "404";
      } catch {}
      setHit(v);
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return hit;
}

/** Whether the preview has had no request in flight for `ms` (src/bridge.ts), looked at twice a second. */
export function usePreviewQuiet(ms: number) {
  const [quiet, setQuiet] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setQuiet(previewQuietMs() >= ms), 500);
    return () => clearInterval(t);
  }, [ms]);
  return quiet;
}

/** The error text when the frame shows the bridge's page for a dev server that refused (bridge.ts), else null. */
export function usePreviewDown(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [down, setDown] = useState<string | null>(null);
  if (!on && down !== null) setDown(null);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v: string | null = null;
      try {
        const doc = frame.current?.contentDocument;
        if (doc?.documentElement.hasAttribute("data-v0id-preview-down")) v = doc.getElementById("v0id-preview-error")?.textContent ?? "";
      } catch {}
      setDown(v);
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return down;
}
