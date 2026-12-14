// Types for sceneRunner.js (draws the landing's and platform pages' scenes, in a Worker or on the page).

/** A word of the closing heading, measured by the page: where it sits on its canvas (CSS px), and its font. */
export type CloseWord = { text: string; x: number; y: number; right: number; fs: number; weight: string; family: string; track: number; lit: boolean };
/** What the page tells a view. `rebuild` builds its scene again even at the same size. */
export type ViewPatch = {
  w?: number; h?: number; visible?: boolean; pointer?: [number, number]; tone?: string;
  hold?: number | null; navRect?: [number, number, number, number] | null; words?: CloseWord[]; labels?: boolean; rebuild?: boolean;
  /** The workspace demo's build (bForm): the outline it makes and the one it leaves (0-2, 3 a loose cloud), and how far (0-1). */
  form?: number; from?: number; prog?: number;
};
export type SceneEnv = {
  dpr: number; reduced: boolean;
  emit(key: string, value: unknown): void;
  ctx2d(): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
};
/** A page's scenes: how each is built, how it moves, and what runs before each of its frames. */
export type SceneKit = { build(v: unknown, w: number, h: number): unknown; update(v: unknown, b: unknown, t: number): void; before?(v: unknown, now: number): void };
export type Runner = {
  add(id: number, name: string, canvas: HTMLCanvasElement | OffscreenCanvas, init: ViewPatch): void;
  set(id: number, patch: ViewPatch): void;
  page(hidden: boolean): void;
  rebuild(): void;
  dispose(): void;
};
export function createRunner(o: { canvas?: OffscreenCanvas; dpr: number; reduced: boolean; emit(key: string, value: unknown): void; kit(env: SceneEnv): SceneKit }): Runner | null;
