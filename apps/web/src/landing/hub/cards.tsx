// The pieces the package pages share between the server pages and the catalog's client half:
// a package's card, a template's card and preview, and each kind's name and icon. No hooks and
// nothing heavy, so the catalog can import it without pulling in the page frame.
import Book from "lucide-react/icons/book";
import LayoutTemplate from "lucide-react/icons/layout-template";
import Palette from "lucide-react/icons/palette";
import Puzzle from "lucide-react/icons/puzzle";
import Slash from "lucide-react/icons/slash";
import type { LucideIcon } from "lucide-react";
import type { IndexEntry } from "@/plugins/hubIndex";
import type { PartKind } from "@/plugins/manifest";
import { installLink, pagePath, parseSource } from "@/plugins/source";
import { CopyLink } from "./CopyLink";

const KIND_LABEL: Record<string, string> = { tools: "Tools", skills: "Skills", commands: "Commands", templates: "Templates", design: "Design systems" };
export const kindLabel = (k: string) => KIND_LABEL[k] ?? k;
/** One of a kind, in lower case: "template", "skill". */
export const kindOne = (k: string) => (KIND_LABEL[k] ?? k).toLowerCase().replace(/s$/, "");

const KIND_ICON: Record<PartKind, LucideIcon> = { templates: LayoutTemplate, tools: Puzzle, skills: Book, commands: Slash, design: Palette };
/** The kind a package is best known by, for its icon: a template first, then what runs code. */
const KIND_ORDER: PartKind[] = ["templates", "tools", "skills", "commands", "design"];
export const mainKind = (e: Pick<IndexEntry, "types">) => KIND_ORDER.find((k) => e.types.includes(k)) ?? null;

export function KindTile({ kind, small }: { kind: PartKind | null; small?: boolean }) {
  const Icon = kind ? KIND_ICON[kind] : Puzzle;
  return <span className={small ? "hub-tile sm" : "hub-tile"} aria-hidden="true"><Icon strokeWidth={1.8} /></span>;
}

/** One package in the catalog: what it is, what it has, and its install link to copy. */
export function PackageCard({ e }: { e: IndexEntry }) {
  const src = parseSource(e.id);
  return (
    <article className="hub-card hub-pkg">
      <KindTile kind={mainKind(e)} />
      <div>
        <div>
          <h3>
            <a href={src ? pagePath(src) : "/plugins"}>{e.name}</a>
            {e.reviewed && <span className="hub-tag warm">Reviewed</span>}
          </h3>
          {e.description && <p>{e.description}</p>}
        </div>
        <div className="hub-meta">
          {e.author && <span>{e.author}</span>}
          <span className="mono">{e.version}</span>
          {e.types.map((t) => <span key={t} className="hub-tag">{kindOne(t)}</span>)}
        </div>
        {src && <CopyLink href={installLink(src)} label={`the install link for ${e.name}`} />}
      </div>
    </article>
  );
}

/**
 * A template's picture. The package's own image when it has one and this is its only template;
 * otherwise a plain drawing of a page in neutral tones, three layouts in turn, so it never
 * passes for a screenshot of something the template doesn't have.
 */
export function TemplatePreview({ image, variant = 0, large, label }: { image?: string; variant?: number; large?: boolean; label?: string }) {
  const cls = large ? "hub-preview lg" : "hub-preview";
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  if (image) return <div className={cls} {...a11y}><img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /></div>;
  const v = variant % 3;
  if (v === 1) {
    return (
      <div className={cls} style={{ flexDirection: "row" }} {...a11y}>
        <i className="dk" style={{ width: "24%", borderRadius: 7 }} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
          <i className="bx" style={{ height: large ? 64 : 44 }} />
          <div className="pv-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}><i className="bx" /><i className="bx" /></div>
        </div>
      </div>
    );
  }
  if (v === 2) {
    return (
      <div className={cls} style={{ padding: large ? "36px 56px" : "22px 34px" }} {...a11y}>
        <i className="hd" style={{ width: "80%", height: large ? 30 : 22 }} />
        {["100%", "92%", "86%", "58%"].map((w, n) => <i key={w} style={{ width: w, height: large ? 10 : 7, marginTop: n ? 0 : 8 }} />)}
      </div>
    );
  }
  return (
    <div className={cls} {...a11y}>
      <div className="pv-top"><i className="dk" style={{ width: large ? 84 : 56, height: large ? 10 : 8 }} /><span style={{ flex: 1 }} /><i className="dk" style={{ width: large ? 60 : 40, height: large ? 22 : 16, borderRadius: 999 }} /></div>
      <i className="hd" style={{ width: large ? "58%" : "70%", height: large ? 30 : 20, marginTop: large ? 18 : 10 }} />
      <i style={{ width: large ? "38%" : "46%", height: large ? 12 : 9 }} />
      <div className="pv-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: large ? 10 : 6 }}><i className="bx" /><i className="bx" /><i className="bx" /></div>
    </div>
  );
}

export type TemplateItem = { entry: IndexEntry; template: IndexEntry["templates"][number] };
/** The package's image stands for a template only when the package has just that one. */
export const templateImage = ({ entry }: TemplateItem) => (entry.templates.length === 1 ? imageUrl(entry) : undefined);

/**
 * A package's image as an address: the manifest names a file inside the package, so it's read from
 * jsDelivr at the exact version or commit the index pinned (its `source`), never a moving tag.
 */
export function imageUrl(e: Pick<IndexEntry, "image" | "source">): string | undefined {
  if (!e.image) return undefined;
  if (e.image.startsWith("https://")) return e.image;
  const s = parseSource(e.source);
  const path = e.image.replace(/^\.?\//, "");
  if (!s) return undefined;
  if (s.kind === "npm") return s.version ? `https://cdn.jsdelivr.net/npm/${s.name}@${s.version}/${path}` : undefined;
  return s.ref ? `https://cdn.jsdelivr.net/gh/${s.owner}/${s.repo}@${s.ref}${s.subdir ? `/${s.subdir}` : ""}/${path}` : undefined;
}

/** A template to start from: its picture, its name, and what it is. */
export function TemplateCard({ item, variant }: { item: TemplateItem; variant: number }) {
  const { entry, template } = item;
  return (
    <a className="hub-card hub-tpl" href={`/templates/${template.slug}`}>
      <div><TemplatePreview image={templateImage(item)} variant={variant} /></div>
      <div>
        <h3><span>{template.name}</span>{entry.reviewed && <span className="hub-tag warm">Reviewed</span>}</h3>
        {(template.description || entry.description) && <p>{template.description || entry.description}</p>}
      </div>
    </a>
  );
}

/** Every template in the index, most used packages first. */
export const allTemplates = (all: IndexEntry[]): TemplateItem[] =>
  [...all].sort((a, b) => Number(b.reviewed) - Number(a.reviewed) || b.downloads - a.downloads).flatMap((entry) => entry.templates.map((template) => ({ entry, template })));

/** A stable number for a slug, so a template keeps its drawing from page to page. */
export function variantOf(slug: string): number {
  let n = 7;
  for (let i = 0; i < slug.length; i++) n = (n * 31 + slug.charCodeAt(i)) >>> 0;
  return n;
}
