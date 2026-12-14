// The public package pages' frame, in the homepage's look and with its own pieces: the .landing
// root and styles (landingCss.ts), its nav with the mark, the GitHub link and Start building,
// its ridges at dusk, and its footer. Server-rendered; the catalog's filters are the only script.
import type { ReactNode } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import { siGithub } from "simple-icons";
import { Mark } from "@/components/factory/Mark";
import type { IndexEntry } from "@/ext/hubIndex";
import { PART_KINDS, PERMISSION_TEXT, type Permission } from "@/ext/manifest";
import { CSS } from "../landingCss";
import { HUB_CSS } from "./hubCss";
import { kindLabel, kindOne, KindTile } from "./cards";

export { kindLabel } from "./cards";

const GITHUB = "https://github.com/luigiplr/noveo";
export const GUIDE = `${GITHUB}/blob/main/docs/packages.md`;
/** The homepage's sections (Landing.tsx SECTIONS), reached from here, with Packages among them. */
const LINKS: Array<[string, string]> = [["/#how", "How it works"], ["/#inside", "Inside"], ["/#models", "Models"], ["/#deploy", "Deploy"], ["/packages", "Packages"], ["/#privacy", "Privacy"]];

const ARROW = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg>;

export function HubShell({ children }: { children: ReactNode }) {
  return (
    <div className="landing dusk hub" data-tone="dark">
      <style dangerouslySetInnerHTML={{ __html: CSS + HUB_CSS }} />
      <a className="skip" href="#main">Skip to content</a>
      <nav className="d-nav" aria-label="Main">
        <a className="d-logo" href="/" aria-label="noveo.dev home">
          <span className="d-mark" aria-hidden="true"><Mark className="d-mark-svg" color /></span>
          <span aria-hidden="true">noveo<b>.</b>dev</span>
        </a>
        <div className="d-links">
          {LINKS.map(([href, label]) => <a key={href} href={href} aria-current={href === "/packages" ? "page" : undefined}>{label}</a>)}
        </div>
        <div className="d-actions">
          <a className="d-gh" href={GITHUB} target="_blank" rel="noopener" aria-label="Noveo on GitHub">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={siGithub.path} /></svg>
          </a>
          <a className="d-btn fun" href="/app">Start building<span className="arr" aria-hidden="true">{ARROW}{ARROW}</span></a>
        </div>
      </nav>
      {children}
      <footer className="d-foot">
        <span>Packages are made by their authors. Noveo reviews only the ones marked Reviewed. · <span className="hub-ca">Proudly built in Canada <svg className="d-leaf" viewBox="0 0 24 24" role="img" aria-label="maple leaf"><path d="M12 2 10.4 5.6 8.7 4.8l.4 4.6-2.6-2.2-.6 1.8-2.6-.4.9 2.7-1.6.8 4.3 3.5-.7 1.9 4-.7v4.6h1.6v-4.6l4 .7-.7-1.9 4.3-3.5-1.6-.8.9-2.7-2.6.4-.6-1.8-2.6 2.2.4-4.6-1.7.8Z" /></svg></span></span>
        <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href={GITHUB} target="_blank" rel="noopener">GitHub</a></nav>
      </footer>
    </div>
  );
}

/** The homepage's ridges (Landing.tsx), as a band at the foot of the sky. */
const RIDGES = [
  ["M0 630C110 600 190 618 300 590C400 565 470 605 590 578C700 554 770 522 880 556C990 590 1080 548 1190 566C1290 582 1370 556 1440 570V900H0Z", "#8a96a6"],
  ["M0 680C90 660 170 630 280 654C390 678 450 640 560 658C680 678 760 630 870 618C980 606 1050 660 1160 644C1270 628 1350 666 1440 648V900H0Z", "#66788c"],
  ["M0 738C120 710 210 730 330 700C430 676 520 720 640 710C760 700 830 670 950 692C1070 714 1150 680 1260 698C1340 710 1400 698 1440 704V900H0Z", "#43576b"],
  ["M0 800C100 786 200 760 320 776C440 792 520 760 640 770C770 782 860 746 980 760C1100 774 1200 750 1310 764C1370 772 1410 766 1440 768V900H0Z", "#27384a"],
  ["M0 862C140 840 260 856 400 834C540 812 640 848 780 840C920 832 1020 812 1160 830C1280 846 1370 830 1440 836V900H0Z", "#0a0b0c"],
] as const;
const STARS: Record<"catalog" | "detail", Array<[string, number, number]>> = {
  catalog: [["12%", 120, 0.7], ["78%", 90, 0.5], ["64%", 210, 0.4], ["30%", 260, 0.45]],
  detail: [["14%", 130, 0.6], ["82%", 170, 0.5]],
};

