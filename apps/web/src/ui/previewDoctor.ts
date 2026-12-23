// Keeps the preview frame on the app by itself. Three things leave it off the app with
// nothing that would bring it back:
//  - The frame shows the bridge's "Preview isn't running" page (src/bridge.ts) or the Service
//    Worker's timeout, though next dev answers again (it came back between the watchdog's
//    looks, or a load raced its restart, or a connect timed out while the guest was busy).
//    Once next dev answers a request, the frame is reloaded; then again after 3, 10, 30 s and
//    each minute, up to 10 times.
//  - The frame shows a page that never went through the Service Worker (the site's own 404 for
//    /preview): the worker was unregistered, or this page was hard-reloaded (Shift+reload skips
//    it). The worker is registered again and the frame reloaded, after 1, 3, 10 and 30 s.
//  - A project's page stays blank with nothing left loading (its hydration never finished: a
//    WebSocket lost to a restart, a chunk that failed): reloaded twice, 10 s apart.
// The Service Worker is also looked at every 10 s and registered again if it is gone, so the
// next load goes through it.
import type { PreviewHealth } from "@/linux";

type Doctor = {
  /** The preview's frame now: another one once its pane mounts again. */
  frame: () => HTMLIFrameElement;
  health: () => PreviewHealth;
  /** Whether the frame should be on next dev (the Turbopack lane, the live files). */
  onTurbo: () => boolean;
  /** Whether the frame shows nothing, for a project with files of its own, with no turn running. */
  blank: () => boolean;
  /** ms since the preview last had a request in flight (src/bridge.ts). */
  quietMs: () => number;
  /** Whether next dev answers an HTTP request now. */
  answers: () => Promise<boolean>;
  reload: () => Promise<void>;
  log: (line: string) => void;
};

const BACKOFF = {
  refused: [0, 3000, 10_000, 30_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000],
  unbridged: [1000, 3000, 10_000, 30_000],
  blank: [0, 10_000],
};

/** The worker is there and active; registers it again when it isn't. Resolves with whether it is. */
async function ensureServiceWorker(log: (line: string) => void = () => {}): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (reg?.active) return true;
    log("preview: the Service Worker is gone; registering it again");
    const fresh = await navigator.serviceWorker.register("/preview-sw.js", { scope: "/" });
    const sw = fresh.installing ?? fresh.waiting ?? fresh.active;
    if (sw && sw.state !== "activated") {
      await new Promise<void>((resolve) => {
        const done = () => { if (sw.state === "activated" || sw.state === "redundant") resolve(); };
        sw.addEventListener("statechange", done);
        setTimeout(resolve, 10_000);
      });
    }
    return !!fresh.active;
  } catch (e) {
    log(`preview: the Service Worker could not be registered (${(e as Error).message})`);
    return false;
  }
}

/** What is wrong with the frame now: null when nothing is, "loading" while it can't tell yet. */
function trouble(frame: HTMLIFrameElement): "refused" | "unbridged" | "loading" | null {
  try {
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- it adds a property
    const w = frame.contentWindow as (Window & { __v0idBridged?: number }) | null;
    const doc = frame.contentDocument;
    if (!w || !doc || doc.readyState !== "complete") return "loading";
    const path = w.location.pathname;
    if (!(path === "/preview" || path.startsWith("/preview/"))) return null;
    if (doc.documentElement.hasAttribute("data-v0id-preview-down")) return "refused";
    // The Service Worker's own answers when the page did not reply (sw/bridge-sw.js).
    const text = doc.body?.innerText.trim() ?? "";
    if (/^(Linux did not answer in \d+ s\.|The factory page is not open\.)$/.test(text)) return "refused";
    // Only HTML gets the bridge's script: a route handler's JSON or text is fine as it is.
    if (!w.__v0idBridged && doc.contentType === "text/html") return "unbridged";
  } catch {}
  return null;
}

export function watchPreviewFrame(d: Doctor) {
  let kind: keyof typeof BACKOFF | null = null, tries = 0, nextAt = 0, busy = false, lastSw = 0;
  const tick = async () => {
    if (busy) return;
    const now = performance.now();
    if (now - lastSw > 10_000) {
      lastSw = now;
      void ensureServiceWorker(d.log);
    }
    let t: keyof typeof BACKOFF | "loading" | null = d.onTurbo() ? trouble(d.frame()) : null;
    if (t === "loading") return;
    // Blank: only once the page has stopped asking for anything (a cold compile can keep it blank for a while).
    if (!t && d.onTurbo() && d.health() === "up" && d.blank() && d.quietMs() > 8000) t = "blank";
    // A reload's own requests make the page busy for a moment, which isn't the page getting
    // better: the count goes on until the page shows something, or the doctor would reload a
    // page that is blank on purpose every few seconds, forever.
    const stillBlank = !t && kind === "blank" && d.blank();
    if (t !== kind && !stillBlank) { kind = t; tries = 0; nextAt = 0; }
    if (!t) return;
    // While next dev is on its way back the factory reloads the frame when it is up.
    if (d.health() !== "up") { nextAt = 0; return; }
    const plan = BACKOFF[t];
    if (tries >= plan.length) return; // the pane's own states take over
    if (!nextAt) { nextAt = now + plan[tries]!; return; }
    if (now < nextAt) return;
    busy = true;
    try {
      // A refused page reloads only onto a server that answers (or it would refuse again).
      if (t === "refused" && !(await d.answers())) { nextAt = performance.now() + 3000; return; }
      tries++;
      d.log(`preview: ${t === "refused" ? "the frame shows the refused page though next dev answers" : t === "blank" ? "the page stayed blank with nothing loading" : "the frame did not go through the Service Worker"}; reloading it (${tries}/${plan.length})`);
      if (t === "unbridged") await ensureServiceWorker(d.log);
      await d.reload();
      nextAt = tries < plan.length ? performance.now() + plan[tries]! : 0;
    } finally {
      busy = false;
    }
  };
  setInterval(() => void tick(), 500);
}
