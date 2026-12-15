// Pieces the package surfaces share: a package's mark, what it may do, what it adds, and a
// short facts table. Used by the gallery, a package's page, the permission sheet, the update
// review and Settings › Packages.
import type { ReactNode } from "react";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Check from "lucide-react/icons/check";
import Plus from "lucide-react/icons/plus";
import { Badge } from "@/components/ui/badge";
import { initialOf, permissionLine } from "@/plugins/describe";
import { PERMISSIONS, type Permission } from "@/plugins/manifest";
import { cn } from "@/ui/utils";

/** A package's mark: its initial on a tile, the same for every package whatever it ships. */
export function PluginMark({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-lg border bg-surface text-ui font-medium text-foreground/80", className)}>
      {initialOf(name)}
    </span>
  );
}

/** "It can": each permission in plain words, hosts named. */
export function PermissionList({ permissions, net, fresh }: { permissions: readonly Permission[] | readonly string[]; net: string[]; fresh?: (key: string) => boolean }) {
  const known = (permissions as readonly string[]).filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p));
  if (!known.length) return <p className="text-xs text-muted-foreground">Nothing beyond what it adds.</p>;
  return (
    <ul className="space-y-2">
      {known.map((p) => {
        const line = permissionLine(p, net);
        const isNew = fresh?.(p);
        return (
          <li key={p} className="flex items-start gap-2.5">
            {isNew ? <Plus className="mt-0.5 size-3.5 shrink-0 text-warn-text" /> : <Check className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
            <div className="min-w-0">
              <p className="text-ui">{line.label}{isNew && <Badge variant="warn" className="ml-2 align-middle">New</Badge>}</p>
              <p className="text-xs text-muted-foreground">{line.detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A small heading inside a package view. */
export function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-2xs font-medium text-muted-foreground">{children}</h3>;
}

/** Label and value rows: version, licence, integrity. */
export function Facts({ rows }: { rows: Array<[string, ReactNode] | null | false | undefined> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
      {rows.filter((r): r is [string, ReactNode] => !!r).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 truncate text-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Links out, each opening a new tab. */
export function OutLinks({ links }: { links: Array<{ label: string; href: string }> }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {links.map((l) => (
        <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          {l.label}<ArrowUpRight className="size-3" />
        </a>
      ))}
    </div>
  );
}

/** "Nov 21" for this year, "Nov 21, 2025" before. */
export function shortDate(iso: string | number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

/** 2300 → "2.3k". */
export const compact = (n: number) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
