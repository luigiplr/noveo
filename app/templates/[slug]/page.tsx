// noveo.dev/templates/<slug>: a landing page per project template, from the packages that
// carry one (the hub index lists each package's template folders). Its button opens the app
// with New project and this template picked (/app?template=<slug>); nothing installs without
// the person's say-so.
import { notFound } from "next/navigation";
import { parseSource, pagePath } from "@/ext/source";
import { hubEntries, templateBySlug } from "@/landing/hub/data";
import { HubShell, Permissions } from "@/landing/hub/HubShell";

export const revalidate = 1800;

type Params = Promise<{ slug: string }>;

export async function generateStaticParams() {
  return (await hubEntries()).filter((e) => e.reviewed).flatMap((e) => e.templates.map((t) => ({ slug: t.slug })));
}

export async function generateMetadata({ params }: { params: Params }) {
  const found = await templateBySlug((await params).slug);
  if (!found) return { title: "Template not found · Noveo" };
  const { entry, template } = found;
  const title = `${template.name} template · Noveo`;
  const description = (template.description || entry.description || `A project template from ${entry.displayName ?? entry.name}.`).slice(0, 200);
  return { title, description, alternates: { canonical: `/templates/${template.slug}` }, openGraph: { title, description, url: `/templates/${template.slug}`, type: "website" } };
}

export default async function TemplatePage({ params }: { params: Params }) {
  const found = await templateBySlug((await params).slug);
  if (!found) notFound();
  const { entry, template } = found;
  const src = parseSource(entry.id)!;
  return (
    <HubShell>
      <section>
        <p className="note">Template from <a href={pagePath(src)}>{entry.displayName ?? entry.name}</a></p>
        <h1 style={{ marginTop: 8 }}>{template.name}</h1>
        <p className="lede">{template.description || entry.description || "A project to start from."}</p>
        <div className="pills" style={{ marginTop: 22 }}>
          <a className="d-btn" href={`/app?template=${encodeURIComponent(template.slug)}`}>Start a project with it</a>
          <a className="d-btn ghost" href={pagePath(src)}>About the package</a>
        </div>
        {!entry.reviewed && <p className="note" style={{ marginTop: 12 }}>Listed by its author. Noveo hasn't reviewed it.</p>}
      </section>
      <section aria-labelledby="perms">
        <h2 id="perms">What its package may do</h2>
        <div style={{ marginTop: 14 }}><Permissions e={entry} /></div>
      </section>
    </HubShell>
  );
}
