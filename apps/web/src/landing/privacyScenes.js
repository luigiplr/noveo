// noveo.dev/privacy's picture (PrivacyPage.tsx), drawn the way the landing's are, by sceneRunner.js
// (in a Worker where the browser can, sceneMount.ts). One scene:
//   vMask  the same Noveo window twice, in 3D points: on the left as you see it (the title, a chat,
//          an invoice app in the preview), on the right as a recording receives it (the frame, the
//          title and buttons as rows of dots, the chat and preview only dashed outlines). Between
//          them stands the mask: points stream from the left window's chrome through it and land
//          in the same places on the right; points from the chat and the preview break up against
//          it and never cross. A click on Publish shows on both sides, because clicks are kept.
// It's what src/usage.ts does: every word masked in the browser, the chat and preview blocked.
// Leans with the pointer and turns a little; with reduced motion it holds one frame.
import * as THREE from "three";
import { ACCENT, INK, mulberry } from "./platformScenes.js";

const WARM = new THREE.Color("#f2c48d");

/** The window, in its own units, centred: each part's place is the same on both sides. */
const W = 2.6, H = 1.7, BAR_Y = H / 2 - 0.2, PANE_X = -0.2, PANE_TOP = BAR_Y - 0.12, PANE_BOT = -H / 2 + 0.08;
const SIDE_X = 1.52, YAW = 0.52;
const TITLE = [-0.95, -0.36], FEEDBACK = [0.36, BAR_Y, 0.52, 0.2], PUBLISH = [0.93, BAR_Y, 0.44, 0.2];

