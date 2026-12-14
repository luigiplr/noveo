// What App.tsx shows of packages, kept here so its own edits stay small: the top bar's button,
// the dialogs (gallery, update review), install and template links acted on once the app is up,
// the registries kept in step with what's installed, and packages' panes as right-hand tabs.
import { useEffect, useMemo } from "react";
import { Blocks, Puzzle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { extensionPanes, syncContributions, type ExtensionPane as Pane } from "@/ext/contributions";
import { clearPendingLink, usePendingLink } from "@/ext/deepLink";
import { openPackages, useHub, useInstalled, usePackagesDialog } from "@/ext/ui";
import { setPaneTitle } from "@/ui/popout";
import { openWpDialog } from "@/wp/dialogs";
import { PopoutSlot } from "../PopoutPane";
import { isFirstVisit, useWelcomePhase } from "../Welcome";
import { lazyDialog, OnceOpen } from "../lazyDialog";
import { ExtensionPane } from "./ExtensionPane";

// The gallery and the update review load the first time one opens (or when the tab is idle).
const PackagesDialog = lazyDialog(() => import("./PackagesDialog").then((m) => m.PackagesDialog));
const UpdateDialog = lazyDialog(() => import("./UpdateDialog").then((m) => m.UpdateDialog));

/** The top bar's Packages button: only once there is something to show, installed or on the hub. */
export function PackagesButton() {
  const installed = useInstalled();
  const hub = useHub(true);
  const waiting = installed?.some((e) => e.pending);
  if (!installed?.length && !hub.entries?.length) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 text-muted-foreground hover:text-foreground" onPointerEnter={PackagesDialog.preload} onFocus={PackagesDialog.preload} onClick={() => openPackages(waiting ? { kind: "gallery", shelf: "updates" } : undefined)} aria-label="Packages">
          <Blocks className="size-4" />
          {waiting && <StatusDot tone="warn" label="An update needs a look" className="absolute top-1.5 right-1.5" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>Packages</TooltipContent>
    </Tooltip>
  );
}

/** The package dialogs, and the install or template link the page was opened with. */
export function PackageDialogs() {
  const link = usePendingLink();
  // A first visit's welcome asks what you're building and answers a stack link itself (WelcomeBuild.tsx).
  const welcome = useWelcomePhase();
  const welcomeTakesStack = link?.kind === "stack" && isFirstVisit() && welcome !== "closed";
  useEffect(() => syncContributions(), []);
  useEffect(() => {
    if (!link || welcomeTakesStack) return;
    if (link.kind === "install") openPackages({ kind: "package", spec: link.spec, install: true });
    else if (link.kind === "stack") openWpDialog({ kind: "new", stack: link.id });
    else openWpDialog({ kind: "new", template: link.slug });
    clearPendingLink();
  }, [link, welcomeTakesStack]);
  const { open, review } = usePackagesDialog();
  return (
    <>
      <OnceOpen open={open} preload={PackagesDialog.preload}><PackagesDialog /></OnceOpen>
      <OnceOpen open={review !== null} preload={UpdateDialog.preload}><UpdateDialog /></OnceOpen>
    </>
  );
}

/** Enabled packages' panes; null until the installed list has loaded. */
export function useExtensionPanes(): Pane[] | null {
  const installed = useInstalled();
  const panes = useMemo(() => (installed ? extensionPanes(installed) : null), [installed]);
  useEffect(() => { for (const p of panes ?? []) setPaneTitle(p.key, p.title); }, [panes]);
  return panes;
}

/** Each pane's tab, for the right-hand header. */
export const paneTabs = (panes: Pane[] | null): Array<[Pane["key"], string, LucideIcon]> => (panes ?? []).map((p) => [p.key, p.title, Puzzle]);

/** Each pane in a slot that can pop out like the built-in ones. */
export function ExtensionPaneSlots({ panes, tab, popped }: { panes: Pane[] | null; tab: string; popped: (id: Pane["key"]) => boolean }) {
  return (
    <>
      {(panes ?? []).map((p) => (
        <PopoutSlot key={p.key} id={p.key} className="absolute inset-0" hidden={tab !== p.key}>
          <ExtensionPane pane={p} active={tab === p.key || popped(p.key)} />
        </PopoutSlot>
      ))}
    </>
  );
}
