// noveo.dev/packages/npm/<name> (scoped names too) and /packages/git/github.com/<owner>/<repo>[/<subdir>]:
// one package. What it adds, what its extensions may do in plain words, its pin, licence and
// links, the install link, and where to report it. Text from the package (its description) is
// rendered as text, never as HTML. The site is a static export: every package in the index is
// prerendered at build, so a newly listed one gets its page with the next deploy.
import { PART_KINDS } from "@/ext/manifest";
import { installLink, pagePath, parseSource } from "@/ext/source";
import { entryById, hubEntries, idFromSegments, reportUrl, segmentsOf } from "@/landing/hub/data";
import { HubShell, kindLabel, NotListed, Permissions } from "@/landing/hub/HubShell";

type Params = Promise<{ name: string[] }>;

export async function generateStaticParams() {
  const all = await hubEntries();
  const params = [...new Map(all.map((e) => [e.id, { name: segmentsOf(e.id) }])).values()];
  // A static export needs at least one path. With an empty index this unlisted one renders the
  // 404 page (the page below calls notFound() for an id the index lacks).
  return params.length ? params : [{ name: ["npm", "_"] }];
}

export async function generateMetadata({ params }: { params: Params }) {
  const id = idFromSegments((await params).name);
  const e = id ? await entryById(id) : null;
  if (!e) return { title: "Package not listed · Noveo", robots: { index: false, follow: true } };
  const title = `${e.displayName ?? e.name} · Noveo package`;
  const description = (e.description || `A Noveo package by ${e.author ?? "its author"}.`).slice(0, 200);
  const path = pagePath(parseSource(e.id)!);
  return { title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, type: "website" } };
}

export default async function PackagePage({ params }: { params: Params }) {
  const id = idFromSegments((await params).name);
  const e = id ? await entryById(id) : null;
  if (!e) return <NotListed what="package" />;
  const src = parseSource(e.id)!;
  const link = installLink(src);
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

  return (
    <HubShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      <section>
        <p className="note mono">{e.id}</p>
        <h1 style={{ marginTop: 8 }}>{e.displayName ?? e.name}</h1>
        <p className="lede">{e.description || "No description."}</p>
        <div className="pills" style={{ marginTop: 22 }}>
          <a className="d-btn" href={link.replace("https://noveo.dev", "")}>Install in Noveo</a>
          {e.homepage && <a className="d-btn ghost" href={e.homepage} rel="nofollow noopener">Homepage</a>}
          {e.repository && <a className="d-btn ghost" href={e.repository} rel="nofollow noopener">Source</a>}
        </div>
        <input className="copy" readOnly value={link} aria-label="Install link" style={{ marginTop: 14, maxWidth: 520 }} />
        {!e.reviewed && <p className="note" style={{ marginTop: 12 }}>Listed by its author. Noveo hasn't reviewed it.</p>}
        {!e.compatible && <p className="note" style={{ marginTop: 6 }}>This version needs a newer Noveo.</p>}
      </section>

      <section aria-labelledby="adds">
        <h2 id="adds">What it adds</h2>
        <div className="meta" style={{ marginTop: 14, fontSize: 15 }}>
          {PART_KINDS.filter((k) => e.parts[k]).map((k) => <span key={k}>{kindLabel(k)} {e.parts[k]}</span>)}
          {!e.types.length && <span>Nothing Noveo can run yet.</span>}
        </div>
        {e.templates.length > 0 && (
          <div className="pills" style={{ marginTop: 14 }}>
            {e.templates.map((t) => <a key={t.slug} className="pill" href={`/templates/${t.slug}`}>{t.name}</a>)}
          </div>
        )}
      </section>

      <section aria-labelledby="perms">
        <h2 id="perms">What it may do</h2>
        <div style={{ marginTop: 14 }}><Permissions e={e} /></div>
        <p className="note" style={{ marginTop: 12 }}>Its extensions run in a sandbox. Noveo shows you this list and asks before installing.</p>
      </section>

      <section aria-labelledby="facts">
        <h2 id="facts">Details</h2>
        <dl className="facts" style={{ marginTop: 14 }}>
          <dt>Version</dt><dd className="mono">{e.version}</dd>
          <dt>Pinned to</dt><dd className="mono">{e.source}</dd>
          <dt>Licence</dt><dd>{e.license ?? "Not stated"}</dd>
          {e.author && <><dt>Author</dt><dd>{e.author}</dd></>}
          <dt>Published</dt><dd>{new Date(e.published).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" })}</dd>
          {src.kind === "npm" && <><dt>npm</dt><dd><a href={`https://www.npmjs.com/package/${src.name}`} rel="nofollow noopener">npmjs.com/package/{src.name}</a></dd></>}
          {e.downloads > 0 && <><dt>Downloads</dt><dd>{e.downloads.toLocaleString("en")} last month</dd></>}
        </dl>
        <p className="note" style={{ marginTop: 18 }}><a href={reportUrl(e)} rel="nofollow noopener">Report this package</a></p>
      </section>
    </HubShell>
  );
}

