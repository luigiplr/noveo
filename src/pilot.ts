// The agent's hands and eyes on the side panel: a visible cursor (after cua-driver's
// agent cursor: an arrow with the session badge beneath it, moving on one arc with a
// small follow-through), and the page actions behind the v0id-browser MCP server
// (src/mcp/browserServer.ts). The panel is same-origin in every lane, so actions run on
// real DOM elements of the preview iframe.
//
// Like cua-driver, a read (snapshot) numbers the page's interactive elements; actions take
// an element_index (or element_token "<snapshot_id>:<index>") from the latest snapshot, or
// x,y in screenshot pixels (= the preview's viewport CSS pixels).
import { frameScale } from "./ui/previewDevice";
import { previewQuietMs } from "./bridge";
// modern-screenshot loads with the first screenshot (get_window_state), not the page.
const domToPng = async (node: Node, options?: import("modern-screenshot").Options) => (await import("modern-screenshot")).domToPng(node, options);

let pane: HTMLElement;
let frame: HTMLIFrameElement;
let cursor: HTMLDivElement;
let badgeText: HTMLSpanElement;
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

// A soft dart with its tip at (3, 3), lit from the tip (cua-driver's pointer). The stops take
// their colour by style: a stop-color attribute doesn't resolve var(), and the dart drew empty.
const CURSOR_SVG = `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
  <defs><linearGradient id="pilot-fill" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" style="stop-color: color-mix(in oklch, var(--pilot) 70%, white)"/><stop offset="1" style="stop-color: var(--pilot)"/>
  </linearGradient></defs>
  <path d="M3 3 L22.5 10.6 Q14.6 14.6 10.6 22.5 Z" fill="url(#pilot-fill)" stroke="#fff" stroke-width="1.75" stroke-linejoin="round"/>
</svg>`;

export function mountPilot(paneEl: HTMLElement, frameEl: HTMLIFrameElement) {
  pane = paneEl;
  frame = frameEl;
  cursor = document.createElement("div");
  cursor.className = "pilot";
  cursor.hidden = true;
  cursor.innerHTML = `${CURSOR_SVG}<div class="pilot-badge"><span></span></div>`;
  badgeText = cursor.querySelector(".pilot-badge span")!;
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
  const badge = badgeText.parentElement!;
  const bw = badge.offsetWidth, bh = badge.offsetHeight;
  if (!bw) return;
  const W = pane.clientWidth, H = pane.clientHeight, gap = 12;
  const right = x + 15 + bw + gap > W, roomRight = x + 15 + bw + gap + 40 < W;
  const below = y + 25 + bh + gap > H, roomBelow = y + 25 + bh + gap + 30 < H;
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

/** Shows what the agent is doing beneath its cursor. */
export function say(text: string) {
  if (!cursor) return;
  badgeText.textContent = text;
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
  if (!shown) say(badgeText.textContent || "");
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

function ripple() {
  const r = document.createElement("div");
  r.className = "pilot-ripple";
  r.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  pane.append(r);
  setTimeout(() => r.remove(), 600);
  if (!cursor.hidden) trail?.burst(pos.x + 3, pos.y + 3);
  cursor.classList.add("press");
  setTimeout(() => cursor.classList.remove("press"), 140);
}

// --- the page -----------------------------------------------------------------------
const doc = () => frame.contentDocument!;
const win = () => frame.contentWindow as Window & typeof globalThis;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Viewport (screenshot) pixels of the preview to the cursor's pane coordinates (a Tablet or Phone frame can be scaled down). */
function toPane(x: number, y: number) {
  const f = frame.getBoundingClientRect(), p = pane.getBoundingClientRect(), s = frameScale(frame);
  return { x: f.left - p.left + (frame.clientLeft + x) * s, y: f.top - p.top + (frame.clientTop + y) * s };
}
const glide = (x: number, y: number) => {
  const p = toPane(x, y);
  return moveTo(p.x, p.y);
};

/** Errors carry a cua-driver-style code first, so the model can tell them apart. */
export class PilotError extends Error {
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

/**
 * Waits (up to `ms`) until the preview shows a page worth looking at: its document loaded, no
 * preview request in flight for a moment, something painted, fonts in, and two frames drawn.
 * The bridge's page for a dev server that refused counts as settled: that is the state to report.
 * Resolves false when it ran out of time (the page still loading).
 */
export async function settle(ms = 10_000): Promise<boolean> {
  const until = performance.now() + ms;
  const painted = () => {
    try {
      const d = frame?.contentDocument;
      if (!d?.body || d.readyState !== "complete") return false;
      if (d.documentElement.hasAttribute("data-v0id-preview-down")) return true;
      const shown = d.body.innerText.trim() !== "" || !!d.body.querySelector("img, canvas, svg, video");
      return shown && previewQuietMs() >= 300;
    } catch {
      return false;
    }
  };
  while (!painted()) {
    if (performance.now() > until) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  try { await Promise.race([frame.contentDocument?.fonts.ready, new Promise((r) => setTimeout(r, 1000))]); } catch {}
  const w = frame.contentWindow;
  if (w) await new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r)));
  return true;
}

function ready() {
  if (!frame?.contentDocument?.body) throw new PilotError("no_page", "the preview has no page loaded yet; write the app or call navigate first.");
}

const tagOf = (el: Element) => el.tagName.toLowerCase();

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  const s = win().getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) !== 0;
}

