// screenshot_site: another site's look, for "make it like stripe.com". Noveo has no server to
// render pages, so it's done in the tab: the page's HTML (netFetch: the browser, then the
// extension or Relay when the site blocks browser requests), its scripts removed, laid out in a
// hidden frame and captured with @noveo/page-snapshot, beside a summary of its colours, fonts and
// type sizes read from the layout.
//
// The frame is sandboxed without scripts (nothing of the site runs) and credentialless (no
// cookies go with its requests). It inherits this page's CSP, which allows only our own
// stylesheets and fonts: the site's CSS is fetched here and inlined, and images and fonts reach
// the screenshot through the same fetch. A page that only renders with JavaScript comes out bare.
import { screenshot, type PageImage } from "@noveo/page-snapshot";
import { BlockedByBrowser, blockedLine, netFetch } from "./net";
import { refuseUrl } from "./mcp/webTools";

const TIMEOUT_MS = 20_000;
const MAX_HTML = 3 * 2 ** 20;
const MAX_CSS = 2 * 2 ** 20;
const MAX_SHEETS = 12;

async function get(url: string, accept: string): Promise<Response> {
  const why = refuseUrl(url);
  if (why) throw new Error(why);
  try {
    return await netFetch(url, { headers: { accept }, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err instanceof BlockedByBrowser) throw new Error(blockedLine(url, err), { cause: err });
    throw err;
  }
}

async function text(res: Response, cap: number): Promise<string> {
  const buf = await res.arrayBuffer();
  return new TextDecoder().decode(buf.byteLength > cap ? buf.slice(0, cap) : buf);
}

/** url(...) in a stylesheet resolves against the sheet: rewritten absolute, since it's inlined into the page. */
const absoluteUrls = (css: string, base: string) =>
  css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q: string, u: string) => {
    if (/^(data:|#)/.test(u)) return m;
    try { return `url(${q}${new URL(u, base).href}${q})`; } catch { return m; }
  });

/** The page as a document to show: no scripts, frames or redirects; its stylesheets inline; links resolve against it. */
async function prepare(html: string, base: string): Promise<string> {
  const d = new DOMParser().parseFromString(html, "text/html");
  for (const el of d.querySelectorAll("script, iframe, frame, object, embed, meta[http-equiv], base, link[rel~=preload], link[rel~=modulepreload], link[rel~=prefetch]")) el.remove();
  // On* handlers never run (no scripts in the sandbox); removed anyway, so the copy is inert.
  for (const el of d.querySelectorAll("*")) for (const a of [...el.attributes]) if (a.name.startsWith("on")) el.removeAttribute(a.name);
  const links = [...d.querySelectorAll<HTMLLinkElement>("link[rel~=stylesheet][href]")].slice(0, MAX_SHEETS);
  await Promise.all(links.map(async (link) => {
    const href = new URL(link.getAttribute("href")!, base).href;
    const style = d.createElement("style");
    const media = link.getAttribute("media");
    if (media) style.setAttribute("media", media);
    try {
      const r = await get(href, "text/css,*/*;q=0.1");
      if (r.ok) style.textContent = absoluteUrls(await text(r, MAX_CSS), href);
    } catch {}
    link.replaceWith(style);
  }));
  for (const link of d.querySelectorAll("link[rel~=stylesheet]")) link.remove();
  for (const style of d.querySelectorAll("style")) if (style.textContent) style.textContent = absoluteUrls(style.textContent, base);
  const b = d.createElement("base");
  b.href = base;
  d.head.prepend(b);
  return `<!doctype html>${d.documentElement.outerHTML}`;
}

/** An image or font for the screenshot, as a data URL, through the same fetch (false: the library tries its own). */
async function dataUrl(url: string): Promise<string | false> {
  try {
    if (url.startsWith("data:")) return url;
    const r = await get(url, "*/*");
    if (!r.ok) return false;
    const blob = await r.blob();
    if (blob.size > 8 * 2 ** 20) return false;
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error ?? new Error("could not read the file"));
      fr.readAsDataURL(blob);
    });
  } catch {
    return false;
  }
}

/** The most used values, most first. */
function top(counts: Map<string, number>, n: number) {
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}
const bump = (m: Map<string, number>, k: string, by = 1) => { if (k) m.set(k, (m.get(k) ?? 0) + by); };
const transparent = (c: string) => !c || c === "transparent" || /^rgba\(.*,\s*0\)$/.test(c);

