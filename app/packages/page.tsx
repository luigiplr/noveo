// noveo.dev/packages: the package catalog. Search, the type filter, the sort and the page are
// the URL (?q=&type=&sort=&page=), so every view is a real, linkable page. Server-rendered from
// the hub index (src/landing/hub/data.ts), refreshed on the revalidate below.
import { queryFrom, queryIndex, recentlyPublished, SORTS, type Query } from "@/ext/hubIndex";
import { PART_KINDS } from "@/ext/manifest";
import { hubEntries } from "@/landing/hub/data";
import { HubShell, kindLabel, PackageCard } from "@/landing/hub/HubShell";

export const revalidate = 1800;

type Search = Promise<Record<string, string | string[] | undefined>>;

const SORT_LABEL: Record<(typeof SORTS)[number], string> = { downloads: "Most downloads", recent: "Recently published", az: "A–Z" };

function href(q: Query, patch: Partial<Query>) {
  const next = { ...q, ...patch };
  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  if (next.type) p.set("type", next.type);
  if (next.sort && next.sort !== "downloads") p.set("sort", next.sort);
  if (next.page && next.page > 1) p.set("page", String(next.page));
  const s = p.toString();
  return `/packages${s ? `?${s}` : ""}`;
}

export async function generateMetadata({ searchParams }: { searchParams: Search }) {
  const q = queryFrom(await searchParams);
  const title = q.type ? `${kindLabel(q.type)} for Noveo` : "Packages for Noveo";
  return {
    title: `${title}${q.page && q.page > 1 ? ` · page ${q.page}` : ""}`,
    description: "Extensions, skills, templates, prompts and themes for Noveo, listed by their authors. Install one with a link.",
    alternates: { canonical: href({ type: q.type, page: q.page }, {}) },
    // A search result isn't a page of its own.
    ...(q.q ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function Packages({ searchParams }: { searchParams: Search }) {
  const q = queryFrom(await searchParams);
  const all = await hubEntries();
  const res = queryIndex(all, q);
  const recent = q.q || q.type || (q.page ?? 1) > 1 ? [] : recentlyPublished(all, 8);
  return (
    <HubShell>
      <section>
        <h1>Packages</h1>
        <p className="lede">Extensions, skills, templates, prompts and themes for Noveo. Each is made by its author and installs with a link. Noveo asks you before it reaches anything.</p>
      </section>

      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent">Recently published</h2>
          <div className="strip" style={{ marginTop: 16 }}>{recent.map((e) => <PackageCard key={e.id} e={e} />)}</div>
        </section>
      )}

      <section aria-labelledby="all">
        <h2 id="all">All packages <span className="note mono">{res.total.toLocaleString("en")}</span></h2>
        <form className="search" method="get" action="/packages" role="search" style={{ marginTop: 16 }}>
          <input type="search" name="q" defaultValue={q.q ?? ""} placeholder="Search by name, description or author" aria-label="Search packages" />
          <select name="sort" defaultValue={q.sort ?? "downloads"} aria-label="Sort">
            {SORTS.map((s) => <option key={s} value={s}>{SORT_LABEL[s]}</option>)}
          </select>
          {q.type && <input type="hidden" name="type" value={q.type} />}
          <button className="d-btn" type="submit">Search</button>
        </form>
        <nav className="pills" aria-label="Type" style={{ marginTop: 14 }}>
          <a className="pill" href={href(q, { type: undefined, page: 1 })} aria-current={!q.type ? "page" : undefined}>All</a>
          {PART_KINDS.map((k) => <a key={k} className="pill" href={href(q, { type: k, page: 1 })} aria-current={q.type === k ? "page" : undefined}>{kindLabel(k)}</a>)}
        </nav>
        {res.entries.length ? (
          <div className="grid" style={{ marginTop: 20 }}>{res.entries.map((e) => <PackageCard key={e.id} e={e} />)}</div>
        ) : (
          <p className="note" style={{ marginTop: 20 }}>{all.length ? "Nothing matches that." : "No packages yet. Publish one with the noveo-package keyword or GitHub topic."}</p>
        )}
        {res.pages > 1 && (
          <nav className="pages" aria-label="Pages" style={{ marginTop: 24 }}>
            {res.page > 1 && <a className="pill" rel="prev" href={href(q, { page: res.page - 1 })}>Previous</a>}
            <span>Page {res.page} of {res.pages}</span>
            {res.page < res.pages && <a className="pill" rel="next" href={href(q, { page: res.page + 1 })}>Next</a>}
          </nav>
        )}
      </section>
    </HubShell>
  );
}
