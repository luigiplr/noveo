// The preview pane's one WebGL context. The boot scene (voidField.ts) and the pane's states
// (paneField.ts) borrow the same renderer and canvas, so the pane never holds two contexts:
// a new borrower takes it over (the last one is told to stop drawing), and once nobody holds
// it the context is let go. Imported only by those two modules, which load three lazily.
import { WebGLRenderer } from "three";

type Lease = { renderer: WebGLRenderer; release(): void };

let renderer: WebGLRenderer | null = null;
let holder: { revoke(): void; who: Who } | null = null;

/** Who draws: the boot scene, or the pane's states after it. */
type Who = "boot" | "pane";

/**
 * The pane's renderer, its canvas moved into `container`. `onRevoke` runs if another scene takes
 * it over. The boot scene (which also covers a page while it loads) never takes it from the
 * pane's states: it throws, and the boot scene shows its plain ground under them.
 */
export function borrowRenderer(container: HTMLElement, onRevoke: () => void, who: Who): Lease {
  if (holder?.who === "pane" && who === "boot") throw new Error("the pane's states hold the renderer");
  if (holder) {
    const last = holder;
    holder = null;
    last.revoke();
  }
  renderer ??= new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  const r = renderer;
  r.setClearColor(0x000000, 0);
  r.clear();
  container.appendChild(r.domElement);
  const me = { revoke: onRevoke, who };
  holder = me;
  return {
    renderer: r,
    release() {
      if (holder !== me) return; // taken over already: the new holder owns the canvas
      holder = null;
      r.domElement.remove();
      r.dispose();
      r.forceContextLoss();
      if (renderer === r) renderer = null;
    },
  };
}
