// A file's lines as the working scene shows them (paneCode.ts): plain, added or removed. Pure,
// so the tests can run it without the app.

/** 0 a plain line, 1 one the change adds, 2 one it removes. */
export type CodeRow = { text: string; diff: 0 | 1 | 2 };
export type CodeVerb = "new" | "edit" | "open";
/** A page of the file: its rows and the number of the first. */
export type CodePage = { key: string; file: string; verb: CodeVerb; rows: CodeRow[]; first: number };

/** The rows the editor holds (paneShapes.ts CODE: 16 lines fit the box). */
export const PAGE_ROWS = 16;
/** Plain lines kept above an edit. */
const ABOVE = 3;

export const linesOf = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
export const plain = (lines: string[], diff: CodeRow["diff"] = 0): CodeRow[] => lines.map((text) => ({ text, diff }));

/**
 * An edit as rows: the whole lines it touches, before and after, less the lines both share at
 * either end (an old_text often carries context), with up to ABOVE plain lines over it and the
 * file's lines after it filling the page. `file` is the file before or after the edit (the read
 * races the write), or null when it can't be read.
 */
export function editRows(oldText: string, newText: string, file: string | null): { rows: CodeRow[]; first: number } {
  let before: string[] = [], after: string[] = [], oldL: string[], newL: string[];
  const pre = file?.indexOf(oldText) ?? -1, post = pre < 0 && newText ? file?.indexOf(newText) ?? -1 : -1;
  if (file !== null && (pre >= 0 || post >= 0)) {
    // The whole lines around the match, in whichever version the read caught.
    const at = pre >= 0 ? pre : post, len = (pre >= 0 ? oldText : newText).length;
    const s = file.lastIndexOf("\n", at - 1) + 1, e0 = file.indexOf("\n", at + len), e = e0 < 0 ? file.length : e0;
    const head = file.slice(s, at), tail = file.slice(at + len, e);
    oldL = linesOf(head + oldText + tail);
    newL = linesOf(head + newText + tail);
    before = file.slice(0, s) ? linesOf(file.slice(0, s)) : [];
    after = e < file.length ? linesOf(file.slice(e + 1)) : [];
  } else {
    oldL = oldText ? linesOf(oldText) : [];
    newL = newText ? linesOf(newText) : [];
  }
  // The lines both versions share at the ends are context, not change.
  let p = 0;
  while (p < oldL.length && p < newL.length && oldL[p] === newL[p]) p++;
  let q = 0;
  while (q < oldL.length - p && q < newL.length - p && oldL[oldL.length - 1 - q] === newL[newL.length - 1 - q]) q++;
  before = [...before, ...oldL.slice(0, p)];
  after = [...oldL.slice(oldL.length - q), ...after];
  const removed = oldL.slice(p, oldL.length - q), added = newL.slice(p, newL.length - q);
  // On the page: a little above, the change (removed lines capped so the added show), then what follows.
  const top = Math.min(ABOVE, before.length);
  const r = Math.min(removed.length, Math.max(1, Math.floor((PAGE_ROWS - top) / 3)));
  const a = Math.min(added.length, PAGE_ROWS - top - r);
  const rows = [...plain(before.slice(before.length - top)), ...plain(removed.slice(0, r), 2), ...plain(added.slice(0, a), 1)];
  rows.push(...plain(after.slice(0, PAGE_ROWS - rows.length)));
  return { rows, first: before.length - top + 1 };
}
