// The Worker's own error page, for failures vinext never renders (worker/index.ts): one small
// self-contained HTML file in the look of app/not-found.tsx and app/error.tsx, with the mark
// inline, light and dark from the system, and no scripts. A browser navigating gets this; a
// fetch (the page, the Service Worker) still gets the plain-text body.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{color-scheme:light;--bg:oklch(.993 0 0);--fg:oklch(.2 .005 260);--muted:oklch(.5 .01 260);--dot:oklch(.58 .2 27);--agent:oklch(.56 .19 256);--btn:oklch(.22 .006 260);--btn-fg:oklch(.985 0 0)}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--bg:oklch(.16 .004 260);--fg:oklch(.93 .004 260);--muted:oklch(.66 .01 260);--dot:oklch(.66 .19 25);--agent:oklch(.68 .16 252);--btn:oklch(.93 .004 260);--btn-fg:oklch(.18 .005 260)}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
header,main{width:100%;max-width:720px;margin:0 auto;padding:0 24px}
header{height:56px;display:flex;align-items:center}
header a{display:flex;align-items:center;gap:8px;color:inherit;text-decoration:none;font-size:13.5px;font-weight:500;letter-spacing:-.01em}
main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-bottom:96px;text-align:center}
.code{display:flex;align-items:center;gap:.3em;font-size:88px;line-height:1;font-weight:600;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.code svg{height:.72em;width:auto}
.tag{margin:24px 0 0;font:11.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em;color:var(--muted)}
h1{margin:8px 0 0;font-size:28px;line-height:1.15;font-weight:600;letter-spacing:-.02em;text-wrap:balance}
p.line{margin:12px 0 0;max-width:420px;font-size:15px;line-height:1.6;color:var(--muted);text-wrap:pretty}
.go{margin-top:32px;display:inline-flex;align-items:center;height:36px;padding:0 16px;border-radius:7px;background:var(--btn);color:var(--btn-fg);font-weight:500;text-decoration:none}
.go:focus-visible{outline:3px solid color-mix(in oklch,var(--agent) 50%,transparent);outline-offset:2px}
@media (min-width:640px){.code{font-size:140px}h1{font-size:32px}}
`;

const MARK = (r: number, w: number, cls: string) =>
  `<path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"/><circle cx="52" cy="16" r="${r}" style="fill:var(${cls})"/>`;

export function errorHtml(status: number, title: string, line: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Noveo</title><style>${CSS}</style></head><body>
<header><a href="/"><svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true">${MARK(5, 6, "--agent")}</svg>Noveo</a></header>
<main><div class="code" aria-hidden="true"><span>${status}</span><svg viewBox="11 10 47 45">${MARK(5.5, 6.5, "--dot")}</svg></div>
<p class="tag">Error ${status}</p><h1>${esc(title)}</h1><p class="line">${esc(line)}</p><a class="go" href="/">Go home</a></main>
</body></html>`;
}

/** Whether the request is a browser asking for a page, not a script fetching data. */
export function wantsHtml(request: Request): boolean {
  return request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
}
