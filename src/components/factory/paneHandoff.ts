// What the boot scene (voidField.ts) leaves for the pane's next scene (paneField.ts), so the
// points carry on from where the boot left them: where its mark is and how far it has formed.
// No three here: PaneScene.tsx reads it before three has loaded.
export const handoff = {
  /** The boot scene holds the pane's renderer and is drawing. */
  active: false,
  /** Its mark: centre and ring radius, CSS pixels in the pane. */
  mark: null as [number, number, number] | null,
  /** How much of the mark has formed, 0..1. */
  progress: 0,
};
