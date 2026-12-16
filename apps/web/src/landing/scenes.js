// The landing page's pictures (Landing.tsx), every one drawn in points by one three.js renderer
// (sceneRunner.js, in a Worker where the browser can draw WebGL there, sceneMount.ts). This is
// their kit: how each scene is built and how it moves. A scene's colours come from the tone of the
// block it sits in ([data-tone]); what it needs from the page (the nav's active link, the closing
// heading's words, the tile under the pointer) arrives as data on its view.
//   bBoot    a boot log typed in points, then every point lifts off and rebuilds as an app
//   bBuild   an editor typing app/page.jsx while the page it describes appears beside it
//   bStack   the browser tab taken apart in 3D: your app, fx, the runtime, Linux, your files; the
//            runtime layer dissolves and gathers again as each stack a project can be (logos.stacks)
//   bBand    a browser window in points holding each stack in turn, its tile lit beside it (band.js)
//   bModels  provider tiles round the mark, prompt and reply streaming to the lit one (models.js)
//   bWall    requests breaking on a wall; the extension and the Relay app going round it to a globe
//   bPrivacy your computer, our servers (left empty) and one picture per privacy point (privacy3d.js)
//   bDeploy  your app built, bundled into a package and shipped into each host in turn (deploy3d.js)
//   bClose   "Build in …" in points over the page's own heading, its lit word turning, a padlock beside it (close3d.js)
//   bMark    the mark in the nav, in points (mark.js)
//   bNav     the nav's active pill in points, gliding to the section in view (navpill.js)
//   bStars   faint twinkling stars over the hero's sky (stars.js)
//   bRidge   the hero's ridges at dusk, a shader rather than points (ridge.js)
import * as THREE from "three";
import { makeRidge } from "./ridge.js";
import { DEPLOY_VERT, DEPLOY_PERIOD, DEPLOY_STILL, deployFrame, deployPoints } from "./deploy3d.js";
import { MARK_VERT, markPoints } from "./mark.js";
import { makeStars } from "./stars.js";
import { NAV_VERT, navPoints } from "./navpill.js";
import { BAND_VERT, bandPoints } from "./band.js";
import { MODELS_VERT, MODELS_EVERY, MODELS_SWAP, modelsPoints } from "./models.js";
import { EARTH_GLSL, earthPoints } from "@/components/factory/earth";
import { CLOSE_VERT, CLOSE_WORDS, CLOSE_EVERY, CLOSE_SWAP } from "./close3d.js";
import { PRIVACY_VERT, PRIVACY_EVERY, PRIVACY_SWAP, PRIVACY_N, PRIVACY_LABELS, PRIVACY_SPOTS, privacyShapes } from "./privacy3d.js";

/**
 * The landing's scenes, for createRunner (sceneRunner.js). `logos`: the six providers' paths
 * (24-unit icons) as `providers`, and `fx` (fx's own viewBox), `next`, `node` and `wasm`;
 * `stacks`, the runtime layer's turns: a label, the framework's mark and its runtime's (24-unit paths).
 */
