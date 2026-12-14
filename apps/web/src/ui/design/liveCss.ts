// Instant feedback for a class the preview has no CSS for yet (Tailwind only writes the classes a
// project uses). Tailwind's own compiler, in this tab, builds the rules for the new classes with
// the project's theme, and they go into the preview as one <style> until next dev's CSS has them,
// so the change shows at once and nothing jumps when the hot reload lands.
import themeCss from "tailwindcss/theme.css?raw";
import { themeSource } from "./tailwind";

type Compiler = { build(candidates: string[]): string };

const STYLE_ID = "noveo-design-css";
let compiler: { css: string; ready: Promise<Compiler | null> } | null = null;

function compilerFor(projectCss: string): Promise<Compiler | null> {
  if (compiler?.css === projectCss) return compiler.ready;
  const ready = (async () => {
    try {
      const { compile } = await import("tailwindcss");
      return await compile(`@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n${themeSource(projectCss)}`, {
        base: "/",
        loadStylesheet: async (id, base) => ({ path: id, base, content: id.includes("theme") ? themeCss : "@tailwind utilities;" }),
      });
    } catch (e) {
      console.warn("[design] no live CSS", e);
      return null;
    }
  })();
  compiler = { css: projectCss, ready };
  return ready;
}

/** Every plain class selector in the page's own stylesheets. */
function pageSelectors(doc: Document): Set<string> {
  const out = new Set<string>();
  const visit = (rules: CSSRuleList) => {
    for (const r of rules) {
      if ("selectorText" in r) out.add((r as CSSStyleRule).selectorText);
      else if ("cssRules" in r && !("media" in r)) visit((r as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of doc.styleSheets) {
    if ((sheet.ownerNode as Element | null)?.id === STYLE_ID) continue;
    try { visit(sheet.cssRules); } catch {} // another origin's sheet
  }
  return out;
}

const selectorOf = (doc: Document, cls: string) => `.${(doc.defaultView?.CSS ?? CSS).escape(cls)}`;

/** The classes added to `shownIn`, the preview's current page. */
let shown = new Set<string>();
let shownIn: Document | null = null;
let poll: number | undefined;

/** Makes sure the page has CSS for these classes, adding what it lacks. */
export async function showClasses(doc: Document, classes: string[], projectCss: string) {
  if (shownIn !== doc) { shown = new Set(); shownIn = doc; }
  const have = pageSelectors(doc);
  const missing = classes.filter((c) => !shown.has(c) && !have.has(selectorOf(doc, c)));
  if (!missing.length) return;
  const c = await compilerFor(projectCss);
  if (!c) return;
  for (const m of missing) shown.add(m);
  let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement("style");
    style.id = STYLE_ID;
    doc.head.append(style);
  }
  style.textContent = c.build(missing); // the compiler keeps every class it was given
  settle(doc);
}

/** Once the page's own CSS has every class added here, the extra <style> goes (checked for 30 s). */
function settle(doc: Document) {
  clearInterval(poll);
  const until = Date.now() + 30_000;
  poll = window.setInterval(() => {
    const style = doc.getElementById(STYLE_ID);
    if (!style || !doc.defaultView) { clearInterval(poll); return; }
    const have = pageSelectors(doc);
    if ([...shown].every((c) => have.has(selectorOf(doc, c)))) { style.remove(); shown = new Set(); clearInterval(poll); }
    else if (Date.now() > until) clearInterval(poll);
  }, 600);
}
