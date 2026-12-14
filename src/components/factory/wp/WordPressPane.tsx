import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Download, Link2, RotateCw, Unlink, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { attachHost, exportSite, navigate, reloadSite, useHost } from "@/wp/host";
import { openWpDialog } from "@/wp/dialogs";
import { pullLiveSite, updateWordPressSettings } from "@/wp/actions";
import { PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";
import { Spinner } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/segmented";

/** The open WordPress project's site: the WordPress host's frame, and what shows while it starts. */
export function WordPressPane() {
  const phase = useHost((s) => s.phase);
  const caption = useHost((s) => s.caption);
  const fraction = useHost((s) => s.fraction);
  const error = useHost((s) => s.error);
  const box = useCallback((el: HTMLDivElement | null) => attachHost(el), []);
  const busy = phase === "loading" || phase === "booting";

  return (
    <div className="absolute inset-0 bg-muted/40">
      <div ref={box} className="absolute inset-0" />
      {/* The host page shows its own progress once it loads; this covers the moment before. */}
      {(phase === "off" || phase === "loading") && (
        <div className="absolute inset-0 grid place-items-center bg-background">
          <div role="status" aria-live="polite" className="flex w-60 flex-col items-center gap-3">
            <span className="text-ui text-muted-foreground">{caption || "Loading WordPress"}</span>
            <span className="h-[3px] w-full overflow-hidden rounded-full bg-muted">
              <span className="block h-full bg-foreground transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(4, fraction * 100)}%` }} />
            </span>
          </div>
        </div>
      )}
      {phase === "error" && (
        <div className="absolute inset-0 grid place-items-center bg-background p-6">
          <div className="flex max-w-sm flex-col items-center gap-3 text-center">
            <p className="text-title font-medium tracking-tight">WordPress couldn't start</p>
            <p className="text-ui text-muted-foreground">{error}</p>
            <Button size="sm" variant="outline" onClick={() => location.reload()}>Reload</Button>
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{busy ? caption : ""}</span>
    </div>
  );
}

/** Site or Admin, the page's path, reload, PHP, and the linked live site. */
export function WordPressToolbar() {
  const phase = useHost((s) => s.phase);
  const path = useHost((s) => s.path);
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const wp = project?.wp;
  const [draft, setDraft] = useState(path);
  const [pulling, setPulling] = useState(false);
  useEffect(() => setDraft(path), [path]);
  const ready = phase === "ready";
  const admin = path.startsWith("/wp-admin") || path.startsWith("/wp-login");
  const go = (p: string) => void navigate(p).catch(() => {});

  async function download() {
    const zip = await exportSite();
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([zip as BlobPart], { type: "application/zip" })), download: `${project?.name ?? "site"}-wp-content.zip` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  async function pull() {
    if (!wp?.site) return;
    setPulling(true);
    try { await pullLiveSite(wp.site); } catch (e) { console.warn("[wp] pull", e); } finally { setPulling(false); }
  }

  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-1.5 pl-2", !ready && "pointer-events-none opacity-60")}>
      <Segmented
        size="sm"
        aria-label="View"
        className="shrink-0"
        value={admin ? "admin" : "site"}
        onValueChange={(v) => go(v === "admin" ? "/wp-admin/" : "/")}
        options={[{ value: "site", label: "Site" }, { value: "admin", label: "Admin" }]}
      />
      <form className="min-w-0 flex-1" onSubmit={(e) => { e.preventDefault(); go(draft.trim() || "/"); }}>
        <label htmlFor="wp-path" className="sr-only">Path</label>
        <input
          id="wp-path"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          className="h-7 w-full min-w-0 rounded-md border bg-background px-2.5 font-mono text-2xs text-foreground/80 outline-none focus:border-ring"
        />
      </form>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Reload" onClick={() => void reloadSite().catch(() => {})}>
            <RotateCw className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Reload</TooltipContent>
      </Tooltip>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground">
            {wp?.site ? <><Link2 className="size-3.5" /><span className="max-w-28 truncate max-[480px]:hidden">{new URL(wp.site).hostname}</span></> : <>PHP {wp?.php}</>}
            {pulling ? <Spinner className="size-3" /> : <ChevronDown className="size-3" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">PHP version</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={wp?.php} onValueChange={(v) => void updateWordPressSettings({ php: v as PhpVersion })}>
            {PHP_VERSIONS.map((v) => <DropdownMenuRadioItem key={v} value={v} className="text-ui">PHP {v}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          {wp?.site ? (
            <>
              <DropdownMenuItem className="gap-2 text-ui" disabled={pulling} onSelect={() => void pull()}><RotateCw className="size-3.5" /> Pull from {new URL(wp.site).hostname}</DropdownMenuItem>
              <DropdownMenuItem className="gap-2 text-ui" onSelect={() => openWpDialog({ kind: "push" })}><Upload className="size-3.5" /> Push to live site…</DropdownMenuItem>
              <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void updateWordPressSettings({ site: undefined })}><Unlink className="size-3.5" /> Unlink site</DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem className="gap-2 text-ui" onSelect={() => openWpDialog({ kind: "connect", newProject: false })}><Link2 className="size-3.5" /> Link a live site…</DropdownMenuItem>
          )}
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void download()}><Download className="size-3.5" /> Download wp-content</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
