// The CSS of the landing's client islands (Marquee.tsx, StackTicker.tsx, FooterSparks.tsx), kept out of their
// "use client" modules so the server-rendered page (Landing.tsx) can inline it: a server
// component importing a constant from a client module gets a reference, not the string.
export const MARQUEE_CSS = `
/* The strip is held to the page's width (it would otherwise grow to the row's), so a row that
   doesn't fit overflows the box, which turns the marquee on, rather than widening the page. */
.d-built { width: 100%; box-sizing: border-box; min-width: 0; }
.mq { width: 100%; max-width: 100%; min-width: 0; display: flex; justify-content: center; }
.d-built .mq-track { flex-wrap: nowrap; justify-content: flex-start; width: max-content; }
.mq[data-run] { justify-content: flex-start; overflow: hidden;
  --mq-fade: linear-gradient(90deg, transparent, rgb(0 0 0 / .35) min(40px, 6%), #000 min(120px, 16%), #000 calc(100% - min(120px, 16%)), rgb(0 0 0 / .35) calc(100% - min(40px, 6%)), transparent);
  -webkit-mask: var(--mq-fade); mask: var(--mq-fade); }
.mq[data-run] .mq-track { animation: mq-run 45s linear infinite; padding-right: 36px; }
.mq[data-run]:hover .mq-track, .mq[data-run]:focus-within .mq-track { animation-play-state: paused; }
@keyframes mq-run { to { transform: translateX(-50%); } }
@media (prefers-reduced-motion: reduce) { .mq { overflow-x: auto; justify-content: flex-start; } }
`;

export const STACK_TICKER_CSS = `
.st { position: relative; display: inline-grid; vertical-align: bottom; text-align: left; }
.st-item { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: .3em; white-space: nowrap; opacity: 0; transition: opacity .18s ease; }
.st-item[data-on] { opacity: 1; }
.st[data-moving] .st-item { opacity: 0; }
.st-item svg { width: .9em; height: .9em; flex: none; }
.st-pts { position: absolute; left: 0; top: 0; pointer-events: none; }
.st-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

// The footer's hover sparks (FooterSparks.tsx): a layer over the footer that never takes the
// pointer or changes the layout; the spans in it are placed and animated from script.
export const FOOTER_SPARKS_CSS = `
.d-foot { position: relative; }
.d-sparks { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.d-spark { position: absolute; border-radius: 50%; background: currentColor; box-shadow: 0 0 5px currentColor; opacity: 0; will-change: transform, opacity; }
.d-spark.star { border-radius: 0; box-shadow: none; clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%); }
@media (prefers-reduced-motion: reduce) { .d-sparks { display: none; } }
`;
