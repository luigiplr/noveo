// Types for platformScenes.js (the platform pages' three.js pictures).
export function mountPlatformScenes(
  root: HTMLElement,
  opts: { mark: string; hex: string; runtimeMark: string; runtimeHex: string; shape: "site" | "app" },
): { dispose(): void };
