import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Database, Download, FolderDown, LayoutGrid, Link2, Pencil, SlidersHorizontal, Unlink, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { attachHost, exportSite, navigate, reloadSite, runPhp, useHost } from "@/wp/host";
import { openWpDialog } from "@/wp/dialogs";
import { pullLiveSite, updateWordPressSettings } from "@/wp/actions";
import { PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";
import { Spinner } from "@/components/ui/spinner";
import { AddressField } from "../PreviewBar";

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

/** The admin screens people go to most, one click from anywhere in the site. */
const ADMIN_PAGES: { label: string; path: string }[][] = [
  [{ label: "Dashboard", path: "/wp-admin/" }],
  [
    { label: "Posts", path: "/wp-admin/edit.php" },
    { label: "Pages", path: "/wp-admin/edit.php?post_type=page" },
    { label: "Media", path: "/wp-admin/upload.php" },
  ],
  [
    { label: "Site editor", path: "/wp-admin/site-editor.php" },
    { label: "Themes", path: "/wp-admin/themes.php" },
    { label: "Plugins", path: "/wp-admin/plugins.php" },
  ],
  [
    { label: "Users", path: "/wp-admin/users.php" },
    { label: "Settings", path: "/wp-admin/options-general.php" },
    { label: "Permalinks", path: "/wp-admin/options-permalink.php" },
  ],
];
/** Adminer on the site's SQLite database (apps/wp-host/src/adminer.ts). */
const DATABASE = "/wp-admin/noveo-database.php";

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

/** The page's address with Site/Admin in front of it and reload at its end, then PHP and the linked live site in one menu. */
export function WordPressToolbar() {
  const phase = useHost((s) => s.phase);
  const path = useHost((s) => s.path);
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const wp = project?.wp;
  const [pulling, setPulling] = useState(false);
  const ready = phase === "ready";
  const admin = path.startsWith("/wp-admin") || path.startsWith("/wp-login");
  const go = (p: string) => void navigate(p).catch(() => {});
  const host = wp?.site ? new URL(wp.site).hostname : null;
  const projectId = project?.id;
  useEffect(() => {
    if (projectId && ready && path && !path.startsWith("/wp-login")) rememberPath(projectId, admin ? "admin" : "site", path);
  }, [projectId, ready, path, admin]);
  const side = (v: "site" | "admin") => go((projectId && lastPaths()[projectId]?.[v]) || (v === "admin" ? "/wp-admin/" : "/"));
  const [finding, setFinding] = useState(false);
  async function editThis() {
    setFinding(true);
    try {
      const to = await editorFor(path);
      if (to) go(to);
      else toast("There's no post or page to edit here.");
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
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex h-[22px] shrink-0 items-center gap-1 rounded-[5px] bg-muted px-2 text-2xs font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50" aria-label={`View: ${admin ? "Admin" : "Site"}`}>
          {admin ? "Admin" : "Site"}
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuRadioGroup value={admin ? "admin" : "site"} onValueChange={(v) => side(v as "site" | "admin")}>
          <DropdownMenuRadioItem value="site" className="text-ui">Site<DropdownMenuShortcut className="font-mono">/</DropdownMenuShortcut></DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="admin" className="text-ui">Admin<DropdownMenuShortcut className="font-mono">/wp-admin/</DropdownMenuShortcut></DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-1 pl-2", !ready && "pointer-events-none opacity-60")}>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" aria-label="Admin pages">
                <LayoutGrid className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Admin pages</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-44">
          {ADMIN_PAGES.map((group, i) => (
            <div key={i}>
              {i > 0 && <DropdownMenuSeparator />}
              {group.map((pg) => (
                <DropdownMenuItem key={pg.path} className="text-ui" onSelect={() => go(pg.path)}>{pg.label}</DropdownMenuItem>
              ))}
            </div>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => go(DATABASE)}><Database className="size-3.5" /> Database</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!admin && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" aria-label="Edit this page" disabled={finding} onClick={() => void editThis()}>
              {finding ? <Spinner className="size-3.5" /> : <Pencil className="size-3.5" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Edit this page</TooltipContent>
        </Tooltip>
      )}
      <AddressField id="wp-path" value={path} onGo={go} onReload={() => void reloadSite().catch(() => {})} prefix={view} />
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
