// The landing page's styles (Landing.tsx), kept to its own root (.landing) so the app's are
// untouched. Dark by default; [data-tone="light"] swaps the tokens. Each section is a screen:
// the hero alone first, then words beside a scene, then the rail and the close.
export const CSS = `
.landing {
  --l-bg: #07090d; --l-lift: #0e1524; --l-panel: #0d1118; --l-ink: #eef1f6; --l-muted: #8b94a5; --l-line: #1d222c;
  --l-accent: oklch(0.72 0.15 252); --l-btn-ink: #07090d;
  --t-muted: var(--l-muted); --t-accent: var(--l-accent);
  --gut: max(20px, env(safe-area-inset-left, 0px), 5vw);
  color-scheme: dark;
  min-height: 100vh; background: var(--l-bg); color: var(--l-ink);
  font-family: "Geist Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased; transition: background-color .4s, color .4s;
}
.landing[data-tone="light"] {
  --l-bg: #f8f9fb; --l-lift: #e9effb; --l-panel: #ffffff; --l-ink: #0f1218; --l-muted: #5d6573; --l-line: #e3e6eb;
  --l-accent: oklch(0.55 0.19 256); --l-btn-ink: #ffffff;
  color-scheme: light;
}
.landing a { color: inherit; text-decoration: none; }
.landing :focus-visible { outline: 2px solid var(--l-accent); outline-offset: 3px; border-radius: 6px; }
.landing .skip { position: absolute; left: var(--gut); top: -48px; z-index: 30; background: var(--l-ink); color: var(--l-bg); padding: 8px 12px; border-radius: 8px; }
.landing .skip:focus { top: calc(env(safe-area-inset-top, 0px) + 10px); }

/* Nav */
.l-nav { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 20; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 24px; height: 64px; padding: 0 var(--gut);
  background: color-mix(in oklch, var(--l-bg) 78%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid color-mix(in oklch, var(--l-line) 70%, transparent); }
.l-logo { display: flex; align-items: center; gap: 9px; font-weight: 600; font-size: 16px; letter-spacing: -0.02em; justify-self: start; }
.l-logo b { color: var(--l-accent); font-weight: 700; }
.l-actions { display: flex; align-items: center; gap: 10px; justify-self: end; }
.l-mark { width: 18px; height: 18px; }
.l-nav nav { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: 999px; font-size: 13.5px; font-weight: 450; color: var(--l-muted);
  border: 1px solid color-mix(in oklch, var(--l-line) 85%, transparent); background: color-mix(in oklch, var(--l-panel) 55%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--l-ink) 5%, transparent); }
.l-nav nav a { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 13px; border-radius: 999px; white-space: nowrap; transition: color .15s, background-color .2s; }
.l-nav nav a:hover { color: var(--l-ink); background: color-mix(in oklch, var(--l-ink) 6%, transparent); }
.l-nav nav a:active { background: color-mix(in oklch, var(--l-ink) 10%, transparent); }
.l-nav nav a[aria-current="true"] { color: var(--l-ink); background: color-mix(in oklch, var(--l-ink) 9%, transparent); }
.l-nav nav .sep { width: 1px; height: 16px; margin: 0 5px; background: var(--l-line); }
.l-nav nav .ext svg { width: 14px; height: 14px; fill: currentColor; opacity: .75; }
.l-tone { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--l-line); background: none; color: var(--l-ink); cursor: pointer; transition: border-color .15s, transform .1s; }
.l-tone:hover { border-color: var(--l-muted); }
.l-tone:active { transform: scale(.94); }
.l-tone svg { width: 16px; height: 16px; }

/* Buttons */
.l-btns { display: flex; flex-wrap: wrap; gap: 10px; }
.l-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; font-size: 14.5px; font-weight: 600; border-radius: 999px; padding: 0 20px; border: 1px solid var(--l-line); color: var(--l-ink);
  transition: transform .15s ease, border-color .15s, background-color .15s; }
.l-btn:hover { transform: translateY(-1px); border-color: var(--l-muted); }
.l-btn:active { transform: translateY(0) scale(.98); }
.l-btn.primary { background: var(--l-ink); color: var(--l-btn-ink); border-color: var(--l-ink); }
.l-btn.small { min-height: 38px; padding: 0 16px; font-size: 13.5px; }
/* Where it can go: the deploy targets */
.l-deploy-side { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.l-scene-box.short { min-height: 340px; }
.l-scene-box.mid { min-height: 440px; }
.l-targets { list-style: none; margin: 0; padding: 4px; display: inline-flex; flex-wrap: wrap; align-self: flex-start; gap: 2px; border-radius: 22px;
  border: 1px solid color-mix(in oklch, var(--l-line) 85%, transparent); background: color-mix(in oklch, var(--l-ink) 3%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--l-ink) 5%, transparent); }
.l-targets li { position: relative; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border-radius: 999px; color: var(--l-muted); font-size: 13.5px; font-weight: 500; transition: color .3s, background-color .3s; }
.l-targets li:hover { color: var(--l-ink); }
.l-targets li.on { color: var(--l-ink); background: color-mix(in oklch, var(--l-ink) 8%, transparent); }
/* The one deploying: its mark in its own colour, and a line filling until the next one. */
.l-targets li.on svg { color: var(--brand, currentColor); }
.l-targets li.on::after { content: ""; position: absolute; left: 14px; right: 14px; bottom: 4px; height: 2px; border-radius: 2px; background: var(--l-accent); transform-origin: left; animation: l-tick 2.2s linear both; }
@keyframes l-tick { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@media (prefers-reduced-motion: reduce) { .l-targets li.on::after { animation: none; } }
.l-targets svg { width: 16px; height: 16px; flex: none; transition: color .3s; }
.l-s.deploy { min-height: min(640px, 90svh); }

/* Sections */
.l-s { position: relative; overflow: hidden; border-top: 1px solid var(--l-line); min-height: min(820px, 100svh); padding: 72px var(--gut); }
.l-s.lift { background: radial-gradient(80% 90% at 72% 50%, var(--l-lift) 0%, var(--l-bg) 62%); }
.l-s.hero { border-top: 0; min-height: calc(100svh - 64px); display: flex; align-items: center; padding-top: 40px; padding-bottom: 72px; }
.l-s.split { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.25fr); gap: 48px; align-items: center; }
.l-s.split.flip { grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.8fr); }
.l-scene { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.l-scene-box { position: relative; min-height: 540px; align-self: stretch; }
.l-copy { position: relative; z-index: 1; display: grid; gap: 22px; max-width: 560px; }
.l-copy.narrow { max-width: 440px; }
.l-h1 { margin: 0; max-width: 15ch; font-size: clamp(38px, 5.2vw, 72px); line-height: 1.0; letter-spacing: -0.045em; font-weight: 650; text-wrap: balance; }
.l-eyebrow { justify-self: start; display: inline-flex; align-items: center; gap: 7px; margin: 0; padding: 3px 10px 3px 9px; border: 1px solid color-mix(in oklch, var(--l-line) 80%, transparent); border-radius: 999px; font-size: 12px; font-weight: 500; letter-spacing: 0.01em; line-height: 18px; color: var(--l-muted); background: color-mix(in oklch, var(--l-muted) 6%, transparent); }
.l-eyebrow span { width: 5px; height: 5px; border-radius: 50%; background: var(--l-accent); }
.l-note { margin: 0; font-size: 13px; color: var(--l-muted); }
.l-btn svg { width: 15px; height: 15px; margin-left: 8px; margin-right: -4px; transition: transform .15s; }
.l-btn:hover svg { transform: translateX(2px); }
.l-h2 { margin: 0; font-size: clamp(32px, 4.2vw, 56px); line-height: 1.0; letter-spacing: -0.045em; font-weight: 700; text-wrap: balance; }
.l-h3 { margin: 0; font-size: clamp(22px, 2.4vw, 30px); letter-spacing: -0.035em; font-weight: 700; }
.l-sub { margin: 0; color: var(--l-muted); font-size: 17px; line-height: 1.55; max-width: 46ch; }
.l-meta { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 20px; font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 12px; color: var(--l-muted); }
.l-meta li::before { content: "·"; color: var(--l-accent); margin-right: 6px; }
/* The hero's scroll nudge: a mouse outline, its wheel dot rolling down and fading; it fades as
   the page leaves the top. */
.l-scroll { position: absolute; left: 50%; bottom: 28px; translate: -50% 0; display: block; width: 17px; height: 27px; box-sizing: border-box; border-radius: 9px;
  border: 1px solid color-mix(in oklch, var(--l-ink) 28%, transparent); transition: border-color .2s, transform .15s, opacity .3s; }
.l-scroll::before { content: ""; position: absolute; inset: -12px; } /* a fingertip's worth to tap */
.l-scroll:hover { border-color: color-mix(in oklch, var(--l-ink) 60%, transparent); }
.l-scroll:active { transform: scale(.94); }
.l-scroll i { position: absolute; left: 50%; top: 6px; width: 3px; height: 3px; margin-left: -1.5px; border-radius: 50%; background: color-mix(in oklch, var(--l-ink) 55%, transparent); animation: l-wheel 2.4s cubic-bezier(.5,0,.3,1) infinite; }
@keyframes l-wheel { 0% { transform: translateY(0); opacity: 0; } 20% { opacity: 1; } 70%, 100% { transform: translateY(8px); opacity: 0; } }
@supports (animation-timeline: scroll()) { .l-scroll { animation: l-scroll-out linear both; animation-timeline: scroll(); animation-range: 0 30vh; } }
@keyframes l-scroll-out { to { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .l-scroll i { animation: none; } }
@media (max-height: 640px) { .l-scroll { display: none; } }
/* The boot scene's stages as a progress strip: a word over a hairline each; the current one fills
   over its stage's length, the ones before it stay full. */
.l-stage { position: absolute; right: var(--gut); bottom: 26px; display: grid; grid-template-columns: repeat(3, 64px); gap: 6px; font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 11px; letter-spacing: 0.04em; color: color-mix(in oklch, var(--l-muted) 70%, transparent); }
.l-stage span { position: relative; padding-bottom: 10px; transition: color .4s; }
.l-stage span::before, .l-stage span::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; border-radius: 2px; }
.l-stage span::before { background: color-mix(in oklch, var(--l-ink) 12%, transparent); }
.l-stage span::after { background: var(--l-accent); transform: scaleX(0); transform-origin: left; }
.l-stage span.on { color: var(--l-ink); }
.l-stage span:has(~ span.on) { color: var(--l-muted); }
.l-stage span:has(~ span.on)::after { transform: scaleX(1); background: color-mix(in oklch, var(--l-ink) 45%, transparent); }
.l-stage span.on::after { animation: l-fill var(--d, 3s) linear both; }
.l-stage span:nth-child(1) { --d: 3.8s; } .l-stage span:nth-child(2) { --d: 2.2s; } .l-stage span:nth-child(3) { --d: 5s; }
@keyframes l-fill { to { transform: scaleX(1); } }
@media (prefers-reduced-motion: reduce) { .l-stage span.on::after { animation: none; transform: scaleX(1); } }
.l-facts { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.l-facts li { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 12px; font-size: 15px; border-top: 1px solid var(--l-line); padding-top: 11px; }
.l-facts b { font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 12.5px; font-weight: 500; color: var(--l-accent); padding-top: 2px; }
.l-facts span { color: var(--l-muted); }
.landing .lab { position: absolute; font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 11.5px; letter-spacing: 0.02em; white-space: nowrap; pointer-events: none; color: var(--l-muted); transform: translateY(-50%); transition: opacity .3s; }
.landing .lab.lit { color: var(--l-accent); }

/* Powered by */
.l-rail { border-top: 1px solid var(--l-line); padding: 56px var(--gut); display: grid; gap: 24px; }
.l-rail ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; background: var(--l-line); border: 1px solid var(--l-line); border-radius: 14px; overflow: hidden; }
.l-rail li { background: var(--l-panel); }
.l-rail a { display: flex; align-items: center; gap: 10px; min-height: 64px; padding: 0 18px; font-size: 14.5px; font-weight: 600; letter-spacing: -0.01em; transition: transform .15s ease, background-color .15s; }
.l-rail a:hover { transform: translateY(-2px); background: color-mix(in oklch, var(--l-panel) 85%, var(--l-ink)); }
.l-rail svg { height: 20px; width: auto; flex: none; }

/* Close and footer */
.l-close { position: relative; overflow: hidden; border-top: 1px solid var(--l-line); min-height: min(720px, 90svh); padding: 96px var(--gut); display: grid; gap: 26px; align-content: center; }
.l-close > :not(canvas) { position: relative; z-index: 1; }
.l-giant { margin: 0; font-size: clamp(60px, 11vw, 168px); line-height: 0.86; letter-spacing: -0.06em; font-weight: 700; }
.l-giant em { font-style: normal; color: var(--l-accent); }
.l-giant [data-close-word] { white-space: nowrap; }
/* The scene draws the heading in points over its own words (scenes.js bClose): they go clear, still there to read and select. */
.landing[data-points="on"] .l-giant, .landing[data-points="on"] .l-giant em { color: transparent; }
.l-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 14px; border-top: 1px solid var(--l-line); padding: 22px var(--gut) calc(22px + env(safe-area-inset-bottom, 0px)); font-size: 13px; color: var(--l-muted); }
.l-foot nav { display: flex; gap: 20px; }
.l-foot a:hover { color: var(--l-ink); }
.l-foot .l-credit { color: var(--l-ink); text-decoration: underline; text-decoration-color: var(--l-line); text-underline-offset: 3px; transition: text-decoration-color .15s; }
.l-foot .l-credit:hover { text-decoration-color: var(--l-ink); }

@media (max-width: 1100px) { .l-rail ul { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (max-width: 900px) {
  .l-nav { grid-template-columns: 1fr auto; }
  .l-nav nav { display: none; }
  .l-s.split, .l-s.split.flip { grid-template-columns: minmax(0, 1fr); gap: 28px; align-items: start; }
  .l-s.split.flip .l-scene-box { order: 2; }
  .l-scene-box { min-height: 420px; }
  .l-s.hero { align-items: flex-start; min-height: max(680px, calc(100svh - 64px)); }
  .l-stage { left: var(--gut); right: auto; }
  /* The stages take the bottom left here: the nudge goes to the right, clear of them. */
  .l-scroll { left: auto; right: var(--gut); translate: 0 0; bottom: 30px; }
}
@media (max-width: 560px) {
  .l-rail ul { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .l-btns .l-btn { flex: 1 1 100%; }
  .l-facts li { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .l-logo span { font-size: 15px; }
}
@media (prefers-reduced-motion: reduce) { .landing, .l-btn, .l-rail a, .l-tone { transition: none; } }
`;
