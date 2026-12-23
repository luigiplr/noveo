// The agent's hands and eyes on the side panel: a visible cursor (after cua-driver's
// agent cursor: an arrow with the session badge beneath it, moving on one arc with a
// small follow-through), and the page actions behind the v0id-browser MCP server
// (src/mcp/browserServer.ts). The panel is same-origin in every lane, so actions run on
// real DOM elements of the preview iframe.
//
// Like cua-driver, a read (snapshot) numbers the page's interactive elements; actions take
// an element_index (or element_token "<snapshot_id>:<index>") from the latest snapshot, or
// x,y in screenshot pixels (= the preview's viewport CSS pixels).
//
// This file is the cursor; reading the page is pilotPage.ts, and acting on it pilotInput.ts.
import { frameScale } from "./ui/previewDevice";

let pane: HTMLElement;
let frame: HTMLIFrameElement;
let cursor: HTMLDivElement;
let badgeVerb: HTMLSpanElement;
let badgeTarget: HTMLElement;
/** The last thing said, so the cursor can show it again when it reappears. */
let said = "";
let pos = { x: 0, y: 0 };
let shown = false;
let hideTimer: number | undefined;
/** Off until the preview shows the app (PreviewPane): over the build's own scene the cursor points at nothing. */
let allowed = false;
/** The faint trail behind the tip (pilotTrail.ts, three), loaded with the first move. */
let trail: import("./pilotTrail").PilotTrail | null = null;
let trailLoad: Promise<unknown> | null = null;
const loadTrail = () => (trailLoad ??= import("./pilotTrail").then((m) => { trail = m.createPilotTrail(pane); }, () => {}));
/** The badge's side: "left" when the right edge is near, "up" when the bottom is (see place). */
let flipX = false, flipY = false;

// A dart with its tip at (3, 3), lit faintly from the tip (cua-driver's pointer). The stops take
// their colour by style: a stop-color attribute doesn't resolve var(), and the dart drew empty.
const CURSOR_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
  <defs><linearGradient id="pilot-fill" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" style="stop-color: color-mix(in oklch, var(--pilot) 82%, white)"/><stop offset="1" style="stop-color: var(--pilot)"/>
  </linearGradient></defs>
  <path d="M3 3 L20.5 9.8 Q13.6 13.4 9.8 20.5 Z" fill="url(#pilot-fill)" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
