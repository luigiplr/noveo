"use client";
// The /packages list. The site is a static export (next.config output "export"), so the page is
// prerendered with the index as it was at build, and this applies the URL's ?q=&type=&sort=&page=
// in the browser, then swaps in the hub's current index (hub.noveo.dev allows noveo.dev's
// origin). Every filter is still a plain link or a GET form, so each view has its own URL.
import { useEffect, useState } from "react";
import { HUB, loadIndex, queryFrom, queryIndex, recentlyPublished, SORTS, type IndexEntry, type Query } from "@/ext/hubIndex";
import { PART_KINDS } from "@/ext/manifest";
import { kindLabel, PackageCard } from "./HubShell";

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

export function PackagesBrowser({ initial }: { initial: IndexEntry[] }) {
  const [all, setAll] = useState(initial);
  const [q, setQ] = useState<Query>({});

  useEffect(() => {
    setQ(queryFrom(new URLSearchParams(location.search)));
    const ctl = new AbortController();
    loadIndex({ base: HUB, signal: ctl.signal }).then((r) => setAll(r.entries), () => {});
    return () => ctl.abort();
  }, []);

  const res = queryIndex(all, q);
  const recent = q.q || q.type || (q.page ?? 1) > 1 ? [] : recentlyPublished(all, 8);

  return (
    <>
      {recent.length > 0 && (
        <section aria-labelledby="recent">
          <h2 id="recent">Recently published</h2>
          <div className="strip" style={{ marginTop: 16 }}>{recent.map((e) => <PackageCard key={e.id} e={e} />)}</div>
        </section>
      )}

      <section aria-labelledby="all">
        <h2 id="all">All packages <span className="note mono">{res.total.toLocaleString("en")}</span></h2>
        <form className="search" method="get" action="/packages" role="search" style={{ marginTop: 16 }}>
          <input key={q.q ?? ""} type="search" name="q" defaultValue={q.q ?? ""} placeholder="Search by name, description or author" aria-label="Search packages" />
          <select key={q.sort ?? "downloads"} name="sort" defaultValue={q.sort ?? "downloads"} aria-label="Sort">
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
    </>
  );
}
