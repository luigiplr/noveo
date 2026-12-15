// noveo.dev/templates/<slug>: a landing page per project template, from the packages that
// carry one (the hub index lists each package's template folders). Its button opens the app
// with New project and this template picked (/app?template=<slug>); nothing installs without
// the person's say-so.
import { parseSource, pagePath } from "@/plugins/source";
import { hubEntries, reportUrl, templateBySlug } from "@/landing/hub/data";
import { CopyLink } from "@/landing/hub/CopyLink";
import { TemplatePreview, templateImage, variantOf } from "@/landing/hub/cards";
import { DetailHead, HubShell, NotListed, PartsList, Permissions, Sky } from "@/landing/hub/HubShell";
import { fuller, jsonLd, keywords, openGraph, pageGraph, SITE } from "@/seo";

type Params = Promise<{ slug: string }>;

export async function generateStaticParams() {
  const params = (await hubEntries()).flatMap((e) => e.templates.map((t) => ({ slug: t.slug })));
  // A static export needs at least one path; with no templates yet this one renders the not-listed page (noindex).
  return params.length ? params : [{ slug: "_" }];
}

export async function generateMetadata({ params }: { params: Params }) {
  const found = await templateBySlug((await params).slug);
  if (!found) return { title: "Template not listed · Noveo", robots: { index: false, follow: true } };
  const { entry, template } = found;
  const title = `${template.name} template · Noveo`;
  const description = fuller(template.description || entry.description || `A project template from ${entry.displayName ?? entry.name}.`, "Start a project from it in Noveo, the AI app builder that runs in your browser.");
  return { title, description, alternates: { canonical: `/templates/${template.slug}` }, keywords: keywords(`${template.name} template`, "website template", "app template", "AI website builder"), openGraph: openGraph(title, description, `/templates/${template.slug}`) };
}

export default async function TemplatePage({ params }: { params: Params }) {
  const found = await templateBySlug((await params).slug);
  if (!found) return <NotListed what="template" />;
  const { entry, template } = found;
  const src = parseSource(entry.id)!;
  const pkg = entry.displayName ?? entry.name;
  const use = `/app?template=${encodeURIComponent(template.slug)}`;
  const others = entry.templates.length > 1 || entry.types.some((k) => k !== "templates");

  return (
    <HubShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(pageGraph({
        path: `/templates/${template.slug}`,
        name: `${template.name} template`,
        description: template.description || entry.description,
        crumbs: [["/packages", "Packages"], ["/packages?type=templates", "Templates"], [`/templates/${template.slug}`, template.name]],
        about: { "@type": "CreativeWork", name: template.name, description: template.description || entry.description, isPartOf: { "@type": "SoftwareApplication", name: pkg, url: `${SITE}${pagePath(src)}` } },
      })) }} />
      <Sky kind="detail">
        <DetailHead
          crumbs={[["/packages", "Packages"], ["/packages?type=templates", "Templates"]]}
          here={template.name}
          title={template.name}
          lede={template.description || entry.description}
          tags={<>
            {entry.reviewed && <span className="hub-tag">Reviewed</span>}
            {entry.license && <span className="hub-tag">{entry.license}</span>}
            <span className="hub-tag mono">{entry.version}</span>
          </>}
          actions={<>
            <a className="d-btn big" href={use}>Use this template</a>
            <a className="d-btn big ghost" href={pagePath(src)}>About the package</a>
          </>}
        />
      </Sky>

      <main id="main" className="hub-wrap hub-detail">
        <article>
          <div className="hub-card hub-shot">
            <TemplatePreview image={templateImage(found)} variant={variantOf(template.slug)} large label={templateImage(found) ? template.name : "A drawing of a page"} />
          </div>
          {others && (
            <section className="hub-sec" aria-labelledby="inside">
              <h2 id="inside" className="serif">Also in {pkg}</h2>
              <PartsList e={entry} skipTemplate={template.slug} />
            </section>
          )}
        </article>

        <aside>
          <section className="hub-card hub-box" aria-labelledby="start">
            <h2 id="start">Start with it</h2>
            <CopyLink href={`https://noveo.dev${use}`} label="the template link" />
            <p>Opens New project with this template picked. Nothing happens until you say so.</p>
          </section>
          <section className="hub-card hub-box" aria-labelledby="can">
            <h2 id="can">What its package can do</h2>
            <Permissions e={entry} />
          </section>
          <dl className="hub-facts">
            <dt>Package</dt><dd><a href={pagePath(src)}>{pkg}</a></dd>
            {entry.author && <><dt>Author</dt><dd>{entry.author}</dd></>}
            <dt>Version</dt><dd className="mono">{entry.version}</dd>
            <dt>Licence</dt><dd>{entry.license ?? "Not stated"}</dd>
            <dt>Source</dt>
            <dd>
              {[
                src.kind === "npm" && <a key="npm" href={`https://www.npmjs.com/package/${src.name}`} rel="nofollow noopener">npm</a>,
                entry.repository && <a key="repo" href={entry.repository} rel="nofollow noopener">{/github\.com/.test(entry.repository) ? "GitHub" : "Repository"}</a>,
                <a key="report" href={reportUrl(entry)} rel="nofollow noopener">Report</a>,
              ].filter(Boolean).flatMap((a, i) => (i ? [" · ", a] : [a]))}
            </dd>
          </dl>
        </aside>
      </main>
    </HubShell>
  );
}
