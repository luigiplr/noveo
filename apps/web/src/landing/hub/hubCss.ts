// The public package pages' styles, on top of the homepage's (src/landing/landingCss.ts, whose
// .landing root, nav, buttons and footer they reuse as they are). Only what these pages add is
// here: a shorter sky with the ridges as a band at its foot, the search and kind pills on it,
// and the cards, install box and parts list below. Kept to their own root (.hub).
export const HUB_CSS = `
.hub { --l-panel2: #16191c; font-size: 15px; line-height: 1.55; }
.hub *, .hub *::before, .hub *::after { box-sizing: border-box; }
.hub h3 { margin: 0; }
.hub .muted { color: var(--l-muted); }
.hub-wrap { width: 100%; max-width: var(--wrap); margin: 0 auto; padding-inline: var(--gut); }
.hub .serif { font-family: var(--d-serif); font-weight: 300; letter-spacing: -0.02em; text-wrap: balance; }
.hub .d-links a[aria-current="page"] { color: #fff; background: color-mix(in oklch, #4a5c73 55%, transparent); }
.hub .d-btn.big { height: 50px; padding: 0 24px; }
/* The homepage's footer, with a line between it and the page. */
.hub .d-foot { border-top: 1px solid var(--l-line); padding-top: 16px; }
.hub .d-leaf { display: inline-block; width: 1em; height: 1em; vertical-align: -0.15em; fill: currentColor; }
.hub .hub-ca { white-space: nowrap; }

/* The sky: the homepage's dusk, its colour stops held at the same distance from the foot whatever
   the height, so the warm band always sits on the ridges and every line of text is on blue. */
.hub-sky { position: relative; overflow: hidden; padding-top: 68px; display: flex; flex-direction: column;
  background: linear-gradient(180deg, #2f4056 0, #4a5c73 calc(100% - 360px), #7a8494 calc(100% - 259px), #c9a68d calc(100% - 187px), #0a0b0c 100%); }
.hub-sky.catalog { min-height: 720px; padding-bottom: 206px; }
.hub-sky.detail { min-height: 560px; padding-bottom: 186px;
  background: linear-gradient(180deg, #2f4056 0, #4a5c73 calc(100% - 280px), #7a8494 calc(100% - 202px), #c9a68d calc(100% - 146px), #0a0b0c 100%); }
.hub-ridges { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 190px; }
.hub-sky.detail .hub-ridges { height: 170px; }
.hub-star { position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #fff; }
.hub-hero { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 22px; padding-top: 72px; }
.hub-hero h1 { font-size: clamp(40px, 4.5vw, 64px); line-height: 1.06; color: #fff; max-width: 820px; }
.hub-hero > p { font-size: 17px; color: color-mix(in oklch, #fff 88%, transparent); max-width: 560px; text-wrap: pretty; }
.hub-search { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 560px; height: 52px; padding: 0 20px; border-radius: 999px;
  border: 1px solid color-mix(in oklch, #fff 22%, transparent); background: color-mix(in oklch, #0a0e14 62%, transparent); backdrop-filter: blur(6px);
  color: color-mix(in oklch, #fff 84%, transparent); }
.hub-search:focus-within { border-color: color-mix(in oklch, #fff 55%, transparent); }
.hub-search svg { width: 16px; height: 16px; flex: none; }
.hub-search input { flex: 1; min-width: 0; height: 100%; border: 0; background: none; outline: none; color: #fff; font: inherit; font-size: 15px; }
.hub-search input::placeholder { color: color-mix(in oklch, #fff 84%, transparent); opacity: 1; }
.hub-search input::-webkit-search-cancel-button { filter: invert(1); }
.hub-kinds { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; padding: 4px; border-radius: 26px;
  background: color-mix(in oklch, #0b0f15 62%, transparent); border: 1px solid color-mix(in oklch, #fff 16%, transparent); }

/* Pills: links that filter or sort. Grey on the page, near white on the sky's dark track. */
.hub-pill { display: inline-flex; align-items: center; height: 36px; padding: 0 15px; border-radius: 999px; color: var(--l-muted); font-size: 14px; font-weight: 500; white-space: nowrap; transition: color .15s, background-color .15s; }
.hub-pill:hover { color: var(--l-ink); }
.hub-pill[aria-current="page"] { color: #fff; background: color-mix(in oklch, #fff 10%, transparent); }
.hub-sky .hub-pill { color: color-mix(in oklch, #fff 86%, transparent); }
.hub-sky .hub-pill:hover { color: #fff; }
.hub-sky .hub-pill[aria-current="page"] { background: color-mix(in oklch, #fff 16%, transparent); }
.hub-pills { display: flex; flex-wrap: wrap; gap: 2px; }

.hub-main { display: flex; flex-direction: column; gap: 56px; padding-top: 24px; padding-bottom: 96px; }
.hub-sec { display: flex; flex-direction: column; gap: 20px; }
.hub-sec > header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px 20px; }
.hub-sec h2 { font-size: 38px; line-height: 1.1; }
.hub-sec > header > a { font-size: 14px; color: var(--l-muted); }
.hub-sec > header > a:hover { color: var(--l-ink); }
.hub-count { font-size: 14px; }

.hub .hub-card { background: var(--l-panel); border: 1px solid var(--l-line); border-radius: 16px; min-width: 0; }
.hub-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--l-line); font-size: 11.5px; color: var(--l-muted); white-space: nowrap; }
.hub-tag.warm { color: var(--d-warm); border-color: color-mix(in oklch, var(--d-warm) 35%, transparent); }
.hub-tile { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--l-panel2); border: 1px solid var(--l-line); flex-shrink: 0; color: #fff; }
.hub-tile svg { width: 20px; height: 20px; }
.hub-tile.sm { width: 38px; height: 38px; }

/* A template's picture: its own image, or a neutral drawing of a page that claims nothing. */
.hub-preview { position: relative; background: var(--l-ink); border-radius: 10px; overflow: hidden; aspect-ratio: 16 / 10; display: flex; flex-direction: column; gap: 9px; padding: 16px; }
.hub-preview img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.hub-preview i { display: block; border-radius: 4px; background: #e2ddd0; }
.hub-preview i.dk { background: #1c1b18; }
.hub-preview i.hd { background: #d9d4c7; }
.hub-preview i.bx { border-radius: 7px; background: #fff; border: 1px solid #e2ddd0; }
.hub-preview .pv-top { display: flex; gap: 6px; }
.hub-preview .pv-grid { flex: 1; display: grid; gap: 8px; }
.hub-preview.lg { aspect-ratio: 16 / 8.5; padding: 26px; gap: 12px; }
.hub-preview.lg .pv-grid { gap: 12px; }
.hub-preview.lg i.bx { border-radius: 9px; }

.hub-tpls { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.hub-tpl { display: flex; flex-direction: column; overflow: hidden; transition: border-color .15s; }
.hub-tpl:hover { border-color: #3a4046; }
.hub-tpl > div:first-child { padding: 14px 14px 0; }
.hub-tpl > div:last-child { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 6px; }
.hub-tpl h3 { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 500; }
.hub-tpl h3 span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.hub-tpl p { font-size: 14px; color: var(--l-muted); }

.hub-pkgs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.hub-pkg { padding: 20px; display: flex; gap: 16px; }
.hub-pkg > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.hub-pkg h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-weight: 400; }
.hub-pkg h3 a { font-family: "Geist Mono Variable", ui-monospace, monospace; font-size: 15px; color: #fff; overflow-wrap: anywhere; }
.hub-pkg h3 a:hover { text-decoration: underline; text-underline-offset: 3px; }
.hub-pkg p { font-size: 14px; color: var(--l-muted); margin-top: 4px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.hub-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; font-size: 12.5px; color: var(--l-muted); }

/* The install link: the link in mono, and a button to copy it. */
.hub-inst { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 6px 0 12px; border-radius: 10px; background: #0d1014; border: 1px solid #1d2125; min-width: 0; }
.hub-inst code { flex: 1; min-width: 0; font: 400 12px "Geist Mono Variable", ui-monospace, monospace; color: #c9d1d9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hub-inst button { flex: none; min-width: 64px; height: 26px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--l-line); background: transparent; color: var(--l-ink); font: 500 12px "Geist Variable", system-ui, sans-serif; cursor: pointer; }
.hub-inst button:hover { background: color-mix(in oklch, var(--l-ink) 8%, transparent); }

.hub-empty { padding: 40px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.hub-empty h2 { font-size: 30px; line-height: 1.15; }
.hub-empty p { font-size: 15px; color: var(--l-muted); max-width: 480px; }
.hub-pages { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; font-size: 14px; color: var(--l-muted); }

.hub-publish { padding: 40px; display: flex; flex-wrap: wrap; gap: 32px; align-items: center; background: linear-gradient(180deg, var(--l-panel2), var(--l-panel)); }
.hub-publish > div { flex: 1 1 380px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.hub-publish h2 { font-size: 36px; line-height: 1.1; }
.hub-publish p { font-size: 15px; color: var(--l-muted); max-width: 460px; }
.hub-publish pre { flex: 1 1 380px; min-width: 0; margin: 0; padding: 20px 22px; border-radius: 12px; background: #0d1014; border: 1px solid #1d2125; overflow-x: auto;
  font: 400 13px/1.7 "Geist Mono Variable", ui-monospace, monospace; color: #c9d1d9; }
.hub-btns { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 4px; }

/* A package or template page. */
.hub-head { position: relative; z-index: 1; padding-top: 40px; display: flex; flex-direction: column; gap: 18px; }
.hub-crumbs { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13.5px; color: color-mix(in oklch, #fff 82%, transparent); }
.hub-crumbs a:hover { color: #fff; }
.hub-crumbs [aria-current] { color: #fff; overflow-wrap: anywhere; }
.hub-head-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 24px 48px; }
.hub-head-row > div:first-child { flex: 1 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.hub-head h1 { font-size: clamp(38px, 4vw, 56px); line-height: 1.06; color: #fff; overflow-wrap: anywhere; }
.hub-head p { font-size: 17px; color: color-mix(in oklch, #fff 88%, transparent); max-width: 600px; }
.hub-head .hub-tag { color: #fff; border-color: color-mix(in oklch, #fff 30%, transparent); background: color-mix(in oklch, #0a0e14 35%, transparent); }
.hub-head .d-btn.ghost { background: color-mix(in oklch, #0a0e14 40%, transparent); border-color: color-mix(in oklch, #fff 22%, transparent); }
.hub-head .d-btn.ghost:hover { background: color-mix(in oklch, #0a0e14 55%, transparent); }
.hub-tags { display: flex; flex-wrap: wrap; gap: 8px; }

.hub-detail { display: flex; flex-wrap: wrap; gap: 48px; padding-top: 24px; padding-bottom: 96px; }
.hub-detail > article { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 32px; }
.hub-detail > aside { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 22px; }
.hub-shot { padding: 16px; }
.hub-detail section.hub-sec { gap: 14px; }
.hub-detail section.hub-sec h2 { font-size: 34px; }
.hub-part { display: flex; gap: 14px; align-items: flex-start; padding: 18px 20px; border-bottom: 1px solid var(--l-line); }
.hub-part:last-child { border-bottom: 0; }
.hub-part b { font-weight: 500; }
.hub-part p { font-size: 14px; color: var(--l-muted); }
.hub-part a:hover { text-decoration: underline; text-underline-offset: 3px; }
.hub-box { padding: 22px; display: flex; flex-direction: column; gap: 12px; }
.hub-box h2 { font-family: inherit; font-size: 15px; font-weight: 500; letter-spacing: 0; line-height: 1.4; }
.hub-box > p { font-size: 13px; color: var(--l-muted); }
.hub-box > p.say { font-size: 14px; color: #d6d3cc; }
.hub-perms { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; font-size: 14px; }
.hub-perms span { display: block; color: var(--l-muted); font-size: 13px; }
.hub-facts { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px 20px; font-size: 14px; }
.hub-facts dt { color: var(--l-muted); }
.hub-facts dd { margin: 0; overflow-wrap: anywhere; }
.hub-facts dd.mono { font-size: 13px; }
.hub-facts a { text-decoration: underline; text-underline-offset: 3px; }
.hub-facts a:hover { color: #fff; }

@media (max-width: 900px) {
  .hub-tpls { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hub-pkgs { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 600px) {
  .hub-sky.catalog { min-height: 0; }
  .hub-sky.detail { min-height: 0; }
  .hub-hero { padding-top: 40px; }
  .hub-tpls { grid-template-columns: minmax(0, 1fr); }
  .hub-sec h2 { font-size: 32px; }
  .hub-detail section.hub-sec h2 { font-size: 30px; }
  .hub-publish, .hub-empty { padding: 28px 22px; }
  .hub-publish h2 { font-size: 30px; }
  .hub-pkg { padding: 18px; gap: 14px; }
  .hub-pkg .hub-tile { width: 38px; height: 38px; }
  .hub-head .hub-btns { width: 100%; }
  .hub-head .hub-btns .d-btn { flex: 1 1 100%; justify-content: center; }
}
@media (prefers-reduced-motion: reduce) { .hub-pill, .hub-tpl { transition: none; } }
`;
