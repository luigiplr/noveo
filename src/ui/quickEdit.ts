// Visual edit's quick text edit: the new text replaces the old in the source, without the agent,
// only when that is safe. Pure, so it is tested on its own (scripts/quickEdit.test.mjs).

/** Characters that mean something in JSX text: such an edit goes to the agent instead. */
const JSX_SPECIAL = /[{}<>]/;

/** Every index of `needle` in `hay`. */
function indexesOf(hay: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * The file and its new text when the old text appears exactly once across the candidate files
 * (the element's own source and the components around it), as whole words. Null when it is
 * ambiguous, missing, unchanged, or the new text would need JSX escaping.
 */
export function planTextEdit(files: { path: string; text: string }[], oldText: string, newText: string): { path: string; text: string } | null {
  const from = oldText.trim();
  const to = newText.replace(/\s+/g, " ").trim();
  if (!from || !to || from === to || JSX_SPECIAL.test(to) || from.includes("\n")) return null;
  let hit: { path: string; text: string; at: number } | null = null;
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    const at = indexesOf(f.text, from);
    if (!at.length) continue;
    if (hit || at.length > 1) return null;
    hit = { ...f, at: at[0] };
  }
  if (!hit) return null;
  const before = hit.text[hit.at - 1] ?? "";
  const after = hit.text[hit.at + from.length] ?? "";
  if (/\w/.test(before) || /\w/.test(after)) return null;
  return { path: hit.path, text: hit.text.slice(0, hit.at) + to + hit.text.slice(hit.at + from.length) };
}
