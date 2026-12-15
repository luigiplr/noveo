"use client";
// The /packages catalog's moving parts. The site is a static export (next.config output
// "export"), so the page is prerendered with the index as it was at build, and these apply the
// URL's ?q=&type=&sort=&page= in the browser, then swap in the hub's current index
// (hub.noveo.dev allows noveo.dev's origin). Every filter is still a plain link or a GET form,
// so each view has its own URL.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { HUB, loadIndex, queryFrom, queryIndex, SORTS, type IndexEntry, type Query } from "@/plugins/hubIndex";
import type { PartKind } from "@/plugins/manifest";
import { allTemplates, kindLabel, PackageCard, TemplateCard, variantOf } from "./cards";

const SORT_LABEL: Record<(typeof SORTS)[number], string> = { downloads: "Popular", recent: "New", az: "A–Z" };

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

/** The query in the address, read once the page is in the browser (the prerender has none). */
function useUrlQuery() {
  const search = useSyncExternalStore(noSubscribe, () => location.search, () => null);
  return useMemo<Query>(() => (search === null ? {} : queryFrom(new URLSearchParams(search))), [search]);
}
const noSubscribe = () => () => {};

/** The search box and the kind pills, on the sky. */
/** `kinds` comes from the server page (PART_KINDS): manifest.ts builds zod schemas, kept off the client. */
export function CatalogControls({ kinds }: { kinds: readonly PartKind[] }) {
  const q = useUrlQuery();
  return (
    <>
      <form className="hub-search" method="get" action="/packages" role="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
        <input key={q.q ?? ""} type="search" name="q" defaultValue={q.q ?? ""} placeholder="Search packages" aria-label="Search packages" enterKeyHint="search" />
        {q.type && <input type="hidden" name="type" value={q.type} />}
        {q.sort && q.sort !== "downloads" && <input type="hidden" name="sort" value={q.sort} />}
      </form>
      <nav className="hub-kinds" aria-label="Kinds">
        <a className="hub-pill" href={href(q, { type: undefined, page: 1 })} aria-current={!q.type ? "page" : undefined}>All</a>
        {kinds.map((k) => <a key={k} className="hub-pill" href={href(q, { type: k, page: 1 })} aria-current={q.type === k ? "page" : undefined}>{kindLabel(k)}</a>)}
      </nav>
    </>
  );
}

export function PackagesBrowser({ initial }: { initial: IndexEntry[] }) {
  const q = useUrlQuery();
  const [all, setAll] = useState(initial);

  useEffect(() => {
    const ctl = new AbortController();
    loadIndex({ base: HUB, signal: ctl.signal }).then((r) => setAll(r.entries), () => {});
    return () => ctl.abort();
  }, []);

  if (!all.length) {
    return (
      <section className="hub-card hub-empty" aria-labelledby="none">
        <h2 id="none" className="serif">No packages yet</h2>
        <p>Packages show up here once their authors publish them. Yours could be the first.</p>
      </section>
    );
  }

  const res = queryIndex(all, q);
  const filtered = Boolean(q.q || q.type || (q.page ?? 1) > 1);
  const templates = filtered ? [] : allTemplates(all).slice(0, 6);

  return (
    <>
      {templates.length > 0 && (
        <section className="hub-sec" aria-labelledby="feat">
          <header>
            <h2 id="feat" className="serif">Templates to start from</h2>
            <a href={href(q, { type: "templates", page: 1 })}>All templates →</a>
          </header>
          <div className="hub-tpls">{templates.map((t) => <TemplateCard key={t.template.slug} item={t} variant={variantOf(t.template.slug)} />)}</div>
        </section>
      )}

      <section className="hub-sec" aria-labelledby="all">
        <header>
          <h2 id="all" className="serif" style={{ flex: 1 }}>
            {q.type ? kindLabel(q.type) : "Every package"}
            {filtered && <span className="hub-count muted"> · {res.total.toLocaleString("en")}</span>}
          </h2>
          <nav className="hub-pills" aria-label="Sort">
            {SORTS.map((s) => <a key={s} className="hub-pill" href={href(q, { sort: s, page: 1 })} aria-current={(q.sort ?? "downloads") === s ? "page" : undefined}>{SORT_LABEL[s]}</a>)}
          </nav>
        </header>
        {res.entries.length ? (
          <div className="hub-pkgs">{res.entries.map((e) => <PackageCard key={e.id} e={e} />)}</div>
        ) : (
          <div className="hub-card hub-empty">
            <p>Nothing matches that.</p>
            <a className="d-btn ghost" href="/packages">Show every package</a>
          </div>
        )}
        {res.pages > 1 && (
          <nav className="hub-pages" aria-label="Pages">
            {res.page > 1 && <a className="hub-pill" rel="prev" href={href(q, { page: res.page - 1 })}>Previous</a>}
            <span>Page {res.page} of {res.pages}</span>
            {res.page < res.pages && <a className="hub-pill" rel="next" href={href(q, { page: res.page + 1 })}>Next</a>}
          </nav>
        )}
      </section>
    </>
  );
}
