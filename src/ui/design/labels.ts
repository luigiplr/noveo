// Plain names for a burst of design edits, as the version they become: "Edited the hero heading".
// Pure, tested in scripts/designClasses.test.mjs.

const NOUNS: Record<string, string> = {
  h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
  p: "text", span: "text", strong: "text", em: "text", small: "text", a: "link", button: "button", img: "image",
  nav: "navigation", header: "header", footer: "footer", section: "section", ul: "list", ol: "list", li: "list item",
  input: "field", textarea: "field", select: "field", label: "label", form: "form", svg: "icon", main: "page",
  article: "article", aside: "sidebar", figure: "figure", blockquote: "quote", table: "table",
};
const PLAIN_COMPONENTS = /^(Page|Home|HomePage|Layout|RootLayout|App|Root|Default|Index)$/;

/** "hero heading" for a Hero's h1, "button" for a plain one. */
export function nounOf(tag: string, component?: string): string {
  const comp = component && !PLAIN_COMPONENTS.test(component) ? component.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase() : "";
  const n = NOUNS[tag];
  if (!n) return comp || "page";
  return comp && !comp.split(" ").includes(n) ? `${comp} ${n}` : comp || n;
}

/** "Edited the hero heading", "Edited the hero heading and the button", "Edited the header and 2 more". */
export function burstLabel(nouns: string[]): string {
  if (nouns.length === 1) return `Edited the ${nouns[0]}`;
  if (nouns.length === 2) return `Edited the ${nouns[0]} and the ${nouns[1]}`;
  return `Edited the ${nouns[0]} and ${nouns.length - 1} more`;
}