const VERT = `
  uniform float uTime, uDpr;
  attribute vec4 aInfo; // x: seed, y: kind, z: side (0 yours, 1 the recording's), w: a stream's phase
  varying float vAlpha, vTint, vWarm, vGlow;
  vec3 onSide(vec2 l, float side, float lift) {
    float s = side < 0.5 ? -1.0 : 1.0, yaw = -s * ${YAW};
    return vec3(s * ${SIDE_X} + l.x * cos(yaw), l.y, -l.x * sin(yaw) + lift);
  }
  void main() {
    float seed = aInfo.x, kind = aInfo.y, side = aInfo.z;
    vec3 p = position;
    vAlpha = 0.0; vTint = 0.0; vWarm = 0.0; vGlow = 0.0;
    float size = 1.3;
    float bob = sin(uTime * 0.8 + side * 2.0) * 0.012;
    if (kind < 0.5) {
      // A window's frame and its title bar's rule: the same on both sides, dimmer on the right.
      p = onSide(position.xy, side, 0.0); p.y += bob;
      vAlpha = side < 0.5 ? 0.6 : 0.5;
    } else if (kind < 1.5) {
      // What you see: words as solid strokes, the chat's bubbles, the app in the preview.
      p = onSide(position.xy, 0.0, position.z); p.y += bob;
      vAlpha = 0.9; vWarm = step(0.1, position.z);
      size = 0.9;
    } else if (kind < 2.5) {
      // The recording's words: a row of separate dots in each word's place.
      p = onSide(position.xy, 1.0, 0.0); p.y += bob;
      vAlpha = 0.6; vTint = 0.6;
      size = 1.1;
    } else if (kind < 3.5) {
      // The chat and the preview as a recording has them: a dashed outline and faint hatching.
      p = onSide(position.xy, 1.0, 0.0); p.y += bob;
      vAlpha = position.z > 0.5 ? 0.08 : 0.42; vTint = 0.7;
      p.z = onSide(position.xy, 1.0, 0.0).z;
      size = position.z > 0.5 ? 1.0 : 1.2;
    } else if (kind < 4.5) {
      // The mask: a curtain of points standing between the two, a light running down it.
      float scan = exp(-pow((position.y - (1.15 - fract(uTime * 0.18) * 2.5)) / 0.14, 2.0));
      float edge = smoothstep(0.04, 0.06, abs(position.x));
      p.x += sin(uTime * 1.3 + seed * 40.0) * 0.008;
      vAlpha = 0.2 + edge * 0.25 + scan * 0.45; vTint = 0.8; vGlow = 0.2 + scan * 0.3;
      size = 0.9 + scan * 0.5;
    } else if (kind < 5.5) {
      // What crosses: a stroke's points leave your window, are broken into dots at the mask, and
      // land in the same place in the recording's.
      float s = fract(uTime * 0.16 + aInfo.w);
      vec3 a = onSide(position.xy, 0.0, 0.05), b = onSide(position.xy, 1.0, 0.05), m = vec3(0.0, position.y * 0.85 + 0.35, 0.9);
      vec3 q = mix(mix(a, m, s), mix(m, b, s), s);
      float j = seed * 60.0;
      q += vec3(cos(j), sin(j * 1.3), sin(j)) * 0.015 * sin(s * 3.14159);
      p = q;
      float past = smoothstep(0.47, 0.53, s) * (1.0 - side);
      vAlpha = sin(s * 3.14159) * 0.55; vTint = past; vGlow = 0.2;
      size = 1.0;
    } else if (kind < 6.5) {
      // What never crosses: points from the chat and the preview set off, hit the mask and scatter.
      float s = fract(uTime * 0.13 + aInfo.w);
      vec3 a = onSide(position.xy, 0.0, 0.05), wall = vec3(-0.08, position.y * 0.75 + 0.05, (fract(seed * 9.0) - 0.5) * 0.4);
      float k = min(s / 0.6, 1.0), k2 = k * k;
      vec3 q = mix(a, wall, k2);
      float burst = max(0.0, s - 0.6) / 0.4;
      vec3 dir = normalize(vec3(-0.4 - fract(seed * 3.1), fract(seed * 5.7) - 0.5, fract(seed * 7.3) - 0.5));
      q += dir * burst * 0.3;
      p = q;
      vAlpha = smoothstep(0.0, 0.1, s) * (1.0 - smoothstep(0.55, 0.9, s)) * 0.5; vWarm = 0.0; vTint = 0.0; vGlow = 0.0;
      size = 0.9;
    } else if (kind > 7.5) {
      // The buttons' own labels on the recording: Noveo's words, kept readable.
      p = onSide(position.xy, 1.0, 0.0); p.y += bob;
      vAlpha = 0.9; size = 0.9;
    } else {
      // The click on Publish, in both windows: a point and a ring that opens from it.
      float c = fract(uTime * 0.35);
      vec2 at = vec2(${(PUBLISH[0] + 0.12).toFixed(3)}, ${(PUBLISH[1] - 0.05).toFixed(3)});
      float ring = aInfo.w;
      float r = ring > 0.5 ? c * 0.16 : 0.0;
      float a = seed * 6.28318;
      p = onSide(at + vec2(cos(a), sin(a)) * (ring > 0.5 ? r : 0.018 * fract(seed * 13.0)), side, 0.06); p.y += bob;
      vAlpha = ring > 0.5 ? (1.0 - c) * 0.6 : 0.9; vTint = 1.0; vGlow = 0.5;
      size = ring > 0.5 ? 0.9 : 1.4;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * uDpr * clamp(13.0 / -mv.z, 1.0, 2.6);
  }`;

const FRAG = `
  uniform vec3 uInk, uAccent, uWarm;
  varying float vAlpha, vTint, vWarm, vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = 1.0 - smoothstep(0.15, 0.5, d);
    float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.35 * vGlow;
    vec3 c = mix(mix(uInk, uAccent, vTint), uWarm, vWarm);
    gl_FragColor = vec4(mix(c, vec3(1.0), vGlow * 0.25), max(core, halo) * vAlpha);
  }`;

