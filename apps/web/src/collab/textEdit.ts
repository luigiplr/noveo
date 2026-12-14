// The one edit that turns a file's old text into its new one: the common start and end stay,
// the middle is replaced. A disk write (an agent's write_file, a shell command) lands in the
// shared Y.Text as this, so it merges with what others type around it. Pure.

export type TextEdit = { at: number; remove: number; insert: string };

const high = (c: number) => c >= 0xd800 && c <= 0xdbff;
const low = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** The middle change from `a` to `b` (UTF-16 offsets, never inside a surrogate pair), or null when equal. */
export function textEdit(a: string, b: string): TextEdit | null {
  if (a === b) return null;
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  if (start > 0 && high(a.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < max - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  if (end > 0 && low(a.charCodeAt(a.length - end))) end--;
  return { at: start, remove: a.length - start - end, insert: b.slice(start, b.length - end) };
}
