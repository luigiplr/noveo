/** The marks the scenes draw: six provider icons (24-unit paths), and fx (its own viewBox), Next.js, Node.js and WebAssembly. */
export type SceneLogos = { providers: string[]; targets: string[]; fx: string; next: string; node: string; wasm: string; padlock?: boolean };
/** The landing page's scenes (scenes.js): mounted under a root, redrawn after the theme changes. */
export function mountScenes(root: HTMLElement, logos: SceneLogos): { retone(): void; dispose(): void };
