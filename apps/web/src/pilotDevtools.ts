// The pilot's DevTools for the preview: its console, the requests the page made, JavaScript run
// in it, and waiting for something to show up. The preview is same-origin, so its window is
// read directly: the console and fetch are wrapped as each page loads (watchConsole, from
// preview.ts), and requests come from the page's own Resource Timing entries and those fetches,
// with nothing in the Service Worker.
import { devKind } from "./linux";
import { doc, ready, settle, sleep, win } from "./pilotPage";
import { setDeviceView } from "./ui/previewDevice";

type Entry = { at: number; level: string; text: string };
const MAX = 300;
let entries: Entry[] = [];
const LEVELS = ["log", "info", "warn", "error", "debug"] as const;

const isError = (v: unknown): v is Error => Object.prototype.toString.call(v) === "[object Error]" || v instanceof Error;
const show = (v: unknown): string => {
  if (typeof v === "string") return v;
  // The page's own errors come from its realm, where `instanceof Error` is false.
  if (isError(v)) return v.stack ?? `${v.name}: ${v.message}`;
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};

function push(level: string, text: string) {
  entries.push({ at: Date.now(), level, text: text.slice(0, 2000) });
  if (entries.length > MAX) entries = entries.slice(-MAX);
}

/** Wraps a freshly loaded preview window's console and error events (once per window). */
export function watchConsole(w: Window & typeof globalThis & { __pilotConsole?: boolean }) {
  if (w.__pilotConsole) return;
  w.__pilotConsole = true;
  push("nav", `page loaded: ${w.location.pathname}`);
  for (const level of LEVELS) {
    const original = w.console[level];
    w.console[level] = (...a: unknown[]) => {
      push(level, a.map(show).join(" "));
      original.apply(w.console, a);
    };
  }
  watchFetch(w);
  w.addEventListener("error", (e) => push("error", (e.error as Error | undefined)?.stack ?? e.message));
  w.addEventListener("unhandledrejection", (e) => push("error", `Unhandled rejection: ${show(e.reason)}`));
}

/** The console since the last page load (or all kept, with `all`), oldest first. */
export function consoleMessages(a: { level?: string; all?: boolean; limit?: number; clear?: boolean }): string {
  let list = entries;
  if (!a.all) {
    const i = list.findLastIndex((e) => e.level === "nav");
    if (i >= 0) list = list.slice(i);
  }
  if (a.level && a.level !== "all") list = list.filter((e) => e.level === a.level || e.level === "nav" || (a.level === "warn" && e.level === "error"));
  const limit = Math.max(1, Math.min(a.limit ?? 100, MAX));
  const shown = list.slice(-limit);
  if (a.clear) entries = [];
  if (!shown.length) return "No console messages.";
  return `${list.length > shown.length ? `Last ${shown.length} of ${list.length}.\n` : ""}${shown.map((e) => `[${e.level}] ${e.text}`).join("\n")}`;
}

type Timing = Pick<PerformanceResourceTiming, "name" | "initiatorType" | "startTime" | "duration" | "transferSize" | "decodedBodySize"> & { responseStatus?: number };

// Chrome lists a fetch in Resource Timing once its body has been read, and code that only checks
// `res.ok` never reads a failed one: each page's fetches are noted here as they answer.
const fetched = new WeakMap<Window, Timing[]>();
function watchFetch(w: Window & typeof globalThis) {
  const list: Timing[] = [];
  fetched.set(w, list);
  // Chrome keeps 250 entries by default; a dev server's page can load more.
  w.performance.setResourceTimingBufferSize(1000);
  const original = w.fetch;
  w.fetch = (...a) => {
    const startTime = w.performance.now();
    const answered = original.apply(w, a);
    const note = (responseStatus: number) => {
      const name = new URL(a[0] instanceof w.Request ? a[0].url : String(a[0]), w.document.baseURI).href;
      list.push({ name, initiatorType: "fetch", startTime, duration: w.performance.now() - startTime, transferSize: 0, decodedBodySize: 0, responseStatus });
      if (list.length > MAX) list.shift();
    };
    answered.then((r) => note(r.status), () => note(0)).catch(() => {});
    return answered;
  };
}
/** The noted fetches Resource Timing doesn't list. */
const unlisted = (w: Window, timings: Timing[]) =>
  (fetched.get(w) ?? []).filter((f) => !timings.some((t) => t.name === f.name && t.startTime >= f.startTime - 1 && t.startTime <= f.startTime + f.duration));

/**
 * The page's requests, from its Resource Timing entries: address, type, status (Chrome), time
 * and size. Bodies and headers aren't kept by the browser; evaluate can fetch one again.
 */
