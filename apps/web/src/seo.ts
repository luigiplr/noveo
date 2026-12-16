// What the site tells search engines and answer engines about Noveo, in one place: the JSON-LD the
// marketing pages carry (schema.org) and the facts llms.txt (src/llmsText.ts) lists. Every
// claim here is one the landing page and README already make; keep them true to what the app does.
export const SITE = "https://noveo.dev";
export const GITHUB = "https://github.com/luigiplr/noveo";

/**
 * A page's Open Graph tags. A page's `openGraph` replaces the layout's whole (not merged), so
 * each page sets all of them; the image comes from app/opengraph-image.png either way.
 */
export function openGraph(title: string, description: string, url: string) {
  return { type: "website", siteName: "Noveo", locale: "en_US", title, description, url };
}

/**
 * The site's keywords (pages add their own). Google ignores the keywords tag; Bing and some answer
 * engines read it. Only what Noveo is and does.
 */
export const KEYWORDS = [
  "AI app builder", "build apps with AI", "AI coding agent", "browser IDE", "in-browser development",
  "Next.js", "WordPress", "WebAssembly", "Linux in the browser", "bring your own API key",
  "private AI", "no sign-up", "open source", "Noveo",
];

/** A description cut to about what search results show (160 characters), at a word. */
export function clip(s: string, max = 160) {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,.;:]+$/, "")}…`;
}

/** A description long enough for a search snippet: a short one gets `more` after it. */
export const fuller = (s: string, more: string) => clip(s.length < 100 ? `${s.replace(/\.?$/, ".")} ${more}` : s);

/** A page's keywords: its own first, then the site's. */
export const keywords = (...own: string[]) => [...own, ...KEYWORDS];

/** JSON for a <script type="application/ld+json">, safe inside HTML (no "</script>" can close it). */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const ORG_ID = `${SITE}/#organization`;
const APP_ID = `${SITE}/#app`;
const SITE_ID = `${SITE}/#website`;

const organization = {
  "@type": "Organization",
  "@id": ORG_ID,
  name: "Noveo",
  url: SITE,
  logo: `${SITE}/noveo-mark.png`,
  sameAs: [GITHUB],
};

/** Noveo itself, as an app that runs in the browser. */
export const application = {
  "@type": "WebApplication",
  "@id": APP_ID,
  name: "Noveo",
  url: `${SITE}/app`,
  description: "A private AI app builder that runs in your browser. Describe an app and an agent builds it, running live in the tab.",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Any (runs in a web browser)",
  browserRequirements: "Needs a browser with WebAssembly JSPI, such as Chrome.",
  isAccessibleForFree: true,
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  codeRepository: GITHUB,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@id": ORG_ID },
  featureList: [
    "Linux, Node, PHP and the AI agent run in the browser tab, compiled to WebAssembly",
    "Bring your own model: sign in with ChatGPT, Claude, Vercel, OpenRouter or Hugging Face, or paste an API key",
    "Next.js, WordPress, Expo, Vite + React, Astro, SvelteKit, Nuxt, React Router or plain HTML",
    "Live preview with desktop, tablet and phone sizes",
    "Every agent turn is a commit you can go back to",
    "ChatGPT, Codex, Claude Code and Cursor can build in it over MCP, through Noveo Relay on your own computer",
    "Publish to Vercel, Cloudflare, Railway, GitHub or WordPress, or download a .zip",
    "No account needed",
  ],
};

/** The homepage's graph: who makes Noveo, the site, and the app. */
export function homeGraph() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization,
      { "@type": "WebSite", "@id": SITE_ID, name: "Noveo", url: SITE, publisher: { "@id": ORG_ID } },
      application,
    ],
  };
}

/** A page under the site (a stack's page, a template), with its breadcrumb from the homepage. */
export function pageGraph(p: { path: string; name: string; description: string; crumbs: Array<[string, string]>; about?: object }) {
  const url = `${SITE}${p.path}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: p.name,
        description: p.description,
        isPartOf: { "@type": "WebSite", "@id": SITE_ID, name: "Noveo", url: SITE },
        about: p.about ?? { "@id": APP_ID },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [["/", "Noveo"], ...p.crumbs].map(([path, name], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE}${path === "/" ? "" : path}` })),
      },
      application,
    ],
  };
}
