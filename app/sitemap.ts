// noveo.dev/sitemap.xml: the site's pages, every package page and every template page from
// the hub index (src/landing/hub/data.ts).
import { pagePath, parseSource } from "@/ext/source";
import { hubEntries } from "@/landing/hub/data";

const SITE = "https://noveo.dev";

export const revalidate = 1800;

export default async function sitemap() {
  const entries = await hubEntries();
  return [
    { url: `${SITE}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/packages`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE}/terms`, changeFrequency: "yearly", priority: 0.2 },
    ...entries.flatMap((e) => {
      const src = parseSource(e.id);
      return src ? [{ url: `${SITE}${pagePath(src)}`, lastModified: e.published, changeFrequency: "weekly", priority: e.reviewed ? 0.7 : 0.5 }] : [];
    }),
    ...entries.flatMap((e) => e.templates.map((t) => ({ url: `${SITE}/templates/${t.slug}`, lastModified: e.published, changeFrequency: "weekly", priority: 0.6 }))),
  ];
}