function makeMask(w, h, dpr, ctx2d) {
  const rand = mulberry(0x9a5c);
  const pos = [], info = [];
  const add = (x, y, z, kind, side = 0, phase = 0) => { pos.push(x, y, z); info.push(rand(), kind, side, phase); };
  /** n points along the outline of a w by h box centred at (cx, cy); dashed keeps every other dash. */
  const box = (cx, cy, bw, bh, n, fn, dashed = false) => {
    for (let i = 0; i < n; i++) {
      const d = (i / n) * 2 * (bw + bh);
      if (dashed && Math.floor(d / 0.07) % 2) continue;
      let x, y;
      if (d < bw) { x = -bw / 2 + d; y = bh / 2; } else if (d < bw + bh) { x = bw / 2; y = bh / 2 - (d - bw); }
      else if (d < 2 * bw + bh) { x = bw / 2 - (d - bw - bh); y = -bh / 2; } else { x = -bw / 2; y = -bh / 2 + (d - 2 * bw - bh); }
      fn(cx + x, cy + y);
    }
  };

  // Both windows' frames, title rules and the three dots.
  for (const side of [0, 1]) {
    box(0, 0, W, H, 700, (x, y) => add(x, y, 0, 0, side));
    for (let i = 0; i < 90; i++) add(-W / 2 + (i / 90) * W, BAR_Y - 0.1, 0, 0, side);
    for (const dx of [0, 0.07, 0.14]) for (let i = 0; i < 10; i++) { const a = rand() * 6.283; add(-W / 2 + 0.12 + dx + Math.cos(a) * 0.018, BAR_Y + Math.sin(a) * 0.018, 0, 0, side); }
    for (let i = 0; i < 70; i++) add(PANE_X, PANE_TOP - (i / 70) * (PANE_TOP - PANE_BOT), 0, 0, side);
  }

  /** A line of text as points (sampled from the canvas), left-aligned at x, centred on y, `size` units tall. */
  const text = (str, x, y, size, _n, fn, weight = 500) => {
    const n = Math.round(str.length * size * 850);
    const PX = 72, ctx = ctx2d();
    const font = `${weight} ${PX}px "Geist Variable", ui-sans-serif, system-ui, sans-serif`;
    ctx.font = font;
    const tw = Math.ceil(ctx.measureText(str).width) + 4, th = Math.ceil(PX * 1.3);
    ctx.canvas.width = tw; ctx.canvas.height = th;
    ctx.font = font; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.fillText(str, 2, th / 2);
    const data = ctx.getImageData(0, 0, tw, th).data, inside = [];
    for (let i = 0; i < tw * th; i++) if (data[i * 4 + 3] > 140) inside.push(i);
    const k = size / PX, out = [];
    for (let i = 0; i < n && inside.length; i++) {
      const at = inside[Math.floor(rand() * inside.length)];
      const px = (at % tw) + rand(), py = Math.floor(at / tw) + rand();
      const q = [x + px * k, y - (py - th / 2) * k];
      fn(q[0], q[1]); out.push(q);
    }
    return { w: tw * k, pts: out };
  };

  // Yours: the title, the two buttons, the chat and the app, in words you can read.
  const mine = (x, y, z = 0) => add(x, y, z, 1);
  const title = text("Tax helper", TITLE[0], BAR_Y, 0.105, 0, mine, 500);
  box(FEEDBACK[0], FEEDBACK[1], FEEDBACK[2], FEEDBACK[3], 100, mine);
  box(PUBLISH[0], PUBLISH[1], PUBLISH[2], PUBLISH[3], 100, mine);
  const fbT = text("Feedback", FEEDBACK[0] - 0.19, BAR_Y, 0.09, 0, mine);
  const pubT = text("Publish", PUBLISH[0] - 0.155, BAR_Y, 0.09, 0, mine, 500);
  // The chat: your message, the agent's answer, the box to type in.
  const blocked = [];
  const msg = (x, y, z = 0) => { mine(x, y, z); blocked.push([x, y]); };
  /** Body text as a fine dotted row: short dashes of evenly spaced points, like words at a glance. */
  const row = (x0, x1, y, fn = msg) => {
    for (let x = x0; x <= x1; x += 0.016) if ((x - x0) % 0.13 < 0.1) fn(x, y);
  };
  box(-0.7, 0.36, 0.96, 0.2, 110, mine);
  row(-1.12, -0.36, 0.36);
  box(-0.76, 0.0, 0.96, 0.32, 130, mine);
  row(-1.19, -0.36, 0.06); row(-1.19, -0.6, -0.06);
  box(-0.76, -0.6, 0.96, 0.2, 110, mine);
  row(-1.19, -0.75, -0.6, (x, y) => { if (Math.floor(x * 40) % 2) msg(x, y); });
  // The app in the preview: an invoice card, its rows, the sum in warm light.
  const CX = 0.56, CW = 1.26, CH = 1.16, CY = -0.1;
  box(CX, CY, CW, CH, 220, mine);
  row(CX - 0.54, CX - 0.12, CY + 0.42); row(CX - 0.54, CX - 0.12, CY + 0.43);
  // The rows' labels, for their lengths: the body is drawn as dotted rows, not words.
  const rows = ["Acme", "Northwind", "Set aside"];
  rows.forEach((a, r) => {
    const y = CY + 0.16 - r * 0.25;
    for (let i = 0; i < 70; i++) mine(CX - CW / 2 + 0.06 + (i / 70) * (CW - 0.12), y + 0.12);
    row(CX - 0.54, CX - 0.54 + a.length * 0.045, y);
    row(CX + 0.3, CX + 0.52, y, r === 2 ? (x, yy) => { mine(x, yy, 0.2); blocked.push([x, yy]); } : msg);
  });

  // The recording's: the title a row of dots, the buttons' own labels kept (Noveo's words, not
  // yours), the panes dashed.
  for (let x = TITLE[0]; x <= TITLE[0] + title.w + 1e-6; x += 0.05) for (let i = 0; i < 5; i++) add(x + (rand() - 0.5) * 0.012, BAR_Y + (rand() - 0.5) * 0.012, 0, 2);
  box(FEEDBACK[0], FEEDBACK[1], FEEDBACK[2], FEEDBACK[3], 90, (x, y) => add(x, y, 0, 2));
  box(PUBLISH[0], PUBLISH[1], PUBLISH[2], PUBLISH[3], 90, (x, y) => add(x, y, 0, 2));
  for (const [x, y] of [...fbT.pts, ...pubT.pts]) add(x, y, 0, 8);
  const chat = [(-W / 2 + PANE_X) / 2, (PANE_TOP + PANE_BOT) / 2, PANE_X + W / 2 - 0.12, PANE_TOP - PANE_BOT - 0.08];
  const prev = [(PANE_X + W / 2) / 2, chat[1], W / 2 - PANE_X - 0.12, chat[3]];
  for (const [cx, cy, bw, bh] of [chat, prev]) {
    box(cx, cy, bw, bh, 260, (x, y) => add(x, y, 0, 3), true);
    // Hatching: a few faint diagonals inside.
    for (let k = -6; k <= 6; k++) for (let i = 0; i < 26; i++) {
      const t = rand(), x = cx - bw / 2 + t * bw, y = cy - bh / 2 + ((t * bw + k * 0.14 - bw / 2) % bh + bh) % bh;
      if (Math.abs(x - cx) < bw / 2 && Math.abs(y - cy) < bh / 2) add(x, y, 1, 3);
    }
  }

  // The mask: a standing sheet between the two.
  for (let i = 0; i < 420; i++) add((rand() - 0.5) * 0.1, -1.0 + rand() * 2.0, (rand() - 0.5) * 0.06, 4);
  for (let i = 0; i < 150; i++) { const y = -1.0 + (i / 150) * 2.0; add(-0.06, y, 0, 4); add(0.06, y, 0, 4); }

  // What crosses: the title's points (masked at the plane) and the buttons' (kept, z = 1).
  for (let i = 0; i < 150; i++) {
    const keep = rand() < 0.45, src = keep ? (rand() < 0.5 ? fbT.pts : pubT.pts) : title.pts;
    const [x, y] = src[Math.floor(rand() * src.length)];
    add(x, y, 0, 5, keep ? 1 : 0, rand());
  }
  // What never does: points from the chat and the app.
  for (let i = 0; i < 140; i++) { const [x, y] = blocked[Math.floor(rand() * blocked.length)]; add(x, y, 0, 6, 0, rand()); }
  // The click, in both windows.
  for (const side of [0, 1]) {
    for (let i = 0; i < 24; i++) add(0, 0, 0, 7, side, 0);
    for (let i = 0; i < 60; i++) add(0, 0, 0, 7, side, 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uDpr: { value: dpr }, uInk: { value: INK }, uAccent: { value: ACCENT }, uWarm: { value: WARM } },
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  const scene = new THREE.Scene();
  // Each window gets a dark glass behind its points, so they read over the bright horizon.
  const panelGeo = new THREE.PlaneGeometry(W + 0.06, H + 0.06);
  const panelMat = new THREE.MeshBasicMaterial({ color: 0x0a0e13, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(panelGeo, panelMat);
    m.position.set(side * SIDE_X, 0, -0.01); m.rotation.y = -side * YAW; m.renderOrder = -1;
    scene.add(m);
  }
  scene.add(pts);
  return { scene, geo, mat, extra: [panelGeo, panelMat], u: mat.uniforms, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), spec: { mask: true }, w, h };
}

/** Puts a perspective camera at yaw and pitch round the origin, far enough to fit w by h units. */
function frame(cam, w, h, fitW, fitH, yaw, pitch, y = 0) {
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  const dist = Math.max(fitH / 2 / tan, fitW / 2 / (tan * (w / h)));
  cam.aspect = w / h;
  cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, y + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
  cam.lookAt(0, y, 0);
  cam.updateProjectionMatrix();
  // The labels are projected before the frame renders: the camera's world matrix has to be current
  // now, or reduced motion's one still frame places them with the previous camera.
  cam.updateMatrixWorld();
}

// The second label is lit (sceneMount.ts placeLabels).
const LABELS = ["Your screen", "Masked in your browser", "What reaches us", "Chat and preview\nnever recorded"];
const LABELS_NARROW = ["Your screen", "Masked here", "What reaches us", "Never recorded"];

/** The privacy page's scene, for createRunner (sceneRunner.js). */
export function privacyKit(env) {
  const { reduced, emit, dpr, ctx2d } = env;
  const v3 = new THREE.Vector3();
  return {
    build(v, w, h) { return makeMask(w, h, dpr, ctx2d); },
    update(v, b, t) {
      const u = b.u, w = b.w, h = b.h;
      const dt = v.tLast === undefined ? 1 / 60 : Math.min(0.25, Math.max(0, t - v.tLast)), f = 1 - Math.pow(0.95, dt * 60);
      v.tLast = t;
      v.lean[0] += (v.pointer[0] - v.lean[0]) * f; v.lean[1] += (v.pointer[1] - v.lean[1]) * f;
      // A still frame for reduced motion, caught with words mid-crossing and a click's ring open.
      u.uTime.value = reduced ? 2.2 : t;
      const turn = reduced ? 0 : Math.sin(t * 0.15);
      const narrow = w < 520;
      frame(b.camera, w, h, narrow ? 7.0 : 7.3, narrow ? 3.4 : 3.0, turn * 0.12 + v.lean[0] * 0.2, 0.12 + v.lean[1] * 0.08, 0.05);
      if (v.labels) {
        const at = (x, y, z, dx = 0) => { v3.set(x, y, z).project(b.camera); return [((v3.x + 1) / 2) * w + dx, ((1 - v3.y) / 2) * h, 1]; };
        const s = Math.cos(YAW), lz = Math.sin(YAW) * (W / 2);
        // A point on the recording's window, in its own units.
        const onRec = (lx, ly) => at(SIDE_X + lx * s, ly, lx * Math.sin(YAW));
        emit(`labels:${v.name}`, {
          texts: narrow ? LABELS_NARROW : LABELS,
          at: [
            at(-SIDE_X - (W / 2) * s, H / 2 + 0.17, lz), narrow ? at(0, -1.25, 0) : at(0, 1.22, 0), at(SIDE_X - (W / 2) * s, H / 2 + 0.17, -lz),
            // Inside the recording's empty window, on its dark body, where the chat and preview would be.
            onRec(0, -0.12),
          ],
        });
      }
    },
  };
}
