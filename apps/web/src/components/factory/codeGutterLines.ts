// How many line numbers the working scene's gutter shows (CodeGutter.tsx): the lines typed so
// far, or the whole file once it's there, numbered from the page's first line (an edit's page
// starts where the edit is in the file). paneField.ts sets it as the code types out; it lives
// here, without three, so the gutter doesn't pull in the scene's code.
let lines = 0, first = 1;
const listeners = new Set<() => void>();

export function setGutterLines(n: number, from = 1) {
  if (n === lines && from === first) return;
  lines = n;
  first = from;
  for (const l of listeners) l();
}

export const gutterLines = () => lines;
export const gutterFirst = () => first;

export function onGutterLines(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
