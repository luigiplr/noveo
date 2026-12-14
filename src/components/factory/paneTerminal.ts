// The working scene's terminal (paneField.ts, WorkTerminal.tsx): this turn's commands and tool
// calls drawn in points, like the rest of the scene. Its frame gathers out of the field when the
// first command runs; each new line types in behind its prompt, older lines slide up and dim, the
// running call has a blinking caret, an error's prompt turns red. Its own THREE.Points on the
// pane's renderer, sharing the field's time, colours and fade; every line keeps its points (a slot
// per line), so a new command moves the old ones rather than redrawing them.
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils, NormalBlending, Points, ShaderMaterial, type Blending, type IUniform } from "three";
import type { Box } from "./paneField";
import type { TermLine } from "./WorkTerminal";

export type TermHelpers = {
  /** paneField's textPoints: points over a line of text's ink, in CSS px. */
  text(text: string, at: { x: number; y: number; px: number; align: "center" | "left" }, n: number, rand: () => number, weight?: number, family?: string): [number, number][];
  /** Points along a rounded box's edge: [x, y, accent]. */
  frame(box: Box & { r: number }, n: number, rand: () => number): [number, number, number][];
};
/** The field's uniforms the terminal draws with (the same objects, so they stay in step). */
export type TermShared = Record<"uTime" | "uDpr" | "uHalf" | "uOpacity" | "uColor" | "uAccent" | "uDanger" | "uTextAlpha", IUniform>;

export type PaneTerminal = {
  points: Points;
  setLines(lines: TermLine[]): void;
  setBox(box: Box | undefined): void;
  setBlending(b: Blending): void;
  /** A frame's step; true while something is still moving. */
  step(dt: number, on: boolean): boolean;
  /** Reduced motion: everything where it ends up. */
  settle(on: boolean): void;
  dispose(): void;
};

