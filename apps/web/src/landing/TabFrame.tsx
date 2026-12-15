// The homepage hero inside a browser window: an outline that draws itself round the whole hero,
// then the window's tab and address bar, so the page reads as the tab Noveo runs in. CSS only:
// the outline draws with a conic mask on an animated angle (@property), the rest fades in after
// it. Reduced motion gets the finished window. It is decoration, so it's hidden from screen
// readers and lets every click through, except the one line of copy it carries in its bar.
import { Mark } from "@/components/factory/Mark";

export function TabFrame() {
  return (
    <div className="tf">
      <div className="tf-glass" aria-hidden="true" />
      <div className="tf-line" aria-hidden="true" />
      <div className="tf-bar">
        <span className="tf-dots tf-under" aria-hidden="true"><i /><i /><i /></span>
        <span className="tf-tab" aria-hidden="true">
          <Mark className="tf-fav" color />
          <span>Noveo</span>
          <svg className="tf-x" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </span>
        <span className="tf-rest tf-under">
          <span className="tf-plus" aria-hidden="true">+</span>
          <span className="tf-url" aria-hidden="true">noveo.dev</span>
          <p className="tf-cap">Free · Open source · No account</p>
        </span>
      </div>
    </div>
  );
}

export const TAB_FRAME_CSS = `
@property --tf-a { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
.tf-area { position: relative; flex: 1; width: 100%; display: flex; flex-direction: column; align-items: center; }
/* Past phone widths the window keeps a 16:10 ratio (its width is the site's column), so a tall
   screen doesn't stretch it; a short one caps it to what's left of the screen above the strip. */
@media (min-width: 641px) {
  .tf-area { flex: none; min-height: min(calc(min(100vw - 2 * var(--gut), var(--wrap)) * .625 + 30px), calc(100svh - 68px - 150px)); }
}
/* The window spans the site's column (--wrap inside --gut), so its edges line up with the nav and the sections below. */
.tf { position: absolute; z-index: 1; pointer-events: none; top: 24px; bottom: 6px; left: max(var(--gut), (100% - var(--wrap)) / 2); right: max(var(--gut), (100% - var(--wrap)) / 2); }
.tf-line, .tf-glass { position: absolute; inset: 0; border-radius: 18px; }
.tf-line { border: 1px solid color-mix(in oklch, #fff 38%, transparent);
  -webkit-mask: conic-gradient(from 0deg at 50% 50%, #000 var(--tf-a), transparent 0); mask: conic-gradient(from 0deg at 50% 50%, #000 var(--tf-a), transparent 0);
  animation: tf-draw 1.5s cubic-bezier(.45,.05,.2,1) .35s both; }
.tf-glass { background: linear-gradient(180deg, color-mix(in oklch, #0a0e14 22%, transparent), transparent 30%); animation: tf-in .8s ease 1.3s both; }
/* The bar's line runs either side of the active tab, not under it, so the tab joins the page. */
.tf-bar { position: absolute; left: 0; right: 0; top: 0; height: 48px; display: flex; align-items: flex-end; animation: tf-in .7s ease 1.4s both; }
.tf-under { align-self: stretch; display: flex; align-items: center; border-bottom: 1px solid color-mix(in oklch, #fff 16%, transparent); }
.tf-dots { gap: 7px; padding: 0 14px 0 16px; }
.tf-rest { flex: 1; min-width: 0; gap: 12px; padding: 0 16px 0 12px; }
.tf-dots i { width: 11px; height: 11px; border-radius: 50%; background: color-mix(in oklch, #fff 26%, transparent); }
.tf-tab { display: flex; align-items: center; gap: 8px; width: 200px; height: 34px; padding: 0 12px; box-sizing: border-box; border-radius: 10px 10px 0 0;
  background: color-mix(in oklch, #fff 9%, transparent); box-shadow: inset 0 1px 0 color-mix(in oklch, #fff 16%, transparent); font-size: 13px; color: #fff; }
.tf-tab > span { flex: 1; }
.tf-fav { width: 14px; height: 14px; }
.tf-x { width: 10px; height: 10px; fill: none; stroke: color-mix(in oklch, #fff 55%, transparent); stroke-width: 2.6; stroke-linecap: round; }
.tf-plus { font-size: 18px; line-height: 1; color: color-mix(in oklch, #fff 42%, transparent); }
.tf-url { margin: 0 auto; width: min(380px, 34vw); height: 30px; display: grid; place-items: center; border-radius: 999px;
  background: color-mix(in oklch, #0a0e14 32%, transparent); font: 400 12.5px "Geist Mono Variable", ui-monospace, monospace; color: color-mix(in oklch, #fff 80%, transparent); }
.tf-cap { margin: 0 0 0 auto; font-size: 13px; color: color-mix(in oklch, #fff 80%, transparent); white-space: nowrap; }
/* The same line under the button, for widths where the bar has no room for it. */
.tf-note { display: none; }
/* The hero subhead's second sentence, on its own line. */
.d-sub2 { display: block; }
@keyframes tf-draw { from { --tf-a: 0deg; } to { --tf-a: 360deg; } }
@keyframes tf-in { from { opacity: 0; } to { opacity: 1; } }
@media (max-width: 1200px) { .tf-cap { display: none; } .tf-note { display: block; } }
/* Narrower: no tab or new-tab button, just the dots and the address, which the line runs under unbroken. */
@media (max-width: 1100px) { .tf-tab, .tf-plus { display: none; } .tf-rest { padding-left: 0; } }
/* The address sits on the window's centre, whatever the tab and caption either side take. */
@media (min-width: 641px) {
  .tf-url { position: absolute; left: 50%; top: 9px; margin: 0; transform: translateX(-50%); }
  .tf-rest > .tf-cap { margin-left: auto; }
}
@media (max-width: 640px) {
  .tf { left: 10px; right: 10px; top: 6px; bottom: 0; }
  .tf-line, .tf-glass { border-radius: 22px; }
  .tf-bar { height: 46px; }
  .tf-dots, .tf-tab, .tf-plus { display: none; }
  .tf-rest { padding: 0 12px; }
  .tf-url { width: 100%; }
}
@media (prefers-reduced-motion: reduce) { .tf-line, .tf-glass, .tf-bar { animation: none; } .tf-line { -webkit-mask: none; mask: none; } }
`;
