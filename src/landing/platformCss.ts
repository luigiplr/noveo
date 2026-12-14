// The platform pages' own styles (PlatformPage.tsx), on top of the landing's (landingCss.ts):
// the hero split into copy and the logo in points, the starts, and the other stacks as links.
export const PLATFORM_CSS = `
.p-hero .p-grid { position: relative; z-index: 1; width: 100%; max-width: var(--wrap); display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr); gap: 24px 48px; align-items: center; padding: clamp(72px, 12vh, 140px) var(--gut) 0; box-sizing: content-box; }
.p-copy { display: flex; flex-direction: column; align-items: flex-start; gap: 24px; }
.p-copy h1 { font-size: clamp(40px, 4.6vw, 68px); line-height: 1.06; letter-spacing: -0.025em; color: #fff; }
.p-copy > p { font-size: 17px; line-height: 1.55; color: #fff; max-width: 520px; text-wrap: pretty; }
.p-copy .d-note { font-size: 13px; color: color-mix(in oklch, #fff 80%, transparent); }
.p-logo { position: relative; aspect-ratio: 1 / 0.92; min-height: 300px; }
/* The logo drawn plainly, until (or unless) the points take over. */
.p-still { position: absolute; inset: 22%; color: color-mix(in oklch, #fff 86%, transparent); transition: opacity .9s ease; }
.p-still svg { width: 100%; height: 100%; }
.landing[data-points="on"] .p-still { opacity: 0; }
.p-runs { position: relative; z-index: 1; margin: auto 0 0; padding: 40px var(--gut) 32px; list-style: none; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 14px; font-size: 14.5px; color: #cfd6dc; }
.p-runs li { display: flex; align-items: center; gap: 9px; min-height: 44px; }
.p-runs li + li::before { content: ""; width: 18px; height: 1px; margin-right: 5px; background: color-mix(in oklch, #cfd6dc 40%, transparent); }
.p-runs svg { width: 18px; height: 18px; flex: none; }
.p-starts { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
.p-starts li { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; border: 1px solid #2a2f34; border-radius: 14px; font-size: 15px; transition: border-color .2s; }
.p-starts li:hover { border-color: #46505a; }
.p-starts b { font-weight: 500; }
.p-starts span { color: var(--l-muted); font-size: 14px; }
.p-after { margin-top: 28px; display: flex; flex-wrap: wrap; gap: 12px 40px; color: var(--l-muted); font-size: 15px; }
.p-after p { max-width: 520px; }
.p-after b { color: var(--l-ink); font-weight: 500; }
/* The other stacks, as chips; this page's own is lit. */
.p-stacks { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.p-stacks li { border: 1px solid #2a2f34; border-radius: 10px; color: #cfd6dc; transition: border-color .2s, color .2s; }
.p-stacks li:hover { border-color: #46505a; color: #fff; }
.p-stacks li[aria-current="page"] { border-color: color-mix(in oklch, var(--l-accent) 55%, transparent); color: #fff; }
.p-stacks a { display: flex; align-items: center; gap: 9px; min-height: 44px; padding: 0 12px; font-size: 14px; white-space: nowrap; overflow: hidden; }
.p-stacks svg { width: 16px; height: 16px; flex: none; }
/* The homepage draws its closing heading in points and hides the text; these pages don't. */
.landing[data-points="on"] .p-close h2 { color: #fff; }
/* The stars here sit behind the logo in points: fainter than the homepage's, so it reads. */
.landing[data-points="on"] .p-hero .d-stars { opacity: .35; }
@media (max-width: 720px) { .p-stacks { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 860px) {
  .p-hero .p-grid { grid-template-columns: minmax(0, 1fr); text-align: center; }
  .p-copy { align-items: center; }
  .p-logo { min-height: 240px; max-width: 420px; width: 100%; margin: 0 auto; }
}
`;
