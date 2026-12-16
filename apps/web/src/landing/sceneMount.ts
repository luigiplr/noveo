// Mounts the landing's, platform pages' and /agents' three.js scenes (scenes.js, platformScenes.js, agentsScenes.js). Where
// the browser can draw WebGL in a Worker, the scene canvases are handed to one (sceneWorker.ts) and
// three.js never loads on the page's main thread; elsewhere sceneRunner.js draws them here, with
// the same kit. Either way this file is the page's side: it measures what the scenes need (each
// canvas's size and tone, the pointer, which are on screen, the tab hidden, the nav's active link,
// the closing heading's words) and applies what they send back (a lit tile, the stage, the 3D
// stack's labels). Loaded after the page has painted.
import type { CloseWord, ViewPatch } from "./sceneRunner.js";
import type { SceneLogos } from "./scenes.js";
import type { PlatformSceneOpts } from "./platformScenes.js";
import type { AgentsSceneOpts } from "./agentsScenes.js";
import type { FaceSource, FromSceneWorker, SceneFonts, ToSceneWorker } from "./sceneWorker";

type Kind = { kind: "landing"; opts: SceneLogos } | { kind: "platform"; opts: PlatformSceneOpts } | { kind: "agents"; opts: AgentsSceneOpts } | { kind: "privacy"; opts: null };
type Port = Pick<import("./sceneRunner.js").Runner, "add" | "set" | "page" | "dispose">;
type Emit = (key: string, value: unknown) => void;

/** The landing page's scenes under `root`, redrawn in their block's tone by retone(). */
export function mountScenes(root: HTMLElement, logos: SceneLogos) {
  return mount(root, { kind: "landing", opts: logos }, ".mock, .bs, .close");
}

/** noveo.dev/agents' scenes under `root` (agentsScenes.js). */
export function mountAgentsScenes(root: HTMLElement, opts: AgentsSceneOpts) {
  return mount(root, { kind: "agents", opts }, "[data-lean]");
}

/** noveo.dev/privacy's scene under `root` (privacyScenes.js). */
export function mountPrivacyScenes(root: HTMLElement) {
  return mount(root, { kind: "privacy", opts: null }, "[data-lean]");
}

/** A platform page's scenes under `root`. */
export function mountPlatformScenes(root: HTMLElement, opts: PlatformSceneOpts) {
  return mount(root, { kind: "platform", opts }, "[data-lean]");
}

const MONO = '"Geist Mono Variable"', SANS = '"Geist Variable"';

/** Canvases already handed to a worker: they can't be drawn on here, or handed over again. */
const handed = new WeakSet<HTMLCanvasElement>();