</svg>`;

export function mountPilot(paneEl: HTMLElement, frameEl: HTMLIFrameElement) {
  pane = paneEl;
  frame = frameEl;
  // A pane that mounts again has a trail and a cursor of its own.
  trail?.dispose();
  trail = trailLoad = null;
  cursor?.remove();
  cursor = document.createElement("div");
  cursor.className = "pilot";
  cursor.hidden = true;
  cursor.innerHTML = `${CURSOR_SVG}<div class="pilot-badge"><span></span><b></b></div>`;
  badgeVerb = cursor.querySelector(".pilot-badge span")!;
  badgeTarget = cursor.querySelector(".pilot-badge b")!;
  pane.append(cursor);
  pos = { x: pane.clientWidth * 0.5, y: pane.clientHeight * 0.4 };
  place(pos.x, pos.y);
}

function place(x: number, y: number) {
  cursor.style.transform = `translate(${x}px, ${y}px)`;
  if (!cursor.hidden) trail?.move(x + 3, y + 3); // the dart's tip is at (3, 3)
  fitBadge(x, y);
}

/**
 * Keeps the badge inside the pane: near the right edge it moves to the cursor's left, near the
 * bottom above it, and back when there is room again (CSS glides it across). A margin on the way
 * back keeps it from flickering on the line.
 */
function fitBadge(x: number, y: number) {
  const badge = badgeVerb.parentElement!;
  const bw = badge.offsetWidth, bh = badge.offsetHeight;
  if (!bw) return;
  const W = pane.clientWidth, H = pane.clientHeight, gap = 12;
  // The badge's offset from the tip, as in style.css (.pilot-badge left and top).
  const right = x + 14 + bw + gap > W, roomRight = x + 14 + bw + gap + 40 < W;
  const below = y + 20 + bh + gap > H, roomBelow = y + 20 + bh + gap + 30 < H;
  const fx = flipX ? !roomRight : right, fy = flipY ? !roomBelow : below;
  if (fx !== flipX) { flipX = fx; cursor.classList.toggle("flip-x", fx); }
  if (fy !== flipY) { flipY = fy; cursor.classList.toggle("flip-y", fy); }
}

/** Whether the cursor may show (PreviewPane: only once the preview shows the app). */
export function allowPilot(on: boolean) {
  if (on === allowed) return;
  allowed = on;
  if (!cursor) return;
  if (!on) { cursor.hidden = true; return; }
  if (shown) { cursor.hidden = false; fitBadge(pos.x, pos.y); }
}

/**
 * Shows what the agent is doing beneath its cursor: the first word is the verb, set lighter
 * than what it acts on ("Click" Tawny owl).
 */
export function say(text: string) {
  if (!cursor) return;
  said = text;
  const cut = text.indexOf(" ");
  const verb = cut < 0 ? text : text.slice(0, cut);
  badgeVerb.textContent = verb.charAt(0).toUpperCase() + verb.slice(1);
  badgeTarget.textContent = cut < 0 ? "" : text.slice(cut + 1);
  shown = true;
  clearTimeout(hideTimer);
  if (!allowed) return;
  cursor.hidden = false;
  fitBadge(pos.x, pos.y);
}

/** Hides the cursor a moment after the agent stops. */
export function rest(after = 2500) {
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    cursor.hidden = true;
    shown = false;
  }, after);
}

// The pane's own window paces the cursor: the main page can be hidden behind a popped-out preview.
const frameIn = (f: FrameRequestCallback) => (pane.ownerDocument.defaultView ?? window).requestAnimationFrame(f);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** One arc to (x, y) in pane coordinates with a small follow-through, like cua-driver's signature_arc. */
export function moveTo(x: number, y: number): Promise<void> {
  if (!cursor) return Promise.resolve();
  if (!shown) say(said);
  void loadTrail();
  const from = { ...pos };
  const dx = x - from.x, dy = y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) return Promise.resolve();
  const ms = Math.min(700, 260 + dist * 0.6);
  // Control point off to one side of the straight line: a gentle arc.
  const bend = Math.min(90, dist * 0.22);
  const cx = from.x + dx / 2 - (dy / dist) * bend;
  const cy = from.y + dy / 2 + (dx / dist) * bend;
  // Follow-through: overshoot along the arrival direction, then settle.
  const over = Math.min(10, dist * 0.04);
  const ux = (x - cx) / Math.hypot(x - cx, y - cy || 1), uy = (y - cy) / Math.hypot(x - cx, y - cy || 1);
  const dart = cursor.querySelector("svg")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  cursor.classList.add("moving");
  let last = { ...from };
  return new Promise((done) => {
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const e = easeInOut(t);
      let px = (1 - e) ** 2 * from.x + 2 * (1 - e) * e * cx + e ** 2 * x;
      let py = (1 - e) ** 2 * from.y + 2 * (1 - e) * e * cy + e ** 2 * y;
      // Overshoot peaks near the end, then returns to the target.
      const o = Math.sin(Math.PI * Math.max(0, (t - 0.75) / 0.25)) * over;
      px += ux * o;
      py += uy * o;
      place(px, py);
      // A slight lean into the motion: sideways speed tilts the dart a few degrees, easing back as it lands.
      if (!still) dart.style.rotate = `${Math.max(-12, Math.min(12, (px - last.x) * 0.9 - (py - last.y) * 0.25)).toFixed(1)}deg`;
      last = { x: px, y: py };
      if (t < 1) frameIn(step);
      else {
        pos = { x, y };
        place(x, y);
        dart.style.rotate = "";
        cursor.classList.remove("moving");
        done();
      }
    };
    frameIn(step);
  });
}

export function ripple() {
  const r = document.createElement("div");
  r.className = "pilot-ripple";
  r.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  pane.append(r);
  setTimeout(() => r.remove(), 600);
  if (!cursor.hidden) trail?.burst(pos.x + 3, pos.y + 3);
  cursor.classList.add("press");
  setTimeout(() => cursor.classList.remove("press"), 140);
}

/** Viewport (screenshot) pixels of the preview to the cursor's pane coordinates (a Tablet or Phone frame can be scaled down). */
function toPane(x: number, y: number) {
  const f = frame.getBoundingClientRect(), p = pane.getBoundingClientRect(), s = frameScale(frame);
  return { x: f.left - p.left + (frame.clientLeft + x) * s, y: f.top - p.top + (frame.clientTop + y) * s };
}
export const glide = (x: number, y: number) => {
  const p = toPane(x, y);
  return moveTo(p.x, p.y);
};

/** The preview's frame the pilot acts on (unset until mountPilot). */
export const pilotFrame = () => frame;
