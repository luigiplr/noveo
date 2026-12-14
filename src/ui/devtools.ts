// Chrome DevTools for the app in the preview, in its own window. Off the shelf: the target
// side is chobitsu (the Chrome DevTools Protocol in JS), loaded into the preview's page, and
// the frontend is the Chrome devtools-frontend build that chii ships, served under /devtools/
// (vite/devtools.ts). This file is only the transport between them: postMessage, as in
// chii's own embedded mode, with the page as the relay. No server.
type Chobitsu = { sendRawMessage(m: string): void; setOnMessage(f: (m: string) => void): void };
type PreviewWindow = Window & { chobitsu?: Chobitsu };
/** The few parts of the DevTools frontend's core/sdk module that resync calls. */
type DevtoolsSdk = {
  TargetManager: { TargetManager: { instance(): { models(c: unknown): Iterable<{ dispatchEventToListeners(e: unknown, m: unknown): void }> } } };
  ResourceTreeModel: { ResourceTreeModel: unknown; Events: { WillReloadPage: unknown } };
};

export const FRONTEND = "/devtools/front_end/chii_app.html";
export const TARGET = "/devtools/chobitsu.js";
export const frontendUrl = () => `${FRONTEND}#?embedded=${encodeURIComponent(location.origin)}`;

let available: Promise<boolean> | null = null;
/** Whether the frontend is installed (the chii and chobitsu packages). */
export function devtoolsAvailable(): Promise<boolean> {
  available ??= fetch(FRONTEND, { method: "HEAD" }).then((r) => r.ok, () => false);
  return available;
}

/** Loads chobitsu into the preview's page once; resolves with it. */
function loadTarget(w: PreviewWindow): Promise<Chobitsu | null> {
  if (w.chobitsu) return Promise.resolve(w.chobitsu);
  const doc = w.document;
  return new Promise((done) => {
    const s = doc.createElement("script");
    s.src = TARGET;
    s.onload = () => done(w.chobitsu ?? null);
    s.onerror = () => done(null);
    (doc.head ?? doc.documentElement).append(s);
  });
}

/**
 * Connects the frontend in `frontend` to the page in `preview`, and again each time that page
 * loads (a navigation, a lane switch, a rebuild): the frontend stays open and is told the
 * page was replaced, the way chii's embedded mode does it. Returns a disconnect.
 */
export function connectDevtools(frontend: HTMLIFrameElement, preview: () => HTMLIFrameElement | null): () => void {
  const host = frontend.ownerDocument.defaultView!;
  let target: Chobitsu | null = null;
  let targetDoc: Document | null = null;
  let queue: string[] = [];
  let tmp = 0;
  let gone = false;
  const toFrontend = (m: string) => frontend.contentWindow?.postMessage(m, location.origin);

  const onFrontend = (e: MessageEvent) => {
    if (e.source !== frontend.contentWindow || typeof e.data !== "string") return;
    if (target) target.sendRawMessage(e.data);
    else queue.push(e.data);
  };
  host.addEventListener("message", onFrontend);

  const attach = async (reloaded: boolean) => {
    const f = preview();
    let w: PreviewWindow | null = null, doc: Document | null = null;
    // A navigation keeps the window (the same WindowProxy) and replaces its document.
    try { w = f?.contentWindow as PreviewWindow | null; doc = w?.document ?? null; } catch { w = null; }
    if (!w || !doc?.body || gone || doc === targetDoc) return;
    targetDoc = doc;
    const t = await loadTarget(w);
    if (!t || gone || targetDoc !== doc) return;
    // The page before this one may still say something as it goes: only the new one talks now.
    if (target && target !== t) target.setOnMessage(() => {});
    target = t;
    // Our own resync requests carry "tmp" ids; their answers are not for the frontend.
    t.setOnMessage((m) => { if (!m.includes('"id":"tmp')) toFrontend(m); });
    for (const m of queue) t.sendRawMessage(m);
    queue = [];
    if (reloaded) resync(t, w);
  };

  /** The page was replaced under an open frontend: chii's sequence for that (target.js, embedded). */
  const resync = (t: Chobitsu, w: PreviewWindow) => {
    const send = (method: string) => t.sendRawMessage(JSON.stringify({ id: `tmp${++tmp}`, method }));
    const tell = (method: string, params?: unknown) => toFrontend(JSON.stringify({ method, params }));
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- it adds a property
    const fw = frontend.contentWindow as (Window & { runtime?: { loadLegacyModule(p: string): Promise<DevtoolsSdk | undefined> } }) | null;
    void Promise.resolve(fw?.runtime?.loadLegacyModule("core/sdk/sdk.js")).then((sdk) => {
      if (sdk) for (const m of sdk.TargetManager.TargetManager.instance().models(sdk.ResourceTreeModel.ResourceTreeModel)) m.dispatchEventToListeners(sdk.ResourceTreeModel.Events.WillReloadPage, m);
    }).catch(() => {}).then(() => {
      tell("Page.frameNavigated", { frame: { id: "1", mimeType: "text/html", securityOrigin: location.origin, url: w.location.href }, type: "Navigation" });
      send("Network.enable");
      tell("Runtime.executionContextsCleared");
      send("Runtime.enable");
      send("Debugger.enable");
      send("DOMStorage.enable");
      send("DOM.enable");
      send("CSS.enable");
      send("Overlay.enable");
      tell("DOM.documentUpdated");
      send("Page.enable");
      tell("Page.loadEventFired");
    });
  };

  let frame: HTMLIFrameElement | null = null;
  const onLoad = () => void attach(true);
  const follow = () => {
    // The preview's iframe is one element for the page's life (a pop-out moves it, and that reloads it).
    const f = preview();
    if (f !== frame) {
      frame?.removeEventListener("load", onLoad);
      frame = f;
      frame?.addEventListener("load", onLoad);
    }
  };
  follow();
  void attach(false);
  const poll = window.setInterval(() => { follow(); void attach(true); }, 1500);
  return () => {
    gone = true;
    clearInterval(poll);
    frame?.removeEventListener("load", onLoad);
    host.removeEventListener("message", onFrontend);
    target?.setOnMessage(() => {});
  };
}
