// noveo.dev/robots.txt. Cloudflare puts its content-signals preamble above this. Crawlers may
// index the site; the paths left out are endpoints, a project's own address (/app/<id>, which
// opens a project kept in that visitor's browser), and big trees of files that aren't pages (the
// bundled DevTools, the CLI harness packs), so crawlers don't spend requests on them. /app itself
// stays crawlable. Keeping things out of the index is the X-Robots-Tag's job (worker/headers.ts
// NOINDEX_PATHS): /join is left crawlable so its noindex is seen.
// Content-Signal (contentsignals.org): search engines and answer engines may use the pages. AI
// crawlers get the marketing pages only (AI_CRAWLERS below).
import { SITE } from "@/seo";

/**
 * AI crawlers (training, AI search and assistants' fetchers): they may read the marketing pages and
 * nothing else, so not the app, an invite, the endpoints or the bundled files. Google-Extended and
 * Applebot-Extended are robots.txt tokens only (those companies crawl as Googlebot and Applebot).
 * The edge blocks AI crawlers that ignore this (infra/security.tf block_ai_crawlers): Cloudflare's
 * AI categories and the worst-behaved by name. Keep MARKETING and its marketing_paths in step.
 */
const AI_CRAWLERS = [
  "GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai",
  "Google-Extended", "GoogleOther", "Applebot-Extended", "PerplexityBot", "Perplexity-User", "CCBot", "Bytespider",
  "Amazonbot", "meta-externalagent", "meta-externalfetcher", "FacebookBot", "cohere-ai", "cohere-training-data-crawler",
  "MistralAI-User", "DuckAssistBot", "YouBot", "Diffbot", "AI2Bot", "Timpibot", "ImagesiftBot", "omgili",
];
/** The marketing pages (home, each stack's page, plugins, templates, the legal pages), the files written for AI tools, and what the pages load: their scripts, the icon and the preview image. */
const MARKETING = ["/$", "/build/", "/agents", "/plugins", "/templates/", "/privacy", "/terms", "/llms.txt", "/llms-full.txt", "/llm.txt", "/opengraph-image", "/_next/", "/noveo-mark", "/manifest.webmanifest"];

export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/app/", "/api/", "/unk/", "/turn", "/oauth/", "/mcp/", "/extension/", "/devtools/", "/harness/", "/billing/", "/ext-sandbox.html"],
        other: { "Content-Signal": "search=yes, ai-input=yes" },
      },
      { userAgent: AI_CRAWLERS, allow: MARKETING, disallow: "/" },
    ],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
