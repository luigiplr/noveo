// What App.tsx shows of packages, kept here so its own edits stay small: the top bar's button,
// the dialogs (gallery, update review), install and template links acted on once the app is up,
// the registries kept in step with what's installed, and packages' panes as right-hand tabs.
import { useEffect, useMemo } from "react";
import Blocks from "lucide-react/icons/blocks";
import Puzzle from "lucide-react/icons/puzzle";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { pluginPanes, syncContributions, type PluginPane as Pane } from "@/plugins/contributions";
import { clearPendingLink, usePendingLink } from "@/plugins/deepLink";
import { openSettingsPage } from "./openSettings";
import { openPlugins, useHub, useInstalled, usePluginsDialog } from "@/plugins/ui";
import { setPaneTitle } from "@/ui/popout";
import { openWpDialog } from "@/wp/dialogs";
import { PopoutSlot } from "../PopoutPane";
import { isFirstVisit, useWelcomePhase } from "../Welcome";
import { lazyDialog, OnceOpen } from "../lazyDialog";
import { PluginPane } from "./PluginPane";

// The gallery and the update review load the first time one opens (or when the tab is idle).
const PluginsDialog = lazyDialog(() => import("./PluginsDialog").then((m) => m.PluginsDialog));
const UpdateDialog = lazyDialog(() => import("./UpdateDialog").then((m) => m.UpdateDialog));

/** The top bar's Packages button: only once there is something to show, installed or on the hub. */
export function PluginsButton() {
  const installed = useInstalled();
  const hub = useHub(true);
  const waiting = installed?.some((e) => e.pending);
  if (!installed?.length && !hub.entries?.length) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 text-muted-foreground hover:text-foreground" onPointerEnter={PluginsDialog.preload} onFocus={PluginsDialog.preload} onClick={() => openPlugins(waiting ? { kind: "gallery", shelf: "updates" } : undefined)} aria-label="Plugins">
          <Blocks className="size-4" />
          {waiting && <StatusDot tone="warn" label="An update needs a look" className="absolute top-1.5 right-1.5" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>Plugins</TooltipContent>
    </Tooltip>
  );
}

/** The package dialogs, and the install or template link the page was opened with. */
export function PluginDialogs() {
  const link = usePendingLink();
  // A first visit's welcome asks what you're building and answers a stack link itself (WelcomeBuild.tsx).
  const welcome = useWelcomePhase();
  const welcomeTakesStack = link?.kind === "stack" && isFirstVisit() && welcome !== "closed";
  useEffect(() => syncContributions(), []);
  useEffect(() => {
    if (!link || link.kind === "github" || welcomeTakesStack) return;
    if (link.kind === "settings") {
      // A tick later: App, a parent, starts listening for it after this child's effect runs.
      // Cleared in the same tick, since clearing re-runs this effect and its cleanup.
      const t = setTimeout(() => { clearPendingLink(); openSettingsPage(link.page); }, 0);
      return () => clearTimeout(t);
    }
    if (link.kind === "install") openPlugins({ kind: "package", spec: link.spec, install: true });
    else if (link.kind === "stack") openWpDialog({ kind: "new", stack: link.id });
    else openWpDialog({ kind: "new", template: link.slug });
    clearPendingLink();
  }, [link, welcomeTakesStack]);
  const { open, review } = usePluginsDialog();
  return (
    <>
      <OnceOpen open={open} preload={PluginsDialog.preload}><PluginsDialog /></OnceOpen>
      <OnceOpen open={review !== null} preload={UpdateDialog.preload}><UpdateDialog /></OnceOpen>
    </>
  );
}

/** Enabled packages' panes; null until the installed list has loaded. */
export function usePluginPanes(): Pane[] | null {
  const installed = useInstalled();
  const panes = useMemo(() => (installed ? pluginPanes(installed) : null), [installed]);
  useEffect(() => { for (const p of panes ?? []) setPaneTitle(p.key, p.title); }, [panes]);
  return panes;
}

/** Each pane's tab, for the right-hand header. */
export const paneTabs = (panes: Pane[] | null): Array<[Pane["key"], string, LucideIcon]> => (panes ?? []).map((p) => [p.key, p.title, Puzzle]);

/** Each pane in a slot that can pop out like the built-in ones. */
export function PluginPaneSlots({ panes, tab, popped }: { panes: Pane[] | null; tab: string; popped: (id: Pane["key"]) => boolean }) {
  return (
    <>
      {(panes ?? []).map((p) => (
        <PopoutSlot key={p.key} id={p.key} className="absolute inset-0" hidden={tab !== p.key}>
          <PluginPane pane={p} active={tab === p.key || popped(p.key)} />
        </PopoutSlot>
      ))}
    </>
  );
}
