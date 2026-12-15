// audit_page: axe-core (MPL-2.0, pinned) run inside the preview's page for accessibility
// violations, and the page's own timing numbers from the Performance API. axe's script (about
// 550 KB) loads on the first audit and is put into the frame's document, since axe inspects the
// window it runs in.
import type * as Axe from "axe-core";
import { previewFrame } from "./factory";

let source: Promise<string> | undefined;
const axeSource = () => (source ??= import("axe-core/axe.min.js?raw").then((m) => m.default));

type Win = Window & typeof globalThis & { axe?: typeof Axe };

/** The page's timings since it last loaded, in ms (and CLS, unitless). */
async function timings(w: Win): Promise<string[]> {
  const p = w.performance;
  const nav = p.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const fcp = p.getEntriesByName("first-contentful-paint")[0]?.startTime;
  // LCP and layout shifts are only reported to observers; buffered ones arrive at once.
  const observed = (type: string) => new Promise<PerformanceEntry[]>((resolve) => {
    try {
      const list: PerformanceEntry[] = [];
      const o = new w.PerformanceObserver((l) => list.push(...l.getEntries()));
      o.observe({ type, buffered: true });
      setTimeout(() => { o.disconnect(); resolve(list); }, 50);
    } catch { resolve([]); }
  });
  const [lcp, shifts] = await Promise.all([observed("largest-contentful-paint"), observed("layout-shift")]);
  const cls = shifts.reduce((n, e) => n + ((e as unknown as { hadRecentInput: boolean }).hadRecentInput ? 0 : (e as unknown as { value: number }).value), 0);
  const res = p.getEntriesByType("resource") as PerformanceResourceTiming[];
  const kb = (n: number) => `${Math.round(n / 1024)} KB`;
  const js = res.filter((r) => r.initiatorType === "script" || /\.m?js(\?|$)/.test(r.name)).reduce((n, r) => n + (r.decodedBodySize || 0), 0);
  const css = res.filter((r) => r.initiatorType === "link" || /\.css(\?|$)/.test(r.name)).reduce((n, r) => n + (r.decodedBodySize || 0), 0);
  const img = res.filter((r) => r.initiatorType === "img" || /\.(png|jpe?g|webp|avif|gif|svg)(\?|$)/.test(r.name)).reduce((n, r) => n + (r.decodedBodySize || 0), 0);
  const ms = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "n/a" : `${Math.round(v)} ms`);
  return [
    `Time to first byte: ${ms(nav?.responseStart)}`,
    `First contentful paint: ${ms(fcp)}`,
    `Largest contentful paint: ${ms(lcp.at(-1)?.startTime)}`,
    `DOM content loaded: ${ms(nav?.domContentLoadedEventEnd)}; load: ${ms(nav?.loadEventEnd || undefined)}`,
    `Cumulative layout shift: ${cls.toFixed(3)}`,
    `Requests: ${res.length}; JavaScript ${kb(js)}, CSS ${kb(css)}, images ${kb(img)} (decoded)`,
    `DOM elements: ${w.document.getElementsByTagName("*").length}`,
  ];
}

function formatViolations(v: Axe.Result[]): string[] {
  const order = { critical: 0, serious: 1, moderate: 2, minor: 3 } as Record<string, number>;
  return [...v].sort((a, b) => (order[a.impact ?? "minor"] ?? 4) - (order[b.impact ?? "minor"] ?? 4)).slice(0, 25).map((x) => {
    const nodes = x.nodes.slice(0, 3).map((n) => `    ${n.target.join(" ")}: ${(n.failureSummary ?? "").split("\n").slice(1, 2).join("").trim().slice(0, 200)}`);
    return `- [${x.impact ?? "minor"}] ${x.id}: ${x.help} (${x.nodes.length} element${x.nodes.length === 1 ? "" : "s"}) ${x.helpUrl}\n${nodes.join("\n")}`;
  });
}

/** The page's axe run, for audit_page and Check everything (src/checks). Throws, in words, when there's no page or axe won't load. */
export async function runAudit(): Promise<{ route: string; version: string; violations: Axe.Result[]; win: Win }> {
  const f = previewFrame();
  const w = f?.iframe.contentWindow as Win | null | undefined;
  const d = f?.iframe.contentDocument;
  if (!w || !d?.body) throw new Error("The preview has no page to audit yet.");
  if (!w.axe) {
    const s = d.createElement("script");
    s.textContent = await axeSource();
    (d.head ?? d.documentElement).append(s);
    s.remove();
  }
  if (!w.axe) throw new Error("Couldn't load the accessibility checker into the page.");
  const r = await w.axe.run(d, { resultTypes: ["violations"] });
  let route = "/";
  try { route = w.location.pathname.replace(/^\/(preview|instant)/, "") || "/"; } catch {}
  return { route, version: w.axe.version, violations: r.violations, win: w };
}

export async function auditPage(): Promise<string> {
  let a;
  try { a = await runAudit(); } catch (e) { return (e as Error).message; }
  const v = formatViolations(a.violations);
  return [
    `Audit of ${a.route} (axe-core ${a.version}, WCAG 2 A/AA and best practices):`,
    v.length ? `${a.violations.length} accessibility rule${a.violations.length === 1 ? "" : "s"} failed:\n${v.join("\n")}` : "No accessibility violations found.",
    `Timing since the page last loaded (Linux here is emulated, so these are slower than on a real server; compare them with each other, not with targets):\n${(await timings(a.win)).map((l) => `- ${l}`).join("\n")}`,
  ].join("\n\n");
}
