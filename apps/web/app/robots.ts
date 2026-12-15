// noveo.dev/robots.txt. Cloudflare puts its content-signals preamble above this. Crawlers may
// index the site; the paths left out are endpoints, a project's own address (/app/<id>, which
// opens a project kept in that visitor's browser), and big trees of files that aren't pages (the
// bundled DevTools, the CLI harness packs), so crawlers don't spend requests on them. /app itself
// stays crawlable. Keeping things out of the index is the X-Robots-Tag's job (worker/headers.ts
// NOINDEX_PATHS): /join is left crawlable so its noindex is seen.
// Content-Signal (contentsignals.org): search engines and answer engines may use the pages.
import { SITE } from "@/seo";

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/api/", "/unk/", "/turn", "/oauth/", "/mcp/", "/extension/", "/devtools/", "/harness/", "/billing/", "/ext-sandbox.html"],
      other: { "Content-Signal": "search=yes, ai-input=yes" },
    },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
