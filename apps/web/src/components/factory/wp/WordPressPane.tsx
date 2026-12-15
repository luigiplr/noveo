import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import ChevronDown from "lucide-react/icons/chevron-down";
import Database from "lucide-react/icons/database";
import Globe from "lucide-react/icons/globe";
import Download from "lucide-react/icons/download";
import FolderDown from "lucide-react/icons/folder-down";
import Link2 from "lucide-react/icons/link-2";
import Pencil from "lucide-react/icons/pencil";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import Unlink from "lucide-react/icons/unlink";
import Upload from "lucide-react/icons/upload";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { attachHost, exportSite, navigate, reloadSite, runPhp, useHost } from "@/wp/host";
import { showDatabase, useDatabaseShown } from "@/wp/database";
import { openWpDialog } from "@/wp/dialogs";
import { pullLiveSite, updateWordPressSettings } from "@/wp/actions";
import { PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";
import { Spinner } from "@/components/ui/spinner";
import { AddressField } from "../PreviewBar";
import { PaneScene } from "../PaneScene";
import { BootStage, SCENE_LINE, StartingStatus } from "../BootStage";
import { markOf, ProjectMark } from "./ProjectMark";

// The Database view's code loads the first time it's chosen.
const DatabaseView = lazy(() => import("./DatabaseView").then((m) => ({ default: m.DatabaseView })));

/** The open WordPress project's site: the WordPress host's frame, and what shows while it starts. */
export function WordPressPane() {
  const projectId = useFactory((s) => s.projectId);
  const database = useDatabaseShown(projectId);
  const phase = useHost((s) => s.phase);
  const caption = useHost((s) => s.caption);
  const error = useHost((s) => s.error);
  const box = useCallback((el: HTMLDivElement | null) => attachHost(el), []);
  const busy = phase === "loading" || phase === "booting";

  // Until the site is ready: the boot scene with WordPress's logo (the rest of the app's projects
  // show their stack's the same way), over the host's own loading page, and what it's doing under it.
  const starting = phase === "off" || phase === "loading" || phase === "booting";
  return (
    <div className="absolute inset-0 bg-muted/40">
      <div ref={box} className="absolute inset-0" />
      {database && phase === "ready" && <Suspense fallback={<div className="absolute inset-0 z-20 bg-background" />}><DatabaseView /></Suspense>}
      <PaneScene mode={starting ? "boot" : null} logo={markOf("wordpress").path} word="" />
      {starting && (
        <div role="status" aria-live="polite" className="absolute inset-0 z-30">
          <BootStage word="Starting">
            {/* The caption in points; how far along shows in the address field, so the points don't churn. */}
            <p data-scene-word className={SCENE_LINE}>{caption || "Loading WordPress"}</p>
          </BootStage>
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

// The last page seen on each side, per project, so Site and Admin go back to it. Kept in this
// browser only; storage can be off (a private window), and then they go to the start.
const LAST = "noveo.wp.last";
function lastPaths(): Record<string, { site?: string; admin?: string }> {
  try { return JSON.parse(localStorage.getItem(LAST) ?? "{}"); } catch { return {}; }
}
function rememberPath(project: string, side: "site" | "admin", path: string) {
  try { const all = lastPaths(); all[project] = { ...all[project], [side]: path }; localStorage.setItem(LAST, JSON.stringify(all)); } catch {}
}

/** The editor for the post or page at `path`, or null when it isn't one (an archive, a search). */
async function editorFor(path: string): Promise<string | null> {
  const r = await runPhp(`$url = home_url(${JSON.stringify(path)});
$id = url_to_postid($url);
if (!$id && untrailingslashit(wp_parse_url($url, PHP_URL_PATH) ?? '') === untrailingslashit(wp_parse_url(home_url('/'), PHP_URL_PATH) ?? '') && get_option('show_on_front') === 'page') $id = (int) get_option('page_on_front');
echo $id ? '/wp-admin/post.php?post=' . $id . '&action=edit' : '';`);
  const out = r.text.trim().split("\n").pop() ?? "";
  return out.startsWith("/wp-admin/") ? out : null;
}

/**
 * The site's own favicon (its Site Icon, at 32 px) as a data: URL, or null when it has none. Read
 * through PHP: the site's URLs only resolve inside the WordPress host's frame, not from this page.
 */
async function siteIcon(): Promise<string | null> {
  const r = await runPhp(`$id = (int) get_option('site_icon');
$f = '';
if ($id) {
  $m = image_get_intermediate_size($id, 'site_icon-32');
  $f = $m ? path_join(wp_upload_dir()['basedir'], $m['path']) : get_attached_file($id);
}
if ($f && is_readable($f) && filesize($f) < 262144) echo 'data:' . (wp_check_filetype($f)['type'] ?: 'image/png') . ';base64,' . base64_encode(file_get_contents($f));`);
  const out = r.text.trim().split("\n").pop() ?? "";
  return out.startsWith("data:image/") ? out : null;
}

/** The site's favicon, read again when the site changes (a restore, a pull) and when the menu opens. */
function useSiteIcon(on: boolean, projectId: string | undefined): [string | null, () => void] {
  const rev = useHost((s) => s.rev);
  const [icon, setIcon] = useState<string | null>(null);
  const [ask, setAsk] = useState(0);
  useEffect(() => {
    if (!on) return;
    let gone = false;
    void siteIcon().then((i) => { if (!gone) setIcon(i); }, () => {});
    return () => { gone = true; };
  }, [on, projectId, rev, ask]);
  // Another project's icon isn't this one's.
  const [iconOf, setIconOf] = useState(projectId);
  if (iconOf !== projectId) { setIconOf(projectId); setIcon(null); }
  return [icon, () => setAsk((n) => n + 1)];
}

/** Site's mark: the site's favicon, or a globe when it has none. */
function SiteMark({ icon, className }: { icon: string | null; className?: string }) {
  return icon
    ? <img src={icon} alt="" className={cn("size-3.5 shrink-0 rounded-[3px] object-contain", className)} />
    : <Globe className={cn("size-3.5 shrink-0 text-muted-foreground", className)} strokeWidth={1.75} />;
}

/** The page's address with Site/Admin in front of it and reload at its end, then PHP and the linked live site in one menu. */
export function WordPressToolbar() {
  const phase = useHost((s) => s.phase);
  const path = useHost((s) => s.path);
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const wp = project?.wp;
  const [pulling, setPulling] = useState(false);
  const ready = phase === "ready";
  // When the site started starting, for the address field's "Starting · Ns" (as the preview's).
  const [since, setSince] = useState<number | null>(null);
  const fraction = useHost((s) => s.fraction);
  const starting = !ready && phase !== "error";
  const [wasStarting, setWasStarting] = useState(false);
  if (starting !== wasStarting) { setWasStarting(starting); setSince(starting ? () => Date.now() : null); }
  const projectId = project?.id;
  const database = useDatabaseShown(projectId);
  const admin = !database && (path.startsWith("/wp-admin") || path.startsWith("/wp-login"));
  // Going anywhere in the site leaves the Database view.
  const go = (p: string) => { showDatabase(null); void navigate(p).catch(() => {}); };
  const host = wp?.site ? new URL(wp.site).hostname : null;
  const [icon, refreshIcon] = useSiteIcon(ready, projectId);
  useEffect(() => {
    if (projectId && ready && path && !path.startsWith("/wp-login")) rememberPath(projectId, path.startsWith("/wp-admin") ? "admin" : "site", path);
  }, [projectId, ready, path]);
  const side = (v: "site" | "admin" | "database") => v === "database" ? showDatabase(projectId ?? null) : go((projectId && lastPaths()[projectId]?.[v]) || (v === "admin" ? "/wp-admin/" : "/"));
  const [finding, setFinding] = useState(false);
  async function editThis() {
    setFinding(true);
    try {
      const to = await editorFor(path);
      if (to) go(to);
      else toast("There's no post or page to edit here");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setFinding(false);
    }
  }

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

  const view = (
    <DropdownMenu modal={false} onOpenChange={(o) => { if (o) refreshIcon(); }}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex h-[22px] shrink-0 items-center gap-1.5 rounded-[5px] bg-muted pr-1.5 pl-1.5 text-2xs font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50" aria-label={`View: ${database ? "Database" : admin ? "Admin" : "Site"}`}>
          {database ? <Database className="size-3 opacity-80" /> : admin ? <ProjectMark kind="wordpress" className="size-3 opacity-80" /> : <SiteMark icon={icon} className="size-3" />}
          {database ? "Database" : admin ? "Admin" : "Site"}
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuRadioGroup value={database ? "database" : admin ? "admin" : "site"} onValueChange={(v) => side(v as "site" | "admin" | "database")}>
          <DropdownMenuRadioItem value="site" className="gap-2 text-ui"><SiteMark icon={icon} />Site<DropdownMenuShortcut className="pl-4 font-mono tracking-normal whitespace-nowrap">/</DropdownMenuShortcut></DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="admin" className="gap-2 text-ui"><ProjectMark kind="wordpress" className="text-muted-foreground" />Admin<DropdownMenuShortcut className="pl-4 font-mono tracking-normal whitespace-nowrap">/wp-admin/</DropdownMenuShortcut></DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="database" className="gap-2 text-ui"><Database className="text-muted-foreground" />Database</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-1 pl-2", !ready && "pointer-events-none opacity-60")}>
      {!admin && !database && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" aria-label="Edit this page" disabled={finding} onClick={() => void editThis()}>
              {finding ? <Spinner className="size-3.5" /> : <Pencil className="size-3.5" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Edit this page</TooltipContent>
        </Tooltip>
      )}
      <AddressField id="wp-path" value={path} onGo={go} onReload={() => void reloadSite().catch(() => {})} prefix={view} status={since !== null && <StartingStatus since={since} detail={fraction > 0 && fraction < 1 ? `${Math.round(fraction * 100)}%` : undefined} />} />
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" aria-label={host ? `WordPress settings, linked to ${host}` : `WordPress settings, PHP ${wp?.php}`}>
                {pulling ? <Spinner className="size-3.5" /> : host ? <Link2 className="size-3.5" /> : <SlidersHorizontal className="size-3.5" strokeWidth={1.75} />}
                <span className="max-w-28 truncate @max-[640px]:hidden">{host ?? wp?.php}</span>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>PHP {wp?.php}{host && ` · ${host}`}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">PHP version</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={wp?.php} onValueChange={(v) => void updateWordPressSettings({ php: v as PhpVersion })}>
            {PHP_VERSIONS.map((v) => <DropdownMenuRadioItem key={v} value={v} className="text-ui">PHP {v}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          {host ? (
            <>
              <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">Live site · {host}</DropdownMenuLabel>
              <DropdownMenuItem className="gap-2 text-ui" disabled={pulling} onSelect={() => void pull()}><Download className="size-3.5" /> Pull from live</DropdownMenuItem>
              <DropdownMenuItem className="gap-2 text-ui" onSelect={() => openWpDialog({ kind: "push" })}><Upload className="size-3.5" /> Push to live…</DropdownMenuItem>
              <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void updateWordPressSettings({ site: undefined })}><Unlink className="size-3.5" /> Unlink</DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem className="gap-2 text-ui" onSelect={() => openWpDialog({ kind: "connect", newProject: false })}><Link2 className="size-3.5" /> Link a live site…</DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void download()}><FolderDown className="size-3.5" /> Download wp-content</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
