// Bounded tool output without losing the part the model needs to recover. Command output keeps
// its full text in a guest file (linux.ts); these pure formatters are shared by files and tests.

export const OUTPUT_PREVIEW = 20_000;
const READ_PAGE = 100_000;

/** A head/tail preview that names where the complete output lives. */
export function outputPreview(output: string, path: string, limit = OUTPUT_PREVIEW): string {
  if (output.length <= limit) return output;
  const head = Math.min(4000, Math.floor(limit / 4));
  const tail = Math.max(0, limit - head);
  return `${output.slice(0, head)}\n\n[… ${output.length - head - tail} characters omitted. Full output: ${path}. Read it with read_file, or use run with grep, tail or head to select a part. …]\n\n${output.slice(-tail)}`;
}

export type TextPage = { text: string; offset: number; limit: number; total: number; next?: number };

/** A UTF-16 character page. Offsets are reported back exactly, including for text with newlines. */
export function textPage(text: string, offset = 0, limit = READ_PAGE): TextPage {
  const start = Math.min(text.length, Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0)));
  const count = Math.max(500, Math.min(READ_PAGE, Math.floor(Number.isFinite(limit) ? limit : READ_PAGE)));
  const end = Math.min(text.length, start + count);
  return {
    text: text.slice(start, end),
    offset: start,
    limit: count,
    total: text.length,
    ...(end < text.length ? { next: end } : {}),
  };
}

/** The tool result for a page, with a machine-readable next offset but no noisy wrapper for short files. */
export function formatTextPage(path: string, text: string, offset?: number, limit?: number): string {
  const page = textPage(text, offset, limit);
  if (!page.offset && page.next === undefined) return page.text;
  if (!page.text) return `[${path}: end of file, ${page.total} characters.]`;
  return `${page.text}\n\n[${path}: characters ${page.offset + 1}–${page.offset + page.text.length} of ${page.total}${page.next === undefined ? "" : `. Next offset: ${page.next}`}.]`;
}