/** The dusk sky at the top of a page: a tall one for the catalog, a shorter one for a package. */
export function Sky({ kind, children }: { kind: "catalog" | "detail"; children: ReactNode }) {
  return (
    <header className={`hub-sky ${kind}`}>
      <svg className="hub-ridges" viewBox="0 500 1440 400" preserveAspectRatio="none" aria-hidden="true">
        {RIDGES.slice(kind === "detail" ? 1 : 0).map(([d, fill]) => <path key={fill} d={d} fill={fill} />)}
      </svg>
      {STARS[kind].map(([left, top, opacity]) => <span key={left} className="hub-star" style={{ left, top, opacity }} aria-hidden="true" />)}
      {children}
    </header>
  );
}

/** A package or template page's head on the sky: where it is, its name, what it says, its tags and buttons. */
export function DetailHead({ crumbs, here, hereMono, title, lede, tags, actions }: {
  crumbs: Array<[string, string]>; here: string; hereMono?: boolean; title: string; lede?: string; tags: ReactNode; actions: ReactNode;
}) {
  return (
    <div className="hub-wrap hub-head">
      <nav className="hub-crumbs" aria-label="Breadcrumb">
        {crumbs.map(([href, label]) => <span key={href} style={{ display: "contents" }}><a href={href}>{label}</a><span aria-hidden="true">/</span></span>)}
        <span className={hereMono ? "mono" : undefined} aria-current="page">{here}</span>
      </nav>
      <div className="hub-head-row">
        <div>
          <h1 className="serif">{title}</h1>
          {lede && <p>{lede}</p>}
          <div className="hub-tags">{tags}</div>
        </div>
        <div className="hub-btns">{actions}</div>
      </div>
    </div>
  );
}

/** What a kind of part is, in the words of docs/packages.md. */
const KIND_SAYS: Record<string, string> = {
  templates: "A project to start from.",
  skills: "Guidance the agent reads when a task calls for it.",
  prompts: "Slash commands for the chat.",
  themes: "Colours and fonts for the apps you build.",
  extensions: "Tools for the agent. They run in a sandbox and ask before reaching anything.",
};

/** What's in a package, from the index: each template by name, and the other kinds by count. */
export function PartsList({ e, skipTemplate }: { e: IndexEntry; skipTemplate?: string }) {
  const rows: ReactNode[] = [];
  for (const k of PART_KINDS) {
    if (!e.parts[k]) continue;
    if (k === "templates" && e.templates.length) {
      for (const t of e.templates) {
        if (t.slug === skipTemplate) continue;
        rows.push(
          <div key={t.slug} className="hub-part"><KindTile kind="templates" small />
            <div><b>Template: <a href={`/templates/${t.slug}`}>{t.name}</a></b>{t.description && <p>{t.description}</p>}</div></div>,
        );
      }
      continue;
    }
    const n = e.parts[k];
    rows.push(
      <div key={k} className="hub-part"><KindTile kind={k} small />
        <div><b>{n === 1 ? `1 ${kindOne(k)}` : `${n} ${kindLabel(k).toLowerCase()}`}</b><p>{KIND_SAYS[k]}</p></div></div>,
    );
  }
  if (!rows.length) return <div className="hub-card"><div className="hub-part"><p>Nothing Noveo can use yet.</p></div></div>;
  return <div className="hub-card">{rows}</div>;
}

/** What a package may do, in plain words. Without extensions it runs no code at all. */
export function Permissions({ e }: { e: Pick<IndexEntry, "permissions" | "net" | "parts"> }) {
  if (!e.parts.extensions) return <p className="say">Nothing beyond its files. It has no extension, so it never runs code or reaches the network.</p>;
  if (!e.permissions.length) return <p className="say">Its extensions ask for nothing beyond their own sandbox.</p>;
  return (
    <ul className="hub-perms">
      {e.permissions.map((p) => {
        const t = PERMISSION_TEXT[p as Permission];
        return t ? <li key={p}>{t.label}<span>{p === "net" && e.net.length ? `${t.detail} ${e.net.join(", ")}` : t.detail}</span></li> : null;
      })}
    </ul>
  );
}

/** A package or template page the index doesn't list (yet): a static export needs a page here. */
export function NotListed({ what }: { what: "package" | "template" }) {
  return (
    <HubShell>
      <Sky kind="detail">
        <DetailHead crumbs={[["/packages", "Packages"]]} here="Not listed" title={`This ${what} isn't listed`}
          lede="It may be new and not indexed yet, or it was taken down." tags={null}
          actions={<a className="d-btn big" href="/packages">See all packages</a>} />
      </Sky>
      <main id="main" />
    </HubShell>
  );
}
