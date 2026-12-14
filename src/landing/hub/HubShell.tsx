// The public package pages' frame: the landing page's look, a way home and into the app, and
// the one honest line about what a listing is. Server-rendered, no script.
import type { ReactNode } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import type { IndexEntry } from "@/ext/hubIndex";
import { PERMISSION_TEXT, type Permission } from "@/ext/manifest";
import { installLink, pagePath, parseSource } from "@/ext/source";
import { HUB_CSS } from "./hubCss";

export function HubShell({ children }: { children: ReactNode }) {
  return (
    <div className="hub">
      <style dangerouslySetInnerHTML={{ __html: HUB_CSS }} />
      <header className="top">
        <a href="/" className="brand">Noveo</a>
        <nav className="pills" aria-label="Site">
          <a className="pill" href="/packages">Packages</a>
          <a className="d-btn" href="/app">Open the app</a>
        </nav>
      </header>
      <main className="wrap">{children}</main>
      <footer>
        Packages are listed by their authors and aren't reviewed by Noveo, unless marked Reviewed. Their parts run in a sandbox and ask before reaching anything.
      </footer>
    </div>
  );
}

/** A package or template page the index doesn't list (yet): a static export needs a page here. */
export function NotListed({ what }: { what: "package" | "template" }) {
  return (
    <HubShell>
      <section>
        <h1>This {what} isn't listed</h1>
        <p className="lede">It may be new and not indexed yet, or it was taken down. <a href="/packages">See all packages</a>.</p>
      </section>
    </HubShell>
  );
}

const KIND_LABEL: Record<string, string> = { extensions: "Extensions", skills: "Skills", templates: "Templates", prompts: "Prompts", themes: "Themes" };
export const kindLabel = (k: string) => KIND_LABEL[k] ?? k;

/** One package in a listing: what it is, what it has, and its install link to copy. */
export function PackageCard({ e }: { e: IndexEntry }) {
  const src = parseSource(e.id);
  return (
    <article className="card">
      <h3><a href={src ? pagePath(src) : "/packages"}>{e.displayName ?? e.name}</a></h3>
      <p>{e.description || "No description."}</p>
      <div className="meta">
        {e.reviewed && <span className="tag">Reviewed</span>}
        {e.types.map((t) => <span key={t}>{kindLabel(t)} {e.parts[t]}</span>)}
        {e.author && <span>by {e.author}</span>}
        {e.downloads > 0 && <span>{e.downloads.toLocaleString("en")} a month</span>}
      </div>
      {src && <input className="copy" readOnly value={installLink(src)} aria-label={`Install link for ${e.name}`} />}
    </article>
  );
}

/** What a package's extensions may do, in plain words. */
export function Permissions({ e }: { e: Pick<IndexEntry, "permissions" | "net"> }) {
  if (!e.permissions.length) return <p className="note">Its extensions ask for nothing beyond their own sandbox.</p>;
  return (
    <ul className="perms">
      {e.permissions.map((p) => {
        const t = PERMISSION_TEXT[p as Permission];
        return t ? <li key={p}><strong>{t.label}</strong><span>{p === "net" && e.net.length ? `${t.detail} ${e.net.join(", ")}` : t.detail}</span></li> : null;
      })}
    </ul>
  );
}