/** Colours, fonts, type sizes and corners, read from the laid-out page. */
function styleSummary(d: Document): string {
  const w = d.defaultView!;
  const bg = new Map<string, number>(), fg = new Map<string, number>(), fonts = new Map<string, number>(), radii = new Map<string, number>();
  let n = 0;
  for (const el of d.body.querySelectorAll("*")) {
    if (++n > 3000) break;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const s = w.getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") continue;
    const area = Math.min(r.width * r.height, 2e6);
    if (!transparent(s.backgroundColor)) bump(bg, s.backgroundColor, area);
    const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim());
    if (own) {
      bump(fg, s.color, el.textContent.length);
      bump(fonts, s.fontFamily.split(",")[0]!.trim().replace(/["']/g, ""), el.textContent.length);
    }
    if (s.borderRadius !== "0px" && (el.matches("button, a, input, [class*=card], [class*=btn]"))) bump(radii, s.borderRadius);
  }
  const body = w.getComputedStyle(d.body);
  const heading = (sel: string) => {
    const h = d.querySelector(sel);
    if (!h) return null;
    const s = w.getComputedStyle(h);
    return `${sel} ${s.fontSize}/${s.lineHeight} ${s.fontWeight} ${s.fontFamily.split(",")[0]!.replace(/["']/g, "")}${s.letterSpacing !== "normal" ? ` tracking ${s.letterSpacing}` : ""}: "${h.textContent.trim().replace(/\s+/g, " ").slice(0, 60)}"`;
  };
  const button = d.querySelector("button, a[class*=button], a[class*=btn], [role=button]");
  const bs = button ? w.getComputedStyle(button) : null;
  return [
    `Page background ${transparent(body.backgroundColor) ? "white (unset)" : body.backgroundColor}; text ${body.color}, ${body.fontSize} ${body.fontFamily}.`,
    `Backgrounds by area: ${top(bg, 6).join(", ") || "none"}.`,
    `Text colours: ${top(fg, 6).join(", ")}.`,
    `Fonts by text: ${top(fonts, 4).join(", ")}.`,
    ...["h1", "h2", "h3"].map(heading).filter((x): x is string => !!x),
    ...(bs ? [`A button: background ${bs.backgroundColor}, text ${bs.color}, radius ${bs.borderRadius}, padding ${bs.padding}, ${bs.fontSize} ${bs.fontWeight}.`] : []),
    ...(radii.size ? [`Corner radii: ${top(radii, 4).join(", ")}.`] : []),
  ].join("\n");
}

export type SiteShot = { text: string; image?: PageImage };

/** Fetches `url`, lays it out at `width` without its scripts, and returns its look. */
export async function screenshotSite(a: { url: string; width?: number; full_page?: boolean }): Promise<SiteShot> {
  const res = await get(a.url, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1");
  const final = res.headers.get("x-v0id-final-url") || res.url || a.url;
  const whyFinal = final !== a.url ? refuseUrl(final) : null;
  if (whyFinal) throw new Error(`redirected to ${final}: ${whyFinal}`);
  if (!res.ok) throw new Error(`${final} answered ${res.status}`);
  if (!/html/i.test(res.headers.get("content-type") ?? "html")) throw new Error(`${final} isn't a web page (${res.headers.get("content-type")})`);
  const doc = await prepare(await text(res, MAX_HTML), final);

  const width = Math.min(Math.max(a.width ?? 1440, 320), 1920);
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-same-origin");
  // Requests without cookies: and in a cross-origin isolated page, lets the site's images load.
  (f as HTMLIFrameElement & { credentialless?: boolean }).credentialless = true;
  f.setAttribute("aria-hidden", "true");
  f.tabIndex = -1;
  f.style.cssText = `position:fixed;left:-${width + 100}px;top:0;width:${width}px;height:900px;border:0;pointer-events:none;`;
  try {
    const loaded = new Promise<void>((r) => f.addEventListener("load", () => r(), { once: true }));
    f.srcdoc = doc;
    document.body.append(f);
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 15_000))]);
    const d = f.contentDocument;
    if (!d?.body) throw new Error("the page didn't load");
    // Images and fonts, for a moment.
    await Promise.race([
      Promise.all([d.fonts.ready, ...[...d.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))]),
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    const title = d.title.trim();
    const words = (d.body.innerText ?? "").trim().split(/\s+/).filter(Boolean).length;
    const bare = words < 30 ? "\nThe page has little text without its scripts: it may render with JavaScript, which this doesn't run." : "";
    const image = await screenshot(d, { fetchFn: dataUrl, ...(a.full_page ? { maxHeight: 4000 } : {}) }).catch(() => undefined);
    return {
      text: `${final}${title ? ` (“${title}”)` : ""} at ${width} px, without its scripts.${bare}\n\n${styleSummary(d)}${image ? "" : "\n\nThe screenshot failed; the summary above is from the page's layout."}`,
      ...(image ? { image } : {}),
    };
  } finally {
    f.remove();
  }
}