function mount(root: HTMLElement, what: Kind, leanHost: string) {
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>("canvas[data-scene]")].filter((c) => !handed.has(c));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const off: Array<() => void> = [];
  let port: Port | null = null, gone = false;

  const nameOf = (c: HTMLCanvasElement) => c.dataset.scene ?? "";
  const toneOf = (c: HTMLElement) => c.closest<HTMLElement>("[data-tone]")?.dataset.tone ?? "dark";
  const cycleEls = new Map(canvases.map((c) => [nameOf(c), [...root.querySelectorAll<HTMLElement>(`[data-cycle="${nameOf(c)}"] > *`)]]));
  const stageEls = [...root.querySelectorAll<HTMLElement>("[data-stage] span")];
  const labelEls = new Map<string, HTMLElement[]>();
  const labelPlaced = new WeakMap<HTMLElement, [string, string]>();

  // What the scenes send back: a lit tile in a list under a scene, the stage a scene is at, and the
  // 3D stack's labels, placed where its layers are.
  const onEmit: Emit = (key, value) => {
    if (gone) return;
    const [kind, name = ""] = key.split(":");
    if (kind === "stage") stageEls.forEach((el, i) => el.classList.toggle("on", i === value));
    else if (kind === "cycle") cycleEls.get(name)?.forEach((el, i) => el.classList.toggle("on", i === value));
    else if (kind === "labels") placeLabels(name, value as { texts: string[]; at: [number, number, number][] });
  };
  // These arrive every frame while the 3D stack turns: placed by transform, which moves them
  // without a layout, and only what changed is written.
  function placeLabels(name: string, { texts, at }: { texts: string[]; at: [number, number, number][] }) {
    let els = labelEls.get(name);
    if (!els) {
      const box = root.querySelector<HTMLElement>(`[data-labels="${name}"]`);
      if (!box) return;
      els = texts.map((_, i) => {
        const s = document.createElement("span"); s.className = "lab" + ((name === "bPrivacy" ? i === 0 : i === 1 || i === 5) ? " lit" : "");
        s.style.left = s.style.top = "0";
        box.appendChild(s); return s;
      });
      labelEls.set(name, els);
    }
    els.forEach((el, i) => {
      const t = texts[i], p = at[i];
      if (t !== undefined && el.textContent !== t) el.textContent = t;
      if (!p) return;
      // translateY(-50%) is the stylesheet's own (.lab), kept after the move.
      const tf = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translateY(-50%)`, op = p[2].toFixed(3);
      // Compared with what was written, not read back: the style serialises numbers its own way.
      let was = labelPlaced.get(el);
      if (!was) labelPlaced.set(el, (was = ["", ""]));
      if (was[0] !== tf) { el.style.transform = tf; was[0] = tf; }
      if (was[1] !== op) { el.style.opacity = op; was[1] = op; }
    });
  }

  /** The nav's active link, relative to the pill's canvas, or null when no section is in view. */
  function navRect(c: HTMLCanvasElement): ViewPatch["navRect"] {
    const link = c.parentElement?.querySelector('a[aria-current="true"]');
    if (!link) return null;
    const a = c.getBoundingClientRect(), r = link.getBoundingClientRect();
    return [r.left - a.left, r.top - a.top, r.width, r.height];
  }
  /** The closing heading's words ([data-close-word]), relative to their canvas, in their own font. */
  function closeWords(c: HTMLCanvasElement): CloseWord[] {
    const a = c.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>("[data-close-word]")].flatMap((el) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
      if (!r.width) return [];
      return [{
        text: el.textContent.trim(), x: r.left - a.left, y: r.top - a.top + r.height / 2, right: r.right - a.left, fs,
        weight: cs.fontWeight, family: cs.fontFamily, track: cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) / fs, lit: el.dataset.closeWord === "lit",
      }];
    });
  }
  const closeKey = new WeakMap<HTMLCanvasElement, string>();
  /** Size, and what depends on layout, for one canvas. */
  function measure(c: HTMLCanvasElement): ViewPatch {
    const r = c.getBoundingClientRect(), name = nameOf(c);
    const p: ViewPatch = { w: Math.round(r.width), h: Math.round(r.height) };
    if (name === "bNav") p.navRect = navRect(c);
    if (name === "bClose") {
      // Rebuilt (its text rasterised again) only when the words moved: a ResizeObserver's first
      // call, and fonts.ready on a page whose fonts were already in, measure the same.
      const words = closeWords(c), key = JSON.stringify(words);
      if (key !== closeKey.get(c)) { closeKey.set(c, key); p.words = words; p.rebuild = true; }
    }
    return p;
  }

  // The faces the landing's text is drawn in: the mono and sans for the scenes' own, and the
  // closing heading's (in its first family); a worker loads them itself.
  const fontSpecs = what.kind === "landing" ? [`500 48px ${MONO}`, `400 48px ${SANS}`, `700 48px ${SANS}`, ...headingSpecs(root)] : [];

  async function start() {
    port = (await workerPort(what, dpr, reduced, fontSpecs, onEmit)) ?? (await pagePort(what, dpr, reduced, fontSpecs, onEmit));
    if (gone) { port?.dispose(); port = null; return; }
    if (!port) return; // no WebGL: the page reads the same without its pictures
    const p = port;
    root.dataset.points = "on";
    canvases.forEach((c, id) => {
      const name = nameOf(c);
      cycleEls.get(name)?.[0]?.classList.add("on");
      p.add(id, name, c, { ...measure(c), tone: toneOf(c), labels: !!root.querySelector(`[data-labels="${name}"]`) });

      // The pointer, as -1..1 across the block the scene leans in.
      const host = c.closest<HTMLElement>(leanHost) ?? c.parentElement;
      if (host) {
        const move = (e: PointerEvent) => { const r = host.getBoundingClientRect(); p.set(id, { pointer: [((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2] }); };
        const leave = () => p.set(id, { pointer: [0, 0] });
        host.addEventListener("pointermove", move); host.addEventListener("pointerleave", leave);
        off.push(() => { host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); });
      }
      // An island that drives its scene (the workspace demo's build) sends it values as a "scene-set" event.
      const onSet = (e: Event) => p.set(id, (e as CustomEvent<ViewPatch>).detail);
      c.addEventListener("scene-set", onSet);
      off.push(() => c.removeEventListener("scene-set", onSet));
      // The band's tiles and the privacy list: the pointer on one holds its picture.
      if (name === "bBand" || name === "bPrivacy") {
        let hold: number | null = null;
        cycleEls.get(name)?.forEach((el, i) => {
          const enter = () => { hold = i; p.set(id, { hold }); };
          const leave = () => { if (hold === i) { hold = null; p.set(id, { hold }); } };
          el.addEventListener("pointerenter", enter); el.addEventListener("pointerleave", leave);
          off.push(() => { el.removeEventListener("pointerenter", enter); el.removeEventListener("pointerleave", leave); });
        });
      }
      // The pill follows the active link: when it changes, and when the nav's layout does.
      if (name === "bNav" && c.parentElement) {
        const send = () => p.set(id, { navRect: navRect(c) });
        const mo = new MutationObserver(send);
        mo.observe(c.parentElement, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
        const ro = new ResizeObserver(send);
        ro.observe(c.parentElement);
        off.push(() => { mo.disconnect(); ro.disconnect(); });
      }
    });

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) { const id = canvases.indexOf(e.target as HTMLCanvasElement); if (id >= 0) p.set(id, { visible: e.isIntersecting }); }
    }, { rootMargin: "120px" });
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) { const c = e.target as HTMLCanvasElement, id = canvases.indexOf(c); if (id >= 0) p.set(id, measure(c)); }
    });
    canvases.forEach((c) => { io.observe(c); ro.observe(c); });
    const onVis = () => p.page(document.visibilityState !== "visible");
    document.addEventListener("visibilitychange", onVis);
    onVis();
    off.push(() => { io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", onVis); });

    // Once the page's own fonts are in, the heading and the nav have their final layout: measure again.
    void document.fonts.ready.then(() => { if (!gone) canvases.forEach((c, id) => p.set(id, measure(c))); });
  }
  void start();

  return {
    retone() { canvases.forEach((c, id) => port?.set(id, { tone: toneOf(c) })); },
    dispose() {
      gone = true;
      off.forEach((f) => f());
      port?.dispose(); port = null;
      delete root.dataset.points;
    },
  };
}

/** The closing heading's font, as a spec to load ("300 48px Spectral"). */
function headingSpecs(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>("[data-close-word]")].map((el) => {
    const cs = getComputedStyle(el);
    return `${cs.fontWeight} 48px ${cs.fontFamily.split(",")[0]?.trim() ?? ""}`;
  });
}

const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, "");

/**
 * The page's @font-face rules for `families`, with absolute URLs, for the worker to load its own
 * copies; null when one of them isn't there to copy (then the page draws the scenes itself, so
 * their text never falls back to another face). CSS can't hand a FontFace across, and its rules
 * are the only place a face's source can be read back from.
 */
function faceSources(families: string[]): FaceSource[] | null {
  const want = new Set(families.map(unquote)), found = new Set<string>(), out: FaceSource[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; } // another origin's sheet
    const base = sheet.href ?? document.baseURI;
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const st = rule.style, family = unquote(st.getPropertyValue("font-family"));
      if (!want.has(family)) continue;
      const src = st.getPropertyValue("src").replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (_, _q: string, u: string) => `url("${new URL(u, base).href}")`);
      const d = (k: string) => st.getPropertyValue(k) || undefined;
      out.push({ family, src, descriptors: { weight: d("font-weight"), style: d("font-style"), stretch: d("font-stretch"), unicodeRange: d("unicode-range"), display: "block" } });
      found.add(family);
    }
  }
  return [...want].every((f) => found.has(f)) ? out : null;
}

/** The scenes in a Worker, or null where one can't draw them (then they're drawn on the page). */
async function workerPort(what: Kind, dpr: number, reduced: boolean, specs: string[], onEmit: Emit): Promise<Port | null> {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || !("transferControlToOffscreen" in HTMLCanvasElement.prototype)) return null;
  let fonts: SceneFonts | undefined;
  if (specs.length) {
    const faces = faceSources(specs.map((s) => s.replace(/^\S+\s+\S+\s+/, "")));
    if (!faces) return null;
    fonts = { faces, load: specs };
  }
  let worker: Worker;
  try { worker = new Worker(new URL("./sceneWorker.ts", import.meta.url), { type: "module", name: "scenes" }); }
  catch { return null; }
  const send = (m: ToSceneWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  const ok = await new Promise<boolean>((resolve) => {
    // A worker that never answers (its script failed to load) is a no.
    const timer = setTimeout(() => resolve(false), 10_000);
    const done = (yes: boolean) => { clearTimeout(timer); resolve(yes); };
    worker.onmessage = (e: MessageEvent<FromSceneWorker>) => {
      if (e.data.type === "ready") done(true);
      else if (e.data.type === "fail") done(false);
    };
    worker.onerror = () => done(false);
    send({ type: "init", dpr, reduced, fonts, ...what });
  });
  if (!ok) { worker.terminate(); return null; }
  worker.onmessage = (e: MessageEvent<FromSceneWorker>) => { if (e.data.type === "emit") onEmit(e.data.key, e.data.value); };
  worker.onerror = null;
  return {
    add(id, name, canvas, init) {
      if (!(canvas instanceof HTMLCanvasElement)) return;
      const c = canvas.transferControlToOffscreen();
      handed.add(canvas);
      send({ type: "add", id, name, canvas: c, init }, [c]);
    },
    set: (id, patch) => send({ type: "set", id, patch }),
    page: (hidden) => send({ type: "page", hidden }),
    // The worker disposes its renderer and closes itself; terminate() too, in case it's stuck.
    dispose() { send({ type: "dispose" }); setTimeout(() => worker.terminate(), 1000); },
  };
}

/** The scenes drawn on the page's own thread, three.js loaded here; null without WebGL. */
async function pagePort(what: Kind, dpr: number, reduced: boolean, specs: string[], onEmit: Emit): Promise<Port | null> {
  const [{ createRunner }, kit] = await Promise.all([
    import("./sceneRunner.js"),
    what.kind === "landing"
      ? import("./scenes.js").then((m) => (env: Parameters<typeof m.landingKit>[0]) => m.landingKit(env, what.opts))
      : what.kind === "agents"
        ? import("./agentsScenes.js").then((m) => (env: Parameters<typeof m.agentsKit>[0]) => m.agentsKit(env, what.opts))
        : what.kind === "privacy"
          ? import("./privacyScenes.js").then((m) => (env: Parameters<typeof m.privacyKit>[0]) => m.privacyKit(env))
          : import("./platformScenes.js").then((m) => (env: Parameters<typeof m.platformKit>[0]) => m.platformKit(env, what.opts)),
  ]);
  const runner = createRunner({ dpr, reduced, emit: onEmit, kit });
  if (!runner) return null;
  // Text drawn before its face has loaded falls back to another: draw again once they're in.
  if (specs.length) void Promise.all(specs.map((s) => document.fonts.load(s))).catch(() => {}).finally(() => runner.rebuild());
  return runner;
}
