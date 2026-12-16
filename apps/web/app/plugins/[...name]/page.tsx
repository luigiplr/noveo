// noveo.dev/packages/npm/<name> (scoped names too) and /packages/git/github.com/<owner>/<repo>[/<subdir>]:
// one package. What's in it, what its extensions may do in plain words, its pin, licence and
// links, the install link, and where to report it. Text from the package (its description) is
// rendered as text, never as HTML. The site is a static export: every package in the index is
// prerendered at build, so a newly listed one gets its page with the next deploy.
import { installLink, pagePath, parseSource } from "@/plugins/source";
import { clip, keywords, openGraph } from "@/seo";
import { entryById, hubEntries, idFromSegments, reportUrl, segmentsOf } from "@/landing/hub/data";
import { CopyLink } from "@/landing/hub/CopyLink";
import { kindLabel, mainKind, TemplatePreview, variantOf } from "@/landing/hub/cards";
import { imageUrl } from "@/plugins/packageImage";
import { DetailHead, HubShell, NotListed, PartsList, Permissions, Sky } from "@/landing/hub/HubShell";

type Params = Promise<{ name: string[] }>;

export async function generateStaticParams() {
  const all = await hubEntries();
  const params = [...new Map(all.map((e) => [e.id, { name: segmentsOf(e.id) }])).values()];
  // A static export needs at least one path. With an empty index this unlisted one renders the
  // not-listed page (noindex).
  return params.length ? params : [{ name: ["npm", "_"] }];
}

export async function generateMetadata({ params }: { params: Params }) {
  const id = idFromSegments((await params).name);
  const e = id ? await entryById(id) : null;
  if (!e) return { title: "Plugin not listed · Noveo", robots: { index: false, follow: true } };
  const title = `${e.displayName ?? e.name} · Noveo plugin`;
  const description = clip(e.description || `A Noveo plugin by ${e.author ?? "its author"}.`);
  const path = pagePath(parseSource(e.id)!);
  const own = [e.displayName ?? e.name, ...e.keywords.filter((k) => !k.startsWith("noveo")), ...e.types.map((k) => `Noveo ${k}`)];
  return { title, description, alternates: { canonical: path }, keywords: keywords(...new Set(own)), openGraph: openGraph(title, description, path) };
}

export default async function PluginPage({ params }: { params: Params }) {
  const id = idFromSegments((await params).name);
  const e = id ? await entryById(id) : null;
  if (!e) return <NotListed what="plugin" />;
  const src = parseSource(e.id)!;
  const link = installLink(src);
  const kind = mainKind(e);
  const first = e.templates[0];
  // Structured data for search engines; JSON.stringify output can't close the script tag once < is escaped.
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: e.displayName ?? e.name,
    description: e.description,
    softwareVersion: e.version,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web browser",
    license: e.license,
    author: e.author ? { "@type": "Person", name: e.author } : undefined,
    url: `https://noveo.dev${pagePath(src)}`,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  }).replace(/</g, "\\u003c");
  // A picture only when there's something to picture: the package's image, or its template.
  const img = imageUrl(e);
  const preview = img || first ? <TemplatePreview image={img} variant={variantOf(first?.slug ?? e.id)} large label={img ? (e.displayName ?? e.name) : "A drawing of a page"} /> : null;

  return (
    <HubShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      <Sky kind="detail">
        <DetailHead
          crumbs={[["/plugins", "Plugins"], ...(kind ? [[`/plugins?type=${kind}`, kindLabel(kind)] as [string, string]] : [])]}
          title={e.displayName ?? e.name}
          here={e.name}
          hereMono
          lede={e.description}
          tags={<>
            {e.reviewed && <span className="hub-tag">Reviewed</span>}
            {e.license && <span className="hub-tag">{e.license}</span>}
            <span className="hub-tag mono">{e.version}</span>
            {!e.compatible && <span className="hub-tag">Needs a newer Noveo</span>}
          </>}
          actions={<>
            {first && <a className="d-btn big" href={`/app?template=${encodeURIComponent(first.slug)}`}>Use this template</a>}
            <a className={first ? "d-btn big ghost" : "d-btn big"} href={link.replace("https://noveo.dev", "")}>Install the plugin</a>
          </>}
        />
      </Sky>

      <main id="main" className="hub-wrap hub-detail">
        <article>
          {preview && <div className="hub-card hub-shot">{preview}</div>}
          <section className="hub-sec" aria-labelledby="inside">
            <h2 id="inside" className="serif">What&apos;s inside</h2>
            <PartsList e={e} />
          </section>
        </article>

        <aside>
          <section className="hub-card hub-box" aria-labelledby="install">
            <h2 id="install">Install</h2>
            <CopyLink href={link} label="the install link" />
            <p>Noveo shows what it can do and asks before installing.</p>
          </section>
          <section className="hub-card hub-box" aria-labelledby="can">
            <h2 id="can">What it can do</h2>
            <Permissions e={e} />
          </section>
          <dl className="hub-facts">
            {e.author && <><dt>Author</dt><dd>{e.author}</dd></>}
            <dt>Version</dt><dd className="mono">{e.version}</dd>
            <dt>Licence</dt><dd>{e.license ?? "Not stated"}</dd>
            <dt>Published</dt><dd>{new Date(e.published).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" })}</dd>
            {e.downloads > 0 && <><dt>Downloads</dt><dd>{e.downloads.toLocaleString("en")} last month</dd></>}
            <dt>Pinned to</dt><dd className="mono">{e.source}</dd>
            <dt>Source</dt>
            <dd>
              {[
                src.kind === "npm" && <a key="npm" href={`https://www.npmjs.com/package/${src.name}`} rel="nofollow noopener">npm</a>,
                e.repository && <a key="repo" href={e.repository} rel="nofollow noopener">{/github\.com/.test(e.repository) ? "GitHub" : "Repository"}</a>,
                e.homepage && <a key="home" href={e.homepage} rel="nofollow noopener">Homepage</a>,
                <a key="report" href={reportUrl(e)} rel="nofollow noopener">Report</a>,
              ].filter(Boolean).flatMap((a, i) => (i ? [" · ", a] : [a]))}
            </dd>
          </dl>
        </aside>
      </main>
    </HubShell>
  );
}