const INTERACTIVE = [
  "a[href]", "button", "input:not([type=hidden])", "textarea", "select", "summary",
  "[role=button]", "[role=link]", "[role=tab]", "[role=checkbox]", "[role=radio]", "[role=switch]", "[role=menuitem]",
  "[role=option]", "[role=combobox]", "[role=textbox]", "[role=slider]", "[role=searchbox]",
  "[contenteditable='']", "[contenteditable=true]", "[tabindex]:not([tabindex='-1'])", "[onclick]",
].join(", ");
const LANDMARKS = "h1, h2, h3";

function roleOf(el: Element): string {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  const tag = tagOf(el);
  if (tag === "a") return "link";
  if (tag === "button" || tag === "summary") return "button";
  if (tag === "select") return (el as HTMLSelectElement).multiple ? "listbox" : "combobox";
  if (tag === "textarea") return "textbox";
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "input") {
    const t = (el as HTMLInputElement).type;
    if (t === "checkbox" || t === "radio") return t;
    if (t === "range") return "slider";
    if (["submit", "button", "reset", "image"].includes(t)) return "button";
    if (t === "search") return "searchbox";
    return "textbox";
  }
  if ((el as HTMLElement).isContentEditable) return "textbox";
  return "generic";
}

const clean = (s: string | null | undefined, max = 80) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function labelOf(el: Element): string {
  const d = doc();
  const aria = el.getAttribute("aria-label");
  if (aria) return clean(aria);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => d.getElementById(id)?.textContent ?? "").join(" ");
    if (clean(t)) return clean(t);
  }
  const e = el as HTMLInputElement;
  if (["input", "textarea", "select"].includes(tagOf(el))) {
    if (["submit", "button", "reset"].includes(e.type)) return clean(e.value);
    const forLabel = e.id ? d.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.textContent : "";
    const wrap = el.closest("label");
    const wrapText = wrap ? [...wrap.childNodes].filter((n) => n !== el && !(n as Element).contains?.(el)).map((n) => n.textContent ?? "").join(" ") : "";
    return clean(forLabel) || clean(wrapText) || clean(e.placeholder) || clean(el.getAttribute("title")) || clean(e.name);
  }
  const text = clean((el as HTMLElement).innerText);
  if (text) return text;
  const img = el.querySelector("img[alt], svg[aria-label]");
  return clean(img?.getAttribute("alt") || img?.getAttribute("aria-label") || el.getAttribute("title"));
}

function valueOf(el: Element): string | undefined {
  const tag = tagOf(el);
  const e = el as HTMLInputElement;
  if (tag === "input" && (e.type === "checkbox" || e.type === "radio")) return e.checked ? "checked" : "unchecked";
  if (tag === "input" && ["submit", "button", "reset", "image"].includes(e.type)) return undefined;
  if (tag === "input" && e.type === "password") return e.value ? "•".repeat(Math.min(8, e.value.length)) : "";
  if (tag === "input" || tag === "textarea") return clean(e.value, 120);
  if (tag === "select") return clean([...(el as HTMLSelectElement).selectedOptions].map((o) => o.text).join(", "));
  const checked = el.getAttribute("aria-checked");
  if (checked) return checked === "true" ? "checked" : "unchecked";
  const now = el.getAttribute("aria-valuenow");
  if (now) return now;
  if ((el as HTMLElement).isContentEditable) return clean((el as HTMLElement).innerText, 120);
  return undefined;
}

