// noveo.dev/sitemap.xml: the site's pages (the home, /agents, the legal ones), every stack's page (/build/<slug>) and every template page from the hub index
// (src/landing/hub/data.ts). The plugins (/plugins and each package's page) are left out by the
// owner's choice: they stay reachable and indexable from the site's own links, just not promoted.
import { hubEntries } from "@/landing/hub/data";
import { PLATFORMS } from "@/landing/platforms";

const SITE = "https://noveo.dev";

export default async function sitemap() {
  const entries = await hubEntries();
  return [
    { url: `${SITE}/`, changeFrequency: "weekly", priority: 1 },
    ...PLATFORMS.map((p) => ({ url: `${SITE}/build/${p.slug}`, changeFrequency: "monthly", priority: 0.9 })),
    { url: `${SITE}/agents`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE}/terms`, changeFrequency: "yearly", priority: 0.2 },
    ...entries.flatMap((e) => e.templates.map((t) => ({ url: `${SITE}/templates/${t.slug}`, lastModified: e.published, changeFrequency: "weekly", priority: 0.6 }))),
  ];
}
