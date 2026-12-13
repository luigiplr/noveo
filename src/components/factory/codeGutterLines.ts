// How many line numbers the working scene's gutter shows (CodeGutter.tsx): the lines typed so
// far, or the whole file once it's there. paneField.ts sets it as the code types out; it lives
// here, without three, so the gutter doesn't pull in the scene's code.
let lines = 0;
const listeners = new Set<() => void>();

export function setGutterLines(n: number) {
  if (n === lines) return;
  lines = n;
  for (const l of listeners) l();
}

export const gutterLines = () => lines;

export function onGutterLines(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