export function networkRequests(a: { filter?: string; failed?: boolean; limit?: number }): string {
  ready();
  const w = win();
  const nav = w.performance.getEntriesByType("navigation")[0] as PerformanceResourceTiming | undefined;
  const timings = w.performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const all = [...(nav ? [nav] : []), ...[...timings, ...unlisted(w, timings)].sort((a, b) => a.startTime - b.startTime)];
  const terms = a.filter?.toLowerCase().split("|").map((s) => s.trim()).filter(Boolean);
  let list = terms?.length ? all.filter((e) => terms.some((t) => e.name.toLowerCase().includes(t))) : all;
  if (a.failed) list = list.filter((e) => (e.responseStatus ?? 0) >= 400 || (e.responseStatus === 0 && e.transferSize === 0 && e.decodedBodySize === 0));
  const limit = Math.max(1, Math.min(a.limit ?? 60, 500));
  const shown = list.slice(-limit);
  if (!shown.length) return a.failed ? "No failed requests." : "No requests match.";
  const origin = w.location.origin;
  const rows = shown.map((e) => {
    const url = e.name.startsWith(origin) ? e.name.slice(origin.length) : e.name;
    const status = e.responseStatus ? ` ${e.responseStatus}` : "";
    const size = e.decodedBodySize ? ` ${(e.decodedBodySize / 1024).toFixed(1)} KB` : "";
    return `${e.initiatorType}${status} ${Math.round(e.duration)} ms${size} ${url.slice(0, 200)}`;
  });
  return `${list.length > shown.length ? `Last ${shown.length} of ${list.length}.\n` : ""}${rows.join("\n")}`;
}

/**
 * Runs JavaScript in the page, like the DevTools console: an expression, or a function body
 * with `return`. Promises are awaited. The result comes back as JSON (or text), cut at 8 KB.
 * The preview is the app the agent is writing, on this origin: this runs nothing it couldn't
 * put in the app's own code.
 */
export async function evaluate(a: { expression: string }): Promise<string> {
  ready();
  const w = win();
  const code = a.expression.trim();
  const body = /(^|[;\n{}])\s*return\b/.test(code) ? code : `return (${code});`;
  // The page's own Function, so globals and the DOM are the page's.
  const run = new w.Function(`return (async () => {\n${body}\n})();`) as () => Promise<unknown>;
  let value: unknown;
  try {
    value = await Promise.race([run(), sleep(15_000).then(() => { throw new Error("timed out after 15 s"); })]);
  } catch (e) {
    return `Threw: ${show(e)}`;
  }
  if (value === undefined) return "undefined";
  if (value instanceof w.Element) return `<${value.tagName.toLowerCase()}> ${(value as HTMLElement).outerHTML.slice(0, 2000)}`;
  const text = typeof value === "string" ? JSON.stringify(value) : show(value);
  return text.length > 8192 ? `${text.slice(0, 8192)}\n… (${text.length} chars, cut)` : text;
}

/** Waits for text or a selector to appear (or, with `gone`, to go), up to `timeout_ms`. */
export async function waitFor(a: { text?: string; selector?: string; gone?: boolean; timeout_ms?: number }): Promise<string> {
  if (!a.text && !a.selector) throw new Error("missing_target: pass text or selector.");
  ready();
  const until = performance.now() + Math.min(Math.max(a.timeout_ms ?? 10_000, 100), 60_000);
  const what = a.selector ? `selector ${a.selector}` : `text "${a.text}"`;
  const present = () => {
    try {
      const d = doc();
      if (!d?.body) return false;
      if (a.selector) return !!d.querySelector(a.selector);
      return d.body.innerText.includes(a.text!);
    } catch (e) {
      if (e instanceof DOMException && e.name === "SyntaxError") throw new Error(`invalid_selector: ${a.selector}`, { cause: e });
      return false;
    }
  };
  const started = performance.now();
  while (present() === !!a.gone) {
    if (performance.now() > until) return `Timed out after ${Math.round(performance.now() - started)} ms: ${what} ${a.gone ? "is still there" : "didn't appear"}.`;
    await sleep(100);
  }
  await settle(2000);
  return `${what} ${a.gone ? "is gone" : "is there"} after ${Math.round(performance.now() - started)} ms.`;
}

/**
 * The preview's size, as the panel's device menu sets it (src/ui/previewDevice.ts): the person
 * sees the same change. Returns the page's new viewport.
 */
export async function setViewport(a: { device: "desktop" | "tablet" | "phone"; rotated?: boolean }): Promise<string> {
  setDeviceView({ device: a.device, rotated: !!a.rotated }, devKind());
  // The frame takes its new size on the next layout; the page reflows after that.
  await sleep(300);
  try {
    ready();
    const w = win();
    return `Preview is ${a.device}${a.rotated ? ", sideways" : ""}: viewport ${w.innerWidth}x${w.innerHeight}. Set it back to desktop when you're done unless the user asked for this size.`;
  } catch {
    return `Preview is ${a.device}${a.rotated ? ", sideways" : ""}.`;
  }
}
