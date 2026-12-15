// The pilot's eyes on the preview (src/pilot.ts is its cursor): waiting for a page to settle,
// the page's interactive elements numbered in a snapshot (get_window_state), and the element or
// point an action targets. Reading a page is @noveo/page-snapshot's, which the WordPress host
// uses for its own frame too (src/wp/check.ts).
import { describeElements, geometry, interactiveElements, labelOf, pageText as textOf, roleOf, row, screenshot, settled, valueOf, type Geometry, type PageElement, type PageImage } from "@noveo/page-snapshot";
import { previewQuietMs } from "./bridge";
import { devKind } from "./linux";
import { glide, pilotFrame, say } from "./pilot";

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
export const settle = (ms = 10_000) =>
  settled(() => pilotFrame()?.contentDocument, {
    ms,
    quiet: () => previewQuietMs() >= 300,
    final: (d) => d.documentElement.hasAttribute("data-v0id-preview-down"),
  });

export function ready() {
  // A WordPress site runs in its own panel on the WordPress host's origin (src/wp/host.ts), out of
  // this frame's reach. get_window_state asks the host for it; acting on it isn't wired up.
  if (devKind() === "wordpress") throw new PilotError("wordpress", "this is a WordPress site, in its own panel on another origin: get_window_state shows it, but clicking and typing in it aren't available. Use navigate to open a page, and `wp` in the terminal to check what the code does.");
  const d = pilotFrame()?.contentDocument;
  // about:blank is the frame between pages (parked while a project's files swap, or before the first load).
  if (!d?.body || d.location.href === "about:blank") throw new PilotError("no_page", "the preview has no page loaded yet; write the app or call navigate first.");
}

type Snapshot = { id: string; document: Document; route: string; els: Element[] };
let snap: Snapshot | null = null;
let snapSeq = 0;
export const nextSnapshotId = () => `s${(++snapSeq).toString(16).padStart(8, "0")}`;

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

const pageText = (max = 600) => textOf(doc(), max);

/** After an action: where the page is now, in a few lines (get_window_state shows the rest). */
export function after(lead: string) {
  const a = doc().activeElement;
  const v = a ? valueOf(a) : undefined;
  const focus = a && a !== doc().body ? `\nFocused: ${describeEl(a)}${v !== undefined ? ` value="${v}"` : ""}` : "";
  return `${lead}\nRoute: ${route()}${focus}\nPage text now:\n${pageText(500)}`;
}

export type WindowStateOptions = { query?: string; include_screenshot?: boolean; max_elements?: number };
export type WindowState = { snapshot_id: string; route: string; text: string; elements: PageElement[]; image?: PageImage };

/**
 * get_window_state's answer from a page read anywhere (this preview, or the WordPress host's
 * frame): the elements filtered by `query` and `max_elements`, under a header line.
 */
export function stateOf(
  page: { id: string; route: string; geo: Geometry; elements: PageElement[]; text: string; image?: PageImage; settled: boolean; note?: string },
  opts: WindowStateOptions,
): WindowState {
  const { id, geo, elements: all, image } = page;
  const terms = opts.query?.toLowerCase().split("|").map((s) => s.trim()).filter(Boolean);
  const matching = terms?.length ? all.filter((e) => terms.some((t) => row(e).toLowerCase().includes(t))) : all;
  const listed = matching.slice(0, Math.max(1, opts.max_elements ?? 150));
  const head = [
    `snapshot_id: ${id} · route ${page.route} · viewport ${geo.vw}x${geo.vh}, scrolled ${geo.sx},${geo.sy} of ${geo.sw}x${geo.sh}`,
    `${image ? "Screenshot: the visible viewport, 1 px = 1 CSS px. " : ""}Frames are (x, y, width x height) in those pixels.`,
    terms?.length ? `${matching.length} of ${all.length} elements match "${opts.query}".` : `${all.length} elements${listed.length < all.length ? `, first ${listed.length} shown (raise max_elements or use query)` : ""}.`,
    page.note ?? "Act with element_index (valid for this snapshot only) or x,y.",
    ...(page.settled ? [] : ["The page was still loading after 10 s: this shows it mid-load. Call check_preview, or get_window_state again."]),
  ].join("\n");
  const text = `${head}\n\n${listed.map(row).join("\n") || "(no interactive elements)"}\n\nPage text:\n${page.text}`;
  return { snapshot_id: id, route: page.route, text, elements: listed, ...(image ? { image } : {}) };
}

/** cua-driver's get_window_state for the preview: a screenshot of the viewport and its numbered elements. */
export async function windowState(opts: WindowStateOptions = {}): Promise<WindowState> {
  if (devKind() === "wordpress") {
    snap = null;
    return (await import("@/wp/check")).siteWindowState(opts);
  }
  ready();
  // Looking moves nothing: the cursor stays where it last acted.
  say("looking");
  // A page still loading (just navigated, compiling) would be a blank shot: wait for it to paint.
  const ok = await settle();
  ready();
  const d = doc();
  const els = interactiveElements(d);
  const id = nextSnapshotId();
  snap = { id, document: d, route: route(), els };
  // A hidden tab or panel draws no frames: a canvas scene is drawn by hand for the shot (./previewPaint.ts).
  const drawn = opts.include_screenshot !== false && (await import("./previewPaint").then((m) => m.drawFrames(win())).catch(() => false));
  const image = opts.include_screenshot !== false ? await screenshot(d) : undefined;
  const state = stateOf({ id, route: snap.route, geo: geometry(d), elements: describeElements(els, id), text: pageText(), image, settled: ok }, opts);
  return drawn ? { ...state, text: `The preview is hidden from the user right now, so its canvas was drawn by hand for this screenshot; animation timing may differ.\n${state.text}` } : state;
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