export function landingKit({ dpr, reduced, emit, ctx2d }, logos) {
  const FRAG = `
    uniform vec3 uInk, uAccent, uDanger;
    uniform float uLight;
    varying float vAlpha, vTint, vGlow, vDanger;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      // Edges in order: reversed ones are undefined in GLSL.
      float core = 1.0 - smoothstep(mix(0.15, 0.22, uLight), 0.5, d);
      float spark = (1.0 - smoothstep(0.08, 0.26, d)) * (0.7 + 0.3 * vGlow);
      float halo = (1.0 - smoothstep(0.0, 0.5, d)) * (0.14 + 0.3 * vGlow) * (1.0 - 0.5 * uLight);
      float shape = mix(core, max(spark, halo), step(0.001, vGlow));
      vec3 acc = mix(uAccent, min(uAccent * vec3(1.06, 0.92, 1.28) + 0.1, 1.0), vGlow * (1.0 - uLight));
      gl_FragColor = vec4(mix(mix(uInk, acc, vTint), uDanger, vDanger), shape * vAlpha);
    }`;

  // 2D scenes, CSS px, y down. kind: 0/1 gather (ink/glowing accent), 2 drift, 3/4 typed, 5 caret,
  // 6 blocked stream, 7/8 over/under the wall, 9 wall, 10 lit frame, 11 stream from the active tile,
  // 12-15 boot-to-app morph (log tint, app tint).
  const VERT2 = `
    uniform float uTime, uDpr, uHead, uBlink, uActive, uPx, uMorph, uFade;
    uniform vec2 uCaret, uA, uB, uSize;
    uniform float uWallX, uGlobeR;
    ${EARTH_GLSL}
    attribute vec2 aFrom;
    attribute vec4 aInfo;
    varying float vAlpha, vTint, vGlow, vDanger;
    void main() {
      float delay = aInfo.x, ph = aInfo.y, kind = aInfo.z, ord = aInfo.w;
      vec2 p = position.xy; float a = 0.8; float s = 1.6 * uPx; float tint = 0.0; float glow = 0.0; float danger = 0.0;
      vec2 drift = aFrom + vec2(sin(uTime * 0.3 + ph * 6.28), cos(uTime * 0.25 + ph * 5.0)) * 7.0;
      if (kind < 1.5) {
        float g = clamp((uTime - 0.3 - delay * 1.4) / 1.3, 0.0, 1.0); g = g * g * (3.0 - 2.0 * g);
        vec2 wob = vec2(sin(uTime * 1.3 + ph * 40.0), cos(uTime * 1.1 + ph * 30.0)) * (0.5 + (1.0 - g) * 10.0);
        p = mix(drift, position.xy, g) + wob;
        a = mix(0.14, kind > 0.5 ? 0.95 : 0.85, g);
        if (kind > 0.5) { tint = 1.0; float w = 0.5 + 0.5 * sin(uTime * 1.9 - (p.x * 0.05 + p.y * 0.03)); glow = g * w * w; s *= 1.45; }
      } else if (kind < 2.5) {
        p = drift; a = 0.11; s = 1.15 * uPx;
      } else if (kind < 4.5) {
        float t = smoothstep(ord, ord + 0.004, uHead);
        p = position.xy + vec2(-4.0 * (1.0 - t), 0.0); a = t * (kind > 3.5 ? 0.95 : 0.78); tint = kind > 3.5 ? 1.0 : 0.0;
      } else if (kind < 5.5) {
        p = uCaret + position.xy; a = uBlink; tint = 1.0; s = 1.8 * uPx;
      } else if (kind < 6.5) {
        float t = fract(uTime * (0.16 + 0.08 * fract(ph * 7.1)) + ph);
        float stopAt = (uWallX - uA.x - 6.0) / (uB.x - uA.x);
        p = mix(uA, uB, min(t, stopAt)) + vec2(0.0, (fract(ph * 13.7) - 0.5) * 6.0);
        float past = max(0.0, t - stopAt) / (1.0 - stopAt);
        p += vec2(-past * 26.0, (fract(ph * 3.3) - 0.5) * past * 60.0);
        a = 0.7 * (1.0 - smoothstep(0.0, 0.6, past)) * smoothstep(0.0, 0.08, t); danger = smoothstep(0.0, 0.2, past) * 0.85;
      } else if (kind < 8.5) {
        float peak = kind < 7.5 ? uSize.y * 0.2 : uSize.y * 0.78;
        vec2 c = vec2(uWallX, 2.0 * peak - uA.y);
        float tt = fract(uTime * 0.22 + ph);
        p = mix(mix(uA, c, tt), mix(c, uB, tt), tt) + vec2(0.0, (fract(ph * 5.9) - 0.5) * 5.0);
        a = 0.9 * smoothstep(0.0, 0.06, tt) * (1.0 - smoothstep(0.92, 1.0, tt)); tint = 1.0; s *= 1.1;
      } else if (kind < 9.5) {
        float hit = exp(-pow((p.y - uA.y) / 10.0, 2.0)) * (0.5 + 0.5 * sin(uTime * 9.0 + ph * 20.0));
        a = 0.35 + 0.45 * hit; danger = 0.6 + 0.4 * hit;
      } else if (kind < 10.5) {
        float band = fract(ord - uTime * 0.12);
        float gl = exp(-pow(min(band, 1.0 - band) * 9.0, 2.0));
        a = 0.28 + 0.62 * gl; tint = gl; s *= 1.0 + gl * 0.5;
      } else if (kind < 11.5) {
        float on = 1.0 - step(0.5, abs(ord - uActive));
        float tt = fract(uTime * 0.55 + ph);
        vec2 d = aFrom - position.xy, n = normalize(vec2(-d.y, d.x));
        vec2 c = (position.xy + aFrom) * 0.5 + n * length(d) * 0.25;
        p = mix(mix(position.xy, c, tt), mix(c, aFrom, tt), tt);
        a = on * 0.9 * smoothstep(0.0, 0.08, tt) * (1.0 - smoothstep(0.85, 1.0, tt)); tint = 1.0;
      } else if (kind > 15.5 && kind < 16.5) {
        // The globe: a point of a sphere (position, a unit vector) turning about its axis; land (ord 1) brighter.
        vec3 r = earthTurn(position, uTime), e = earthLook(r, ord);
        p = uB + vec2(r.x, -r.y) * uGlobeR;
        a = e.x; s *= e.y; tint = e.z;
      } else if (kind > 16.5) {
        // A provider's logo in its tile: lit while that tile is the one streaming into the mark.
        float on = 1.0 - step(0.5, abs(ord - uActive));
        a = 0.6 + 0.35 * on; tint = on; glow = on * 0.5;
      } else {
        float k = kind - 12.0, tA = mod(k, 2.0), tB = floor(k / 2.0);
        float e = smoothstep(delay * 0.45, delay * 0.45 + 0.55, uMorph);
        float sw = sin(e * 3.14159);
        float ang = ph * 6.2832 + uTime * 0.8;
        p = mix(position.xy, aFrom, e) + vec2(cos(ang), sin(ang)) * sw * (30.0 + 50.0 * fract(ph * 3.7));
        float typed = smoothstep(ord, ord + 0.003, uHead);
        a = mix(typed * (tA > 0.5 ? 0.95 : 0.8), 0.9, e) * uFade;
        tint = mix(tA, tB, e); s = (1.45 + sw * 0.6) * uPx;
        glow = tint > 0.5 ? 0.6 * tint : sw * 0.4;
      }
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
      gl_PointSize = s * uDpr;
      vAlpha = a; vTint = tint; vGlow = glow; vDanger = danger;
    }`;

  // The exploded tab, in world units. kind: 0/1 layer (ink/accent), 2 pulse down and up the stack,
  // 3 pulse out to the provider, 4 the tab's frame.
  const VERT3 = `
    uniform float uTime, uDpr, uPx, uOpen, uSlot, uPrevSlot, uSwap;
    uniform vec3 uAgent, uProv;
    attribute vec3 aFrom;
    attribute float aSlot;
    attribute vec4 aInfo;
    varying float vAlpha, vTint, vGlow, vDanger;
    void main() {
      float delay = aInfo.x, ph = aInfo.y, kind = aInfo.z, open = aInfo.w;
      vec3 p = position; float a = 0.75; float s = 2.0 * uPx; float tint = 0.0; float glow = 0.0;
      // The runtime layer's turns (aSlot >= 0): the one going dissolves, its points drifting apart
      // and fading, each in its own moment; the next gathers out of a drift of its own.
      float shown = 1.0; vec3 slide = vec3(0.0);
      if (aSlot > -0.5) {
        float st = fract(ph * 13.7) * 0.25;
        float goOut = smoothstep(st, st + 0.45, uSwap), comeIn = smoothstep(0.3 + st, 0.75 + st, uSwap);
        vec3 drift = normalize(vec3(sin(ph * 91.0), 0.6 + 0.5 * cos(ph * 37.0), cos(ph * 53.0))) * (0.35 + 0.5 * fract(ph * 7.1));
        if (abs(aSlot - uSlot) < 0.5) { shown = comeIn; slide = drift.zxy * (1.0 - comeIn) * (1.0 - comeIn); }
        else if (abs(aSlot - uPrevSlot) < 0.5) { shown = 1.0 - goOut; slide = drift * goOut * goOut; }
        else shown = 0.0;
      }
      if (kind < 1.5 || kind > 3.5) {
        // The stack is simply there when it comes into view: no gathering in from nothing.
        float g = 1.0;
        vec3 placed = position + vec3(0.0, open * uOpen, 0.0) + slide;
        p = mix(aFrom, placed, g) + vec3(sin(uTime * 1.1 + ph * 30.0), cos(uTime * 0.9 + ph * 20.0), sin(uTime + ph * 10.0)) * 0.006;
        a = mix(0.05, kind > 0.5 && kind < 1.5 ? 0.95 : (kind > 3.5 ? 0.32 : 0.7), g);
        if (kind > 0.5 && kind < 1.5) { tint = 1.0; float w = 0.5 + 0.5 * sin(uTime * 1.9 - (p.x + p.z) * 3.0); glow = g * w * w; s *= 1.3; }
        if (kind > 3.5) { float band = fract(ph - uTime * 0.1); float gl = exp(-pow(min(band, 1.0 - band) * 8.0, 2.0)); a += gl * 0.5 * g; tint = gl; }
        if (kind > 4.5) { a *= 0.32; s *= 0.8; } // glass and leaders, faint
      } else if (kind < 2.5) {
        float tt = fract(uTime * 0.18 + ph), tri = 1.0 - abs(tt * 2.0 - 1.0);
        float top = 1.2 * uOpen + 0.05, bottom = -1.2 * uOpen - 0.05;
        float r = 0.04 + 0.05 * fract(ph * 7.3);
        p = vec3(cos(ph * 40.0) * r, mix(top, bottom, tri), sin(ph * 40.0) * r);
        a = 0.85 * uOpen; tint = 1.0; glow = 0.7; s *= 1.2;
      } else {
        float tt = fract(uTime * 0.3 + ph), tri = 1.0 - abs(tt * 2.0 - 1.0);
        vec3 from = uAgent * vec3(1.0, uOpen, 1.0);
        vec3 mid = mix(from, uProv, 0.5) + vec3(0.0, 0.6, 0.0);
        p = mix(mix(from, mid, tri), mix(mid, uProv, tri), tri) + vec3(sin(ph * 50.0), cos(ph * 40.0), sin(ph * 30.0)) * 0.02;
        a = 0.9 * uOpen; tint = 1.0; glow = 0.8;
      }
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = shown > 0.001 ? s * uDpr * (6.5 / -mv.z) : 0.0;
      vAlpha = a * shown; vTint = tint; vGlow = glow; vDanger = 0.0;
    }`;

  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  function markPoint() {
    if (rand() < 0.86) {
      const t = rand(); let x, y;
      if (t < 0.34) { x = 14; y = 30 + (t / 0.34) * 22; }
      else if (t < 0.68) { x = 42; y = 30 + ((t - 0.34) / 0.34) * 22; }
      else { const a = Math.PI + ((t - 0.68) / 0.32) * Math.PI; x = 28 + Math.cos(a) * 14; y = 30 + Math.sin(a) * 14; }
      return [x + (rand() - 0.5) * 5.6, y + (rand() - 0.5) * 5.6, false];
    }
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 5;
    return [52 + Math.cos(a) * r, 16 + Math.sin(a) * r, true];
  }
  function onRoundRect(x, y, w, h, r, u) {
    const seg = [w - 2 * r, Math.PI * r / 2, h - 2 * r, Math.PI * r / 2, w - 2 * r, Math.PI * r / 2, h - 2 * r, Math.PI * r / 2];
    let d = u * seg.reduce((a, b) => a + b, 0), k = 0;
    while (k < 7 && d > seg[k]) { d -= seg[k]; k++; }
    const arc = (cx, cy, a0) => [cx + Math.cos(a0 + d / r) * r, cy + Math.sin(a0 + d / r) * r];
    switch (k) {
      case 0: return [x + r + d, y];
      case 1: return arc(x + w - r, y + r, -Math.PI / 2);
      case 2: return [x + w, y + r + d];
      case 3: return arc(x + w - r, y + h - r, 0);
      case 4: return [x + w - r - d, y + h];
      case 5: return arc(x + r, y + h - r, Math.PI / 2);
      case 6: return [x, y + h - r - d];
      default: return arc(x + r, y + r, Math.PI);
    }
  }
  function roundRectPoints(x, y, w, h, r, n, out, kind = 10) {
    for (let i = 0; i < n; i++) { const u = rand(), [px, py] = onRoundRect(x, y, w, h, r, u); out.push({ x: px + (rand() - 0.5) * 0.8, y: py + (rand() - 0.5) * 0.8, kind, ord: u }); }
  }
  function linePoints(x0, y0, x1, y1, n, out, kind = 10) {
    for (let i = 0; i < n; i++) { const u = rand(); out.push({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u + (rand() - 0.5) * 0.6, kind, ord: u }); }
  }
  function textPoints(text, x, y, h, keep, weight = 500, family = '"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace', px = 48, tracking = 0) {
    const c = ctx2d();
    const font = `${weight} ${px}px ${family}`;
    const setup = () => { c.font = font; c.letterSpacing = `${(tracking * px).toFixed(2)}px`; };
    setup();
    const w = Math.ceil(c.measureText(text).width) + 4, hh = Math.ceil(px * 1.4);
    c.canvas.width = w; c.canvas.height = hh; setup(); c.textBaseline = "middle"; c.fillText(text, 2, hh / 2);
    const data = c.getImageData(0, 0, w, hh).data, k = h / px, out = [];
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 110 || rand() > keep) continue;
      const p = (i - 3) / 4;
      out.push({ x: x + (p % w) * k, y: y + (Math.floor(p / w) - hh / 2) * k, f: (p % w) / w });
    }
    return out;
  }
  /** Points over an SVG path's ink (24-unit icons), centred at (cx, cy), `size` px across. */
  function pathPoints(d, cx, cy, size, keep, box = 24, ox = 0, oy = 0) {
    const px = 96, c = ctx2d();
    c.canvas.width = px; c.canvas.height = px;
    const k0 = px / box; c.setTransform(k0, 0, 0, k0, -ox * k0, -oy * k0); c.fill(new Path2D(d));
    const data = c.getImageData(0, 0, px, px).data, k = size / px, out = [];
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 110 || rand() > keep) continue;
      const p = (i - 3) / 4;
      out.push({ x: cx + ((p % px) - px / 2) * k, y: cy + (Math.floor(p / px) - px / 2) * k });
    }
    return out;
  }
  const field = (w, h, n, out) => { for (let i = 0; i < n; i++) out.push({ x: rand() * w, y: rand() * h, kind: 2, from: [rand() * w, rand() * h] }); };
  const mark2 = (cx, cy, size, n, out) => {
    for (let i = 0; i < n; i++) {
      const [mx, my, dot] = markPoint();
      out.push({ x: cx + (mx - 32) / 64 * size, y: cy + (my - 32) / 64 * size, kind: dot ? 1 : 0, delay: rand(), from: [cx + (rand() - 0.5) * size * 3.2, cy + (rand() - 0.5) * size * 2.4] });
    }
  };
  const addCaret = (out) => { for (let k = 0; k < 22; k++) out.push({ x: (rand() - 0.5) * 2, y: (rand() - 0.5) * 12, kind: 5 }); };
  // ChatGPT, Anthropic, OpenRouter, Hugging Face, Pollinations, EUrouter: the sign-in tiles' own marks.
  const LOGOS = logos.providers;
  const TONES = {
    dark: { ink: "#eef1f6", accent: "#6f9dff", danger: "#ff6b6b", light: 0 },
    light: { ink: "#0f1218", accent: "#2a64e6", danger: "#d4473b", light: 1 },
  };

  const SCENES = {
    bBoot(w, h) {
      const narrow = w < 720;
      const sx = narrow ? 18 : w * 0.53, sy = narrow ? h * 0.6 : h * 0.22;
      // Wide: from just past the middle to well clear of the right edge (8% of the width, 64 px at least).
      const sw = narrow ? w - 36 : w - sx - Math.max(64, w * 0.08), sh = narrow ? h * 0.34 : h * 0.62;
      const BOOT = [
        ["noveo: starting Linux in this tab", 0], ["[ ok ] kernel up (WebAssembly)", 0], ["[ ok ] node, pnpm, turbopack", 0],
        ["$ next dev", 1], ["  ready on localhost:3000", 0], ["agent: building a booking page", 1],
      ];
      const th = Math.min(13.5, sw / 34 * 1.15), lh = th * 2.1, total = BOOT.reduce((a, [t]) => a + t.length, 0);
      const log = []; let before = 0;
      BOOT.forEach(([t, acc], row) => {
        textPoints(t, sx, sy + th + row * lh, th, 0.62).forEach((p) => {
          log.push({ x: p.x, y: p.y, acc: acc || (t.startsWith("[ ok") && p.f * t.length < 6) ? 1 : 0, ord: ((before + p.f * t.length) / total) * 0.97 });
        });
        before += t.length;
      });
      const app = [], N = log.length;
      const blocks = [
        { x: 0, y: 0, w: 1, h: 0.06, fill: 0, acc: 0, wt: 0.6 }, { x: 0, y: 0.13, w: 0.72, h: 0.08, fill: 1, acc: 0, wt: 1.6 },
        { x: 0, y: 0.24, w: 0.52, h: 0.08, fill: 1, acc: 0, wt: 1.4 }, { x: 0, y: 0.37, w: 0.6, h: 0.03, fill: 1, acc: 0, wt: 0.6 },
        { x: 0, y: 0.46, w: 0.24, h: 0.08, fill: 1, acc: 1, wt: 1.0 },
        { x: 0, y: 0.62, w: 0.31, h: 0.3, fill: 0, acc: 0, wt: 1.0 }, { x: 0.345, y: 0.62, w: 0.31, h: 0.3, fill: 0, acc: 0, wt: 1.0 }, { x: 0.69, y: 0.62, w: 0.31, h: 0.3, fill: 0, acc: 1, wt: 1.0 },
      ];
      const wsum = blocks.reduce((a, b) => a + b.wt, 0);
      blocks.forEach((b) => {
        const n = Math.round((b.wt / wsum) * N);
        for (let i = 0; i < n; i++) {
          let x, y;
          if (b.fill) { x = b.x + rand() * b.w; y = b.y + rand() * b.h; } else { [x, y] = onRoundRect(b.x, b.y, b.w, b.h, Math.min(0.03, b.h / 2), rand()); }
          app.push({ x: sx + x * sw, y: sy + y * sh, acc: b.acc });
        }
      });
      while (app.length < N) app.push({ ...app[Math.floor(rand() * app.length)] });
      app.length = N;
      const byRow = (a, b) => Math.floor(a.y / 14) - Math.floor(b.y / 14) || a.x - b.x;
      const L = log.slice().sort(byRow), A = app.slice().sort(byRow), pts = [];
      L.forEach((p, i) => { const q = A[i]; pts.push({ x: p.x, y: p.y, from: [q.x, q.y], kind: 12 + p.acc + q.acc * 2, ord: p.ord, delay: rand() }); });
      field(w, h, Math.round(w * h / 1800), pts);
      return { pts, px: 1, boot: { period: 11 } };
    },
    bBuild(w, h) {
      // The editor (left) types app/page.jsx in points; the preview (right) draws that page, each
      // part arriving as its line is written. Both are sized to the code and centred.
      const pts = [], narrow = w < 560, pad = Math.max(14, w * 0.03);
      const SANS = '"Geist Variable", ui-sans-serif, system-ui, sans-serif';
      const CODE = [
        "export default function Page() {",
        "  return (",
        '    <main className="mx-auto max-w-3xl">',
        "      <h1>Morning Flow Yoga</h1>",
        "      <p>Book a class in seconds.</p>",
        "      <button>Book a class</button>",
        "      <Classes days={week} />",
        "    </main>",
        "  );",
        "}",
      ];
      const ew = narrow ? w - pad * 2 : w * 0.52 - pad;
      const th = Math.min(13.5, ew / 44), lh = th * 2.05, tabH = Math.max(26, th * 2.6);
      const eh = Math.min(narrow ? h * 0.48 : h - pad * 2, tabH + lh * (CODE.length + 2.4));
      const ex = pad, ey = narrow ? pad : (h - eh) / 2;
      roundRectPoints(ex, ey, ew, eh, 12, Math.round((ew + eh) * 1.1), pts);
      linePoints(ex, ey + tabH, ex + ew, ey + tabH, Math.round(ew * 0.3), pts);
      textPoints("app/page.jsx", ex + 16, ey + tabH / 2, th * 0.95, 0.6).forEach((p) => pts.push({ x: p.x, y: p.y, kind: 10, ord: rand() }));
      const accentMask = (t) => { const m = new Array(t.length).fill(0); let q = false; for (let k = 0; k < t.length; k++) { if (t[k] === '"') { q = !q; m[k] = 1; } else if (q) m[k] = 1; } for (const kw of ["export", "default", "function", "return", "className", "days"]) { let at = t.indexOf(kw); while (at >= 0) { for (let k = at; k < at + kw.length; k++) m[k] = 1; at = t.indexOf(kw, at + 1); } } return m; };
      const total = CODE.reduce((a, t) => a + t.length, 0), top = ey + tabH + lh * 0.95, lineEnd = [];
      let before = 0; const typed = [];
      CODE.forEach((t, row) => {
        const y = top + row * lh, mask = accentMask(t);
        textPoints(String(row + 1), ex + 14, y, th * 0.8, 0.5).forEach((p) => pts.push({ x: p.x, y: p.y, kind: 10, ord: rand() }));
        textPoints(t, ex + 14 + th * 2.2, y, th, 0.66).forEach((p) => {
          const c = Math.min(t.length - 1, Math.floor(p.f * t.length));
          typed.push({ x: p.x, y: p.y, kind: mask[c] ? 4 : 3, ord: ((before + p.f * t.length) / total) * 0.9 });
        });
        before += t.length; lineEnd.push((before / total) * 0.9);
      });
      typed.forEach((p) => pts.push(p));
      textPoints("saved · compiled / in 412ms", ex + 14, top + CODE.length * lh + lh * 0.3, th * 0.8, 0.5).forEach((p) => pts.push({ x: p.x, y: p.y, kind: 4, ord: 0.96 + p.f * 0.03 }));

      // The preview: a window with its address, then the page itself.
      const px0 = narrow ? pad : w * 0.56, pw = narrow ? w - pad * 2 : w - pad - px0;
      const py0 = narrow ? ey + eh + pad : ey, ph = narrow ? h - py0 - pad : eh;
      roundRectPoints(px0, py0, pw, ph, 12, Math.round((pw + ph) * 1.0), pts);
      linePoints(px0, py0 + tabH, px0 + pw, py0 + tabH, Math.round(pw * 0.28), pts);
      textPoints("localhost:3000", px0 + 16, py0 + tabH / 2, th * 0.9, 0.55).forEach((p) => pts.push({ x: p.x, y: p.y, kind: 10, ord: rand() }));
      const ix = px0 + pw * 0.07, iw = pw * 0.86, iy = py0 + tabH, ih = ph - tabH;
      const add = (list, line, kind) => list.forEach((p) => pts.push({ x: p.x, y: p.y, kind, ord: lineEnd[line] + rand() * 0.008 }));
      const U = Math.min(iw / 26, ih / 16);
      // <main>: the page's own nav.
      add(textPoints("Morning Flow", ix, iy + U * 1.6, U * 0.75, 0.7, 600, SANS), 2, 3);
      add(textPoints("Classes   About", ix + iw - U * 7.4, iy + U * 1.6, U * 0.65, 0.6, 500, SANS), 2, 3);
      // <h1>, <p>, the button.
      add(textPoints("Morning Flow Yoga", ix, iy + U * 4.4, U * 1.9, 0.75, 700, SANS), 3, 3);
      add(textPoints("Book a class in seconds.", ix, iy + U * 6.5, U * 0.85, 0.65, 400, SANS), 4, 3);
      const bw = U * 7.2, bh = U * 1.7, bx = ix, by = iy + U * 7.9;
      const btn = []; roundRectPoints(bx, by, bw, bh, bh / 2, Math.round(bw * 2.2), btn, 4); add(btn, 5, 4);
      add(textPoints("Book a class", bx + U * 1.2, by + bh / 2, U * 0.72, 0.75, 600, SANS), 5, 4);
      // <Classes>: three cards, a day, a time and a class each.
      [["Mon 7:00", "Flow"], ["Wed 18:30", "Yin"], ["Sat 9:00", "Power"]].forEach(([when, what], ci) => {
        const cw = (iw - U * 1.2) / 3, cx = ix + ci * (cw + U * 0.6), cy = iy + U * 10.6, chh = U * 4.2;
        const card = []; roundRectPoints(cx, cy, cw, chh, U * 0.5, Math.round((cw + chh) * 1.4), card, ci === 1 ? 4 : 3); add(card, 6, ci === 1 ? 4 : 3);
        add(textPoints(when, cx + U * 0.6, cy + U * 1.2, U * 0.62, 0.6), 6, 3);
        add(textPoints(what, cx + U * 0.6, cy + U * 2.6, U * 1.05, 0.7, 700, SANS), 6, ci === 1 ? 4 : 3);
      });
      field(w, h, Math.round(w * h / 3200), pts);
      addCaret(pts);
      return { pts, px: 1, typing: { period: 9.5, run: 7 }, caret: typed };
    },
    bWall(w, h) {
      const pts = [];
      const A = [w * 0.16, h * 0.5], B = [w * 0.84, h * 0.5], wallX = w * 0.5, size = Math.min(w, h) * 0.24;
      mark2(A[0], A[1], size, 800, pts);
      // The internet: a globe of points (a Fibonacci sphere), its land from a few broad waves.
      for (const [x, y, z, land] of earthPoints(2600, rand)) pts.push({ x, y, z, kind: 16, ord: land });
      for (let i = 0; i < 200; i++) pts.push({ x: wallX + (rand() - 0.5) * 3, y: h * 0.32 + rand() * h * 0.36, kind: 9 });
      // Where each way goes round: a browser window over the wall (the extension), a computer under it (the Relay app).
      const ic = Math.min(w, h) * 0.1, topY = h * 0.2, botY = h * 0.78;
      roundRectPoints(wallX - ic * 0.75, topY - ic * 0.5, ic * 1.5, ic, ic * 0.12, Math.round(ic * 9), pts);
      linePoints(wallX - ic * 0.75, topY - ic * 0.22, wallX + ic * 0.75, topY - ic * 0.22, Math.round(ic * 2.2), pts);
      for (let d = 0; d < 3; d++) for (let k = 0; k < 10; k++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * ic * 0.045; pts.push({ x: wallX - ic * 0.6 + d * ic * 0.13 + Math.cos(a) * r, y: topY - ic * 0.36 + Math.sin(a) * r, kind: 10, ord: rand() }); }
      roundRectPoints(wallX - ic * 0.75, botY - ic * 0.56, ic * 1.5, ic * 0.92, ic * 0.1, Math.round(ic * 9), pts);
      linePoints(wallX - ic * 0.05, botY + ic * 0.36, wallX - ic * 0.12, botY + ic * 0.56, Math.round(ic * 0.8), pts);
      linePoints(wallX + ic * 0.05, botY + ic * 0.36, wallX + ic * 0.12, botY + ic * 0.56, Math.round(ic * 0.8), pts);
      linePoints(wallX - ic * 0.36, botY + ic * 0.58, wallX + ic * 0.36, botY + ic * 0.58, Math.round(ic * 2), pts);
      for (let i = 0; i < 180; i++) pts.push({ x: 0, y: 0, kind: 6 });
      for (let i = 0; i < 220; i++) pts.push({ x: 0, y: 0, kind: 7 });
      for (let i = 0; i < 220; i++) pts.push({ x: 0, y: 0, kind: 8 });
      field(w, h, Math.round(w * h / 2600), pts);
      return { pts, px: 1, wall: { A, B, wallX, globeR: size * 0.32 } };
    },

  };

  // The exploded tab.
  const STACKS = logos.stacks?.length ? logos.stacks : [{ name: "Next.js on Node", mark: logos.next, runtime: logos.node }];
  const RUNTIME = 2;
  const LAYERS = [{ name: "Your app", y: 1.5 }, { name: "fx agent", y: 0.75 }, { name: STACKS[0].name, y: 0.0 }, { name: "Linux", y: -0.75 }, { name: "Your files", y: -1.5 }];
  /** Seconds each stack holds the runtime layer, the swap between two, and when the first swap comes (the stack has opened). */
  const STACK_EVERY = 3.8, STACK_SWAP = 1.8, STACK_FROM = 3.2;
  // The logos the layers show: fx (its own viewBox), Next.js, Node.js and WebAssembly.
  const MARK_PATHS = logos;
  const PW = 2.4, PD = 1.5;
  function stack3D() {
    const pts = [];
    // Your AI provider: above the stack, in the labels' column, where the pulses from fx arc out to.
    const prov = [2.15, 2.45, PD / 2];
    // The runtime layer's turn a point belongs to (-1: every layer else, always there).
    let slot = -1;
    const put = (x, z, kind, layerY) => pts.push({ x, y: 0, z, kind, open: layerY, slot, from: [(rand() - 0.5) * 8, (rand() - 0.5) * 5, (rand() - 0.5) * 6], ph: rand(), delay: rand() });
    const outline = (layerY, n) => { for (let i = 0; i < n; i++) { const [x, z] = onRoundRect(-PW / 2, -PD / 2, PW, PD, 0.12, rand()); put(x, z, 0, layerY); } };
    const rectFill = (x0, z0, w, d, n, layerY, kind = 0) => { for (let i = 0; i < n; i++) put(x0 + rand() * w, z0 + rand() * d, kind, layerY); };
    const rectEdge = (x0, z0, w, d, n, layerY, kind = 0) => { for (let i = 0; i < n; i++) { const [x, z] = onRoundRect(x0, z0, w, d, Math.min(0.05, d / 2), rand()); put(x, z, kind, layerY); } };
    // Text laid flat in a layer: x across, the line's height toward the viewer (z).
    const flat = (text, x0, z0, hgt, keep, kind, layerY, weight = 500, family) => {
      textPoints(text, x0, z0, hgt, keep, weight, family).forEach((p) => put(p.x, p.y, kind, layerY));
    };
    // A logo laid flat in a layer, centred at (cx, cz), `size` across.
    const flatLogo = (d, cx, cz, size, keep, kind, layerY, box, ox) => { pathPoints(d, 0, 0, size, keep, box, ox).forEach((p) => put(cx + p.x, cz + p.y, kind, layerY)); };
    const tag = (text, x, z, layerY) => flat(text, x, z, 0.075, 0.3, 1, layerY);
    const plate = (y) => { outline(y, 560); for (let i = 0; i < 220; i++) put((rand() - 0.5) * PW * 0.96, (rand() - 0.5) * PD * 0.94, 5, y); };
    LAYERS.forEach((L, li) => {
      if (li !== RUNTIME) plate(L.y);
      for (let i = 0; i < 40; i++) put(PW / 2 + 0.06 + rand() * 0.48, PD / 2, 5, L.y);
      if (li === 0) {
        // Your app: the page, as shapes: a headline, a line, a button, three cards.
        rectFill(-1.05, -0.56, 1.3, 0.13, 260, L.y); rectFill(-1.05, -0.33, 0.86, 0.05, 90, L.y);
        rectFill(-1.05, -0.18, 0.46, 0.12, 150, L.y, 1);
        [0, 1, 2].forEach((ci) => { const cx = -1.05 + ci * 0.72; rectEdge(cx, 0.06, 0.64, 0.5, 170, L.y, ci === 1 ? 1 : 0); rectFill(cx + 0.08, 0.16, 0.3, 0.04, 30, L.y); rectFill(cx + 0.08, 0.27, 0.44, 0.07, 60, L.y); });
      } else if (li === 1) {
        // The agent: fx, the harness, running in WebAssembly; the chat beside it.
        flatLogo(MARK_PATHS.fx, -0.55, 0.0, 0.95, 0.42, 0, L.y, 156, 166.241);
        rectEdge(0.05, -0.42, 0.95, 0.24, 130, L.y); rectFill(0.13, -0.33, 0.6, 0.05, 50, L.y);
        rectEdge(0.25, -0.08, 0.75, 0.24, 120, L.y, 1); rectFill(0.33, 0.01, 0.5, 0.05, 45, L.y, 1);
        rectEdge(0.05, 0.26, 0.95, 0.24, 130, L.y); rectFill(0.13, 0.35, 0.7, 0.05, 55, L.y);
        tag("wasm", -1.05, 0.58, L.y);
      } else if (li === RUNTIME) {
        // The runtime: one plate per stack, each with the framework's mark, its runtime's, and the dev server's log.
        STACKS.forEach((st, k) => {
          slot = k;
          plate(L.y);
          if (st.runtime) { flatLogo(st.mark, -0.72, -0.06, 0.62, 0.3, 0, L.y); flatLogo(st.runtime, -0.02, -0.06, 0.62, 0.3, 0, L.y); }
          else flatLogo(st.mark, -0.4, -0.06, 0.7, 0.3, 0, L.y);
          [0, 1, 2].forEach((r) => rectFill(0.42, -0.3 + r * 0.2, [0.6, 0.48, 0.55][(r + k) % 3], 0.04, 60, L.y, r === 2 ? 1 : 0));
        });
        slot = -1;
      } else if (li === 3) {
        // Linux: the machine, compiled to WebAssembly.
        rectEdge(-0.98, -0.32, 0.6, 0.6, 200, L.y);
        for (let k = 0; k < 4; k++) { rectFill(-0.9 + k * 0.14, -0.44, 0.03, 0.1, 14, L.y); rectFill(-0.9 + k * 0.14, 0.3, 0.03, 0.1, 14, L.y); }
        rectEdge(-0.83, -0.17, 0.3, 0.3, 90, L.y, 1);
        flatLogo(MARK_PATHS.wasm, 0.12, -0.02, 0.6, 0.3, 1, L.y);
        tag("wasm", 0.62, 0.32, L.y);
      } else {
        // Your files: a folder, and the project's files beside it.
        for (let i = 0; i < 260; i++) { const t = rand(); const [x, z] = onRoundRect(-1.02, -0.3, 0.62, 0.5, 0.05, t); put(x, z, 0, L.y); }
        rectEdge(-1.02, -0.4, 0.26, 0.12, 60, L.y);
        [0, 1, 2, 3].forEach((fi) => { const fx = -0.22 + fi * 0.3, fz = -0.4 + (fi % 2) * 0.12; rectEdge(fx, fz, 0.22, 0.32, 90, L.y, fi === 0 ? 1 : 0); for (let l = 0; l < 3; l++) rectFill(fx + 0.04, fz + 0.08 + l * 0.07, 0.12, 0.012, 12, L.y, fi === 0 ? 1 : 0); });
      }
    });
    // The provider: an AI sparkle (a four-pointed star, an astroid) and a small one beside it, in glowing points.
    const sparkle = (cx, cy, R, n) => {
      let made = 0;
      while (made < n) {
        const x = (rand() * 2 - 1) * R, y = (rand() * 2 - 1) * R;
        if (Math.pow(Math.abs(x) / R, 2 / 3) + Math.pow(Math.abs(y) / R, 2 / 3) > 1) continue;
        pts.push({ x: prov[0] + cx + x, y: prov[1] + cy + y, z: prov[2], kind: 1, open: 0, from: [prov[0] + 2, prov[1] + 1, 0], ph: rand(), delay: 0.6 + rand() * 0.3 });
        made++;
      }
    };
    sparkle(0, 0, 0.26, 420);
    sparkle(0.24, 0.2, 0.09, 90);
    for (let i = 0; i < 160; i++) pts.push({ x: 0, y: 0, z: 0, kind: 2, open: 0, ph: rand() });
    for (let i = 0; i < 90; i++) pts.push({ x: 0, y: 0, z: 0, kind: 3, open: 0, ph: rand() });
    return { pts, prov };
  }

  const color = (hex) => new THREE.Color(hex);
  function material(vert, tone, extra) {
    return new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: tone.light ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uInk: { value: color(tone.ink) }, uAccent: { value: color(tone.accent) }, uDanger: { value: color(tone.danger) }, uLight: { value: tone.light }, uDpr: { value: dpr }, uTime: { value: 0 }, ...extra },
    });
  }
  function make2D(name, w, h, tone, v) {
    seed = name.length * 7919 + 13;
    const spec = SCENES[name](w, h, v), n = spec.pts.length;
    const pos = new Float32Array(n * 3), from = new Float32Array(n * 2), info = new Float32Array(n * 4);
    spec.pts.forEach((p, i) => { pos.set([p.x, p.y, p.z ?? 0], i * 3); from.set(p.from ?? [p.x, p.y], i * 2); info.set([p.delay ?? rand(), rand(), p.kind, p.ord ?? 0], i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aFrom", new THREE.BufferAttribute(from, 2));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(VERT2, tone, {
      uHead: { value: 1 }, uBlink: { value: 1 }, uActive: { value: 0 }, uPx: { value: spec.px }, uMorph: { value: 0 }, uFade: { value: 1 },
      uCaret: { value: new THREE.Vector2() }, uA: { value: new THREE.Vector2(...(spec.wall?.A ?? [0, 0])) }, uB: { value: new THREE.Vector2(...(spec.wall?.B ?? [1, 0])) },
      uSize: { value: new THREE.Vector2(w, h) }, uWallX: { value: spec.wall?.wallX ?? 0 }, uGlobeR: { value: spec.wall?.globeR ?? 0 },
    });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    const camera = new THREE.OrthographicCamera(0, w, 0, h, -10, 10);
    const caret = spec.caret ? spec.caret.slice().sort((a, b) => a.ord - b.ord) : null;
    return { scene, camera, u: mat.uniforms, geo, mat, spec, caret, w, h };
  }
  function makeNav(w, h, tone) {
    seed = 55;
    const pts = navPoints(rand), n = pts.length;
    const pos = new Float32Array(n * 3), info = new Float32Array(n * 4);
    pts.forEach((p, i) => info.set(p, i * 4));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(NAV_VERT, tone, { uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uOn: { value: 0 } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { nav: true }, w, h };
  }
  function makeMark(w, h, tone) {
    seed = 99;
    const pts = markPoints(w, h, rand), n = pts.length;
    const pos = new Float32Array(n * 3), info = new Float32Array(n * 4);
    pts.forEach((p, i) => { pos.set([p.x, p.y, 0], i * 3); info.set([p.tint, rand(), 0, 0], i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(MARK_VERT, tone, {});
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { mark: true, fps: 30 }, w, h }; // its drift is a fraction of a pixel: 30 fps reads the same
  }
  function makeDeploy(w, h, tone) {
    seed = 777;
    const sample = (d, keep) => pathPoints(d, 0, 0, 1, keep);
    const pts = deployPoints(logos.targets, sample, onRoundRect, rand), n = pts.length;
    const pos = new Float32Array(n * 3), cube = new Float32Array(n * 3), info = new Float32Array(n * 4);
    pts.forEach((p, i) => { pos.set(p.p, i * 3); cube.set(p.cube, i * 3); info.set(p.info, i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aCube", new THREE.BufferAttribute(cube, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(DEPLOY_VERT, tone, { uActive: { value: 0 }, uRow: { value: 0 } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), u: mat.uniforms, geo, mat, spec: { deploy: true }, w, h };
  }
  function makeBand(w, h, tone) {
    seed = 31;
    const sample = (d, keep) => pathPoints(d, 0, 0, 1, keep);
    const { pts } = bandPoints(w, h, STACKS.map((st) => st.mark), sample, onRoundRect, rand), n = pts.length;
    const pos = new Float32Array(n * 3), info = new Float32Array(n * 4);
    pts.forEach((p, i) => { pos.set([p.x, p.y, 0], i * 3); info.set(p.info, i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(BAND_VERT, tone, { uSlot: { value: 0 }, uPrev: { value: 0 }, uSwap: { value: 1 }, uIn: { value: 0 } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { band: true }, w, h };
  }
  function makeModels(w, h, tone) {
    seed = 64;
    // Each logo's ink on an even grid, `step` px apart: crisp next to the mark, no random gaps.
    const grid = (d, size, step) => {
      const n = Math.max(8, Math.round(size / step)), c = ctx2d();
      c.canvas.width = n; c.canvas.height = n;
      c.setTransform(n / 24, 0, 0, n / 24, 0, 0); c.fill(new Path2D(d));
      const data = c.getImageData(0, 0, n, n).data, k = size / n, out = [];
      for (let i = 3; i < data.length; i += 4) if (data[i] >= 110) { const q = (i - 3) / 4; out.push({ x: ((q % n) + 0.5 - n / 2) * k, y: (Math.floor(q / n) + 0.5 - n / 2) * k }); }
      return out;
    };
    const { pts, uniforms: U } = modelsPoints(w, h, LOGOS, grid, onRoundRect, rand), n = pts.length;
    const pos = new Float32Array(n * 3), info = new Float32Array(n * 4);
    pts.forEach((p, i) => { pos.set([p.x, p.y, 0], i * 3); info.set(p.info, i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const mat = material(MODELS_VERT, tone, {
      uSlot: { value: 0 }, uPrev: { value: 0 }, uSwap: { value: 1 }, uIn: { value: 0 }, uTile: { value: U.tile },
      uC: { value: new THREE.Vector2(...U.c) }, uR: { value: new THREE.Vector2(...U.r) }, uDot: { value: new THREE.Vector2(...U.dot) },
    });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { models: true, n: LOGOS.length }, w, h };
  }
  /**
   * "Build in" and each ending (CLOSE_WORDS) in points, laid over the page's own heading: its words
   * are [data-close-word] spans the page measures into v.words (place, size, face, weight,
   * tracking). Each ending's line is centred where the heading's is, or on two lines when it
   * won't fit. Every line gets the same number of points (spares hidden), and the padlock beside
   * it is the same in all of them, so only the words move.
   */
  function makeClose(w, h, tone, v) {
    seed = 1717;
    const words = v.words ?? [], base = words.find((wd) => !wd.lit), lit = words.find((wd) => wd.lit);
    const lines = [];
    if (base && lit) {
      const c = ctx2d(), fs = base.fs;
      const width = (text) => { c.font = `${base.weight} ${fs}px ${base.family}`; c.letterSpacing = `${(base.track * fs).toFixed(2)}px`; return c.measureText(text).width; };
      const gap = lit.y === base.y ? lit.x - base.right : width(" ");
      const wB = width(base.text), mid = lit.y === base.y ? (base.x + lit.right) / 2 : w / 2, y = (base.y + lit.y) / 2;
      const text = (t, x, yy, kind) => textPoints(t, x, yy, fs, 0.55, base.weight, base.family, 160, base.track).map((q) => ({ x: q.x, y: q.y, kind }));
      let right = 0;
      for (const word of CLOSE_WORDS) {
        const wA = width(word), total = wB + gap + wA;
        let pts;
        if (total <= w * 0.94) { const x0 = mid - total / 2; pts = [...text(base.text, x0, y, 0), ...text(word, x0 + wB + gap, y, 1)]; right = Math.max(right, x0 + total); }
        else pts = [...text(base.text, w / 2 - wB / 2, y - fs * 0.55, 0), ...text(word, w / 2 - wA / 2, y + fs * 0.55, 1)];
        for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
        lines.push(pts);
      }
      // The padlock, right of the widest line, if it fits.
      const lock = [], S = Math.max(fs * 1.15, 90), cx = right + S * 0.95, cy = y - S * 0.05;
      if (right && logos.padlock !== false && cx + S * 0.6 < w) {
        const pts = lock;
        for (let i = 0; i < 900; i++) {
          const t = rand(), a = Math.PI + t * Math.PI, r = S * 0.3 + (rand() - 0.5) * S * 0.07;
          const leg = rand() < 0.35;
          const x = leg ? cx + (rand() < 0.5 ? -1 : 1) * S * 0.3 + (rand() - 0.5) * S * 0.07 : cx + Math.cos(a) * r;
          const y = leg ? cy - S * 0.12 + rand() * S * 0.18 : cy - S * 0.12 + Math.sin(a) * r;
          pts.push({ x, y, kind: 0 });
        }
        for (let i = 0; i < 1700; i++) {
          const u = rand(), edge = rand() < 0.55;
          let x, y;
          if (edge) [x, y] = onRoundRect(cx - S * 0.48, cy + S * 0.04, S * 0.96, S * 0.72, S * 0.1, u);
          else { x = cx - S * 0.48 + rand() * S * 0.96; y = cy + S * 0.04 + rand() * S * 0.72; }
          const kx = x - cx, ky = y - (cy + S * 0.36);
          const inHole = Math.hypot(kx, ky + S * 0.04) < S * 0.08 || (Math.abs(kx) < S * 0.035 && ky > -S * 0.02 && ky < S * 0.16);
          if (!edge && rand() < 0.62 && !inHole) continue;
          pts.push({ x, y, kind: inHole ? 1 : 0 });
        }
      }
      const n = Math.max(...lines.map((l) => l.length));
      lines.forEach((l) => { const real = l.length; while (l.length < n) { const q = l[Math.floor(rand() * real)]; l.push({ x: q.x, y: q.y, kind: 2 }); } l.push(...lock); });
    }
    const n = lines[0]?.length ?? 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("aB", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const info = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) info.set([rand(), 0, 0, rand()], i * 4);
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    const put = (attr, k) => {
      const A = geo.getAttribute(attr), off = attr === "position" ? 1 : 2;
      (lines[k] ?? []).forEach((q, i) => { A.array[i * 3] = q.x; A.array[i * 3 + 1] = q.y; info[i * 4 + off] = q.kind; });
      A.needsUpdate = true; geo.getAttribute("aInfo").needsUpdate = true;
    };
    put("position", 0); put("aB", 0);
    const mat = material(CLOSE_VERT, tone, { uMorph: { value: 1 }, uIn: { value: 0 } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { close: true, put, n: lines.length }, w, h };
  }
  function makePrivacy(w, h, tone) {
    seed = 2024;
    const shapes = privacyShapes(onRoundRect, rand, logos.providers, (d, keep) => pathPoints(d, 0, 0, 1, keep), earthPoints(2600, rand)), n = PRIVACY_N;
    const names = ["position", "aA1", "aA2", "aB0", "aB1", "aB2"];
    const geo = new THREE.BufferGeometry();
    names.forEach((k) => geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3)));
    const info = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) info.set([rand(), 0, 0, 0.2 + 0.12 * rand()], i * 4);
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    // Picture k into the before (a) or after (b) half of the buffers.
    const put = (half, k) => {
      const [x, y, z] = half === "a" ? ["position", "aA1", "aA2"] : ["aB0", "aB1", "aB2"];
      const A = geo.getAttribute(x), B = geo.getAttribute(y), C = geo.getAttribute(z);
      shapes[k].forEach((p, i) => { A.array.set(p.p0, i * 3); B.array.set(p.p1, i * 3); C.array.set(p.p2, i * 3); info[i * 4 + (half === "a" ? 1 : 2)] = p.kind; });
      A.needsUpdate = B.needsUpdate = C.needsUpdate = true; geo.getAttribute("aInfo").needsUpdate = true;
    };
    put("a", 0); put("b", 0);
    const mat = material(PRIVACY_VERT, tone, { uMorph: { value: 1 }, uLogos: { value: logos.providers.length }, uSince: { value: 99 } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), u: mat.uniforms, geo, mat, spec: { privacy: true, put, n: shapes.length }, w, h };
  }
  function make3D(w, h, tone) {
    seed = 4242;
    const { pts, prov } = stack3D(), n = pts.length;
    const pos = new Float32Array(n * 3), from = new Float32Array(n * 3), info = new Float32Array(n * 4), slots = new Float32Array(n);
    pts.forEach((p, i) => { pos.set([p.x, p.y, p.z], i * 3); from.set(p.from ?? [p.x, p.y, p.z], i * 3); info.set([p.delay ?? rand(), p.ph ?? rand(), p.kind, p.open ?? 0], i * 4); slots[i] = p.slot ?? -1; });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aFrom", new THREE.BufferAttribute(from, 3));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
    geo.setAttribute("aSlot", new THREE.BufferAttribute(slots, 1));
    const mat = material(VERT3, tone, {
      uPx: { value: 1 }, uOpen: { value: 0 }, uAgent: { value: new THREE.Vector3(0, 0.6, 0) }, uProv: { value: new THREE.Vector3(...prov) },
      uSlot: { value: 0 }, uPrevSlot: { value: 0 }, uSwap: { value: 1 },
    });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), u: mat.uniforms, geo, mat, spec: { three: true, prov }, w, h };
  }


  // The workspace demo's preview while the agent builds (WorkspaceDemo.tsx): points that take the
  // outline of the app being made (a Next.js site, a WordPress site, an Expo app on a phone), each
  // build moving them from the last app's outline into the next one's. The page says which app and
  // how far along (v.form, v.from: 0-2, or 3 for a loose cloud; v.prog 0-2: loosening into a turning
  // cloud while the prompt is typed, then gathering into the new outline); the real page fades in
  // over the finished outline.
  const FORM_VERT = `
    uniform float uTime, uDpr, uFrom, uTo, uProg;
    uniform vec2 uSize;
    attribute vec2 aS, aL0, aL1, aL2;
    attribute vec4 aAcc;
    attribute vec2 aInfo2;
    varying float vAlpha, vTint, vGlow, vDanger;
    vec2 at(float i) { return i < 0.5 ? aL0 : i < 1.5 ? aL1 : i < 2.5 ? aL2 : aS; }
    float accAt(float i) { return i < 0.5 ? aAcc.x : i < 1.5 ? aAcc.y : i < 2.5 ? aAcc.z : aAcc.w; }
    // The loose cloud, turning slowly, faster near the middle: what the points do while the prompt is typed.
    vec2 cloud() {
      vec2 c = aS - 0.5;
      float r = length(c), an = uTime * 0.22 + (0.35 - min(r, 0.35)) * 2.4;
      c = mat2(cos(an), -sin(an), sin(an), cos(an)) * c;
      return 0.5 + c * vec2(1.15, 1.0);
    }
    vec2 bend(vec2 a, vec2 b, float k, float ph) {
      // Each point travels on its own bend, so a shape unravels and gathers rather than slides.
      vec2 mid = mix(a, b, 0.5) + vec2(sin(ph * 6.2832 + uTime * 0.7), cos(ph * 6.2832 + uTime * 0.6)) * uSize.y * 0.09;
      return mix(mix(a, mid, k), mix(mid, b, k), k);
    }
    float stagger(float s, float delay) { float k = clamp(s * 1.4 - delay * 0.4, 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }
    void main() {
      float delay = aInfo2.x, ph = aInfo2.y;
      // uProg 0-1: the last app's outline loosens into the cloud; 1-2: the cloud gathers into the next app's.
      vec2 cl = cloud() * uSize;
      float k, acc; vec2 p;
      if (uProg < 1.0) {
        k = stagger(uProg, delay);
        p = bend(at(uFrom) * uSize, cl, k, ph);
        acc = mix(accAt(uFrom), step(0.82, ph), k);
      } else {
        k = stagger(uProg - 1.0, delay);
        p = bend(cl, at(uTo) * uSize, k, ph);
        acc = mix(step(0.82, ph), accAt(uTo), k);
      }
      p += vec2(sin(uTime * 0.9 + ph * 20.0), cos(uTime * 0.8 + ph * 17.0)) * 0.7;
      float moving = 4.0 * k * (1.0 - k);
      vAlpha = 0.5 + 0.3 * acc + 0.25 * moving; vTint = acc; vGlow = max(moving * 0.7, acc * 0.35); vDanger = 0.0;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
      gl_PointSize = (1.6 + 0.6 * acc + moving * 0.9) * uDpr;
    }`;
  /** One app's outline, as `n` points in 0-1 of the pane: [x, y, accent]. */
  function formLayout(kind, w, h, n) {
    const pad = 20, B = [];
    // Blocks in CSS px: line/fill (filled), box (outline), ring (circle outline); acc: drawn in the accent.
    const add = (type, x, y, bw, bh, acc = 0, wt = 1) => B.push({ type, x, y, w: bw, h: bh, acc, wt });
    const nav = (title) => { add("fill", pad, pad + 2, title, 9, 0, 0.5); [0.55, 0.64, 0.73].forEach((f) => add("fill", w * f, pad + 4, w * 0.06, 5, 0, 0.25)); add("box", w - pad - 56, pad - 3, 56, 20, 1, 0.5); };
    if (kind === 0) {
      nav(w * 0.18);
      add("fill", pad, h * 0.3, w * 0.4, 12, 0, 0.9); add("fill", pad, h * 0.38, w * 0.33, 6, 0, 0.5); add("fill", pad, h * 0.45, w * 0.14, 16, 0, 0.5);
      add("box", w * 0.53, h * 0.17, w * 0.47 - pad, h * 0.42, 0, 1.1); add("ring", w * 0.86, h * 0.27, h * 0.05, 0, 1, 0.3);
      [0, 1, 2].forEach((i) => { const cw = (w - pad * 2 - 20) / 3; add("box", pad + i * (cw + 10), h * 0.66, cw, h * 0.22, i === 2 ? 1 : 0, 0.9); });
    } else if (kind === 1) {
      nav(w * 0.2);
      add("box", pad, h * 0.15, w - pad * 2, h * 0.36, 0, 1.4); add("fill", w * 0.3, h * 0.28, w * 0.4, 12, 1, 0.8); add("fill", w * 0.36, h * 0.37, w * 0.28, 6, 0, 0.4);
      [0, 1, 2].forEach((i) => { const cw = (w - pad * 2 - 20) / 3, x = pad + i * (cw + 10); add("box", x, h * 0.58, cw, h * 0.32, 0, 0.8); add("ring", x + cw / 2, h * 0.69, Math.min(cw, h) * 0.12, 0, i === 0 ? 1 : 0, 0.35); add("fill", x + cw * 0.2, h * 0.81, cw * 0.6, 5, 0, 0.2); });
    } else {
      const ph = h * 0.86, pw = ph * 0.5, x = (w - pw) / 2, y = (h - ph) / 2;
      add("box", x, y, pw, ph, 0, 1.6); add("fill", x + pw * 0.38, y + 10, pw * 0.24, 4, 0, 0.15);
      add("fill", x + 16, y + ph * 0.1, pw * 0.45, 8, 0, 0.3); add("ring", x + pw / 2, y + ph * 0.32, pw * 0.25, 1, 1.4);
      [0, 1, 2, 3].forEach((i) => { const ry = y + ph * (0.56 + i * 0.1); add("box", x + 12, ry, pw - 24, ph * 0.075, 0, 0.45); add("ring", x + 26, ry + ph * 0.0375, 5, i < 2 ? 1 : 0, 0.12); });
    }
    const sum = B.reduce((a, b) => a + b.wt, 0), out = [];
    for (const b of B) {
      const k = Math.round((b.wt / sum) * n);
      for (let i = 0; i < k; i++) {
        let px, py;
        if (b.type === "fill") { px = b.x + rand() * b.w; py = b.y + rand() * b.h; }
        else if (b.type === "ring") { const a = rand() * Math.PI * 2; px = b.x + Math.cos(a) * b.w; py = b.y + Math.sin(a) * b.w; }
        else [px, py] = onRoundRect(b.x, b.y, b.w, b.h, Math.min(10, b.h / 2), rand());
        out.push([px / w, py / h, b.acc]);
      }
    }
    while (out.length < n) out.push(out[Math.floor(rand() * out.length)].slice());
    out.length = n;
    // Sorted alike, so a point keeps its place in the order from one outline to the next.
    return out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
  function makeForm(w, h, tone) {
    seed = 2024;
    const n = 1300, L = [0, 1, 2].map((k) => formLayout(k, w, h, n));
    const S = new Float32Array(n * 2), A = [0, 1, 2].map(() => new Float32Array(n * 2)), acc = new Float32Array(n * 4), info = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const g = () => (rand() + rand() + rand() - 1.5) / 1.5;
      S.set([0.5 + g() * 0.32, 0.5 + g() * 0.3], i * 2);
      L.forEach((l, k) => A[k].set([l[i][0], l[i][1]], i * 2));
      acc.set([L[0][i][2], L[1][i][2], L[2][i][2], 0], i * 4);
      info.set([rand(), rand()], i * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute("aS", new THREE.BufferAttribute(S, 2));
    A.forEach((a, k) => geo.setAttribute(`aL${k}`, new THREE.BufferAttribute(a, 2)));
    geo.setAttribute("aAcc", new THREE.BufferAttribute(acc, 4));
    geo.setAttribute("aInfo2", new THREE.BufferAttribute(info, 2));
    const mat = material(FORM_VERT, tone, { uFrom: { value: 3 }, uTo: { value: 0 }, uProg: { value: 0 }, uSize: { value: new THREE.Vector2(w, h) } });
    const points = new THREE.Points(geo, mat); points.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(points);
    return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { form: true }, w, h };
  }

  function build(v, w, h) {
    const tone = TONES[v.tone] ?? TONES.dark, n = v.name;
    return n === "bRidge" ? makeRidge(w, h) : n === "bDeploy" ? makeDeploy(w, h, tone) : n === "bMark" ? makeMark(w, h, tone) : n === "bStars" ? makeStars(w, h, dpr) : n === "bNav" ? makeNav(w, h, tone) : n === "bBand" ? makeBand(w, h, tone) : n === "bModels" ? makeModels(w, h, tone) : n === "bPrivacy" ? makePrivacy(w, h, tone) : n === "bClose" ? makeClose(w, h, tone, v) : n === "bForm" ? makeForm(w, h, tone) : n === "aStack" || n === "bStack" ? make3D(w, h, tone) : make2D(n, w, h, tone, v);
  }
  const v3 = new THREE.Vector3();
  /** Eases v.lean toward the pointer by `k` a 60th of a second, so it moves alike at any frame rate (spec.fps). */
  function leanTo(v, t, k) {
    const dt = v.tLast === undefined ? 1 / 60 : Math.min(0.25, Math.max(0, t - v.tLast)), f = 1 - Math.pow(1 - k, dt * 60);
    v.tLast = t;
    v.lean[0] += (v.pointer[0] - v.lean[0]) * f; v.lean[1] += (v.pointer[1] - v.lean[1]) * f;
  }
  function update(v, b, t) {
    const u = b.u, w = b.w, h = b.h;
    if (b.spec.ridge) {
      leanTo(v, t, 0.04);
      // No lean until the hero's canvas has faded in over its SVG (landingCss .d-hero .d-sky), so the two match.
      const on = (reduced ? 1 : Math.min(1, Math.max(0, (t - 3.2) / 2))) * 0.5;
      u.uMouse.value.set(v.lean[0] * on, -v.lean[1] * on);
    } else if (b.spec.nav) {
      // Glide the pill to the link for the section in view (v.navRect, measured by the page);
      // fade it when there is none.
      const want = v.navRect;
      // Eased in place: this runs every frame the nav is on screen.
      if (want) {
        if (!b.rect) b.rect = want.slice();
        else for (let i = 0; i < 4; i++) b.rect[i] += (want[i] - b.rect[i]) * (reduced ? 1 : 0.16);
      }
      b.on = (b.on ?? 0) + ((want ? 1 : 0) - (b.on ?? 0)) * (reduced ? 1 : 0.12);
      if (b.rect) u.uRect.value.fromArray(b.rect); else u.uRect.value.set(0, 0, 0, 0);
      u.uOn.value = b.on;
    } else if (b.spec.stars) {
      leanTo(v, t, 0.03);
      u.uLean.value.set(-v.lean[0], -v.lean[1]);
    } else if (b.spec.deploy) {
      // Reduced motion: one still frame, the package on its way to the first host.
      const tt = reduced ? DEPLOY_STILL : t, act = Math.floor(tt / DEPLOY_PERIOD) % 5;
      if (b.act !== act) { b.act = act; emit(`cycle:${v.name}`, act); }
      u.uTime.value = tt; u.uActive.value = act;
      // Narrow canvases stack the hosts in a row under the window.
      const aspect = w / h, row = aspect < 1.2 ? 1 : 0, fr = deployFrame(row), tan = Math.tan((15 * Math.PI) / 180);
      u.uRow.value = row;
      leanTo(v, t, 0.05);
      const dist = 1.1 * Math.max(fr.h / (2 * tan), fr.w / (2 * tan * aspect));
      b.camera.aspect = aspect;
      b.camera.position.set(fr.cx + v.lean[0] * 0.9, fr.cy + 0.9 - v.lean[1] * 0.4, dist);
      b.camera.lookAt(fr.cx, fr.cy, 0);
      b.camera.updateProjectionMatrix();
    } else if (b.spec.form) {
      // Which outline it's leaving and making, and how far: eased toward the page's numbers.
      u.uFrom.value = v.from ?? 3; u.uTo.value = v.form ?? 0;
      const want = v.prog ?? 0;
      b.prog = reduced || b.prog === undefined || Math.abs(want - b.prog) > 0.6 ? want : b.prog + (want - b.prog) * 0.12;
      u.uProg.value = b.prog;
    } else if (b.spec.close) {
      // The lit word turns: each ending melts into the next while "Build in" slides to stay centred.
      const s = b.spec;
      u.uIn.value = reduced ? 9 : t;
      if (v.cur === undefined || v.cur >= s.n) { v.cur = 0; v.swapAt = -10; v.next = CLOSE_EVERY + 1.2; }
      if (!reduced && s.n > 1 && t >= v.next) { const k = (v.cur + 1) % s.n; s.put("position", v.cur); s.put("aB", k); v.cur = k; v.swapAt = t; v.next = t + CLOSE_EVERY; }
      u.uMorph.value = reduced ? 1 : Math.min(1, (t - v.swapAt) / CLOSE_SWAP);
    } else if (b.spec.privacy) {
      // One picture after another, or the one whose item the pointer is on (v.hold); each swap a melt.
      const want = v.hold ?? null, s = b.spec;
      if (v.cur === undefined) { v.cur = 0; v.swapAt = -10; v.next = PRIVACY_EVERY; emit(`cycle:${v.name}`, 0); }
      const go = (k) => { s.put("a", v.cur); s.put("b", k); v.cur = k; v.swapAt = t; v.next = t + PRIVACY_EVERY; emit(`cycle:${v.name}`, k); };
      if (want !== null && want !== v.cur) go(want);
      else if (want === null && !reduced && t >= v.next) go((v.cur + 1) % s.n);
      u.uTime.value = t; u.uMorph.value = reduced ? 1 : Math.min(1, (t - v.swapAt) / PRIVACY_SWAP); u.uSince.value = reduced ? 99 : t - v.swapAt;
      leanTo(v, t, 0.05);
      // Wide enough for the pictures' 6 units across and 3.6 high, whatever the canvas's shape.
      const dist = Math.max(4.1 / 0.536, 6.4 / (0.536 * (w / h)));
      b.camera.aspect = w / h;
      b.camera.position.set(v.lean[0] * 1.2, 0.1 - v.lean[1] * 0.6, dist);
      b.camera.lookAt(0, 0, 0);
      b.camera.updateProjectionMatrix();
      // Labels are projected before the frame renders: a current world matrix, or reduced motion's
      // one still frame places them with the previous camera.
      b.camera.updateMatrixWorld();
      if (v.labels) {
        // Each label centred under its thing: a mono character is about 0.6em of the label's 11.5px.
        const at = (p, text, op) => { v3.set(...p).project(b.camera); return [((v3.x + 1) / 2) * w - text.length * 3.5, ((1 - v3.y) / 2) * h, op]; };
        const right = PRIVACY_LABELS[v.cur] ?? "", fade = reduced ? 1 : Math.min(1, Math.max(0, ((t - v.swapAt) - PRIVACY_SWAP * 0.6) / 0.5));
        emit(`labels:${v.name}`, { texts: ["Your computer", "Our servers", right], at: [at(PRIVACY_SPOTS.computer, "Your computer", 1), at(PRIVACY_SPOTS.servers, "Our servers", 1), at(PRIVACY_SPOTS.right, right, right ? fade : 0)] });
      }
    } else if (b.spec.models) {
      // One provider after another (v.hold, if a page sends one, holds it); each a crossfade.
      // Reduced motion: a still frame, the first one lit.
      const n = b.spec.n, want = v.hold ?? null;
      if (v.cur === undefined) { v.cur = v.prev = 0; v.swapAt = -10; v.next = MODELS_EVERY; emit(`cycle:${v.name}`, 0); }
      const go = (k) => { v.prev = v.cur; v.cur = k; v.swapAt = t; v.next = t + MODELS_EVERY; emit(`cycle:${v.name}`, k); };
      if (want !== null && want !== v.cur) go(want);
      else if (want === null && !reduced && t >= v.next) go((v.cur + 1) % n);
      u.uTime.value = reduced ? 1.3 : t; u.uIn.value = reduced ? 1 : Math.min(1, t / 1.6);
      u.uSlot.value = v.cur; u.uPrev.value = v.prev; u.uSwap.value = reduced ? 1 : Math.min(1, (t - v.swapAt) / MODELS_SWAP);
    } else if (b.spec.band) {
      // One stack after another, or the one whose tile the pointer is on (v.hold); each swap a dissolve.
      u.uIn.value = reduced ? 1 : Math.min(1, t / 1.6);
      const n = STACKS.length, want = v.hold ?? null;
      if (v.cur === undefined) { v.cur = v.prev = 0; v.swapAt = -10; v.next = STACK_FROM; }
      const go = (k) => { v.prev = v.cur; v.cur = k; v.swapAt = t; v.next = t + STACK_EVERY; emit(`cycle:${v.name}`, k); };
      if (want !== null && want !== v.cur) go(want);
      else if (want === null && !reduced && t >= v.next) go((v.cur + 1) % n);
      u.uSlot.value = v.cur; u.uPrev.value = v.prev; u.uSwap.value = reduced ? 1 : Math.min(1, (t - v.swapAt) / STACK_SWAP);
    } else if (b.spec.three) {
      const narrow = w < 560, inHero = v.name === "aStack";
      u.uOpen.value = 1; // open from the first frame, labels and all
      leanTo(v, t, 0.05);
      const yaw = (narrow ? -0.25 : -0.62) + (reduced ? 0 : Math.sin(t * 0.16) * 0.22) + v.lean[0] * 0.25;
      const pitch = (narrow ? 0.22 : 0.36) + v.lean[1] * 0.12;
      const dist = inHero ? (w < 720 ? 12.5 : 10.5) : 10.6;
      b.camera.aspect = w / h;
      b.camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
      if (inHero) b.camera.setViewOffset(w, h, w < 720 ? 0 : -w * 0.2, w < 720 ? -h * 0.18 : 0, w, h); else b.camera.clearViewOffset();
      b.camera.lookAt(inHero ? 0 : 0.45, 0.05, 0);
      b.camera.updateProjectionMatrix();
      b.camera.updateMatrixWorld();
      // The runtime layer's turn: which stack, the one before it, and how far the swap between them is.
      const turn = reduced || t < STACK_FROM ? 0 : Math.floor((t - STACK_FROM) / STACK_EVERY) + 1;
      const swap = turn === 0 ? 1 : Math.min(1, ((t - STACK_FROM) % STACK_EVERY) / STACK_SWAP);
      u.uSlot.value = turn % STACKS.length; u.uPrevSlot.value = (turn + STACKS.length - 1) % STACKS.length; u.uSwap.value = swap;
      if (v.labels) {
        // Each layer's label beside its plate, and the provider's: [left, top, opacity] in CSS px,
        // for the page to place. The runtime's label dips out with the plate going and comes back
        // with the next one's name.
        const at = (x, y, z, dx, fade = 1) => { v3.set(x, y, z).project(b.camera); return [((v3.x + 1) / 2) * w + dx, ((1 - v3.y) / 2) * h, u.uOpen.value * fade]; };
        const p = b.spec.prov;
        emit(`labels:${v.name}`, {
          texts: [...LAYERS.map((L, i) => (i === RUNTIME ? STACKS[swap < 0.5 ? u.uPrevSlot.value : u.uSlot.value].name : L.name)), "Your AI provider"],
          at: [...LAYERS.map((L, i) => at(PW / 2 + 0.6, L.y * u.uOpen.value, PD / 2, 6, i === RUNTIME ? Math.abs(swap * 2 - 1) : 1)), at(p[0] + 0.22, p[1], p[2], 4)],
        });
      }
    } else {
      const s = b.spec;
      if (s.typing) {
        const head = reduced ? 1.01 : Math.min(1.01, (t % s.typing.period) / s.typing.run);
        u.uHead.value = head;
        if (b.caret && b.caret.length) {
          let lo = 0, hi = b.caret.length - 1, at = 0;
          while (lo <= hi) { const m = (lo + hi) >> 1; if (b.caret[m].ord <= head) { at = m; lo = m + 1; } else hi = m - 1; }
          u.uCaret.value.set(b.caret[at].x + 5, b.caret[at].y);
        }
        u.uBlink.value = head < 0.99 || Math.sin(t * 6) > -0.2 ? 1 : 0.15;
      }
      if (s.cycle) {
        const act = Math.floor(t / s.cycle.every) % s.cycle.n;
        emit(`cycle:${v.name}`, act);
        u.uActive.value = act;
      }
      if (s.boot) {
        const c = reduced ? 8 : t % s.boot.period;
        u.uHead.value = Math.min(1.01, c / 3.6);
        u.uMorph.value = Math.min(1, Math.max(0, (c - 3.8) / 2.2));
        u.uFade.value = c > 10 ? 1 - (c - 10) : 1;
        emit("stage", c < 3.8 ? 0 : c < 6 ? 1 : 2);
      }
    }
  }
  return { build, update };
}
