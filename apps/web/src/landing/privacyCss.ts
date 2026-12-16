// noveo.dev/privacy's own styles (PrivacyPage.tsx), on top of the landing's, the platform pages'
// and /agents': the Noveo window drawn as you see it and as a recording receives it (words masked,
// blocked panes hatched), the line between your browser and PostHog, a session's log, the files to
// audit, and the policy set for reading on the dark ground.
export const PRIVACY_CSS = `
/* This hero is shorter than the others', so the nav takes its ground sooner. */
@supports (animation-timeline: scroll()) { .pv-nav { animation-range: 0px 200px; } }
@supports not (animation-timeline: scroll()) { .pv-nav { background: rgb(10 12 16 / 0.97); border-bottom-color: rgb(91 111 138 / 0.22); } }

.pv-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 28px; }
.pv-hero .p-grid { padding-bottom: clamp(56px, 10vh, 110px); }
.landing figure { margin: 0; }

/* The window: one drawing, two states. */
.pv-win { --ink: #e8ecef; --mute: #8d98a3; position: relative; border: 1px solid #2a3440; border-radius: 14px; background: #0c1015; overflow: hidden; font-size: 12px; color: var(--ink); text-align: left; box-shadow: 0 30px 60px -30px rgb(0 0 0 / .7); }
.pv-win-bar { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px; border-bottom: 1px solid #1d252e; }
.pv-win-dots { display: flex; gap: 5px; margin-right: 4px; }
.pv-win-dots i { width: 7px; height: 7px; border-radius: 50%; background: #2c3640; }
.pv-win-mark { width: 14px; height: 14px; display: grid; }
.pv-win-mark svg { width: 14px; height: 14px; }
.pv-t { font-weight: 500; white-space: nowrap; }
.pv-win-acts { margin-left: auto; display: flex; gap: 6px; }
.pv-chip { position: relative; padding: 3px 9px; border-radius: 999px; border: 1px solid #2a3440; color: var(--mute); white-space: nowrap; }
.pv-chip.solid { background: #e8ecef; border-color: #e8ecef; color: #111417; }
.pv-win-body { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); min-height: 190px; }
.pv-pane { position: relative; padding: 12px; }
.pv-pane.chat { border-right: 1px solid #1d252e; display: flex; flex-direction: column; gap: 8px; }
.pv-msg { margin: 0; padding: 7px 9px; border-radius: 10px; background: #141b23; line-height: 1.4; color: #cfd6dc; }
.pv-msg.you { align-self: flex-end; background: #1d2a3b; color: #e8ecef; }
.pv-input { margin: auto 0 0; padding: 7px 9px; border: 1px solid #2a3440; border-radius: 9px; color: var(--mute); }
.pv-app { display: grid; gap: 7px; padding: 12px; border-radius: 10px; background: #f4f1ea; color: #1b1f24; }
.pv-app b { font-size: 13px; }
.pv-app span { display: flex; justify-content: space-between; padding-top: 6px; border-top: 1px solid #ded9cf; }
.pv-app i { font-style: normal; color: #4b535c; }
.pv-app em { font-style: normal; font-variant-numeric: tabular-nums; }
.pv-app .sum em { color: #2f6b3f; font-weight: 600; }

/* As a recording receives it: asterisks in place of words, and hatching where nothing is recorded. */
.pv-win.rec .pv-t, .pv-win.rec .pv-chip { font-family: "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .04em; color: #6f7a85; }
.pv-win.rec .pv-chip.solid { background: #2a323b; border-color: #2a323b; color: #8d98a3; }
.pv-win.rec .pv-win-mark { opacity: .35; filter: grayscale(1); }
.pv-win.rec .pv-pane { display: grid; place-items: center;
  background: repeating-linear-gradient(135deg, transparent 0 7px, rgb(143 176 255 / .07) 7px 8px); }
.pv-blocked { display: grid; gap: 2px; justify-items: center; padding: 8px 12px; border: 1px dashed #34404d; border-radius: 10px; background: #0c1015; color: #8d98a3; font-size: 11.5px; }
.pv-blocked b { font-weight: 500; color: #c9d1d8; font-size: 12.5px; }

/* The click the recording keeps. */
.pv-ripple { position: absolute; right: 6px; bottom: -6px; width: 14px; height: 14px; border-radius: 50%; background: var(--l-accent); box-shadow: 0 0 0 0 rgb(143 176 255 / .6); animation: pv-ripple 2.4s ease-out infinite; pointer-events: none; }
@keyframes pv-ripple { 0% { box-shadow: 0 0 0 0 rgb(143 176 255 / .55); } 70%, 100% { box-shadow: 0 0 0 14px rgb(143 176 255 / 0); } }

/* The hero: your screen behind, what reaches us in front. */
.pv-stack { position: relative; width: 100%; max-width: 560px; margin-left: auto; padding: 64px 0 26px 110px; }
.pv-stack .back { position: absolute; left: 0; top: 22px; width: calc(100% - 140px); opacity: .8; transform: rotate(-3deg); transform-origin: top left; }
.pv-stack .front .pv-win { box-shadow: 0 30px 80px -20px rgb(0 0 0 / .8); }
.pv-stack .front { position: relative; }
.pv-stack figcaption { margin-top: 8px; font: 500 11px "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .05em; text-transform: uppercase; color: #a7b2bc; }
.pv-stack .back figcaption { position: absolute; top: -22px; left: 2px; margin: 0; }
.pv-stack .front figcaption { text-align: right; color: var(--l-accent); }

/* The hero's picture in 3D points (privacyScenes.js vMask) over the two cards, which hold its size
   and show wherever the points don't (no WebGL), until they're on. */
.pv-vis { position: relative; width: 100%; max-width: 620px; margin-left: auto; }
.pv-vis .l-scene { pointer-events: none; }
.pv-vis .pv-stack { transition: opacity .8s ease; }
.landing[data-points="on"] .pv-vis .pv-stack { opacity: 0; visibility: hidden; transition: opacity .8s ease, visibility 0s .8s; }
.pv-labs .lab { font: 500 11.5px "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .06em; text-transform: uppercase; color: rgb(232 236 239 / .85); text-shadow: 0 1px 10px rgb(8 12 18 / .85); }
.pv-labs .lab.lit { color: var(--l-accent); }
/* The mask's label and each pane's "never recorded" sit at their centres. */
.pv-labs .lab:nth-child(2), .pv-labs .lab:nth-child(n+4) { translate: -50% 0; }
.pv-labs .lab:nth-child(n+4) { white-space: pre; text-align: center; line-height: 1.5; color: #dfe5ea; text-shadow: 0 1px 2px rgb(8 12 18 / .9), 0 0 14px rgb(8 12 18 / .9); }
@media (max-width: 560px) { .pv-labs .lab { font-size: 10.5px; } }

/* Side by side. */
.pv-compare { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 20px; }
.pv-compare figcaption { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; font-size: 14px; color: var(--l-muted); }
.pv-dot { width: 8px; height: 8px; border-radius: 50%; }
.pv-dot.you { background: #e8ecef; }
.pv-dot.rec { background: var(--l-accent); }
.pv-arrow { display: grid; justify-items: center; gap: 6px; color: var(--l-accent); font-size: 12px; text-align: center; padding-top: 30px; }
.pv-arrow svg { width: 48px; height: 16px; }
.pv-arrow span { max-width: 90px; color: var(--l-muted); line-height: 1.3; }
.pv-legend { list-style: none; margin: 28px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 12px 32px; font-size: 14px; color: var(--l-muted); }
.pv-legend li { display: flex; align-items: center; gap: 10px; }
.pv-legend .k { flex: none; display: inline-grid; place-items: center; width: 30px; height: 18px; border-radius: 5px; }
.pv-legend .k.mask { font: 500 11px "Geist Mono Variable", ui-monospace, monospace; color: #6f7a85; border: 1px solid #2a3440; }
.pv-legend .k.label { width: auto; padding: 0 7px; font-size: 11px; color: #111417; background: #e8ecef; border-radius: 999px; }
.pv-legend .k.hatch { border: 1px dashed #34404d; background: repeating-linear-gradient(135deg, transparent 0 4px, rgb(143 176 255 / .2) 4px 5px); }
.pv-legend .k.click { width: 18px; border-radius: 50%; background: var(--l-accent); box-shadow: 0 0 0 4px rgb(143 176 255 / .2); }

/* Where the line is: what stays, the gate, what crosses. */
.pv-line { display: grid; grid-template-columns: minmax(0, 1.2fr) auto minmax(0, 1fr); align-items: stretch; }
.pv-zone { padding: 26px 28px; border: 1px solid #2a3440; border-radius: 18px; background: #0d1217; }
.pv-zone h3 { margin: 0 0 16px; font: 500 11.5px "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .06em; text-transform: uppercase; color: #8d98a3; }
.pv-zone ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.pv-zone li { position: relative; padding-left: 26px; font-size: 15px; color: var(--l-ink); }
.pv-zone.you li::before { content: ""; position: absolute; left: 0; top: 4px; width: 14px; height: 14px; border-radius: 4px;
  background: repeating-linear-gradient(135deg, transparent 0 3px, rgb(232 236 239 / .3) 3px 4px); border: 1px solid #3a4652; }
.pv-zone.ph { border-color: color-mix(in oklch, var(--l-accent) 40%, #2a3440); background: color-mix(in oklch, var(--l-accent) 5%, #0d1217); }
.pv-zone.ph li::before { content: ""; position: absolute; left: 3px; top: 6px; width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--l-accent); }
.pv-gate { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 0 22px; }
.pv-gate-rule { flex: 1; width: 1px; min-height: 24px; background: repeating-linear-gradient(180deg, #3a4652 0 4px, transparent 4px 8px); }
.pv-gate-badge { display: grid; justify-items: center; gap: 2px; padding: 10px 14px; border: 1px solid color-mix(in oklch, var(--l-accent) 45%, #2a3440); border-radius: 12px; background: #0f1620; font-size: 13px; font-weight: 500; color: var(--l-ink); white-space: nowrap; }
.pv-gate-badge small { font-size: 11.5px; font-weight: 400; color: var(--l-accent); }

/* One session: a log beside the rules that shape it. */
.pv-session { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 40px 56px; align-items: start; }
.pv-log { list-style: none; margin: 0; padding: 8px 0; border: 1px solid #2a3440; border-radius: 16px; background: #0c1015; font: 400 13px "Geist Mono Variable", ui-monospace, monospace; }
.pv-log li { display: grid; grid-template-columns: 44px 88px minmax(0, 1fr); gap: 12px; padding: 9px 18px; color: #c9d1d8; }
.pv-log li + li { border-top: 1px solid #161d25; }
.pv-log time { color: #5f6b77; }
.pv-log b { font-weight: 500; color: var(--l-ink); }
.pv-log span { overflow-wrap: anywhere; }
.pv-log .masked span { color: #6f7a85; }
.pv-log .blocked span { color: #6f7a85; font-style: italic; }
.pv-log .blocked b { color: #8d98a3; }
.pv-log .error b { color: #f0a58a; }
.pv-rules { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 26px 28px; }
.pv-rules li { display: grid; gap: 6px; padding-left: 16px; border-left: 1px solid #2a2f34; font-size: 14px; }
.pv-rules b { font-size: 15px; font-weight: 500; color: var(--l-ink); }
.pv-rules span { color: var(--l-muted); line-height: 1.5; text-wrap: pretty; }

.pv-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px 56px; }
.pv-pair h3 { margin: 0 0 10px; font-size: 19px; font-weight: 500; color: var(--l-ink); }
.pv-pair p { margin: 0; max-width: 520px; font-size: 15px; line-height: 1.6; color: var(--l-muted); text-wrap: pretty; }

/* The files to read, as cards. */
.pv-audit { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.pv-audit a { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px 14px; align-items: center; padding: 20px 22px; border: 1px solid #2a3440; border-radius: 16px; background: #0d1217; color: var(--l-ink); text-decoration: none; transition: border-color .2s, background-color .2s, transform .2s; }
.pv-audit a:hover, .pv-audit a:focus-visible { border-color: color-mix(in oklch, var(--l-accent) 50%, #2a3440); background: #0f151c; transform: translateY(-1px); }
.pv-audit svg { width: 18px; height: 18px; color: #8d98a3; grid-row: span 2; align-self: start; margin-top: 2px; }
.pv-audit span { font-size: 16px; }
.pv-audit code { font: 400 12.5px "Geist Mono Variable", ui-monospace, monospace; color: #9fb4d0; overflow-wrap: anywhere; }
.pv-audit a:hover code { color: var(--l-accent); }

.pv-close { min-height: 520px; }

/* The policy: a reading column, numbered sections, the landing's ink on its ground. */
.pv-policy .d-head a { color: var(--l-ink); text-decoration: underline; text-decoration-color: var(--l-line); text-underline-offset: 3px; }
.pv-text { max-width: 720px; }
.pv-lede { margin: 0 0 12px; font-size: 16px; line-height: 1.65; color: var(--l-ink); text-wrap: pretty; }
.pv-sec { padding: 28px 0; border-top: 1px solid var(--l-line); }
.pv-sec h3 { display: flex; align-items: baseline; gap: 14px; margin: 0; font-size: 18px; font-weight: 500; color: var(--l-ink); }
.pv-sec h3 span { font: 400 12px "Geist Mono Variable", ui-monospace, monospace; color: #6f7a85; font-variant-numeric: tabular-nums; }
.pv-body { margin-top: 12px; padding-left: 32px; display: grid; gap: 12px; font-size: 15px; line-height: 1.65; color: var(--l-muted); text-wrap: pretty; }
.pv-body p, .pv-body ul { margin: 0; }
.pv-body ul { padding-left: 20px; display: grid; gap: 6px; list-style: disc; }
.pv-body li::marker { color: #6f7a85; }
.pv-body strong { font-weight: 500; color: var(--l-ink); }
.pv-body a { color: var(--l-ink); text-decoration: underline; text-decoration-color: var(--l-line); text-underline-offset: 3px; }
.pv-body a:hover { text-decoration-color: currentColor; }
.pv-body p[id] { scroll-margin-top: 96px; }

@media (max-width: 1000px) {
  .pv-session { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 900px) {
  /* Stacked, the hero keeps the page's side margins. */
  .pv-hero .p-grid > * { box-sizing: border-box; width: min(100%, calc(100vw - 2 * var(--gut))); margin-inline: auto; }
  .pv-stack { margin: 28px auto 0; max-width: 560px; }
  .pv-compare { grid-template-columns: minmax(0, 1fr); }
  .pv-arrow { padding: 0; }
  .pv-arrow svg { transform: rotate(90deg); }
  .pv-arrow span { max-width: none; }
  .pv-line { grid-template-columns: minmax(0, 1fr); }
  .pv-gate { flex-direction: row; padding: 14px 0; }
  .pv-gate-rule { width: auto; min-height: 1px; height: 1px; background: repeating-linear-gradient(90deg, #3a4652 0 4px, transparent 4px 8px); }
  .pv-pair, .pv-audit { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .pv-stack { padding: 70px 0 26px 28px; }
  .pv-stack .back { top: 26px; width: calc(100% - 40px); }
  .pv-win-body { min-height: 160px; }
  .pv-win { font-size: 11px; }
  .pv-chip:not(.solid) { display: none; }
  .pv-rules { grid-template-columns: minmax(0, 1fr); }
  .pv-log li { grid-template-columns: 36px 72px minmax(0, 1fr); gap: 8px; padding: 9px 14px; font-size: 12px; }
  .pv-body { padding-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .pv-ripple { animation: none; box-shadow: 0 0 0 6px rgb(143 176 255 / .25); }
  .pv-audit a { transition: none; }
}
`;