function statesOf(el: Element): string[] {
  const out: string[] = [];
  const e = el as HTMLInputElement;
  if (e.disabled || el.getAttribute("aria-disabled") === "true") out.push("disabled");
  if (doc().activeElement === el) out.push("focused");
  if (el.getAttribute("aria-expanded")) out.push(el.getAttribute("aria-expanded") === "true" ? "expanded" : "collapsed");
  if (el.getAttribute("aria-selected") === "true") out.push("selected");
  if (e.required) out.push("required");
  if (tagOf(el) === "a") {
    const href = el.getAttribute("href");
    if (href) out.push(`href=${href.slice(0, 60)}`);
  }
  return out;
}

export type PilotElement = {
  element_index: number;
  element_token: string;
  role: string;
  label: string;
  value?: string;
  states: string[];
  /** Viewport (screenshot) pixels. */
  frame: { x: number; y: number; w: number; h: number };
  offscreen: boolean;
};

type Snapshot = { id: string; document: Document; route: string; els: Element[] };
let snap: Snapshot | null = null;
let snapSeq = 0;

function row(e: PilotElement) {
  const f = e.frame;
  const v = e.value !== undefined ? ` value="${e.value}"` : "";
  const st = e.states.length ? ` ${e.states.join(" ")}` : "";
  return `[${e.element_index}] ${e.role}${e.label ? ` "${e.label}"` : ""}${v} (${f.x}, ${f.y}, ${f.w}x${f.h})${e.offscreen ? " offscreen" : ""}${st}`;
}

function describeEl(el: Element) {
  const i = snap && snap.document === el.ownerDocument ? snap.els.indexOf(el) : -1;
  const label = labelOf(el);
  return `${i >= 0 ? `[${i}] ` : ""}${roleOf(el)}${label ? ` "${label}"` : ""}`;
}

/** The app route the panel shows: its iframe serves the app under /preview (turbo) or /instant. */
function route() {
  const p = win().location.pathname;
  for (const base of ["/preview", "/instant"]) if (p === base || p.startsWith(base + "/")) return p.slice(base.length) || "/";
  return p;
}

