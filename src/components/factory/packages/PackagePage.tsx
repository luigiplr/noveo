// One package's page inside the Packages dialog: what it is, what it adds, what it may do, and
// where its code lives, from the hub's listing (or the installed copy). Install opens the
// permission sheet, which checks the exact version first; an install link opens it at once.
import { useEffect, useState } from "react";
import { ArrowLeft, Check, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { contributionLines, countOf, partName, partSummary, sourceLinks, titleOf } from "@/ext/describe";
import type { IndexEntry } from "@/ext/hubIndex";
import { packageId, pagePath, parseSource } from "@/ext/source";
import type { InstalledPackage } from "@/ext/store";
import { newerListing } from "@/ext/updates";
import { closePackages, reviewUpdate } from "@/ext/ui";
import { openSettingsPage } from "./openSettings";
import { compact, Facts, Heading, OutLinks, PackageMark, PermissionList, shortDate } from "./common";
import { InstallSheet } from "./InstallSheet";
import { UpdateButton } from "./UpdateButton";

export function PackagePage({ spec, autoInstall, entries, installed, onBack }: {
  spec: string;
  autoInstall?: boolean;
  entries: IndexEntry[] | null;
  installed: InstalledPackage[] | null;
  onBack: () => void;
}) {
  const src = parseSource(spec);
  const id = src ? packageId(src) : spec;
  const listed = entries?.find((e) => e.id === id) ?? null;
  const mine = installed?.find((e) => e.id === id) ?? null;
  const [sheet, setSheet] = useState(false);
  // An install link opens the sheet once the installed list is in (not for one already here);
  // the sheet still asks before anything is kept.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!autoInstall || asked || !installed) return;
    setAsked(true);
    if (!mine) setSheet(true);
  }, [autoInstall, asked, installed, mine]);
  // A link pinned to a version installs that version; otherwise the listing's pin.
  const installSpec = parseSource(spec, { pinned: true }) ? spec : listed?.source ?? spec;

  const name = listed ? titleOf(listed) : mine ? titleOf(mine.manifest) : id.replace(/^(npm|git):(github\.com\/)?/, "");
  const description = listed?.description ?? mine?.manifest.description ?? "";
  const version = mine?.version ?? listed?.version;
  const permissions = mine ? mine.grant.permissions : listed?.permissions ?? [];
  const net = mine ? mine.grant.net : listed?.net ?? [];
  const adds = mine
    ? [...contributionLines(mine.manifest.contributes), ...partSummary(mine.parts).map(([k, n]) => countOf(k, n))]
    : listed ? partSummary(listed.parts).map(([k, n]) => countOf(k, n)) : [];
  const names = mine ? [...mine.parts.skills, ...mine.parts.templates].map(partName) : listed?.templates.map((t) => t.name) ?? [];
  const runsCode = mine ? mine.parts.extensions.length > 0 : (listed?.parts.extensions ?? 0) > 0;
  const newer = mine ? newerListing(mine, entries) : null;
  const links = [
    ...sourceLinks(mine?.source ?? listed?.source ?? spec, mine?.manifest ?? (listed ? { homepage: listed.homepage, repository: listed.repository } : undefined)),
    ...(src ? [{ label: "Listing", href: `https://noveo.dev${pagePath(src)}` }] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b pr-12 pl-2">
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-muted-foreground" onClick={onBack}>
          <ArrowLeft className="size-3.5" /> Packages
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-6 px-5 py-6 sm:px-8">
          <header className="flex flex-wrap items-start gap-4">
            <PackageMark name={name} className="size-12 rounded-xl text-heading" />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-heading font-medium tracking-tight">{name}</h2>
              {description && <p className="text-ui text-muted-foreground">{description}</p>}
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                <span className="font-mono">{listed?.name ?? mine?.name ?? id}</span>
                {version && <><span aria-hidden>·</span><span>{version}</span></>}
                {listed?.author && <><span aria-hidden>·</span><span>by {listed.author}</span></>}
                {!!listed?.downloads && <><span aria-hidden>·</span><span className="tabular-nums">{compact(listed.downloads)} a month</span></>}
                {listed?.reviewed && <Badge variant="ok" className="ml-1"><ShieldCheck /> Reviewed</Badge>}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 max-sm:w-full">
              {mine ? (
                mine.pending ? <Button className="max-sm:flex-1" onClick={() => reviewUpdate(mine.id)}>Review update</Button>
                : newer ? <UpdateButton id={mine.id} primary className="max-sm:flex-1" />
                : (
                  <>
                    <Badge variant="muted" className="h-8 px-2.5"><Check /> Installed</Badge>
                    <Button variant="outline" className="max-sm:flex-1" onClick={() => { closePackages(); openSettingsPage("packages"); }}>Manage</Button>
                  </>
                )
              ) : (
                <Button className="max-sm:flex-1" disabled={listed ? !listed.compatible : false} onClick={() => setSheet(true)}>Install</Button>
              )}
            </div>
          </header>

          {listed && !listed.compatible && !mine && <p className="text-xs text-warn-text">This version needs a newer Noveo.</p>}

          {adds.length > 0 && (
            <section className="space-y-2">
              <Heading>What it adds</Heading>
              <ul className="space-y-1 text-ui">{adds.map((a) => <li key={a}>{a}</li>)}</ul>
              {names.length > 0 && <p className="text-xs text-muted-foreground">{names.join(", ")}</p>}
            </section>
          )}

          <section className="space-y-2.5">
            <Heading>{mine ? "It may" : "It asks to"}</Heading>
            <PermissionList permissions={permissions} net={net} />
            {runsCode && <p className="text-xs text-muted-foreground">It runs in its own sandbox. It can't see your other keys, other projects or this browser's storage.</p>}
          </section>

          <section className="space-y-3 border-t pt-5">
            <Facts rows={[
              version ? ["Version", version] : null,
              listed?.published ? ["Updated", shortDate(listed.published)] : mine ? ["Installed", shortDate(mine.installedAt)] : null,
              ["Licence", listed?.license ?? mine?.manifest.license ?? "None stated"],
              !listed?.reviewed && ["Review", "Made by its author, not reviewed by Noveo"],
            ]} />
            <OutLinks links={links} />
          </section>
        </div>
      </div>
      <InstallSheet spec={installSpec} open={sheet} onOpenChange={setSheet} />
    </div>
  );
}
