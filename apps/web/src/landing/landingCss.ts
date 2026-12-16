// The landing page's styles (Landing.tsx), kept to its own root (.landing) so the app's are
// untouched. One dark look, set at dusk: a serif (Spectral) for headings over Geist, warm light
// (--d-warm) as the one accent, and the scenes' own blue for what they draw.
export const CSS = `
.landing {
  --l-bg: #0a0b0c; --l-panel: #111315; --l-ink: #f4f1ea; --l-muted: #9aa3ab; --l-line: #23272b; --l-accent: #8fb0ff;
  --d-warm: #ffc58f; --d-serif: "Spectral", Georgia, serif;
  --gut: max(20px, env(safe-area-inset-left, 0px), 4vw); --wrap: 1200px;
  color-scheme: dark; min-height: 100vh; background: var(--l-bg); color: var(--l-ink);
  font-family: "Geist Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 16px; line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.landing { caret-color: var(--d-warm); }
.landing ::selection { background: color-mix(in oklch, var(--d-warm) 35%, transparent); }
.landing a { color: inherit; text-decoration: none; }
.landing section[id] { scroll-margin-top: 72px; }
.landing :focus-visible { outline: 2px solid var(--d-warm); outline-offset: 3px; border-radius: 6px; }
.landing .skip { position: absolute; left: var(--gut); top: -48px; z-index: 30; background: var(--l-ink); color: var(--l-bg); padding: 8px 12px; border-radius: 8px; }
.landing .skip:focus { top: calc(env(safe-area-inset-top, 0px) + 10px); }
.landing .mono { font-family: "Geist Mono Variable", ui-monospace, monospace; }
.landing h1, .landing h2 { font-family: var(--d-serif); font-weight: 300; letter-spacing: -0.02em; text-wrap: balance; margin: 0; }
.landing h2 { font-size: clamp(34px, 3.8vw, 52px); line-height: 1.1; }
.landing p { margin: 0; }

/* Buttons: one solid, one outline. */
.d-btn { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 20px; border-radius: 999px; background: var(--l-ink); color: #111417 !important; font-size: 14px; font-weight: 500; white-space: nowrap;
  transition: transform .15s ease, background-color .15s; }
.d-btn:hover { transform: translateY(-1px); background: #ffffff; }
.d-btn:active { transform: translateY(0) scale(.98); }
.d-btn.big { height: 48px; padding: 0 26px; font-size: 15px; }
.d-btn.ghost { background: none; color: var(--l-ink) !important; border: 1px solid color-mix(in oklch, var(--l-ink) 45%, transparent); }
.d-btn.ghost:hover { background: color-mix(in oklch, var(--l-ink) 8%, transparent); }
.d-btn svg { width: 15px; height: 15px; transition: transform .15s; }
/* Start building: a slanted glint (a white core with blue edges, the wordmark's) sweeps across once as the
   pointer arrives, a blue rim and a layered glow lift under it, and its arrow slides out to the
   right while the next slides in from the left. The face stays cream on hover so the white core
   reads against it. */
.d-btn.fun { position: relative; overflow: hidden; isolation: isolate; transition: transform .2s cubic-bezier(.3, .7, .3, 1), box-shadow .4s ease; }
.d-btn.fun:hover { background: var(--l-ink); transform: translateY(-2px);
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--l-accent) 45%, transparent), 0 0 0 4px color-mix(in oklch, var(--l-accent) 14%, transparent),
    0 10px 32px -8px color-mix(in oklch, var(--l-accent) 70%, transparent), 0 2px 8px -2px color-mix(in oklch, var(--l-accent) 40%, transparent); }
.d-btn.fun:active { transform: translateY(0) scale(.98); }
.d-btn.fun::before { content: ""; position: absolute; top: -10%; bottom: -10%; left: 0; width: 45%; z-index: -1; pointer-events: none;
  background: linear-gradient(90deg, transparent, color-mix(in oklch, var(--l-accent) 55%, transparent) 30%, #fff 48%, #fff 52%, color-mix(in oklch, var(--l-accent) 55%, transparent) 70%, transparent);
  transform: translateX(-160%) skewX(-22deg); }
.d-btn.fun:hover::before { animation: d-shine .9s cubic-bezier(.25, .6, .25, 1) .05s both; }
.d-btn .arr { position: relative; display: inline-flex; width: 15px; height: 15px; overflow: hidden; margin-right: -4px; }
.d-btn .arr svg { position: absolute; inset: 0; width: 15px; height: 15px; transition: transform .35s cubic-bezier(.5, 0, .2, 1); }
.d-btn .arr svg + svg { transform: translateX(-140%); }
.d-btn:hover .arr svg { transform: translateX(140%); }
.d-btn:hover .arr svg + svg { transform: translateX(0); }
@keyframes d-shine { to { transform: translateX(340%) skewX(-22deg); } }
.d-btn:hover > svg { transform: translateX(2px); }
.d-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 28px; justify-content: center; }
.d-src { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; font-size: 15px; color: color-mix(in oklch, #fff 80%, transparent) !important; transition: color .15s; }
.d-src:hover { color: #fff !important; }
.d-src svg { width: 17px; height: 17px; }

/* Hero: the SVG ridges, the shader over them once it draws, the words, what it's built on. */
.d-hero { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; padding-top: 68px; box-sizing: border-box;
  background: linear-gradient(180deg, #2f4056 0%, #46586e 40%, #878a96 56%, #d6ac8e 70%, #0a0b0c 100%); }
.d-ridges, .ws-ridges { position: absolute; inset: 0; width: 100%; height: 100%; }
/* The shader's picture as SVG (Ridges.tsx): the sky, then a layer per ridge that settles a few
   pixels on load, then the shader's fade to black along the bottom tenth. */
.d-ridges svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.d-ridges .d-ridge { animation: d-ridge-rise 2.2s cubic-bezier(.22,.61,.36,1) both; }
@keyframes d-ridge-rise { from { transform: translateY(var(--rise)); } }
.d-ridges::after { content: ""; position: absolute; inset: auto 0 0; height: 10%;
  background: linear-gradient(0deg, #0a0b0c, rgb(10 11 12 / .84) 25%, rgb(10 11 12 / .5) 50%, rgb(10 11 12 / .16) 75%, rgb(10 11 12 / 0)); }
/* Phones: the hero fills the screen; wider, the window's ratio sets its height (TabFrame.tsx). */
@media (max-width: 640px) { .d-hero { min-height: max(640px, 100svh); } }
@media (prefers-reduced-motion: reduce) { .d-ridges .d-ridge { animation: none; } .d-hero .d-sky { transition: none; } }
/* The close's ridges stay in its lower third, under the buttons. */
.d-close > svg { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 30%; }
/* Slow and eased, so the scene settles over the ridges rather than flashing in. */
.d-sky { opacity: 0; transition: opacity 2.4s cubic-bezier(.22,.61,.36,1) .15s; }
.landing[data-points="on"] .d-sky { opacity: 1; }
/* The hero's shader draws what the SVG under it shows: it fades in once the ridges have settled,
   too alike to notice, and then the mist drifts and the ridges lean with the pointer. */
.d-hero .d-sky { transition: opacity 1s linear 2.2s; }
.d-hero .d-stars { transition-duration: 2.4s; }
.d-stars { pointer-events: none; }
/* The nav: fixed over the page, the links in a quiet track in the middle; a dark backdrop fades in
   once the page scrolls off the hero's sky. */
.d-nav { position: fixed; top: 0; left: 0; right: 0; z-index: 20; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 24px;
  padding: calc(12px + env(safe-area-inset-top, 0px)) max(var(--gut), (100% - var(--wrap)) / 2) 12px; border-bottom: 1px solid transparent; }
@supports (animation-timeline: scroll()) {
  .d-nav { animation: d-nav-bg linear both; animation-timeline: scroll(root); animation-range: 40vh 80vh; }
}
/* Near opaque and desaturated: the hero's warm sky and the scenes behind can't tint it brown. Plain rgb, not
   color-mix(in oklch, …, transparent): animated from transparent, that lost its hue and came out red-brown. */
@keyframes d-nav-bg { to { background: rgb(10 12 16 / 0.97); backdrop-filter: blur(16px) saturate(0.2); border-bottom-color: rgb(91 111 138 / 0.22); } }
.d-logo { justify-self: start; font-size: 17px; font-weight: 600; letter-spacing: -0.02em; color: #fff; display: flex; align-items: center; gap: 9px; min-height: 44px; }
.d-logo b { color: var(--l-accent); font-weight: 700; }
.d-mark { position: relative; width: 24px; height: 24px; flex: none; }
.d-mark .d-mark-svg { position: absolute; inset: 0; width: 100%; height: 100%; transition: opacity .6s; }
.landing[data-points="on"] .d-mark .d-mark-svg { opacity: 0; }
.d-links { display: flex; gap: 2px; padding: 4px; border-radius: 999px; font-size: 13.5px;
  border: 1px solid color-mix(in oklch, #8a9bb3 26%, transparent); background: color-mix(in oklch, #1b2532 45%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, #c9d6e8 8%, transparent); }
.d-links a { display: flex; align-items: center; gap: 7px; height: 36px; padding: 0 14px; border-radius: 999px; color: #b9c4d2; white-space: nowrap; transition: color .15s, background-color .2s; }
.d-links a::before { content: ""; width: 4px; height: 4px; margin-left: -11px; border-radius: 50%; background: #6f95ff; box-shadow: 0 0 6px #6f95ff; opacity: 0; transform: scale(0); transition: opacity .2s, transform .3s cubic-bezier(.3, 1.6, .5, 1); }
.d-links a:hover { color: #fff; background: color-mix(in oklch, #6d82a0 18%, transparent); }
.d-links a[aria-current="true"] { color: #fff; background: color-mix(in oklch, #4a5c73 55%, transparent); }
.d-links a[aria-current="true"]::before { margin-left: 0; opacity: 1; transform: scale(1); }
/* With WebGL the points draw the active pill (scenes.js bNav); its fill goes faint under them. */
.d-links { position: relative; }
.d-links a { position: relative; z-index: 1; }
.d-pill { pointer-events: none; border-radius: 999px; }
.landing[data-points="on"] .d-links a[aria-current="true"] { background: color-mix(in oklch, #4a5c73 22%, transparent); }
.d-actions { justify-self: end; display: flex; align-items: center; gap: 6px; }
.d-gh { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 999px; color: color-mix(in oklch, #fff 80%, transparent); transition: color .15s, background-color .15s; }
.d-gh:hover { color: #fff; background: color-mix(in oklch, #6d82a0 18%, transparent); }
.d-gh svg { width: 18px; height: 18px; }
.d-hero-copy { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 26px; padding: clamp(80px, 16vh, 170px) var(--gut) 0; }
.d-hero-copy h1 { font-size: clamp(42px, 5.6vw, 80px); line-height: 1.06; letter-spacing: -0.025em; color: #fff; max-width: 900px; }
.d-hero-copy > p { font-size: 17px; color: #fff; max-width: 560px; text-wrap: pretty; }
.d-hero-copy .d-note { font-size: 13px; color: color-mix(in oklch, #fff 80%, transparent); }
.d-built { position: relative; z-index: 1; margin: auto 0 0; padding: 40px max(var(--gut), (100% - var(--wrap)) / 2) 32px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.d-built > span { font-size: 13px; color: var(--l-muted); }
.d-built ul { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 36px; font-size: 14.5px; }
.d-built a { display: flex; align-items: center; gap: 10px; min-height: 44px; white-space: nowrap; flex: none; color: #cfd6dc; transition: color .15s; }
.d-built a:hover { color: #fff; }
.d-built svg { height: 19px; width: auto; flex: none; }
.d-built .fx { height: 17px; }

/* Sections */
.d-band, .d-s { max-width: var(--wrap); margin: 0 auto; padding: 96px var(--gut); box-sizing: content-box; }
/* The band: the words and the stacks on the left, the window they take turns in on the right (scenes.js bBand). */
.d-band { padding-block: 72px; display: grid; grid-template-columns: minmax(0, 600px) minmax(0, 1fr); grid-template-areas: "copy scene" "stacks scene"; align-items: center; gap: 36px 64px; font-size: 19px; line-height: 1.45; }
.d-band > p { grid-area: copy; }
.d-band > .d-stacks { grid-area: stacks; }
.d-band > p { max-width: 440px; margin: 0; font-size: 22px; line-height: 1.4; color: var(--l-muted); text-wrap: balance; }
.d-band > p b { display: block; font-weight: 400; color: var(--l-ink); }
/* Every stack a project can be, as a grid of quiet chips. */
.d-stacks { flex: 1 1 420px; max-width: 600px; display: flex; flex-direction: column; gap: 14px; }
.d-stacks > span { font-size: 13px; color: var(--l-muted); }
/* The stacks as the providers' row is, the one in the window beside them lit (scenes.js bBand). */
.d-stacks .d-marks { margin: 0; }
.d-stacks .d-marks li { cursor: default; }
.d-stacks .d-marks li.on { color: var(--l-ink); }
.d-band-scene { grid-area: scene; position: relative; align-self: stretch; min-height: 320px; }
@media (max-width: 900px) { .d-band { grid-template-columns: minmax(0, 1fr); grid-template-areas: "copy" "stacks"; } .d-band-scene { display: none; } }
.d-band .muted, .d-copy > p, .d-facts span, .d-list span { color: var(--l-muted); }
.d-s { border-top: 1px solid #1d2125; }
.d-head { display: flex; flex-wrap: wrap; gap: 40px; justify-content: space-between; align-items: flex-end; margin-bottom: 56px; }
.d-head h2 { max-width: 440px; }
.d-facts { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; }
.d-facts li { width: 196px; padding: 0 24px; border-left: 1px solid #2a2f34; display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
.d-facts b { font-size: 15px; font-weight: 500; }
.d-split { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 48px 72px; align-items: center; }
.d-copy { display: flex; flex-direction: column; gap: 20px; }
.d-copy > p { font-size: 16px; max-width: 440px; }
.d-copy .d-btn { align-self: flex-start; margin-top: 8px; }
.d-list { list-style: none; margin: 12px 0 0; padding: 0; max-width: 500px; border-bottom: 1px solid #2a2f34; }
.d-list li { display: flex; justify-content: space-between; gap: 24px; padding: 15px 0; border-top: 1px solid #2a2f34; font-size: 15px; }
.d-list b { font-weight: 400; display: inline-flex; align-items: center; gap: 10px; }
.d-list .ic { display: inline-flex; align-items: center; gap: 7px; color: var(--l-muted); font-style: normal; }
.d-list .ic svg { height: 14px; width: auto; flex: none; }
.d-list span { text-align: right; }
.d-scene { position: relative; min-height: 480px; align-self: stretch; }
.d-scene.tall { min-height: 560px; }
.d-scene.wall { margin-top: 48px; min-height: 0; aspect-ratio: 15 / 8; border: 1px solid #1d2125; border-radius: 16px; overflow: hidden; background: #0b0e14; }
.l-scene { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.landing .lab { position: absolute; font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 11.5px; letter-spacing: 0.02em; white-space: nowrap; pointer-events: none; color: var(--l-muted); transform: translateY(-50%); transition: opacity .3s; }
.landing .lab.lit { color: var(--l-accent); }

/* Providers: their marks in one quiet row, the rest named under it. */
.d-marks { list-style: none; margin: 16px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 22px 28px; color: #7d868f; }
.d-marks li { display: flex; transition: color .2s; }
.d-marks li:hover { color: var(--l-ink); }
.d-marks svg { width: 22px; height: 22px; }
.d-more { font-size: 14px; color: #7d868f; max-width: 440px; }

/* Deploy: where it can go, a row each, lit in step with the host the scene is shipping to. */
.d-hosts { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; max-width: 440px; font-size: 15px; }
.d-hosts li { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 0 0 16px; border-left: 1px solid #2a2f34; transition: border-color .3s; }
.d-hosts svg { width: 18px; height: 18px; flex: none; color: #6b747d; transition: color .3s; }
.d-hosts b { font-weight: 500; color: var(--l-muted); transition: color .3s; }
.d-hosts span { margin-left: auto; padding-left: 12px; text-align: right; font-size: 14px; color: #6b747d; transition: color .3s; }
.d-hosts li.on { border-color: var(--d-warm); }
.d-hosts li.on svg, .d-hosts li.on b { color: var(--l-ink); }
.d-hosts li.on span { color: var(--l-muted); }
.d-scene.deploy { min-height: 440px; }
@media (max-width: 900px) { .d-scene.deploy { min-height: 380px; } }
.l-targets { list-style: none; margin: 0; padding: 4px; display: inline-flex; flex-wrap: wrap; align-self: flex-start; gap: 2px; border-radius: 22px;
  border: 1px solid #23272b; background: color-mix(in oklch, var(--l-ink) 3%, transparent); }
.l-targets li { position: relative; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 15px; border-radius: 999px; color: var(--l-muted); font-size: 14px; font-weight: 500; transition: color .3s, background-color .3s; }
.l-targets li.on { color: var(--l-ink); background: color-mix(in oklch, var(--l-ink) 8%, transparent); }
.l-targets li.on svg { color: var(--brand, currentColor); }
.l-targets li.on::after { content: ""; position: absolute; left: 15px; right: 15px; bottom: 5px; height: 2px; border-radius: 2px; background: var(--d-warm); transform-origin: left; animation: l-tick 6s linear both; }
@keyframes l-tick { from { transform: scaleX(0); } to { transform: scaleX(1); } }
.l-targets svg { width: 16px; height: 16px; flex: none; transition: color .3s; }

/* The workspace: steps on the left, the window they change on the right. */
.ws { display: flex; flex-wrap: wrap; background: var(--l-panel); border: 1px solid var(--l-line); border-radius: 16px; overflow: hidden; min-height: 600px; }
.ws-side { flex: 1 1 300px; max-width: 380px; box-sizing: border-box; padding: 40px 36px; display: flex; flex-direction: column; gap: 16px; }
.ws-side h3 { margin: 0; font-size: 28px; font-weight: 400; letter-spacing: -0.02em; }
.ws-side p { font-size: 15px; color: var(--l-muted); }
.ws-side .d-btn { align-self: flex-start; margin-top: 16px; }
.ws-steps { margin-top: auto; display: flex; flex-direction: column; }
.ws-steps button { background: none; border: 0; border-top: 1px solid #2a2f34; color: var(--l-muted); font: inherit; font-size: 15px; text-align: left; padding: 16px 0; min-height: 52px; cursor: pointer; transition: color .2s; }
.ws-steps button:hover { color: var(--l-ink); }
.ws-steps button { display: flex; align-items: center; gap: 12px; }
.ws-steps button i { width: 7px; height: 7px; border-radius: 50%; background: #3a4046; transition: background-color .2s, box-shadow .2s; }
.ws-steps button[aria-pressed="true"] { color: var(--l-ink); }
.ws-steps button[aria-pressed="true"] i { background: var(--d-warm); box-shadow: 0 0 0 4px color-mix(in oklch, var(--d-warm) 18%, transparent); }
.ws-steps button:last-child { border-bottom: 1px solid #2a2f34; }
.ws-stage { flex: 999 1 480px; min-width: 0; position: relative; display: flex; align-items: center; justify-content: center; padding: 48px 32px; overflow: hidden;
  background: linear-gradient(180deg, #2f4056 0%, #46586e 40%, #878a96 56%, #d6ac8e 70%, #0a0b0c 100%); }
.ws-stage .l-scene { pointer-events: none; }
.win { position: relative; z-index: 1; width: 100%; max-width: 740px; background: #16191c; border: 1px solid #343a40; border-radius: 12px; overflow: hidden; box-shadow: 0 30px 60px rgba(8, 12, 18, .5); font-size: 13px; }
.win-bar { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid #2a2f34; }
.win-bar > i { width: 10px; height: 10px; border-radius: 50%; background: #3a4046; }
.win-bar .mono { margin-left: 12px; font-size: 11px; color: var(--l-muted); }
.win-local { margin-left: auto; display: flex; align-items: center; gap: 6px; font-size: 11px; color: #8fd0a4; }
.win-local svg { width: 13px; height: 13px; }
.win-saved { font-size: 10.5px; color: #6b747d; }
.win-scene { position: relative; height: clamp(300px, 34vw, 440px); background: #0d1014; }
.ws-points { list-style: none; margin: auto 0 0; padding: 0; display: flex; flex-direction: column; }
.ws-points li { padding: 14px 0; border-top: 1px solid #2a2f34; font-size: 14.5px; color: var(--l-muted); }
.ws-points li:last-child { border-bottom: 1px solid #2a2f34; }
@keyframes ws-in { from { opacity: 0; transform: translateY(6px); } }
.reply { font-size: 13px; }
.table { display: flex; flex-direction: column; background: #fff; border: 1px solid #e2ddd0; border-radius: 8px; overflow: hidden; font-size: 12px; }
.tr { display: flex; justify-content: space-between; padding: 9px 12px; border-top: 1px solid #eee8db; font-variant-numeric: tabular-nums; }
.tr.th { border-top: 0; color: #55524a; font-size: 11px; }
.tr.low { background: #fff3dc; color: #8a4b12; }
.search { background: #fff; border: 1px solid #e2ddd0; border-radius: 999px; padding: 8px 14px; font-size: 12px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
.card { display: flex; flex-direction: column; gap: 4px; background: #fff; border: 1px solid #e2ddd0; border-radius: 8px; padding: 12px; font-size: 12px; }
.card span { color: #55524a; font-size: 11px; }
.win-stage { margin-left: auto; display: flex; gap: 10px; font-size: 11px; color: var(--l-muted); }
.win-stage span { width: 44px; display: flex; flex-direction: column; gap: 5px; }
.win-stage b { display: block; height: 1px; background: #3a4046; position: relative; }
.win-stage b::after { content: ""; position: absolute; inset: 0; background: var(--d-warm); transform-origin: left; transform: scaleX(0); animation: 9s linear infinite; }
.win-stage span:nth-child(1) b::after { animation-name: st1; } .win-stage span:nth-child(2) b::after { animation-name: st2; } .win-stage span:nth-child(3) b::after { animation-name: st3; }
@keyframes st1 { 0% { transform: scaleX(0); } 30%, 96% { transform: scaleX(1); } 100% { transform: scaleX(0); } }
@keyframes st2 { 0%, 33% { transform: scaleX(0); } 63%, 96% { transform: scaleX(1); } 100% { transform: scaleX(0); } }
@keyframes st3 { 0%, 66% { transform: scaleX(0); } 94%, 96% { transform: scaleX(1); } 100% { transform: scaleX(0); } }
.win-body { display: flex; flex-wrap: wrap; }
.win-chat { flex: 1 1 240px; box-sizing: border-box; padding: 16px; display: flex; flex-direction: column; gap: 12px; border-right: 1px solid #2a2f34; min-height: 400px; }
.win-empty { margin: auto; text-align: center; font-size: 14px; color: var(--l-muted); }
.win-empty.dark { color: #55524a; }
.win-input { margin-top: auto; border: 1px solid #343a40; border-radius: 10px; padding: 10px 12px; color: var(--l-muted); display: flex; gap: 10px; align-items: flex-end; }
.win-input.lit { border-color: var(--d-warm); color: var(--l-ink); }
.win-input span { flex: 1; }
.win-input b { background: var(--d-warm); color: #111417; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 500; }
.bubble { align-self: flex-end; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; background: #2a2f34; border-radius: 12px; padding: 10px 12px; max-width: 210px; }
.bubble .src { border: 1px solid #5b8cff; color: #a9c2ff; border-radius: 6px; padding: 2px 7px; font-size: 11px; }
.log { display: flex; flex-direction: column; gap: 8px; font-size: 11px; color: var(--l-muted); }
.log i { font-style: normal; color: var(--d-warm); margin-right: 8px; }
.log i.ok { color: #8fd0a4; }
.win-app { flex: 1.5 1 300px; box-sizing: border-box; background: #f6f3ec; color: #1c1b18; padding: 22px; display: flex; flex-direction: column; gap: 12px; min-height: 400px; }
.app-h { font-family: var(--d-serif); font-size: 28px; line-height: 1.1; }
.app-s { font-size: 12px; color: #55524a; }
.row { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #fff; border: 1px solid #e2ddd0; border-radius: 8px; padding: 10px 12px; font-size: 12px; transition: background-color .3s, outline-color .3s; outline: 2px solid transparent; outline-offset: 3px; }
.row b { background: #1c1b18; color: #fff; border-radius: 999px; padding: 4px 10px; font-weight: 400; }
.row.picked { background: #fff3dc; outline-color: #3f6fe0; }
.row em { font-style: normal; color: #8a4b12; }
.row .tag { position: absolute; left: -5px; top: -24px; background: #3f6fe0; color: #fff; border-radius: 4px; padding: 2px 6px; font-size: 10px; }
.live { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2ddd0; border-radius: 999px; padding: 6px 12px; font-size: 11px; color: #55524a; }
.live i { width: 8px; height: 8px; border-radius: 50%; background: #2f8f55; }
.live b { margin-left: auto; color: #1f6b3d; font-weight: 500; }

/* The workspace demo (WorkspaceDemo.tsx): the app's own layout, chat beside the pane. */
.wd { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); background: var(--background); color: var(--foreground); height: clamp(340px, 34vw, 440px); font-size: 13px; text-align: left; }
.wd-chat { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-right: 1px solid #2a2f34; min-width: 0; }
.wd-msgs { flex: 1; display: flex; flex-direction: column; gap: 10px; overflow: hidden; }
.wd-user { align-self: flex-end; max-width: 88%; background: #2a2f34; border-radius: 14px; padding: 9px 12px; line-height: 1.45; }
.wd-tool { display: flex; align-items: center; gap: 8px; color: var(--l-muted); font-size: 12.5px; }
.wd-tool .mono { color: var(--l-ink); font-size: 11.5px; }
.wd-tool b { font-weight: 400; color: #8fd0a4; font-size: 11.5px; }
.wd-tool i { width: 12px; height: 12px; border-radius: 50%; flex: none; }
.wd-tool i.busy { border: 1.5px solid #3a4046; border-top-color: var(--d-warm); animation: wd-spin .8s linear infinite; }
.wd-tool i.done { background: #8fd0a4; box-shadow: inset 0 0 0 3px #16191c; }
@keyframes wd-spin { to { transform: rotate(360deg); } }
.wd-say { line-height: 1.5; }
.wd-commit { font-size: 10.5px; color: #6b747d; }
.wd-input { display: flex; align-items: flex-end; gap: 10px; min-height: 44px; box-sizing: border-box; border: 1px solid #343a40; border-radius: 12px; padding: 10px 10px 10px 12px; }
.wd-input.typing { border-color: color-mix(in oklch, var(--d-warm) 60%, transparent); }
.wd-input > span { flex: 1; line-height: 1.45; }
.wd-input .ph { color: #6b747d; }
.wd-input b { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--l-ink); color: #111417; flex: none; }
.wd-input b svg { width: 13px; height: 13px; }
.caret { display: inline-block; width: 1.5px; height: 1.1em; margin-left: 1px; vertical-align: -0.15em; background: var(--d-warm); animation: wd-blink 1s steps(1) infinite; }
@keyframes wd-blink { 50% { opacity: 0; } }
.wd-pane { display: flex; flex-direction: column; min-width: 0; }
.wd-tabs { display: flex; align-items: center; gap: 4px; padding: 8px 10px; border-bottom: 1px solid #2a2f34; font-size: 12px; color: var(--l-muted); }
.wd-tabs > span { padding: 4px 10px; border-radius: 6px; transition: color .2s, background-color .2s; }
.wd-tabs > span.on { color: var(--l-ink); background: #24282d; }
.wd-pause { margin-left: auto; display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--l-muted); cursor: pointer; }
.wd-pause:hover { color: var(--l-ink); background: #24282d; }
.wd-pause svg { width: 13px; height: 13px; }
.wd-code { flex: 1; overflow: hidden; padding: 10px 0; font-size: 11.5px; line-height: 1.75; white-space: pre; }
.wd-file { padding: 0 14px 8px; color: var(--l-muted); font-size: 11px; }
.wd-code .ln { display: flex; padding-right: 12px; }
.wd-code em { flex: none; width: 34px; padding-right: 12px; text-align: right; font-style: normal; color: #4a525a; }
.c-k { color: #c9a0ff; } .c-f { color: #ffc58f; } .c-t { color: #8fb0ff; } .c-a { color: #9fd4c8; } .c-s { color: #b9d98f; } .c-x { color: var(--l-ink); } .c-p { color: #8a939c; }
.wd-preview { flex: 1; overflow: hidden; background: #f6f3ec; color: #1c1b18; }
.wd-blank { height: 100%; display: grid; place-items: center; font-size: 13px; color: #6b675e; }
.wd-page { padding: 26px 28px; display: flex; flex-direction: column; gap: 10px; }
.wd-page > * { animation: wd-in .5s cubic-bezier(.2, .7, .2, 1) both; }
@keyframes wd-in { from { opacity: 0; transform: translateY(6px); } }
.wd-page h4 { margin: 0; font-family: var(--d-serif); font-weight: 400; font-size: 30px; line-height: 1.1; }
.wd-page p { font-size: 12.5px; color: #55524a; }
.wd-rows { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.wd-rows div { display: flex; justify-content: space-between; background: #fff; border: 1px solid #e2ddd0; border-radius: 8px; padding: 10px 12px; font-size: 12px; }
.wd-rows .mono { color: #6b675e; font-size: 11px; }
.wd-book { align-self: flex-start; margin-top: 6px; background: #1c1b18; color: #fff; border-radius: 999px; padding: 8px 16px; font-size: 12px; }
@media (max-width: 700px) { .wd { grid-template-columns: minmax(0, 1fr); height: auto; } .wd-chat { border-right: 0; border-bottom: 1px solid #2a2f34; min-height: 220px; } .wd-pane { min-height: 320px; } }
@media (prefers-reduced-motion: reduce) { .wd-page > *, .caret, .wd-tool i.busy { animation: none; } }

/* How it works: the demo window on the landscape, then four things it does, on hairlines. */
.d-head > p { max-width: 460px; color: var(--l-muted); font-size: 16px; }
.d-head h2 { max-width: 520px; }
.ws-stage { border: 1px solid var(--l-line); border-radius: 18px; min-height: 620px; }
.ws-stage .win { max-width: 1040px; }
.d-caps { list-style: none; margin: 40px 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px 32px; }
.d-caps li { display: flex; flex-direction: column; gap: 6px; padding-top: 16px; border-top: 1px solid #2a2f34; font-size: 14.5px; }
.d-caps b { font-weight: 500; }
.d-caps span { color: var(--l-muted); }
/* Privacy: titles in a list that lights in step with its picture (bPrivacy), the pointer on one
   holding it; the lit one's sentence shows in the space kept under the list, so nothing moves.
   Without the scene (no WebGL) every sentence shows under its title. */
.d-priv { align-items: center; }
.d-plist { position: relative; list-style: none; margin: 8px 0 0; padding: 0 0 3.4em; display: flex; flex-direction: column; font-size: 15px; }
.d-plist li { padding: 7px 0 7px 16px; border-left: 1px solid #2a2f34; cursor: default; transition: border-color .3s; }
.d-plist b { font-weight: 500; color: var(--l-muted); transition: color .3s; }
.d-plist span { position: absolute; left: 0; bottom: 0; max-width: 440px; color: var(--l-muted); line-height: 1.5; opacity: 0; transition: opacity .35s; }
.d-plist li.on { border-color: var(--d-warm); }
/* A quiet way into /privacy for whoever wants the detail. */
.d-priv-more { display: inline-flex; align-items: center; gap: 6px; margin-top: 18px; font-size: 13.5px; color: var(--l-muted) !important; text-decoration: underline; text-decoration-color: color-mix(in oklch, currentColor 30%, transparent); text-underline-offset: 4px; transition: color .2s, text-decoration-color .2s; }
.d-priv-more:hover, .d-priv-more:focus-visible { color: var(--l-ink) !important; text-decoration-color: currentColor; }
.d-plist li.on b { color: var(--l-ink); }
.d-plist li.on span { opacity: 1; }
.landing:not([data-points="on"]) .d-plist { padding-bottom: 0; gap: 8px; }
.landing:not([data-points="on"]) .d-plist span { position: static; display: block; opacity: 1; margin-top: 2px; }
.d-scene.priv { min-height: 460px; }
.wd { height: clamp(420px, 38vw, 520px); }
.wd-seg { align-self: flex-start; display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: #0f1215; border: 1px solid #2a2f34; }
.wd-seg button { border: 0; background: none; color: var(--l-muted); font: inherit; font-size: 12px; padding: 4px 12px; border-radius: 6px; cursor: pointer; min-height: 26px; }
.wd-seg button[aria-pressed="true"] { background: #24282d; color: var(--l-ink); }
.wd-term { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 7px; font-size: 11.5px; line-height: 1.55; background: #0f1215; border-radius: 8px; padding: 12px; }
.wd-term .dim { color: #6b747d; white-space: pre; }
.wd-term b { color: var(--d-warm); font-weight: 400; }
.wd-term i { font-style: normal; margin-right: 6px; }
.wd-term i.run { color: var(--d-warm); animation: wd-blink 1s steps(1) infinite; }
.wd-term i.ok { color: #8fd0a4; }
.wd-term .add { color: #8fd0a4; }
.wd-term .say { color: var(--l-ink); font-family: "Geist Variable", ui-sans-serif, system-ui, sans-serif; font-size: 13px; }
@media (max-width: 900px) { .d-caps { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ws-stage { min-height: 0; } }
@media (max-width: 560px) { .d-caps { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .wd-term i.run { animation: none; } }

/* The demo's fx view, after fx's own terminal (fx.sh): a plain grid in Geist Mono. */
.wd-fx { flex: 1; margin: 0; overflow: hidden; white-space: pre-wrap; word-break: break-word; font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 11.5px; line-height: 1.6;
  color: #8a8a8a; background: #0f1215; border-radius: 8px; padding: 12px 14px; font-kerning: none; font-variant-ligatures: none; }
.wd-fx .hi { color: #eee; }
.wd-fx .bar { color: #eee; font-weight: 700; }
.wd-fx .auto { color: #d0d0d0; }
.wd-fx .add { color: #8fd0a4; }
.wd-fx .cur { display: inline-block; width: 0.6em; height: 1.15em; vertical-align: -0.2em; background: #eee; animation: wd-blink 1s steps(1) infinite; }
/* The site the demo builds: a studio's nav, a hero with pots, and the week's classes. */
.ws-site { display: flex; flex-direction: column; gap: 14px; padding: 16px 20px; color: #1f1b16; }
.ws-site > * { animation: wd-in .5s cubic-bezier(.2, .7, .2, 1) both; }
.ws-nav { display: flex; align-items: center; gap: 16px; font-size: 11.5px; color: #5b554c; }
.ws-nav b { font-family: var(--d-serif); font-weight: 400; font-size: 16px; color: #1f1b16; margin-right: auto; }
.ws-nav i { font-style: normal; background: #b5532f; color: #fff; border-radius: 999px; padding: 4px 12px; }
.ws-hero { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 16px; align-items: center; }
.ws-hero .ws-h { margin: 0; font-family: var(--d-serif); font-weight: 400; font-size: clamp(20px, 2vw, 28px); line-height: 1.08; letter-spacing: -0.01em; text-wrap: balance; }
.ws-hero p { margin: 8px 0 12px; font-size: 11.5px; line-height: 1.5; color: #5b554c; }
.ws-cta { display: inline-block; background: #1f1b16; color: #fff; border-radius: 999px; padding: 6px 14px; font-size: 11.5px; }
.ws-hero svg { width: 100%; height: auto; display: block; border-radius: 10px; }
.ws-week { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ws-class { display: flex; flex-direction: column; gap: 6px; background: #fff; border: 1px solid #e6dccb; border-radius: 10px; padding: 10px 12px; font-size: 11.5px; }
.ws-class .mono { font-size: 10.5px; color: #8a6a4a; }
.ws-class b { font-weight: 500; line-height: 1.3; }
.ws-left { height: 4px; border-radius: 2px; background: #efe6d8; overflow: hidden; }
.ws-left i { display: block; height: 100%; background: #5f6b45; border-radius: 2px; }
.ws-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; color: #5b554c; font-size: 10.5px; }
.ws-meta em { font-style: normal; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: #e9d7c0; color: #6e3a20; font-size: 9px; }
/* While the agent builds, the preview is the points picture (scenes.js, bForm), the app's outline gathering; the page fades in over it. */
.wd-build { position: absolute; inset: 0; background: #0d0f12; }
.wd-build:not([data-on]) { visibility: hidden; }
.wd-build canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.wd-build span { position: absolute; left: 0; right: 0; bottom: 12px; text-align: center; font-size: 12px; color: #7d858e; }
.wd-preview { position: absolute; inset: 0; overflow: hidden; opacity: 0; transition: opacity .7s ease; }
.wd-preview[data-on] { opacity: 1; }
/* Each new app: the conversation swaps in softly. */
.wd-swap { animation: wd-swap .6s cubic-bezier(.2, .7, .2, 1) both; }
@keyframes wd-swap { from { opacity: 0; filter: blur(4px); transform: translateY(6px); } }
.wd-runs { display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: #17191d; margin-right: 4px; }
.wd-runs button { display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; color: var(--l-muted); font: inherit; font-size: 11.5px; padding: 4px 8px; border-radius: 6px; cursor: pointer; }
.wd-runs button:hover { color: var(--l-ink); }
.wd-runs button[aria-pressed="true"] { background: #2a2f35; color: var(--l-ink); }
.ws-banner { position: relative; border-radius: 10px; overflow: hidden; }
.ws-banner svg { display: block; width: 100%; height: clamp(96px, 12vw, 150px); }
.ws-banner > div { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; padding: 0 12px; }
.ws-banner .ws-h { margin: 0; font-family: var(--d-serif); font-weight: 400; font-size: clamp(18px, 1.9vw, 26px); line-height: 1.1; }
.ws-banner p { margin: 4px 0 0; font-size: 11.5px; color: #5b554c; }
.ws-bake { align-items: center; text-align: center; }
.ws-bake .ws-meta { width: 100%; }
.ws-loaf { width: 30px; height: 30px; border-radius: 50%; }
.ws-expo { position: absolute; inset: 0; padding: 0; display: flex; align-items: center; justify-content: center; }
.ws-phone { position: relative; height: 86%; min-height: 0; overflow: hidden; aspect-ratio: 1 / 2; box-sizing: border-box; border: 6px solid #1d1b19; border-radius: 26px; background: #fbf8f2; padding: 22px 12px 12px; display: flex; flex-direction: column; gap: 7px; }
.ws-notch { position: absolute; top: 6px; left: 50%; width: 36px; height: 5px; margin-left: -18px; border-radius: 3px; background: #1d1b19; }
.ws-phone .ws-h { margin: 0; font-family: var(--d-serif); font-size: 18px; }
.ws-ring { position: relative; width: 52%; aspect-ratio: 1; align-self: center; }
.ws-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.ws-ring circle { fill: none; stroke: #eadfcd; stroke-width: 9; }
.ws-ring circle + circle { stroke: #b5532f; stroke-linecap: round; }
.ws-ring span { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; font-size: 9px; color: #5b554c; }
.ws-ring b { font-family: var(--d-serif); font-weight: 400; font-size: 22px; color: #1f1b16; line-height: 1; }
.ws-habit { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid #e6dccb; border-radius: 8px; background: #fff; font-size: 10.5px; }
.ws-habit i { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid #c9bba5; box-sizing: border-box; }
.ws-habit.done i { background: #5f6b45; border-color: #5f6b45; }
@media (max-width: 700px) { .ws-hero { grid-template-columns: minmax(0, 1fr); } .ws-hero svg { display: none; } .ws-week { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .wd-runs { display: none; } }
@media (prefers-reduced-motion: reduce) { .wd-fx .cur, .ws-site > *, .wd-swap { animation: none; } .wd-preview { transition: none; } }

/* Close and footer */
.d-close { position: relative; overflow: hidden; min-height: 620px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 24px; padding: 72px var(--gut) 220px; box-sizing: border-box;
  background: linear-gradient(180deg, #0a0b0c 0%, #141c26 45%, #33445a 80%, #6f6a70 100%); }
.d-close > :not(svg):not(canvas) { position: relative; }
.d-close h2 [data-close-word] { white-space: nowrap; }
/* The scene draws the heading in points over its own words (scenes.js bClose): they go clear, still there to read and select. */
.landing[data-points="on"] .d-close h2 { color: transparent; }
.d-close h2 { font-size: clamp(48px, 7vw, 104px); line-height: 1; letter-spacing: -0.03em; color: #fff; }
.d-close > p { font-size: 17px; line-height: 1.55; color: color-mix(in oklch, #fff 78%, transparent); max-width: 440px; text-wrap: balance; }
.d-foot { padding: 64px max(var(--gut), (100% - var(--wrap)) / 2) calc(24px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--l-line); font-size: 13.5px; color: var(--l-muted); }
.d-foot a { color: inherit; text-decoration: none; transition: color .2s; }
.d-foot a:hover, .d-foot a:focus-visible { color: var(--l-ink); }
.d-foot-top { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 2fr) repeat(2, minmax(0, 1fr)); gap: 40px 32px; padding-bottom: 56px; }
.d-foot-brand .d-logo { color: var(--l-ink); }
/* The nav's mark gives way to its points; the footer's stays drawn. */
.landing[data-points="on"] .d-foot .d-mark .d-mark-svg { opacity: 1; }
.d-foot-brand p { margin: 16px 0 0; max-width: 280px; font-family: var(--d-serif); font-weight: 300; font-size: 22px; line-height: 1.25; letter-spacing: -0.01em; color: var(--l-ink); text-wrap: balance; }
.d-foot-cta { margin-top: 24px; height: 40px; padding: 0 18px; font-size: 13.5px; }
.d-foot-col h2 { margin: 0 0 16px; font: 500 11.5px "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .08em; text-transform: uppercase; color: color-mix(in oklch, var(--l-muted) 70%, transparent); }
.d-foot-col ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
/* Build: the nine platform pages as a 3 × 3 grid, each with its mark, on the same 30px rows as the
   other columns. The mark takes its brand's colour on hover, lightened so the dark ones (Next.js,
   Expo) still show on this ground; without relative colours it turns ink. */
.d-foot-build ul { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 8px; margin: -5px -8px 0; }
.d-foot-build a { display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 8px; border-radius: 8px; white-space: nowrap; transition: color .2s, background-color .2s; }
.d-foot-build a:hover, .d-foot-build a:focus-visible { background: color-mix(in oklch, var(--l-ink) 6%, transparent); }
.d-foot-build svg { flex: none; width: 15px; height: 15px; opacity: .55; transition: opacity .2s, color .2s; }
.d-foot-build a:hover svg, .d-foot-build a:focus-visible svg { opacity: 1; color: var(--l-ink); color: oklch(from var(--brand) max(l, 0.78) c h); }
.d-ext { display: inline-block; margin-left: 4px; font-size: .85em; opacity: .5; transition: opacity .2s, transform .2s; }
.d-foot a:hover .d-ext, .d-foot a:focus-visible .d-ext { opacity: 1; transform: translate(1px, -1px); }
.d-foot-bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px 32px; padding-top: 20px; border-top: 1px solid var(--l-line); font-size: 13px; }
.d-foot-bar p { margin: 0; }
.d-foot-bar a { text-decoration: underline; text-decoration-color: color-mix(in oklch, currentColor 35%, transparent); text-underline-offset: 3px; }
.d-foot-bar .d-made a { text-decoration: none; }
.d-made { display: flex; align-items: center; gap: 12px; }
.d-made-who { color: var(--l-ink); }
.d-flag { display: block; flex: none; }
@media (max-width: 960px) {
  .d-foot { padding-top: 48px; }
  .d-foot-top { grid-template-columns: minmax(0, 1.4fr) repeat(2, minmax(0, 1fr)); }
  .d-foot-brand { grid-column: 1 / -1; }
}
@media (max-width: 560px) {
  .d-foot-top { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 36px 24px; }
  .d-foot-build { grid-column: 1 / -1; }
  .d-foot-bar { flex-direction: column; align-items: flex-start; }
}
@media (max-width: 380px) { .d-foot-build ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .d-ext, .d-foot-build a, .d-foot-build svg { transition: none; } }

@media (max-width: 900px) {
  .d-nav { grid-template-columns: 1fr auto; }
  .d-links { display: none; }
  .d-split { grid-template-columns: minmax(0, 1fr); }
  .d-scene, .d-scene.tall { min-height: 420px; }
  .d-facts li { width: auto; flex: 1 1 160px; padding: 12px 0 0; border-left: 0; border-top: 1px solid #2a2f34; }
  .ws-side { max-width: none; }
}
@media (max-width: 560px) {
  .d-band, .d-s { padding-block: 64px; }
  .d-gh { display: none; }
  .d-btns .d-btn { flex: 1 1 100%; justify-content: center; }
  .d-list li { flex-direction: column; gap: 2px; }
  .d-list span { text-align: left; }
  .d-scene.wall { aspect-ratio: 4 / 3; }
  .ws-stage { padding: 24px 12px; }
  .win-stage { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .d-btn, .d-btn svg, .d-sky, .row, .ws-steps button { transition: none; }
  .d-btn .arr svg { transition: none; }
  .d-btn.fun:hover::before { animation: none; }
  .win-stage b::after { animation: none; }
  .win-body, .ws-steps button i { animation: none; transition: none; }
  .win-stage span:first-child b::after { transform: scaleX(1); }
  .l-targets li.on::after { animation: none; }
}
`;
