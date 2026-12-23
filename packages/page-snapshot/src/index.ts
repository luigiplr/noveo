// A page as an agent sees it: its interactive elements numbered with their frames, its text,
// and a screenshot of the viewport. Plain DOM code over a Document, shared by Noveo's preview
// (apps/web/src/pilotPage.ts) and the WordPress host (apps/wp-host), which can each read only
// their own same-origin frame. The rows follow cua-driver's get_window_state.

/** One element of a snapshot. Frames are viewport (screenshot) pixels. */
export type PageElement = {
  element_index: number;
  element_token: string;
  role: string;
  label: string;
  value?: string;
  states: string[];
  frame: { x: number; y: number; w: number; h: number };
  offscreen: boolean;
};

export type PageImage = { mimeType: string; data: string };

export const tagOf = (el: Element) => el.tagName.toLowerCase();
const viewOf = (el: Element) => el.ownerDocument.defaultView!;

export function visible(el: Element) {
  const r = el.getBoundingClientRect();
  const s = viewOf(el).getComputedStyle(el);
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
  const d = el.ownerDocument;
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
  if (el.ownerDocument.activeElement === el) out.push("focused");
  if (el.getAttribute("aria-expanded")) out.push(el.getAttribute("aria-expanded") === "true" ? "expanded" : "collapsed");
  if (el.getAttribute("aria-selected") === "true") out.push("selected");
  if (e.required) out.push("required");
  if (tagOf(el) === "a") {
    const href = el.getAttribute("href");
    if (href) out.push(`href=${href.slice(0, 60)}`);
  }
  return out;
}

/** One element as a get_window_state row. */
export function row(e: PageElement) {
  const f = e.frame;
  const v = e.value !== undefined ? ` value="${e.value}"` : "";
  const st = e.states.length ? ` ${e.states.join(" ")}` : "";
  return `[${e.element_index}] ${e.role}${e.label ? ` "${e.label}"` : ""}${v} (${f.x}, ${f.y}, ${f.w}x${f.h})${e.offscreen ? " offscreen" : ""}${st}`;
}

/** The page's visible interactive elements and headings, in document order. */
export function interactiveElements(d: Document): Element[] {
  const els: Element[] = [];
  for (const el of d.querySelectorAll(`${INTERACTIVE}, ${LANDMARKS}`)) {
    if (!visible(el)) continue;
    // A generic clickable inside an indexed control (an icon in a button) is the same target.
    if (roleOf(el) === "generic" && els.some((p) => p.contains(el))) continue;
    els.push(el);
  }
  return els;
}

/** `els` as snapshot rows, tokens `<id>:<index>`. */
export function describeElements(els: Element[], id: string): PageElement[] {
  const w = els[0] ? viewOf(els[0]) : null;
  const vw = w?.innerWidth ?? 0, vh = w?.innerHeight ?? 0;
  return els.map((el, i) => {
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
}

export function pageText(d: Document, max = 600) {
  return (d.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

/** A computed colour, unless it's transparent (a PNG over it would show as black). */
const opaque = (c: string) => (!c || c === "transparent" || /^rgba\(.*,\s*0\)$/.test(c) ? null : c);

/**
 * The visible viewport as a PNG, 1 px = 1 CSS px (`maxHeight`: the page from the top, up to that
 * tall). `fetchFn` fetches the images and fonts it embeds, as data URLs (false: the plain fetch).
 * modern-screenshot loads on the first call.
 */
export async function screenshot(d: Document, opts: { fetchFn?: (url: string) => Promise<string | false>; maxHeight?: number } = {}): Promise<PageImage> {
  const w = d.defaultView!;
  const { domToPng } = await import("modern-screenshot");
  const full = opts.maxHeight !== undefined;
  const sx = full ? 0 : w.scrollX, sy = full ? 0 : w.scrollY;
  const png = await domToPng(d.documentElement, {
    width: w.innerWidth,
    height: full ? Math.min(Math.max(d.documentElement.scrollHeight, w.innerHeight), opts.maxHeight!) : w.innerHeight,
    scale: 1,
    // How long one image or font may hold it up (30 s by default, which WordPress's editor always
    // reached). The page has settled by now: what hasn't loaded is left out.
    timeout: 3000,
    ...(opts.fetchFn ? { fetchFn: opts.fetchFn } : {}),
    backgroundColor: (d.body && opaque(w.getComputedStyle(d.body).backgroundColor)) ?? opaque(w.getComputedStyle(d.documentElement).backgroundColor) ?? "#fff",
    // The visible viewport, like a window screenshot: shift the clone by the scroll offset.
    ...(sx || sy ? { style: { transform: `translate(${-sx}px, ${-sy}px)` } } : {}),
  });
  return { mimeType: "image/png", data: png.slice(png.indexOf(",") + 1) };
}

/** Viewport and scroll, for the snapshot's header line. */
export function geometry(d: Document) {
  const w = d.defaultView!;
  return { vw: w.innerWidth, vh: w.innerHeight, sx: Math.round(w.scrollX), sy: Math.round(w.scrollY), sw: d.documentElement.scrollWidth, sh: d.documentElement.scrollHeight };
}
export type Geometry = ReturnType<typeof geometry>;

/**
 * Waits (up to `ms`) for `d` to have loaded and painted something, its fonts and two frames.
 * `quiet` adds a caller's own condition (Noveo's: no preview request in flight); `final` takes a
 * page as settled as it is (Noveo's page for a dev server that refused). False on timeout.
 */
export async function settled(
  getDoc: () => Document | null | undefined,
  { ms = 10_000, quiet = () => true, final = () => false }: { ms?: number; quiet?: (d: Document) => boolean; final?: (d: Document) => boolean } = {},
): Promise<boolean> {
  const until = performance.now() + ms;
  const painted = () => {
    try {
      const d = getDoc();
      if (!d?.body || d.readyState !== "complete" || d.location.href === "about:blank") return false;
      if (final(d)) return true;
      const shown = d.body.innerText.trim() !== "" || !!d.body.querySelector("img, canvas, svg, video");
      return shown && quiet(d);
    } catch {
      return false;
    }
  };
  while (!painted()) {
    if (performance.now() > until) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  const d = getDoc();
  try { await Promise.race([d?.fonts.ready, new Promise((r) => setTimeout(r, 1000))]); } catch {}
  const w = d?.defaultView;
  // A hidden tab or frame draws no frames: don't wait for them forever.
  if (w) await Promise.race([new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 300))]);
  return true;
}
