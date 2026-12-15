// The project files a Typst document reads (images, includes, data, bibliographies), found in
// its source so make_pdf can hand the compiler only those. Kept free of browser imports so
// scripts/make-pdf.test.mjs can run it in Node.

// A string literal passed to one of Typst's file-reading functions or keywords.
const REF = /\b(?:image|include|import|read|json|csv|yaml|toml|xml|cbor|bibliography|plugin)\s*\(?\s*"((?:\\.|[^"\\])+)"/g;

/** Paths in `source` that name files, as written (packages like @preview/… left out). */
export function typstRefs(source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(REF)) {
    const ref = m[1]!;
    if (!ref.startsWith("@") && !/^[a-z]+:/i.test(ref)) out.add(ref);
  }
  return [...out];
}

/** `ref` as an app-relative path: "/x" is from the project root, "x" from `from`'s folder. Null if it climbs out. */
export function resolveRef(from: string, ref: string): string | null {
  const dir = ref.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of ref.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!dir.length) return null;
      dir.pop();
    } else dir.push(part);
  }
  return dir.length ? dir.join("/") : null;
}

/** The compiler's main file: the document included under a rule that points raw text at the bundled mono font. */
export const wrapperSource = (path: string) => `#show raw: set text(font: ("DejaVu Sans Mono", "Libertinus Mono"))\n#include "/${path}"\n`;

/** Whether Typst source has an equation: a `$` that isn't escaped. Raw text and comments can give a false yes, which only costs a font download. */
export const usesMath = (source: string) => /(^|[^\\])\$/.test(source);
