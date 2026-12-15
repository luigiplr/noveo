// The "Made with Noveo" link on a free site's pages (a pointer with `badge`, worker/sites/plan.ts
// in apps/web): a small fixed pill in a corner, added to each HTML response as it streams through,
// with a link to report the site. `all: initial` keeps the site's own CSS off it.

// The part of the Workers runtime's HTMLRewriter used here (this repo doesn't load @cloudflare/workers-types).
declare class HTMLRewriter {
  on(selector: string, handlers: { element(el: { append(content: string, opts: { html: boolean }): void }): void }): HTMLRewriter;
  transform(response: Response): Response;
}

const pill = (name: string, domain: string) => {
  const report = `mailto:hello@noveo.dev?subject=${encodeURIComponent(`Report ${name}.${domain}`)}`;
  const link = "all:initial;color:inherit;font:inherit;text-decoration:none;cursor:pointer";
  return (
    `<div data-noveo-badge style="all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;display:flex;gap:10px;align-items:center;` +
    `padding:6px 10px;border-radius:999px;background:#111;color:#fff;font:500 12px/1.2 system-ui,sans-serif;opacity:.85;box-shadow:0 1px 4px rgba(0,0,0,.25)">` +
    `<a href="https://noveo.dev/?ref=site" target="_blank" rel="noopener" style="${link}">Made with Noveo</a>` +
    `<a href="${report}" style="${link};opacity:.6">Report</a></div>`
  );
};

/** The response with the badge at the end of <body>, when it's an HTML page; anything else unchanged. */
export function withBadge(response: Response, name: string, domain: string): Response {
  if (!(response.headers.get("content-type") ?? "").includes("text/html") || !response.body) return response;
  const out = new HTMLRewriter().on("body", { element: (el) => el.append(pill(name, domain), { html: true }) }).transform(response);
  // The body grows, so the stored length no longer holds.
  const headers = new Headers(out.headers);
  headers.delete("content-length");
  return new Response(out.body, { status: out.status, statusText: out.statusText, headers });
}
