// The welcome's own styles (WelcomeDialog.tsx, InviteWelcome.tsx): kept out of the main
// stylesheet so a returning visitor's carries none of it.
export const WELCOME_CSS = `
.wl-root { animation: wl-enter .42s cubic-bezier(.2,.7,.2,1) both; }
.wl-root[data-leaving] { animation: wl-leave .46s cubic-bezier(.4,0,.2,1) both; pointer-events: none; }
@keyframes wl-enter { from { opacity: 0; } to { opacity: 1; } }
@keyframes wl-leave { from { opacity: 1; transform: none; } to { opacity: 0; transform: scale(1.012); } }
.wl-ground {
  background:
    radial-gradient(60rem 36rem at 50% -10%, color-mix(in oklch, var(--agent) 7%, transparent), transparent 70%),
    radial-gradient(40rem 30rem at 50% 115%, color-mix(in oklch, var(--foreground) 4%, transparent), transparent 70%);
}
.wl-art { box-shadow: 0 1px 0 color-mix(in oklch, var(--foreground) 4%, transparent), 0 24px 48px -28px color-mix(in oklch, var(--foreground) 22%, transparent); }
/* "What are you building?" shows the chosen stack's mark: the scene fades out under it. */
.wl-art > canvas { transition: opacity 300ms ease-out; }
.wl-art[data-blank] > canvas { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .wl-art > canvas { transition: none; } }
/* Step 4's sign-in tiles: the same glass as step 3's. */
.wl-conn {
  background: color-mix(in oklch, var(--background) 62%, var(--surface));
  border-color: color-mix(in oklch, var(--foreground) 11%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 6%, transparent), 0 6px 14px -10px rgb(0 0 0 / .28);
}
.wl-conn:hover:not(:disabled) { border-color: color-mix(in oklch, var(--brand, var(--foreground)) 30%, transparent); }
/* A sign-in's mark: monochrome, taking its own colour when pointed at (or in use). */
.wl-logo { fill: color-mix(in oklch, var(--foreground) 62%, transparent); transition: fill .35s ease, transform .35s cubic-bezier(.3,1.4,.5,1); }
.wl-conn:hover:not(:disabled) .wl-logo, .wl-conn:focus-visible .wl-logo, .wl-conn[data-on] .wl-logo { fill: var(--brand, var(--foreground)); transform: scale(1.06); }
@media (prefers-reduced-motion: reduce) { .wl-logo { transition: fill .35s ease; } .wl-conn:hover .wl-logo { transform: none; } }
.wl-tick { display: grid; transition: opacity .15s, transform .25s cubic-bezier(.3,1.6,.5,1); }
.wl-tick[data-state="unchecked"] { transform: scale(.4); }
.wl-conn[data-on] {
  border-color: color-mix(in oklch, var(--agent) 50%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 8%, transparent), 0 0 0 2px color-mix(in oklch, var(--agent) 9%, transparent);
}
/* Step 3's provider tiles: glass, a monochrome mark, placed in 3D by the scene. */
.wl-tiles { position: absolute; inset: 0; }
.wl-tile {
  position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 7px; white-space: nowrap;
  padding: 8px 11px 8px 9px; border-radius: 11px; will-change: transform, opacity; cursor: default;
  font: 500 11px/1 var(--font-sans); letter-spacing: -0.005em; color: var(--muted-foreground);
  background: color-mix(in oklch, var(--background) 58%, transparent);
  -webkit-backdrop-filter: blur(10px) saturate(1.3); backdrop-filter: blur(10px) saturate(1.3);
  border: 1px solid color-mix(in oklch, var(--foreground) 11%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 7%, transparent), 0 10px 24px -14px rgb(0 0 0 / .45);
  transition: color .4s, border-color .4s, background .4s, box-shadow .4s;
}
.wl-tile svg { width: 15px; height: 15px; fill: currentColor; opacity: .5; transition: opacity .4s; flex: none; }
.wl-tile svg[fill="none"] { fill: none; }
.wl-tile[data-on="1"] {
  color: var(--foreground); background: color-mix(in oklch, var(--background) 78%, transparent);
  border-color: color-mix(in oklch, var(--agent) 55%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 9%, transparent), 0 0 0 3px color-mix(in oklch, var(--agent) 14%, transparent), 0 14px 32px -12px color-mix(in oklch, var(--agent) 50%, transparent);
}
.wl-tile[data-on="1"] svg { opacity: 1; }
.wl-tiles[data-narrow="1"] .wl-tile { padding: 7px 9px 7px 8px; font-size: 10.5px; gap: 6px; }
.wl-step { animation: wl-step .36s cubic-bezier(.2,.7,.2,1) both; }
.wl-from-right { --wl-x: 14px; }
.wl-from-left { --wl-x: -14px; }
@keyframes wl-step { from { opacity: 0; transform: translateX(var(--wl-x)); } to { opacity: 1; transform: none; } }

.wl-in { animation: wl-in 6s cubic-bezier(.2,.7,.2,1) var(--d, 0s) infinite both; }
@keyframes wl-in {
  0% { opacity: 0; transform: translateY(3px); }
  7%, 78% { opacity: 1; transform: none; }
  88%, 100% { opacity: 0; transform: none; }
}
.wl-caret { animation: wl-blink 1s steps(1) infinite; }
@keyframes wl-blink { 50% { opacity: 0; } }

.wl-draw { stroke-dasharray: 1; animation: wl-draw 4.8s cubic-bezier(.6,0,.2,1) infinite both; }
@keyframes wl-draw { 0% { stroke-dashoffset: 1; } 35%, 85% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
.wl-dot { transform-box: fill-box; transform-origin: center; animation: wl-dot 4.8s cubic-bezier(.3,.7,.2,1) infinite both; }
@keyframes wl-dot { 0%, 34% { opacity: 0; transform: scale(.3); } 46%, 85% { opacity: 1; transform: none; } 100% { opacity: 0; transform: none; } }
.wl-fill { animation: wl-fill 4.8s cubic-bezier(.4,0,.2,1) infinite both; transform-origin: left; }
@keyframes wl-fill { 0% { transform: scaleX(0); } 60%, 85% { transform: scaleX(1); opacity: 1; } 100% { transform: scaleX(1); opacity: 0; } }

.wl-packet { animation: wl-packet 2.4s cubic-bezier(.5,0,.5,1) infinite both; }
@keyframes wl-packet { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: calc(100% - 6px); opacity: 0; } }
.wl-pick { animation: wl-pick 4.8s ease var(--d, 0s) infinite both; }
@keyframes wl-pick {
  0%, 25%, 100% { border-color: var(--border); color: var(--muted-foreground); }
  5%, 20% { border-color: var(--agent); color: var(--foreground); }
}

@media (prefers-reduced-motion: reduce) {
  .wl-root, .wl-root[data-leaving], .wl-step { animation: none; }
  .wl-root[data-leaving] { opacity: 0; }
  .wl-tile, .wl-tile svg, .wl-tick { transition: none; }
  .wl-in, .wl-caret, .wl-draw, .wl-dot, .wl-fill, .wl-packet, .wl-pick { animation: none; }
  .wl-packet { left: 50%; }
}
`;
