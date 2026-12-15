// What a plugin may do with the preview (noveo-host's preview_* tools, ./hostServer.ts): read the
// page (text, interactive elements, a screenshot) with @noveo/page-snapshot, the reader the
// agent's own get_window_state uses, but without its side effects (the agent's element indices
// and cursor stay as they were); screenshots at widths in light and dark (src/ui/views.ts); and a
// stylesheet of the plugin's own, kept in a <style> in the preview's document and put back on
// every load until the plugin changes or clears it. Each load also tells plugins' preview:load
// hooks (./hooks.ts).
import { describeElements, interactiveElements, pageText, row, screenshot } from "@noveo/page-snapshot";

/** Each plugin's CSS for the preview, by plugin id, for this tab's life. */
const styles = new Map<string, string>();
const ATTR = "data-noveo-plugin";

async function frameDoc(): Promise<{ doc: Document; route: string }> {
  const { previewFrame } = await import("@/ui/factory");
  const f = previewFrame();
  const doc = f?.iframe.contentDocument;
  if (!f || !doc) throw new Error("The preview isn't up yet.");
  const w = f.iframe.contentWindow;
  return { doc, route: w ? `${w.location.pathname}${w.location.search}` : "/" };
}

/** Writes every plugin's stylesheet into the preview's document, and takes out the cleared ones. */
function apply(doc: Document) {
  const head = doc.head ?? doc.documentElement;
  for (const el of Array.from(doc.querySelectorAll(`style[${ATTR}]`))) if (!styles.has(el.getAttribute(ATTR)!)) el.remove();
  for (const [id, css] of styles) {
    let el = doc.querySelector<HTMLStyleElement>(`style[${CSS.escape(ATTR)}="${CSS.escape(id)}"]`);
    if (!el) { el = doc.createElement("style"); el.setAttribute(ATTR, id); head.append(el); }
    if (el.textContent !== css) el.textContent = css;
  }
}

/** The preview loaded a page: plugins' styles go back in, and preview:load hooks are told. */
export function previewLoaded(route: string) {
  if (styles.size) void frameDoc().then(({ doc }) => apply(doc)).catch(() => {});
  void import("./hooks").then((h) => h.notifyHook("preview:load", { route }));
}

export async function setPluginStyle(id: string, css: string) {
  if (css.trim()) styles.set(id, css); else styles.delete(id);
  try { apply((await frameDoc()).doc); } catch { /* no preview yet: the next load applies it */ }
}

export async function peekPreview(opts: { screenshot: boolean; query?: string }) {
  const { doc, route } = await frameDoc();
  const q = opts.query?.trim().toLowerCase();
  const els = describeElements(interactiveElements(doc), "plugin").filter((e) => !q || row(e).toLowerCase().includes(q)).slice(0, 200);
  const text = `${els.map(row).join("\n") || "(no interactive elements)"}\n\nPage text:\n${pageText(doc, 4000)}`;
  return { route, text, ...(opts.screenshot ? { image: await screenshot(doc) } : {}) };
}

export async function previewShots(widths: number[]) {
  const { captureViews } = await import("@/ui/views");
  return (await captureViews(widths)).map((v) => ({ label: v.label, data: v.data, mimeType: v.mimeType }));
}