const MONO = `"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace`;
/** Points: the frame, then a slot per line (its prompt, its text, its caret). */
const NF = 640, SLOTS = 7, PER = 1600, NP = 48, NC = 36, NX = PER - NP - NC;
const N = NF + SLOTS * PER;
// Point kinds; 0 is a hidden point.
const FRAME = 1, GLYPH = 2, CARET = 3;
/** Type size, line height (in type sizes), padding inside the frame, CSS px. */
const PX = 13, LH = 1.6, PAD = 14;
/** Points per character: dense enough that a 13 px glyph reads as a letter, not a scatter. */
const PER_CHAR = 36;
/** The frame stays in the background: the commands are what to read. */
const FRAME_ALPHA = 0.26;
/** A command's brightness by age: the newest first, each older one a step dimmer. */
const AGE = [1, 0.74, 0.6, 0.5, 0.42, 0.36];
/** Seconds: lines sliding to their new places, a new line typed in, the frame gathering. */
const SLIDE = 0.45, TYPE = 0.55;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uHalf;
uniform float uMix;
uniform float uType;
uniform float uShow;
uniform float uBlink;
uniform float uTextAlpha;
attribute vec3 aStart;
attribute vec4 aSeed;
attribute vec4 aPrev;  // x, y, alpha before this change
attribute vec4 aNext;  // x, y, alpha after it; w: typing order (0..1), or -1 if already shown
attribute vec3 aLook;  // kind, accent, danger
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float kind = aLook.x;
  float depth = 0.45 + 0.55 * aStart.z;
  float t = uTime * aSeed.y;
  vec2 drift = aStart.xy * uHalf + vec2(sin(t + aSeed.x), cos(0.8 * t + 1.3 * aSeed.x)) * 18.0 * depth;
  float m = smoothstep(0.0, 1.0, uMix);
  float typed = aNext.w < 0.0 ? 1.0 : smoothstep(aNext.w, aNext.w + 0.03, uType);
  vec2 pos = drift; float a = 0.0, s = 1.5;
  if (kind > 0.5 && kind < 1.5) {
    // The frame: each point leaves the field a little after the last.
    float f = clamp((uShow - fract(aSeed.y * 7.13) * 0.4) / 0.6, 0.0, 1.0);
    f = f * f * (3.0 - 2.0 * f);
    pos = mix(drift, aNext.xy, f); a = aNext.z * f; s = 1.6;
  } else if (kind > 1.5 && kind < 2.5) {
    pos = mix(aPrev.xy, aNext.xy, m) + vec2(-4.0 * (1.0 - typed), 0.0);
    a = mix(aPrev.z, aNext.z * typed, m) * uTextAlpha * uShow;
  } else if (kind > 2.5) {
    pos = aNext.xy; a = aNext.z * typed * uBlink * uShow; s = 1.8;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a;
  vTint = aLook.y;
  vDanger = aLook.z;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform float uOpacity;
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float alpha = (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha * uOpacity;
  gl_FragColor = vec4(mix(mix(uColor, uAccent, vTint), uDanger, vDanger * 0.85), alpha);
}`;

type Slot = { key: string; text: string; chars: number; prompt: [number, number][]; glyphs: [number, number][]; end: number };

export function createPaneTerminal(shared: TermShared, helpers: TermHelpers): PaneTerminal {
  MathUtils.seededRandom(0x7e4a);
  const rand = () => MathUtils.seededRandom();
  const start = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    start.set([rand() * 2.2 - 0.1, rand() * 2.2 - 0.1, rand()], i * 3);
    seed.set([rand() * 6.283, 0.08 + rand() * 0.22, rand(), rand()], i * 4);
  }
  const prev = new Float32Array(N * 4), next = new Float32Array(N * 4), look = new Float32Array(N * 3);
  const aPrev = new BufferAttribute(prev, 4).setUsage(DynamicDrawUsage);
  const aNext = new BufferAttribute(next, 4).setUsage(DynamicDrawUsage);
  const aLook = new BufferAttribute(look, 3).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("aStart", new BufferAttribute(start, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aPrev", aPrev);
  geometry.setAttribute("aNext", aNext);
  geometry.setAttribute("aLook", aLook);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
  geometry.boundingSphere = null;
  const own = { uMix: { value: 1 }, uType: { value: 1 }, uShow: { value: 0 }, uBlink: { value: 1 } };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, ...own }, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;

  let box: Box | undefined;
  let lines: TermLine[] = [];
  const slots: (Slot | null)[] = Array(SLOTS).fill(null);
  const upload = () => { aPrev.needsUpdate = true; aNext.needsUpdate = true; aLook.needsUpdate = true; };
  const set = (i: number, x: number, y: number, a: number, order: number, kind: number, accent = 0, danger = 0) => {
    next.set([x, y, a, order], i * 4);
    look.set([kind, accent, danger], i * 3);
  };

  /** Characters that fit on a line after the prompt. */
  const fits = () => (box ? Math.max(8, Math.floor((box.w - 2 * PAD - PX * 1.3) / (PX * 0.6))) : 60);
  const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

  /** A line's points, at (0, 0), made once per text. */
  function shape(key: string, text: string, chars: number): Slot {
    MathUtils.seededRandom(0x1000 + text.length);
    const glyphs = text ? helpers.text(text, { x: 0, y: 0, px: PX, align: "left" }, Math.min(NX, Math.max(40, text.length * PER_CHAR)), rand, 500, MONO) : [];
    const prompt = helpers.text("$", { x: 0, y: 0, px: PX, align: "left" }, NP, rand, 600, MONO);
    return { key, text, chars, prompt, glyphs, end: glyphs.reduce((m, p) => Math.max(m, p[0]), 0) };
  }

  /** Every point where the lines now say; `animate` false puts them there without a move. */
  function place(animate: boolean) {
    // Where each point is now becomes where it moves from.
    for (let i = 0; i < N; i++) prev.set([next[i * 4]!, next[i * 4 + 1]!, animate ? next[i * 4 + 2]! : 0, 0], i * 4);
    look.fill(0);
    next.fill(0);
    if (!box) { upload(); return; }
    const b = box;
    helpers.frame({ ...b, r: 10 }, NF, rand).slice(0, NF).forEach(([x, y], i) => set(i, x, y, FRAME_ALPHA, -1, FRAME));
    const rows = Math.max(1, Math.floor((b.h - 2 * PAD) / (PX * LH)));
    const shown = lines.slice(-rows);
    const chars = fits();
    // Each command's age (0: the newest); a line of output takes its command's.
    const age: number[] = [];
    for (let k = shown.length - 1, n = -1; k >= 0; k--) { if (shown[k]!.prompt) n++; age[k] = Math.max(0, n); }
    // Keep each line's slot; a new line takes a free one.
    const keys = new Set(shown.map((l) => l.key));
    const fresh = new Set<number>();
    for (let s = 0; s < SLOTS; s++) if (slots[s] && !keys.has(slots[s]!.key)) {
      // Gone: its points fade where they were.
      const base = NF + s * PER;
      for (let k = 0; k < PER; k++) { const i = base + k; next.set([prev[i * 4]!, prev[i * 4 + 1]!, 0, -1], i * 4); look.set([GLYPH, 0, 0], i * 3); }
      slots[s] = null;
    }
    shown.forEach((l, row) => {
      const text = clip(l.text, l.prompt ? chars : chars + 2);
      let s = slots.findIndex((x) => x?.key === l.key);
      if (s < 0) { s = slots.findIndex((x) => !x); fresh.add(s); }
      if (s < 0) return;
      const had = slots[s];
      if (!had || had.text !== text) { if (had) fresh.add(s); slots[s] = shape(l.key, text, chars); }
      const sl = slots[s]!, isNew = animate && fresh.has(s);
      const base = NF + s * PER;
      const y = b.y + b.h - PAD - (shown.length - 1 - row + 0.5) * PX * LH;
      const x0 = b.x + PAD, tx = x0 + PX * 1.3;
      const bright = l.tone === "run" || l.tone === "last" ? 1 : l.tone === "out" ? 0.5 : AGE[Math.min(age[row]!, AGE.length - 1)]!;
      const span = sl.end || 1;
      sl.prompt.forEach(([px, py], k) => set(base + k, x0 + px, y + py, l.prompt ? bright : 0, isNew ? 0 : -1, GLYPH, l.tone === "error" ? 0 : 1, l.tone === "error" ? 1 : 0));
      sl.glyphs.forEach(([px, py], k) => set(base + NP + k, (l.prompt ? tx : x0 + PX * 1.3) + px, y + py, bright, isNew ? 0.04 + 0.92 * (px / span) : -1, GLYPH));
      for (let k = 0; k < NC; k++) set(base + NP + NX + k, tx + sl.end + 5 + (rand() - 0.5) * 6, y + (rand() - 0.5) * PX * 0.95, l.tone === "run" ? 1 : 0, isNew ? 0.96 : -1, CARET, 1);
      // A new line comes in where it will be.
      if (isNew) for (let k = 0; k < NP + sl.glyphs.length; k++) { const i = base + k; prev.set([next[i * 4]!, next[i * 4 + 1]!, 0, 0], i * 4); }
    });
    if (animate) { own.uMix.value = 0; if (fresh.size) own.uType.value = 0; }
    upload();
  }

  return {
    points,
    setLines(l) {
      if (JSON.stringify(l) === JSON.stringify(lines)) return;
      lines = l;
      place(own.uShow.value > 0.01);
    },
    setBox(b) {
      if (JSON.stringify(b) === JSON.stringify(box)) return;
      box = b;
      for (let s = 0; s < SLOTS; s++) if (slots[s] && slots[s]!.chars !== fits()) slots[s] = null;
      place(false);
      own.uMix.value = own.uType.value = 1;
    },
    setBlending(b) { material.blending = b; material.needsUpdate = true; },
    step(dt, on) {
      const goal = on && lines.length && box ? 1 : 0;
      own.uShow.value = MathUtils.damp(own.uShow.value, goal, goal ? 2.2 : 4, dt);
      own.uMix.value = Math.min(1, own.uMix.value + dt / SLIDE);
      own.uType.value = Math.min(1, own.uType.value + dt / TYPE);
      own.uBlink.value = own.uType.value < 1 || Math.sin(shared.uTime.value * 6) > -0.2 ? 1 : 0.12;
      return own.uMix.value < 1 || own.uType.value < 1 || Math.abs(own.uShow.value - goal) > 0.002;
    },
    settle(on) {
      own.uMix.value = own.uType.value = own.uBlink.value = 1;
      own.uShow.value = on && lines.length && box ? 1 : 0;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
