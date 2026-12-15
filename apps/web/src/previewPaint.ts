// So the agent can see a canvas in the preview (three.js, a chart, a game). Two things stop it:
// - WebGL clears its drawing buffer once a frame is shown, so a DOM screenshot of the canvas comes
//   out blank. The shim below asks for preserveDrawingBuffer on every WebGL context.
// - A hidden browser tab or panel draws no frames at all, so a scene that renders in its
//   requestAnimationFrame loop never draws. The shim keeps the page's pending frame callbacks,
//   and drawFrames runs them by hand, only when the frame isn't drawing on its own, right before
//   a screenshot. Nothing runs while nobody is looking: a hidden tab still rests.
// The bridge puts PAINT_SHIM at the top of each preview page's <head> (src/bridge.ts), and the
// in-tab build's shell carries it too (src/instant.ts), so it runs before the app's own code.

export const PAINT_SHIM = `<script>(()=>{const P=HTMLCanvasElement.prototype,g=P.getContext;P.getContext=function(t,o){if(t==="webgl"||t==="webgl2"||t==="experimental-webgl")o=Object.assign({},o,{preserveDrawingBuffer:true});return g.call(this,t,o)};const w=window,r=w.requestAnimationFrame.bind(w),c=w.cancelAnimationFrame.bind(w),q=new Map();w.requestAnimationFrame=f=>{const id=r(t=>{q.delete(id);f(t)});q.set(id,f);return id};w.cancelAnimationFrame=id=>{q.delete(id);c(id)};w.__noveoDrawFrame=()=>{const a=[...q];q.clear();const t=performance.now();for(const[id,f]of a){c(id);try{f(t)}catch(e){setTimeout(()=>{throw e})}}return a.length}})()</script>`;

type Pumped = Window & { __noveoDrawFrame?: () => number };

/**
 * Before a screenshot: if the preview has a canvas and isn't drawing frames (a hidden tab or
 * panel), draws up to three of its frames by hand. True when it had to.
 */
export async function drawFrames(w: Window): Promise<boolean> {
  const draw = (w as Pumped).__noveoDrawFrame;
  if (!draw || !w.document.querySelector("canvas")) return false;
  const drawing = await new Promise<boolean>((done) => {
    const t = setTimeout(() => done(false), 150);
    w.requestAnimationFrame(() => { clearTimeout(t); done(true); });
  });
  if (drawing) return false;
  for (let i = 0; i < 3 && draw() > 0; i++) await new Promise((r) => setTimeout(r, 30));
  return true;
}