function pageText(max = 600) {
  return (doc().body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

/** After an action: where the page is now, in a few lines (get_window_state shows the rest). */
function after(lead: string) {
  const a = doc().activeElement;
  const v = a ? valueOf(a) : undefined;
  const focus = a && a !== doc().body ? `\nFocused: ${describeEl(a)}${v !== undefined ? ` value="${v}"` : ""}` : "";
  return `${lead}\nRoute: ${route()}${focus}\nPage text now:\n${pageText(500)}`;
}

export type WindowStateOptions = { query?: string; include_screenshot?: boolean; max_elements?: number };
export type WindowState = { snapshot_id: string; route: string; text: string; elements: PilotElement[]; image?: { mimeType: string; data: string } };

/** cua-driver's get_window_state for the preview: a screenshot of the viewport and its numbered elements. */
export async function windowState(opts: WindowStateOptions = {}): Promise<WindowState> {
  ready();
  // Looking moves nothing: the cursor stays where it last acted.
  say("looking");
  // A page still loading (just navigated, compiling) would be a blank shot: wait for it to paint.
  const settled = await settle();
  ready();
  const d = doc(), w = win();
  const vw = w.innerWidth, vh = w.innerHeight;
  const els: Element[] = [];
  for (const el of d.querySelectorAll(`${INTERACTIVE}, ${LANDMARKS}`)) {
    if (!visible(el)) continue;
    // A generic clickable inside an indexed control (an icon in a button) is the same target.
    if (roleOf(el) === "generic" && els.some((p) => p.contains(el))) continue;
    els.push(el);
  }
  const id = `s${(++snapSeq).toString(16).padStart(8, "0")}`;
  snap = { id, document: d, route: route(), els };
  const all: PilotElement[] = els.map((el, i) => {
    const r = el.getBoundingClientRect();
    return {
      element_index: i,
      element_token: `${id}:${i}`,
      role: roleOf(el),
      label: labelOf(el),
      value: valueOf(el),
      states: statesOf(el),
      frame: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      offscreen: r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw,
    };
  });
  const terms = opts.query?.toLowerCase().split("|").map((s) => s.trim()).filter(Boolean);
  const matching = terms?.length ? all.filter((e) => terms.some((t) => row(e).toLowerCase().includes(t))) : all;
  const max = Math.max(1, opts.max_elements ?? 150);
  const listed = matching.slice(0, max);

  let image: WindowState["image"];
  if (opts.include_screenshot !== false) {
    const sx = w.scrollX, sy = w.scrollY;
    const png = await domToPng(d.documentElement, {
      width: vw,
      height: vh,
      scale: 1,
      backgroundColor: w.getComputedStyle(d.body).backgroundColor || "#fff",
      // The visible viewport, like a window screenshot: shift the clone by the scroll offset.
      ...(sx || sy ? { style: { transform: `translate(${-sx}px, ${-sy}px)` } } : {}),
    });
    image = { mimeType: "image/png", data: png.slice(png.indexOf(",") + 1) };
  }

  const head = [
    `snapshot_id: ${id} · route ${snap.route} · viewport ${vw}x${vh}, scrolled ${Math.round(w.scrollX)},${Math.round(w.scrollY)} of ${d.documentElement.scrollWidth}x${d.documentElement.scrollHeight}`,
    `${image ? "Screenshot: the visible viewport, 1 px = 1 CSS px. " : ""}Frames are (x, y, width x height) in those pixels.`,
    terms?.length ? `${matching.length} of ${all.length} elements match "${opts.query}".` : `${all.length} elements${listed.length < all.length ? `, first ${listed.length} shown (raise max_elements or use query)` : ""}.`,
    `Act with element_index (valid for this snapshot only) or x,y.`,
    ...(settled ? [] : ["The page was still loading after 10 s: this shows it mid-load. Call check_preview, or get_window_state again."]),
  ].join("\n");
  const text = `${head}\n\n${listed.map(row).join("\n") || "(no interactive elements)"}\n\nPage text:\n${pageText()}`;
  return { snapshot_id: id, route: snap.route, text, elements: listed, image };
}

export type Target = { element_index?: number; element_token?: string; x?: number; y?: number };

/** The element an action names, from the latest snapshot; stale indices are refused like cua-driver's tokens. */
function element(t: Target): Element | null {
  let index = t.element_index;
  if (t.element_token !== undefined) {
    const m = /^(s[0-9a-f]{8}):(\d+)$/.exec(t.element_token);
    if (!m) throw new PilotError("invalid_element_token", `"${t.element_token}" is not <snapshot_id>:<index>.`);
    if (m[1] !== snap?.id) throw new PilotError("stale_element_token", `${t.element_token} is from an older snapshot (latest is ${snap?.id ?? "none"}); call get_window_state again.`);
    index = Number(m[2]);
  }
  if (index === undefined || index === null) return null;
  if (!snap) throw new PilotError("no_snapshot", "call get_window_state first: element_index refers to its numbered elements.");
  const el = snap.els[index];
  if (!el) throw new PilotError("element_not_found", `element_index ${index} is not in snapshot ${snap.id} (0-${snap.els.length - 1}).`);
  if (snap.document !== doc() || !el.isConnected)
    throw new PilotError("stale_element_token", `element_index ${index} of snapshot ${snap.id} is no longer on the page (it re-rendered or navigated); call get_window_state again.`);
  return el;
}

/** Brings an element into view and returns the point to aim at, in viewport pixels. */
async function pointOf(el: Element) {
  let r = el.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > win().innerHeight || r.right > win().innerWidth) {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
    await sleep(30);
    r = el.getBoundingClientRect();
  }
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

type Hit = { el: Element | null; x: number; y: number };

/** Moves the cursor to a target: an element (by index/token) or x,y. */
async function aim(t: Target, required: true): Promise<Hit>;
async function aim(t: Target, required: false): Promise<Hit | null>;
async function aim(t: Target, required: boolean): Promise<Hit | null> {
  const el = element(t);
  if (el) {
    const p = await pointOf(el);
    await glide(p.x, p.y);
    return { el, ...p };
  }
  if (typeof t.x === "number" && typeof t.y === "number") {
    await glide(t.x, t.y);
    return { el: doc().elementFromPoint(t.x, t.y), x: t.x, y: t.y };
  }
  if (required) throw new PilotError("missing_target", "pass element_index (or element_token) from get_window_state, or x and y.");
  return null;
}

type Mods = { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean };
const NO_MODS: Mods = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
function mods(list: string[] | undefined): Mods {
  const m = new Set((list ?? []).map((s) => s.toLowerCase()));
  return {
    ctrlKey: m.has("ctrl") || m.has("control"),
    shiftKey: m.has("shift"),
    altKey: m.has("option") || m.has("alt"),
    metaKey: m.has("cmd") || m.has("command") || m.has("meta"),
  };
}

function mouse(el: Element, type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  const W = win();
  const pointer = type.startsWith("pointer");
  const Ctor = type === "wheel" ? W.WheelEvent : pointer ? W.PointerEvent : W.MouseEvent;
  const bubbles = !/enter$|leave$/.test(type);
  return el.dispatchEvent(
    new Ctor(type, {
      bubbles, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: /down/.test(type) ? 1 : 0, view: W,
      ...(pointer ? { pointerId: 1, pointerType: "mouse", isPrimary: true } : {}),
      ...extra,
    }),
  );
}

let hovered: Element | null = null;
function hover(el: Element | null, x: number, y: number) {
  if (hovered && hovered !== el && hovered.isConnected) for (const t of ["pointerout", "pointerleave", "mouseout", "mouseleave"]) mouse(hovered, t, x, y);
  if (el && el !== hovered) for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter"]) mouse(el, t, x, y);
  if (el) for (const t of ["pointermove", "mousemove"]) mouse(el, t, x, y);
  hovered = el;
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex='-1']), [contenteditable=''], [contenteditable=true]";

function focusAt(el: Element) {
  const target = (el.closest(FOCUSABLE) ?? el) as HTMLElement;
  target.focus?.({ preventScroll: true });
}

export type ClickInput = Target & { button?: "left" | "right" | "middle"; count?: number; modifier?: string[] };

export async function click(input: ClickInput): Promise<string> {
  ready();
  const named = element(input);
  say(`click ${named ? labelOf(named).slice(0, 28) || roleOf(named) : `${input.x},${input.y}`}`);
  const hit = await aim(input, true);
  const el = hit.el;
  if (!el) throw new PilotError("nothing_at_point", `nothing at ${hit.x},${hit.y}.`);
  if ((el as HTMLButtonElement).disabled) throw new PilotError("element_disabled", `${describeEl(el)} is disabled.`);
  const m = mods(input.modifier);
  const button = input.button === "right" ? 2 : input.button === "middle" ? 1 : 0;
  ripple();
  hover(el, hit.x, hit.y);
  const count = Math.max(1, Math.min(3, input.count ?? 1));
  for (let i = 1; i <= count; i++) {
    mouse(el, "pointerdown", hit.x, hit.y, { ...m, button, detail: i });
    mouse(el, "mousedown", hit.x, hit.y, { ...m, button, detail: i });
    if (i === 1) focusAt(el);
    mouse(el, "pointerup", hit.x, hit.y, { ...m, button, detail: i });
    mouse(el, "mouseup", hit.x, hit.y, { ...m, button, detail: i });
    // A dispatched click runs the element's activation behaviour: links follow, submit buttons submit, checkboxes toggle.
    if (button === 0) mouse(el, "click", hit.x, hit.y, { ...m, detail: i });
    else if (button === 2) mouse(el, "contextmenu", hit.x, hit.y, { ...m, button });
    else mouse(el, "auxclick", hit.x, hit.y, { ...m, button });
  }
  if (count === 2 && button === 0) mouse(el, "dblclick", hit.x, hit.y, { ...m, detail: 2 });
  await sleep(350);
  return after(`Clicked ${describeEl(el)} at ${hit.x},${hit.y}${count > 1 ? ` ×${count}` : ""}.`);
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
const TEXT_INPUTS = new Set(["text", "search", "email", "url", "tel", "password", "number", "date", "time", "datetime-local", "month", "week", "color", ""]);
function textField(el: Element | null): TextField | null {
  if (!el) return null;
  const tag = tagOf(el);
  if (tag === "textarea") return el as TextField;
  if (tag === "input" && TEXT_INPUTS.has((el as HTMLInputElement).type)) return el as TextField;
  return null;
}
const editable = (el: Element | null): el is HTMLElement => !!el && !!(el as HTMLElement).isContentEditable;

/** Sets a field's value the way React notices: the native setter, then an input event. */
function setNative(el: TextField, value: string) {
  const W = win();
  const proto = tagOf(el) === "textarea" ? W.HTMLTextAreaElement.prototype : W.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new W.InputEvent("input", { bubbles: true, inputType: "insertText" }));
}

function selection(el: TextField): [number, number] {
  try {
    if (el.selectionStart !== null && el.selectionEnd !== null) return [el.selectionStart, el.selectionEnd];
  } catch {}
  return [el.value.length, el.value.length];
}

function caret(el: TextField, at: number) {
  try { el.setSelectionRange(at, at); } catch {}
}

/** Inserts text at the field's selection (or its end, for inputs without a selection API). */
function insert(el: Element, text: string) {
  const field = textField(el);
  if (field) {
    const [a, b] = selection(field);
    setNative(field, field.value.slice(0, a) + text + field.value.slice(b));
    caret(field, a + text.length);
    return true;
  }
  if (editable(el)) {
    // Deprecated, and still the only way to type into a contenteditable that fires input events and keeps undo.
    // oxlint-disable-next-line typescript/no-deprecated
    el.ownerDocument.execCommand("insertText", false, text);
    return true;
  }
  return false;
}

function key(el: Element, type: "keydown" | "keyup" | "keypress", k: string, m: Mods = NO_MODS) {
  const code = k.length === 1 ? (/[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : /\d/.test(k) ? `Digit${k}` : k === " " ? "Space" : "") : k;
  return el.dispatchEvent(new (win().KeyboardEvent)(type, { key: k, code, bubbles: true, cancelable: true, composed: true, ...m }));
}

export type TypeInput = Target & { text: string; delay_ms?: number };

export async function typeText(input: TypeInput): Promise<string> {
  ready();
  const text = input.text ?? "";
  say(`type "${text.slice(0, 24)}"`);
  const hit = await aim(input, false);
  if (hit?.el) {
    ripple();
    focusAt(hit.el);
  }
  const el = doc().activeElement;
  if (!el || el === doc().body || (!textField(el) && !editable(el)))
    throw new PilotError("no_text_target", `${el && el !== doc().body ? describeEl(el) : "nothing"} has keyboard focus, and it is not a text field. Pass the field's element_index.`);
  if (!hit) {
    const p = await pointOf(el);
    await glide(p.x, p.y);
  }
  const pace = input.delay_ms ?? (text.length > 40 ? 4 : 18);
  for (const ch of text) {
    if (key(el, "keydown", ch)) {
      key(el, "keypress", ch);
      insert(el, ch);
    }
    key(el, "keyup", ch);
    if (pace) await sleep(pace);
  }
  el.dispatchEvent(new (win().Event)("change", { bubbles: true }));
  return after(`Typed ${Array.from(text).length} characters into ${describeEl(el)}.`);
}

export type SetValueInput = Target & { value: string };

export async function setValue(input: SetValueInput): Promise<string> {
  ready();
  const el = element(input);
  if (!el) throw new PilotError("missing_target", "set_value needs element_index (or element_token) from get_window_state.");
  say(`set ${labelOf(el).slice(0, 20) || roleOf(el)}`);
  const p = await pointOf(el);
  await glide(p.x, p.y);
  ripple();
  const W = win();
  const tag = tagOf(el);
  const want = String(input.value ?? "");
  if (tag === "select") {
    const sel = el as HTMLSelectElement;
    const opt = [...sel.options].find((o) => o.value.toLowerCase() === want.toLowerCase() || o.text.trim().toLowerCase() === want.toLowerCase());
    if (!opt) throw new PilotError("value_not_found", `no option "${want}" in ${describeEl(el)}; options: ${[...sel.options].map((o) => `"${o.text.trim()}"`).join(", ")}.`);
    sel.focus();
    Object.getOwnPropertyDescriptor(W.HTMLSelectElement.prototype, "value")!.set!.call(sel, opt.value);
    sel.dispatchEvent(new W.Event("input", { bubbles: true }));
    sel.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (tag === "input" && ["checkbox", "radio"].includes((el as HTMLInputElement).type)) {
    const box = el as HTMLInputElement;
    const on = !/^(false|0|off|no|unchecked)$/i.test(want.trim());
    if (box.checked !== on) mouse(box, "click", p.x, p.y);
  } else if (tag === "input" && (el as HTMLInputElement).type === "range") {
    setNative(el as TextField, want);
    el.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (textField(el)) {
    (el as HTMLElement).focus();
    setNative(el as TextField, want);
    el.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (editable(el)) {
    el.focus();
    el.textContent = want;
    el.dispatchEvent(new W.InputEvent("input", { bubbles: true }));
  } else {
    throw new PilotError("not_settable", `${describeEl(el)} has no value to set; use click or type_text.`);
  }
  await sleep(200);
  return after(`Set ${describeEl(el)} to "${valueOf(el) ?? want}".`);
}

const KEY_NAMES: Record<string, string> = {
  return: "Enter", enter: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: " ", spacebar: " ",
  backspace: "Backspace", delete: "Delete", del: "Delete", forwarddelete: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
  arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft", arrowright: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
};
const normKey = (k: string) => KEY_NAMES[k.toLowerCase()] ?? (/^f\d{1,2}$/i.test(k) ? k.toUpperCase() : k);

function tabTo(from: Element, back: boolean) {
  const list = [...doc().querySelectorAll(FOCUSABLE)].filter((e) => visible(e)) as HTMLElement[];
  if (!list.length) return;
  const i = list.indexOf(from as HTMLElement);
  const next = list[(i + (back ? -1 : 1) + list.length) % list.length];
  next.focus();
}

/** What a real key press would do by default (synthetic key events do nothing on their own). */
function defaultAction(el: Element, k: string, m: Mods) {
  const field = textField(el);
  const tag = tagOf(el);
  const role = roleOf(el);
  const command = m.ctrlKey || m.metaKey;
  const W = win();
  if (k === "Tab") return tabTo(el, m.shiftKey);
  if (k === "Enter") {
    if (tag === "textarea" || editable(el)) return void insert(el, "\n");
    if (field && (el as HTMLInputElement).form) return (el as HTMLInputElement).form!.requestSubmit();
    if (["button", "link"].includes(role) || tag === "summary") return (el as HTMLElement).click();
    return;
  }
  if (k === " ") {
    if (field || editable(el)) return void insert(el, " ");
    if (["button", "checkbox", "radio", "switch"].includes(role) || tag === "summary") return (el as HTMLElement).click();
    return W.scrollBy({ top: (m.shiftKey ? -0.85 : 0.85) * W.innerHeight });
  }
  if (tag === "select" && (k === "ArrowDown" || k === "ArrowUp")) {
    const sel = el as HTMLSelectElement;
    const i = Math.max(0, Math.min(sel.options.length - 1, sel.selectedIndex + (k === "ArrowDown" ? 1 : -1)));
    if (i !== sel.selectedIndex) {
      sel.selectedIndex = i;
      sel.dispatchEvent(new W.Event("input", { bubbles: true }));
      sel.dispatchEvent(new W.Event("change", { bubbles: true }));
    }
    return;
  }
  if (field) {
    const [a, b] = selection(field);
    if (command && k.toLowerCase() === "a") return field.select();
    if (k === "Backspace" || k === "Delete") {
      const [s, e] = a !== b ? [a, b] : k === "Backspace" ? [Math.max(0, a - 1), a] : [a, Math.min(field.value.length, a + 1)];
      setNative(field, field.value.slice(0, s) + field.value.slice(e));
      return caret(field, s);
    }
    if (k === "ArrowLeft") return caret(field, Math.max(0, a - 1));
    if (k === "ArrowRight") return caret(field, Math.min(field.value.length, b + 1));
    if (k === "Home") return caret(field, 0);
    if (k === "End") return caret(field, field.value.length);
    if (k.length === 1 && !command) return void insert(el, m.shiftKey ? k.toUpperCase() : k);
    return;
  }
  if (editable(el)) {
    // The same as insertText above: no other way keeps the editor's input events and undo.
    // oxlint-disable-next-line typescript/no-deprecated
    if (k === "Backspace") return void el.ownerDocument.execCommand("delete");
    // oxlint-disable-next-line typescript/no-deprecated
    if (k === "Delete") return void el.ownerDocument.execCommand("forwardDelete");
    if (k.length === 1 && !command) return void insert(el, k);
    return;
  }
  const step: Record<string, number> = { ArrowDown: 40, ArrowUp: -40, PageDown: W.innerHeight * 0.85, PageUp: -W.innerHeight * 0.85 };
  if (k in step) return W.scrollBy({ top: step[k] });
  if (k === "Home") return W.scrollTo({ top: 0 });
  if (k === "End") return W.scrollTo({ top: doc().documentElement.scrollHeight });
}

export type PressInput = Target & { key: string; modifiers?: string[] };

export async function pressKey(input: PressInput): Promise<string> {
  ready();
  const k = normKey(input.key || "Enter");
  const m = mods(input.modifiers);
  const combo = [...(input.modifiers ?? []), k === " " ? "Space" : k].join("+");
  say(`press ${combo}`);
  const hit = await aim(input, false);
  if (hit?.el) focusAt(hit.el);
  const el = (doc().activeElement ?? doc().body) as HTMLElement;
  if (!hit && el !== doc().body) {
    const p = await pointOf(el);
    await glide(p.x, p.y);
  }
  const go = key(el, "keydown", k, m);
  if (go && k.length === 1) key(el, "keypress", k, m);
  if (go) defaultAction(el, k, m);
  key(el, "keyup", k, m);
  await sleep(350);
  return after(`Pressed ${combo} on ${el === doc().body ? "the page" : describeEl(el)}.`);
}

export type ScrollInput = Target & { direction?: "up" | "down" | "left" | "right"; amount?: number; by?: "line" | "page" };

function scrollable(el: Element | null): Element | null {
  const W = win();
  for (let e = el; e && e !== doc().documentElement && e !== doc().body; e = e.parentElement) {
    const s = W.getComputedStyle(e);
    if ((/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight) || (/(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth)) return e;
  }
  return null;
}

export async function scroll(input: ScrollInput): Promise<string> {
  ready();
  const dir = input.direction ?? "down";
  const amount = Math.max(1, Math.min(50, input.amount ?? 3));
  say(`scroll ${dir}`);
  const W = win();
  let hit = await aim(input, false);
  if (!hit) {
    const c = { x: Math.round(W.innerWidth / 2), y: Math.round(W.innerHeight / 2) };
    await glide(c.x, c.y);
    hit = { el: doc().elementFromPoint(c.x, c.y), ...c };
  }
  const box = scrollable(hit.el);
  const unit = input.by === "page" ? (box ? box.clientHeight : W.innerHeight) * 0.85 : 100;
  const d = amount * unit;
  const [dx, dy] = dir === "down" ? [0, d] : dir === "up" ? [0, -d] : dir === "right" ? [d, 0] : [-d, 0];
  if (hit.el) mouse(hit.el, "wheel", hit.x, hit.y, { deltaX: dx, deltaY: dy });
  (box ?? W).scrollBy({ left: dx, top: dy, behavior: "smooth" });
  await sleep(450);
  const where = box
    ? `${describeEl(box)} scrolled to ${Math.round(box.scrollLeft)},${Math.round(box.scrollTop)} of ${box.scrollWidth}x${box.scrollHeight}`
    : `page scrolled to ${Math.round(W.scrollX)},${Math.round(W.scrollY)} of ${doc().documentElement.scrollWidth}x${doc().documentElement.scrollHeight}`;
  return `Scrolled ${dir} ${amount} ${input.by ?? "line"}${amount > 1 ? "s" : ""}: ${where}. Frames moved; call get_window_state to see them.`;
}

export async function moveCursor(input: { x: number; y: number }): Promise<string> {
  ready();
  say(`move ${Math.round(input.x)},${Math.round(input.y)}`);
  await glide(input.x, input.y);
  const el = doc().elementFromPoint(input.x, input.y);
  hover(el, input.x, input.y);
  await sleep(200);
  return `Cursor at ${Math.round(input.x)},${Math.round(input.y)}${el ? `, hovering ${describeEl(el)}` : ""}.`;
}
