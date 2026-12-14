// noveo.dev/robots.txt. Cloudflare puts its content-signals preamble above this. Crawlers may
// index the site; the paths left out are endpoints and a project's own address (/app/<id>, which
// opens a project kept in that visitor's browser), not pages. /app itself stays crawlable.
// Content-Signal (contentsignals.org): search engines and answer engines may use the pages.
import { SITE } from "@/seo";

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/api/", "/unk/", "/turn", "/oauth/", "/mcp/", "/extension/"],
      other: { "Content-Signal": "search=yes, ai-input=yes" },
    },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
