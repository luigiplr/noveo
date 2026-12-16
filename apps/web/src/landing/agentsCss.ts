// noveo.dev/agents' own styles (AgentsPage.tsx), on top of the landing's and the platform pages'
// (landingCss.ts, platformCss.ts): the hero's picture of an agent reaching the tab through the
// Relay, the setup steps, the snippets and the tool groups. Pulses run along the wires; with
// reduced motion they rest and the picture reads the same.
export const AGENTS_CSS = `
/* The hero's picture: the path in 3D points, over the same path in HTML, which holds its size and
   shows wherever the points don't (no WebGL), until they're on. */
.a-vis { position: relative; max-width: 520px; width: 100%; margin-left: auto; }
.a-vis .l-scene { pointer-events: none; }
.a-flow { position: relative; display: flex; flex-direction: column; align-items: stretch; max-width: 460px; width: 100%; margin-left: auto; text-align: left; transition: opacity .8s ease; }
.landing[data-points="on"] .a-vis .a-flow { opacity: 0; visibility: hidden; transition: opacity .8s ease, visibility 0s .8s; }
.a-labs { position: absolute; inset: 0; pointer-events: none; }
.a-labs .lab { font-size: 12px; color: #c4ccd4; text-shadow: 0 1px 8px rgba(8, 12, 18, .9); }
.a-labs .lab.lit { color: var(--l-accent); }
/* Who's asking sits centred over its mark, the tab's address centred under it. */
.a-labs .lab:first-child, .a-labs .lab:last-child { translate: -50% 0; }
.a-labs .lab:first-child { color: #fff; }
.a-node { position: relative; border: 1px solid #2a3440; border-radius: 16px; background: color-mix(in oklch, #0b0f14 82%, transparent); backdrop-filter: blur(6px); }
.a-lab { display: block; font: 500 11px "Geist Mono Variable", ui-monospace, monospace; letter-spacing: .06em; text-transform: uppercase; color: #8d98a3; }
.a-agents { padding: 14px 16px 16px; }
.a-chips { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.a-chips li { display: flex; align-items: center; gap: 9px; height: 38px; padding: 0 12px; border: 1px solid #26303a; border-radius: 10px; font-size: 14px; color: #e8ecef; background: #0e1318; }
.a-chips svg { width: 16px; height: 16px; flex: none; }
.a-chips li:nth-child(3) svg, .a-snip:nth-child(2) span svg { color: #d97757; }
.a-relay { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-color: color-mix(in oklch, var(--l-accent) 45%, #2a3440); }
.a-relay .a-ico { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: #121a24; border: 1px solid #2a3440; }
.a-relay .a-ico svg { width: 18px; height: 18px; }
.a-relay b { display: block; font-weight: 500; font-size: 14.5px; color: #fff; }
.a-relay code { font: 400 12.5px "Geist Mono Variable", ui-monospace, monospace; color: #9fb4d0; }
.a-relay .a-lock { margin-left: auto; font-size: 12px; color: #8d98a3; }
.a-tab { overflow: hidden; }
.a-bar { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-bottom: 1px solid #222b34; }
.a-bar i { width: 8px; height: 8px; border-radius: 50%; background: #2c3640; }
.a-bar span { margin-left: 10px; flex: 1; height: 22px; display: flex; align-items: center; padding: 0 10px; border-radius: 7px; background: #0e1318; font: 400 12px "Geist Mono Variable", ui-monospace, monospace; color: #9aa3ab; }
.a-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 10px; padding: 12px; }
.a-chat { display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; line-height: 1.4; }
.a-chat p { padding: 8px 10px; border-radius: 10px; background: #121820; color: #d5dbe0; }
.a-chat p.a-you { background: color-mix(in oklch, var(--l-accent) 16%, #121820); color: #fff; }
.a-chat small { display: flex; align-items: center; gap: 6px; color: #8d98a3; font-size: 11.5px; }
.a-chat small::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--l-accent); animation: a-blink 1.4s ease-in-out infinite; }
.a-prev { border-radius: 10px; background: #f4f1ea; padding: 12px; display: flex; flex-direction: column; gap: 7px; min-height: 120px; }
.a-prev b { font: 600 13px "Geist Variable", system-ui, sans-serif; color: #141414; }
.a-prev i { display: block; height: 7px; border-radius: 4px; background: #d9d4ca; }
.a-prev i:nth-child(3) { width: 80%; } .a-prev i:nth-child(4) { width: 62%; }
.a-prev em { margin-top: auto; align-self: flex-start; padding: 5px 10px; border-radius: 7px; background: #141414; color: #f4f1ea; font: 500 11px "Geist Variable", system-ui, sans-serif; font-style: normal; }
/* The wires between the three, with a request going down and an answer coming back up. */
.a-wire { position: relative; height: 34px; margin: 0 auto; width: 2px; background: linear-gradient(#2a3440, #2a3440) center / 1px 100% no-repeat; }
.a-wire::before, .a-wire::after { content: ""; position: absolute; left: -2px; width: 6px; height: 6px; border-radius: 50%; }
.a-wire::before { background: var(--l-accent); box-shadow: 0 0 10px var(--l-accent); animation: a-down 2.8s cubic-bezier(.5,0,.5,1) infinite; }
.a-wire::after { background: #f2c48d; box-shadow: 0 0 10px #f2c48d; animation: a-up 2.8s cubic-bezier(.5,0,.5,1) 1.4s infinite; }
.a-wire + .a-node + .a-wire::before { animation-delay: .5s; }
.a-wire + .a-node + .a-wire::after { animation-delay: .9s; }
@keyframes a-down { 0% { top: -3px; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { top: calc(100% - 3px); opacity: 0; } }
@keyframes a-up { 0% { top: calc(100% - 3px); opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { top: -3px; opacity: 0; } }
@keyframes a-blink { 50% { opacity: .35; } }
.a-flow:hover .a-wire::before, .a-flow:hover .a-wire::after { animation-duration: 1.6s; }
/* The hero enters once. */
.a-enter { animation: a-rise .9s cubic-bezier(.22,.61,.36,1) both; }
.a-enter:nth-child(2) { animation-delay: .12s; } .a-flow.a-enter { animation-delay: .25s; }
@keyframes a-rise { from { opacity: 0; transform: translateY(14px); } }

/* Set it up: four steps as cards, each with what it looks like. */
.a-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; counter-reset: step; }
.a-steps > li { display: flex; flex-direction: column; gap: 10px; padding: 20px; border: 1px solid #2a2f34; border-radius: 14px; font-size: 14.5px; transition: border-color .2s, transform .2s; }
.a-steps > li:hover { border-color: #46505a; transform: translateY(-2px); }
.a-steps > li::before { counter-increment: step; content: counter(step); display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; border: 1px solid #3a434c; font: 500 13px "Geist Mono Variable", ui-monospace, monospace; color: var(--l-ink); }
.a-steps b { font-weight: 500; font-size: 16px; }
.a-steps p { color: var(--l-muted); text-wrap: pretty; }
.a-steps .a-do { margin-top: auto; padding-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; }
.a-pill { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 14px; border: 1px solid #33404c; border-radius: 10px; font-size: 14px; color: #e8ecef !important; transition: border-color .2s, background-color .2s, transform .15s; }
.a-pill:hover { border-color: #5b6b7b; background: color-mix(in oklch, #fff 4%, transparent); }
.a-pill:active { transform: scale(.98); }
.a-pill svg { width: 15px; height: 15px; }
.a-mock { margin-top: auto; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; background: #0e1318; border: 1px solid #222b34; font-size: 13px; color: #d5dbe0; }
.a-mock .a-sw { margin-left: auto; width: 30px; height: 18px; border-radius: 9px; background: var(--l-accent); position: relative; flex: none; }
.a-mock .a-sw::after { content: ""; position: absolute; top: 2px; right: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; }
.a-mock code { font: 400 12px "Geist Mono Variable", ui-monospace, monospace; color: #9fb4d0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* One panel, a row per agent: who and where on the left, the lines on the right, whole. */
.a-snips { margin-top: 20px; border: 1px solid #1d2125; border-radius: 14px; background: #0d1014; overflow: hidden; }
.a-snip { display: grid; grid-template-columns: 260px minmax(0, 1fr); }
.a-snip + .a-snip { border-top: 1px solid #1d2125; }
.a-snip span { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; border-right: 1px solid #1d2125; font-size: 14px; color: #e8ecef; }
.a-snip span b { display: flex; align-items: center; gap: 9px; font-weight: 500; }
.a-snip span svg { width: 15px; height: 15px; flex: none; }
.a-snip span code { font: 400 12px "Geist Mono Variable", ui-monospace, monospace; color: #7d8894; }
.a-snip pre { margin: 0; padding: 18px 20px; align-self: center; font: 400 12.5px/1.7 "Geist Mono Variable", ui-monospace, monospace; color: #c9d1d9; white-space: pre; overflow-x: auto; scrollbar-width: thin; }
.a-snip pre em { font-style: normal; color: #f2c48d; }

/* What it can do: the tool groups, with the names an agent sees. */
.a-tools { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px 32px; }
.a-tools li { display: flex; flex-direction: column; gap: 8px; padding-top: 16px; border-top: 1px solid #2a2f34; font-size: 14.5px; }
.a-tools b { font-weight: 500; font-size: 16px; }
.a-tools span { color: var(--l-muted); text-wrap: pretty; }
.a-tools code { font: 400 11.5px "Geist Mono Variable", ui-monospace, monospace; color: #8d98a3; line-height: 1.7; }

.a-facts { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
.a-facts li { padding: 0 20px; border-left: 1px solid #2a2f34; display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
.a-facts b { font-size: 15px; font-weight: 500; }
.a-facts span { color: var(--l-muted); text-wrap: pretty; }
.a-alt { margin-top: 56px; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 24px 48px; align-items: center; padding: 28px 32px; border: 1px solid #2a2f34; border-radius: 16px; }
.a-alt h3 { margin: 0 0 8px; font: 500 18px "Geist Variable", system-ui, sans-serif; }
.a-alt p { color: var(--l-muted); max-width: 620px; font-size: 15px; text-wrap: pretty; }

/* Build together: two agents' turns, one sharing and one joining, on a wire. */
.a-duo { display: flex; flex-direction: column; max-width: 520px; width: 100%; margin-left: auto; }
.a-term { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; border: 1px solid #2a3440; border-radius: 14px; background: #0d1014; font: 400 13px/1.5 "Geist Mono Variable", ui-monospace, monospace; color: #c9d1d9; transition: border-color .2s, transform .2s; }
.a-term:hover { border-color: #46505a; transform: translateY(-2px); }
.a-term .a-lab { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.a-term .a-lab svg { width: 14px; height: 14px; color: #e8ecef; }
.a-term .a-lab svg.a-claude { color: #d97757; }
.a-term .a-ask { color: #fff; }
.a-term .a-ask::before { content: "› "; color: var(--l-accent); }
.a-term .a-call { color: #8d98a3; }
.a-term .a-call::before { content: "⏺ "; color: #f2c48d; }
.a-term em { font-style: normal; color: #f2c48d; word-break: break-all; }
.a-duo { gap: 12px; }
/* Two browsers in a session, in 3D points; two windows in CSS until (or unless) they draw. */
.a-tog { position: relative; aspect-ratio: 16 / 8.5; margin-bottom: 4px; }
.a-tog::before, .a-tog::after { content: ""; position: absolute; top: 18%; width: 40%; height: 62%; border: 1px solid #2a3440; border-radius: 10px; transition: opacity .8s ease; }
.a-tog::before { left: 6%; } .a-tog::after { right: 6%; }
.landing[data-points="on"] .a-tog::before, .landing[data-points="on"] .a-tog::after { opacity: 0; }
@media (max-width: 1100px) {
  .a-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .a-tools { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .a-facts { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 28px; }
}
@media (max-width: 860px) {
  .a-snip { grid-template-columns: minmax(0, 1fr); }
  .a-snip span { flex-direction: row; justify-content: space-between; align-items: center; padding: 12px 16px; border-right: 0; border-bottom: 1px solid #1d2125; }
  .a-snip pre { padding: 14px 16px; font-size: 12px; }
  /* The hero grid is its width plus its gutters here, so the picture keeps inside the screen itself. */
  .a-vis { margin: 8px auto 0; max-width: min(460px, calc(100vw - 2 * var(--gut))); }
  .a-flow { margin: 0 auto; }
  .a-duo { margin: 0 auto; }
  .a-alt { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .a-steps, .a-tools { grid-template-columns: minmax(0, 1fr); }
  .a-facts { grid-template-columns: minmax(0, 1fr); }
  .a-facts li { border-left: 0; border-top: 1px solid #2a2f34; padding: 16px 0 0; }
  .a-body { grid-template-columns: minmax(0, 1fr); }
  .a-prev { min-height: 96px; }
  .a-alt { padding: 22px 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .a-wire::before, .a-wire::after, .a-chat small::before, .a-enter { animation: none; }
  .a-wire::before { top: 30%; } .a-wire::after { top: 60%; }
  .a-steps > li:hover, .a-term:hover { transform: none; }
}
`;
