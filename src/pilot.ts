// The agent's hands and eyes on the side panel: a visible cursor (after cua-driver's
// agent cursor: an arrow with the session badge beneath it, moving on one arc with a
// small follow-through), and the actions behind the `browser` tool. The panel is
// same-origin in every lane, so actions run on real DOM elements.
import { domToPng } from "modern-screenshot";

const LABEL = "fx";
let pane: HTMLElement;
let frame: HTMLIFrameElement;
let cursor: HTMLDivElement;
let badgeText: HTMLSpanElement;
let pos = { x: 0, y: 0 };
let shown = false;
let hideTimer: number | undefined;

const CURSOR_SVG = `<svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
  <path d="M3 2.5 L3 24 L8.6 18.6 L12.4 27.2 L16.4 25.4 L12.7 17 L20.6 17 Z" fill="var(--pilot)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

export function mountPilot(paneEl: HTMLElement, frameEl: HTMLIFrameElement) {
  pane = paneEl;
  frame = frameEl;
  cursor = document.createElement("div");
  cursor.className = "pilot";
  cursor.hidden = true;
  cursor.innerHTML = `${CURSOR_SVG}<div class="pilot-badge"><b>${LABEL[0].toUpperCase()}</b><span></span></div>`;
  badgeText = cursor.querySelector(".pilot-badge span")!;
  pane.append(cursor);
  pos = { x: pane.clientWidth * 0.5, y: pane.clientHeight * 0.4 };
  place(pos.x, pos.y);
}

function place(x: number, y: number) {
  cursor.style.transform = `translate(${x}px, ${y}px)`;
}

/** Shows what the agent is doing beneath its cursor. */
export function say(text: string) {
  if (!cursor) return;
  badgeText.textContent = text;
  cursor.hidden = false;
  shown = true;
  clearTimeout(hideTimer);
}

/** Hides the cursor a moment after the agent stops. */
export function rest(after = 2500) {
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    cursor.hidden = true;
    shown = false;
  }, after);
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** One arc to (x, y) with a small follow-through, like cua-driver's signature_arc. */
export function moveTo(x: number, y: number): Promise<void> {
  if (!shown) say(badgeText.textContent || "");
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
      if (t < 1) requestAnimationFrame(step);
      else {
        pos = { x, y };
        place(x, y);
        done();
      }
    };
    requestAnimationFrame(step);
  });
}

function ripple() {
  const r = document.createElement("div");
  r.className = "pilot-ripple";
  r.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  pane.append(r);
  setTimeout(() => r.remove(), 600);
  cursor.classList.add("press");
  setTimeout(() => cursor.classList.remove("press"), 140);
}

// --- actions on the panel -----------------------------------------------------------
const doc = () => frame.contentDocument!;
const win = () => frame.contentWindow as Window & typeof globalThis;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  const s = win().getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
}

const INTERACTIVE = "button, a[href], input, textarea, select, summary, label, [role=button], [role=link], [role=tab], [role=checkbox], [contenteditable=true], [onclick]";

function describe(el: Element) {
  const tag = el.tagName.toLowerCase();
  const e = el as HTMLInputElement;
  const name = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || e.placeholder || e.value || e.name || "").trim().replace(/\s+/g, " ").slice(0, 60);
  const type = tag === "input" ? `[${e.type}]` : "";
  return `${tag}${type}${name ? ` "${name}"` : ""}`;
}

/** A CSS selector, the visible text (or label/placeholder) of an element, or "x,y". */
function find(target: string): Element | { x: number; y: number } {
  const xy = target.match(/^\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*$/);
  if (xy) return { x: Number(xy[1]), y: Number(xy[2]) };
  try {
    const el = doc().querySelector(target);
    if (el) return el;
  } catch {}
  const want = target.trim().toLowerCase().replace(/^["']|["']$/g, "");
  const all = [...doc().querySelectorAll(INTERACTIVE)].filter(visible);
  const text = (el: Element) => {
    const e = el as HTMLInputElement;
    const label = e.id ? doc().querySelector(`label[for="${CSS.escape(e.id)}"]`)?.textContent : "";
    return [el.getAttribute("aria-label"), (el as HTMLElement).innerText, e.placeholder, e.name, label, e.value]
      .filter(Boolean).map((s) => String(s).trim().toLowerCase().replace(/\s+/g, " "));
  };
  const exact = all.find((el) => text(el).includes(want));
  if (exact) return exact;
  const partial = all.find((el) => text(el).some((t) => t.includes(want)));
  if (partial) return partial;
  // Any visible element whose own text matches (e.g. a card to click).
  const any = [...doc().body.querySelectorAll("*")].filter((el) => visible(el) && (el as HTMLElement).innerText?.trim().toLowerCase() === want);
  if (any.length) return any[any.length - 1];
  throw new Error(`Nothing on the page matches "${target}". Take a screenshot to see the elements.`);
}

// Elements come from the panel's own window, so `instanceof Element` (this page's) is false.
const isEl = (v: unknown): v is Element => !!v && typeof (v as Element).getBoundingClientRect === "function";

async function aim(target: string): Promise<{ el: Element | null; x: number; y: number }> {
  const hit = find(target);
  if (!isEl(hit)) {
    await moveTo(hit.x, hit.y);
    return { el: doc().elementFromPoint(hit.x, hit.y), ...hit };
  }
  hit.scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
  await sleep(30);
  const r = hit.getBoundingClientRect();
  const x = r.left + Math.min(r.width / 2, 40), y = r.top + r.height / 2;
  await moveTo(x, y);
  return { el: hit, x, y };
}

function mouse(el: Element, type: string, x: number, y: number) {
  const W = win();
  const Ctor = type.startsWith("pointer") ? W.PointerEvent : W.MouseEvent;
  el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: W, ...(type.startsWith("pointer") ? { pointerId: 1, pointerType: "mouse", isPrimary: true } : {}) }));
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof win().HTMLTextAreaElement ? win().HTMLTextAreaElement.prototype : win().HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new (win().Event)("input", { bubbles: true }));
}

function pageText(max = 800) {
  return (doc().body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

/** The page's interactive elements with their centers, for the agent to aim at. */
function elements() {
  const out: string[] = [];
  for (const el of doc().querySelectorAll(INTERACTIVE)) {
    if (!visible(el) || out.length >= 40) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > win().innerHeight) continue;
    out.push(`${describe(el)} @ ${Math.round(r.left + r.width / 2)},${Math.round(r.top + r.height / 2)}`);
  }
  return out;
}

export type BrowserInput = { action: "screenshot" | "click" | "type" | "press" | "scroll" | "hover" | "goto"; target?: string; text?: string; key?: string; y?: number; path?: string };
export type BrowserResult = string | { type: "libfx.tool-result"; text: string; images: { type: "image"; mimeType: string; data: string }[] };

/** Runs one `browser` action on the panel. `goto` is handled by the caller (it knows the lane). */
export async function act(input: BrowserInput): Promise<BrowserResult> {
  if (!frame.contentDocument?.body) throw new Error("The panel has no page loaded yet.");
  switch (input.action) {
    case "screenshot": {
      say("looking");
      await moveTo(pane.clientWidth - 60, 40);
      const d = doc();
      const w = frame.clientWidth, h = Math.min(d.documentElement.scrollHeight, 2000);
      const png = await domToPng(d.documentElement, { width: w, height: h, scale: 1, backgroundColor: win().getComputedStyle(d.body).backgroundColor || "#fff" });
      const list = elements();
      return {
        type: "libfx.tool-result",
        text: `Screenshot of ${win().location.pathname} (${w}×${h}, 1 px = 1 CSS px; coordinates below are in the visible viewport, scrollY ${Math.round(win().scrollY)}).\nInteractive elements:\n${list.join("\n") || "(none)"}`,
        images: [{ type: "image", mimeType: "image/png", data: png.slice(png.indexOf(",") + 1) }],
      };
    }
    case "click": {
      say(`click ${input.target}`);
      const { el, x, y } = await aim(input.target ?? "");
      if (!el) throw new Error(`Nothing at ${x},${y}.`);
      ripple();
      for (const t of ["pointerover", "pointerenter", "mouseover", "pointerdown", "mousedown"]) mouse(el, t, x, y);
      (el as HTMLElement).focus?.();
      for (const t of ["pointerup", "mouseup"]) mouse(el, t, x, y);
      (el as HTMLElement).click();
      await sleep(350);
      return `Clicked ${describe(el)}. Page text now:\n${pageText()}`;
    }
    case "hover": {
      say(`hover ${input.target}`);
      const { el, x, y } = await aim(input.target ?? "");
      if (el) for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(el, t, x, y);
      await sleep(200);
      return `Hovering ${el ? describe(el) : `${x},${y}`}.`;
    }
    case "type": {
      say(`type "${(input.text ?? "").slice(0, 24)}"`);
      const { el, x, y } = await aim(input.target ?? "input, textarea");
      if (!el) throw new Error(`Nothing at ${x},${y}.`);
      ripple();
      const field = el as HTMLInputElement;
      field.focus();
      if (!("value" in field)) throw new Error(`${describe(el)} is not a text field.`);
      const text = input.text ?? "";
      let v = "";
      setValue(field, v);
      for (const ch of text) {
        v += ch;
        setValue(field, v);
        await sleep(text.length > 40 ? 4 : 18);
      }
      field.dispatchEvent(new (win().Event)("change", { bubbles: true }));
      return `Typed into ${describe(el)}.`;
    }
    case "press": {
      const key = input.key ?? "Enter";
      say(`press ${key}`);
      const el = (doc().activeElement ?? doc().body) as HTMLElement;
      const opts = { key, code: key, bubbles: true, cancelable: true };
      const go = el.dispatchEvent(new (win().KeyboardEvent)("keydown", opts));
      if (go && key === "Enter" && (el as HTMLInputElement).form) (el as HTMLInputElement).form!.requestSubmit();
      el.dispatchEvent(new (win().KeyboardEvent)("keyup", opts));
      await sleep(350);
      return `Pressed ${key} on ${describe(el)}. Page text now:\n${pageText()}`;
    }
    case "scroll": {
      say("scroll");
      win().scrollBy({ top: input.y ?? 400, behavior: "smooth" });
      await sleep(400);
      return `Scrolled to y=${Math.round(win().scrollY)} of ${doc().documentElement.scrollHeight}.`;
    }
    default:
      throw new Error(`Unknown action ${input.action}`);
  }
}
