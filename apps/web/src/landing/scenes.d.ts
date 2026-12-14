/** One turn of the stack's runtime layer: its label, the framework's mark and its runtime's (24-unit paths; none for plain HTML). */
export type SceneStack = { name: string; mark: string; runtime?: string };
/** The marks the scenes draw: six provider icons (24-unit paths), and fx (its own viewBox), Next.js, Node.js and WebAssembly; the runtime layer's stacks. */
export type SceneLogos = { providers: string[]; targets: string[]; fx: string; next: string; node: string; wasm: string; stacks?: SceneStack[]; padlock?: boolean };
/** The landing page's scenes (scenes.js): mounted under a root, redrawn after the theme changes. */
export function mountScenes(root: HTMLElement, logos: SceneLogos): { retone(): void; dispose(): void };
