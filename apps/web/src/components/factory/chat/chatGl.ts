// The Chat's one WebGL context. The empty chat's mark (chatField.ts) and the example cards'
// sketches (exampleScene.ts) show at once, in different places (the mark under a fading mask),
// so each keeps a 2D canvas of its own where it sits. Both draw through this one renderer off
// the page and copy the frame into their canvas, as the landing's scenes do (sceneRunner.js).
// Each scene keeps its own frame rate and pausing. The context is made on the first borrow and
// let go when the last borrower releases it. Imported only by those two modules, which load
// three lazily.
import { WebGLRenderer, type Camera, type Scene } from "three";

type Shared = { renderer: WebGLRenderer; users: number; w: number; h: number };

let shared: Shared | null = null;

export type ChatGl = {
  /** Render `scene` over the whole of `ctx`'s canvas (sized in device pixels), replacing what was there. */
  draw(scene: Scene, camera: Camera, ctx: CanvasRenderingContext2D): void;
  release(): void;
};

/** Throws without WebGL. `onLost` runs if the browser takes the context back. */
export function borrowChatGl(onLost?: () => void): ChatGl {
  if (!shared) {
    // No depth or stencil buffer: both scenes draw with depthTest off.
    const renderer = new WebGLRenderer({ antialias: false, alpha: true, depth: false, stencil: false, powerPreference: "low-power" });
    renderer.setClearColor(0x000000, 0);
    renderer.setScissorTest(true);
    const made: Shared = { renderer, users: 0, w: 0, h: 0 };
    // A context the browser takes back stays with whoever holds it; the next borrower makes a fresh one.
    renderer.domElement.addEventListener("webglcontextlost", () => { if (shared === made) shared = null; }, { once: true });
    shared = made;
  }
  const s = shared;
  s.users++;
  const { renderer } = s;
  const gl = renderer.domElement;
  const lost = (e: Event) => { e.preventDefault(); onLost?.(); };
  if (onLost) gl.addEventListener("webglcontextlost", lost);
  let held = true;
  return {
    draw(scene, camera, ctx) {
      const cw = ctx.canvas.width, ch = ctx.canvas.height;
      if (!held || !cw || !ch) return;
      // Grown only: resizing reallocates the buffer, and every frame clears its own corner.
      if (cw > s.w || ch > s.h) { s.w = Math.max(s.w, cw); s.h = Math.max(s.h, ch); renderer.setSize(s.w, s.h, false); }
      renderer.setViewport(0, 0, cw, ch);
      renderer.setScissor(0, 0, cw, ch);
      renderer.render(scene, camera);
      // "copy" replaces the canvas's pixels, transparency included (a resize resets it, so set it each time).
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(gl, 0, gl.height - ch, cw, ch, 0, 0, cw, ch);
    },
    release() {
      if (!held) return;
      held = false;
      if (onLost) gl.removeEventListener("webglcontextlost", lost);
      if (--s.users > 0) return;
      if (shared === s) shared = null;
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
