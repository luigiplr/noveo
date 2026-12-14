// The pilot's eyes on the preview (src/pilot.ts is its cursor): waiting for a page to settle,
// the page's interactive elements numbered in a snapshot (get_window_state), and the element or
// point an action targets.
import { previewQuietMs } from "./bridge";
import { devKind } from "./linux";
import { glide, pilotFrame, say } from "./pilot";
// modern-screenshot loads with the first screenshot (get_window_state), not the page.
const domToPng = async (node: Node, options?: import("modern-screenshot").Options) => (await import("modern-screenshot")).domToPng(node, options);

export const doc = () => pilotFrame().contentDocument!;
export const win = () => pilotFrame().contentWindow as Window & typeof globalThis;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
      const d = pilotFrame()?.contentDocument;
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
  try { await Promise.race([pilotFrame().contentDocument?.fonts.ready, new Promise((r) => setTimeout(r, 1000))]); } catch {}
  const w = pilotFrame().contentWindow;
  if (w) await new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r)));
  return true;
}

export function ready() {
  // A WordPress site runs in its own panel on the WordPress host's origin (src/wp/host.ts), out of
  // this frame's reach: left to look here, the tools would read the unused Next.js frame's blank page.
  if (devKind() === "wordpress") throw new PilotError("wordpress", "this is a WordPress site, which runs on another origin: it can't be screenshotted or clicked from here. Use check_preview for the page's title and PHP errors, and `wp` in the terminal to read or check what the code does.");
  const d = pilotFrame()?.contentDocument;
  // about:blank is the frame between pages (parked while a project's files swap, or before the first load).
  if (!d?.body || d.location.href === "about:blank") throw new PilotError("no_page", "the preview has no page loaded yet; write the app or call navigate first.");
}

export const tagOf = (el: Element) => el.tagName.toLowerCase();

export function visible(el: Element) {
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

export function roleOf(el: Element): string {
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

export function labelOf(el: Element): string {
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

export function valueOf(el: Element): string | undefined {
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

type PilotElement = {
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

export function describeEl(el: Element) {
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
export function after(lead: string) {
  const a = doc().activeElement;
  const v = a ? valueOf(a) : undefined;
  const focus = a && a !== doc().body ? `\nFocused: ${describeEl(a)}${v !== undefined ? ` value="${v}"` : ""}` : "";
  return `${lead}\nRoute: ${route()}${focus}\nPage text now:\n${pageText(500)}`;
}

export type WindowStateOptions = { query?: string; include_screenshot?: boolean; max_elements?: number };
export type WindowState = { snapshot_id: string; route: string; text: string; elements: PilotElement[]; image?: { mimeType: string; data: string } };

/** A computed colour, unless it's transparent (a PNG over it would show as black in the transcript). */
const opaque = (c: string) => (!c || c === "transparent" || /^rgba\(.*,\s*0\)$/.test(c) ? null : c);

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
      backgroundColor: opaque(w.getComputedStyle(d.body).backgroundColor) ?? opaque(w.getComputedStyle(d.documentElement).backgroundColor) ?? "#fff",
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
export function element(t: Target): Element | null {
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
export async function pointOf(el: Element) {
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
export async function aim(t: Target, required: true): Promise<Hit>;
export async function aim(t: Target, required: false): Promise<Hit | null>;
export async function aim(t: Target, required: boolean): Promise<Hit | null> {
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
