// The frame loop the factory's small points scenes share (the network, warning and sign-in
// pictures, the error and launch fields, the tiles' hover): it draws only while the scene can
// be seen (the tab showing and the container on screen), at a capped rate (a 120 Hz screen
// would otherwise draw twice as often for nothing), and passes each frame the seconds since
// the last one it drew. A still scene (reduced motion) never loops: draw() renders once.
export type SceneLoop = {
  /** Start (or keep) looping, if the scene can be seen. */
  wake(): void;
  /** Stop until woken again. */
  sleep(): void;
  dispose(): void;
};

export function sceneLoop(
  container: Element,
  frame: (dt: number) => void,
  opts: { still?: boolean; fps?: number; /** Keep looping? Asked after each frame; false sleeps until wake(). */ more?: () => boolean } = {},
): SceneLoop {
  const win = container.ownerDocument.defaultView ?? window;
  const doc = container.ownerDocument;
  const gap = 1000 / (opts.fps ?? 30) - 1.5; // a little under, so vsync jitter doesn't drop to half
  let raf = 0, last = 0, drawn = 0, onScreen = true, awake = !opts.still, alive = true;

  const tick = (now: number) => {
    raf = 0;
    if (!alive) return;
    if (now - drawn >= gap) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      drawn = now;
      frame(dt);
      if (opts.more && !opts.more()) { awake = false; last = 0; return; }
    }
    schedule();
  };
  const schedule = () => {
    if (alive && awake && !raf && onScreen && doc.visibilityState === "visible") raf = win.requestAnimationFrame(tick);
  };
  const stop = () => { if (raf) win.cancelAnimationFrame(raf); raf = 0; last = 0; };

  const onVis = () => (doc.visibilityState === "visible" ? schedule() : stop());
  doc.addEventListener("visibilitychange", onVis);
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); if (onScreen) schedule(); else stop(); })
    : null;
  io?.observe(container);
  schedule();

  return {
    wake() { if (opts.still) return; awake = true; schedule(); },
    sleep() { awake = false; stop(); },
    dispose() { alive = false; stop(); io?.disconnect(); doc.removeEventListener("visibilitychange", onVis); },
  };
}
