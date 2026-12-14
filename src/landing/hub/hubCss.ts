// The public package pages' styles: the landing page's look (src/landing/landingCss.ts: dark,
// Spectral 300 headings over Geist, pill buttons), kept to their own root (.hub).
export const HUB_CSS = `
.hub {
  --l-bg: #0a0b0c; --l-panel: #111315; --l-ink: #f4f1ea; --l-muted: #9aa3ab; --l-line: #23272b; --d-warm: #ffc58f; --d-serif: "Spectral", Georgia, serif;
  --gut: max(20px, env(safe-area-inset-left, 0px), 4vw); --wrap: 1120px;
  color-scheme: dark; min-height: 100vh; background: var(--l-bg); color: var(--l-ink);
  font-family: "Geist Variable", ui-sans-serif, system-ui, sans-serif; font-size: 16px; line-height: 1.5; -webkit-font-smoothing: antialiased;
}
.hub a { color: inherit; text-decoration: none; }
.hub :focus-visible { outline: 2px solid var(--d-warm); outline-offset: 3px; border-radius: 6px; }
.hub .wrap { max-width: var(--wrap); margin: 0 auto; padding: 0 var(--gut); }
.hub header.top { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: calc(env(safe-area-inset-top, 0px) + 18px) var(--gut) 18px; max-width: var(--wrap); margin: 0 auto; }
.hub .brand { font-family: var(--d-serif); font-size: 22px; font-weight: 400; }
.hub h1, .hub h2 { font-family: var(--d-serif); font-weight: 300; letter-spacing: -0.02em; text-wrap: balance; margin: 0; }
.hub h1 { font-size: clamp(38px, 5vw, 64px); line-height: 1.05; }
.hub h2 { font-size: clamp(26px, 2.6vw, 34px); line-height: 1.15; }
.hub p { margin: 0; }
.hub .lede { color: var(--l-muted); font-size: 17px; max-width: 62ch; margin-top: 14px; }
.hub .mono, .hub code, .hub input.copy { font-family: "Geist Mono Variable", ui-monospace, monospace; }
.hub .d-btn { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 20px; border-radius: 999px; background: var(--l-ink); color: #111417; font-size: 14px; font-weight: 500; white-space: nowrap; }
.hub .d-btn.ghost { background: none; color: var(--l-ink); border: 1px solid color-mix(in oklch, var(--l-ink) 45%, transparent); }
.hub .pills { display: flex; flex-wrap: wrap; gap: 8px; }
.hub .pill { display: inline-flex; align-items: center; height: 32px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--l-line); color: var(--l-muted); font-size: 13px; }
.hub .pill[aria-current="page"] { border-color: var(--l-ink); color: var(--l-ink); }
.hub .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 14px; }
.hub .card { display: flex; flex-direction: column; gap: 10px; padding: 18px; border: 1px solid var(--l-line); border-radius: 16px; background: var(--l-panel); min-width: 0; }
.hub .card h3 { margin: 0; font-size: 16px; font-weight: 500; overflow-wrap: anywhere; }
.hub .card p { color: var(--l-muted); font-size: 14px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.hub .meta { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--l-muted); font-size: 12.5px; }
.hub .tag { color: var(--d-warm); }
.hub input.copy { width: 100%; height: 34px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--l-line); background: var(--l-bg); color: var(--l-ink); font-size: 12px; }
.hub form.search { display: flex; flex-wrap: wrap; gap: 8px; }
.hub form.search input, .hub form.search select { height: 40px; border-radius: 999px; border: 1px solid var(--l-line); background: var(--l-panel); color: var(--l-ink); padding: 0 16px; font: inherit; font-size: 14px; }
.hub form.search input { flex: 1 1 240px; min-width: 0; }
.hub .strip { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(260px, 1fr); gap: 14px; overflow-x: auto; padding-bottom: 6px; }
.hub section { padding: 36px 0; }
.hub .note { color: var(--l-muted); font-size: 13px; }
.hub dl.facts { display: grid; grid-template-columns: max-content 1fr; gap: 8px 20px; font-size: 14px; }
.hub dl.facts dt { color: var(--l-muted); }
.hub dl.facts dd { margin: 0; overflow-wrap: anywhere; }
.hub ul.perms { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
.hub ul.perms strong { font-weight: 500; }
.hub ul.perms span { display: block; color: var(--l-muted); font-size: 14px; }
.hub nav.pages { display: flex; gap: 8px; justify-content: center; align-items: center; color: var(--l-muted); font-size: 14px; }
.hub footer { border-top: 1px solid var(--l-line); padding: 28px var(--gut) calc(env(safe-area-inset-bottom, 0px) + 28px); color: var(--l-muted); font-size: 13px; max-width: var(--wrap); margin: 0 auto; }
`;
